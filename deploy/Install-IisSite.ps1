[CmdletBinding(DefaultParameterSetName = 'Install')]
param(
    [Parameter(Mandatory = $true, ParameterSetName = 'Install')][string]$PublishRoot,
    [Parameter(Mandatory = $true, ParameterSetName = 'Recover')][switch]$Recover,
    [Parameter(Mandatory = $true, ParameterSetName = 'Rollback')][guid]$Rollback,
    [Parameter(Mandatory = $true)][string]$SiteRoot,
    [Parameter(Mandatory = $true)][string]$StateRoot,
    [Parameter(Mandatory = $true)][string]$LegacyWebConfig,
    [Parameter(Mandatory = $true)][string]$HostName,
    [Parameter(Mandatory = $true)][ValidateRange(1,65535)][int]$IngressPort,
    [Parameter(Mandatory = $true)][ValidateRange(1,65535)][int]$ProbePort
)
$ErrorActionPreference = 'Stop'
$isRollback = $PSCmdlet.ParameterSetName -eq 'Rollback'
Add-Type -AssemblyName System.Net.Http

function Get-Directory([string]$path) {
    $item = Get-Item -LiteralPath $path -Force
    if (-not $item.PSIsContainer) { throw 'Expected an existing directory.' }
    for ($parent = $item; $parent; $parent = $parent.Parent) {
        if ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Deployment roots cannot traverse links.' }
    }
    $item.FullName.TrimEnd('\')
}
function Assert-Separate($first, $second) {
    if ($first -eq $second -or $first.StartsWith("$second\", [StringComparison]::OrdinalIgnoreCase) -or
        $second.StartsWith("$first\", [StringComparison]::OrdinalIgnoreCase)) {
        throw 'The site, deployment state and artifact must be separate directories.'
    }
}
function Get-FilePath($root, $relative) {
    if ($relative -notmatch '^[a-zA-Z0-9_.-]+(?:\\[a-zA-Z0-9_.-]+)*$' -or
        ($relative -split '\\') -match '^\.' -or
        $relative -match '(?i)(?:^|\\)(appsettings[^\\]*\.json|app_offline\.htm)$') {
        throw 'The release contains an invalid managed path.'
    }
    $path = $root
    foreach ($part in ($relative -split '\\')) {
        $path = Join-Path $path $part
        $item = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
        if ($item -and ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'A managed path traverses a link.' }
    }
    $path
}
function Get-Hash($path) { (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash }
function Save-State($path, $value) {
    $temp = "$path-$([guid]::NewGuid().ToString('N'))"
    [IO.File]::WriteAllText($temp, (ConvertTo-Json -InputObject $value -Depth 8 -Compress))
    if (Test-Path -LiteralPath $path) { [IO.File]::Replace($temp, $path, [NullString]::Value) }
    else { [IO.File]::Move($temp, $path) }
}
function Copy-File($source, $target) {
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
    for ($attempt = 0; $attempt -lt 15; $attempt++) {
        try { [IO.File]::Copy($source, $target, $true); return }
        catch [IO.IOException] { Start-Sleep -Seconds 2 }
    }
    [IO.File]::Copy($source, $target, $true)
}
function Park-File($path, $directory) {
    $target = Join-Path $directory ([guid]::NewGuid().ToString('N') + '-' + [IO.Path]::GetFileName($path))
    for ($attempt = 0; $attempt -lt 15; $attempt++) {
        try { [IO.File]::Move($path, $target); return }
        catch [IO.IOException] { Start-Sleep -Seconds 2 }
    }
    [IO.File]::Move($path, $target)
}
function Request-Site($port, $path, $method = 'GET') {
    $uri = "http://127.0.0.1:$port/$path" + '?retireProbe=' + [guid]::NewGuid().ToString('N')
    $request = [Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::new($method), $uri)
    $request.Headers.Host = $HostName
    $request.Headers.CacheControl = [Net.Http.Headers.CacheControlHeaderValue]::new()
    $request.Headers.CacheControl.NoCache = $true
    if ($method -eq 'HEAD') { $request.Headers.Add('Origin', "https://$HostName") }
    try { $http.SendAsync($request).GetAwaiter().GetResult() }
    finally { $request.Dispose() }
}
function Assert-Gated {
    foreach ($path in @('', 'FinancialPlanner.Backend.deps.json', 'FinancialPlanner.Backend.runtimeconfig.json', 'api/feedback')) {
        $response = Request-Site $IngressPort $path
        try {
            if ([int]$response.StatusCode -ne 503 -or $response.ReasonPhrase -cne 'Retire deployment gated') {
                throw 'The ingress did not return the configured Retire maintenance response.'
            }
        } finally { $response.Dispose() }
    }
}
function Wait-Gated {
    for ($attempt = 0; $attempt -lt 10; $attempt++) {
        try { Assert-Gated; return }
        catch { if ($attempt -eq 9) { throw }; Start-Sleep -Seconds 1 }
    }
}
function Assert-Healthy($port, $mode, $indexHash, [bool]$checkReadiness = $false) {
    $response = Request-Site $port ''
    try {
        $bytes = $response.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
        $sha = [Security.Cryptography.SHA256]::Create()
        try { $actual = [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-', '') }
        finally { $sha.Dispose() }
        $asset = [regex]::Match([Text.Encoding]::UTF8.GetString($bytes), 'src="(/assets/[^"]+\.js)"')
        if ([int]$response.StatusCode -ne 200 -or $actual -ne $indexHash -or -not $asset.Success) {
            throw "Planner HTML probe on port $port returned HTTP $([int]$response.StatusCode) $($response.ReasonPhrase) or failed release verification."
        }
    } finally { $response.Dispose() }
    $script = Request-Site $port $asset.Groups[1].Value.TrimStart('/')
    try {
        if ([int]$script.StatusCode -ne 200 -or $script.Content.Headers.ContentType.MediaType -notmatch 'javascript') {
            throw 'The planner entry asset failed its local IIS probe.'
        }
    } finally { $script.Dispose() }
    if ($mode -eq 'combined' -and -not $checkReadiness) { return }
    $method = if ($mode -eq 'combined') { 'HEAD' } else { 'POST' }
    $api = Request-Site $port 'api/feedback' $method
    try {
        if ($mode -eq 'combined') {
            if ([int]$api.StatusCode -ne 204 -or -not $api.Headers.CacheControl.NoStore) {
                throw "Feedback readiness failed with HTTP $([int]$api.StatusCode) on the private binding."
            }
        } elseif ([int]$api.StatusCode -ne 404) { throw 'The legacy API deny rule failed its local IIS probe.' }
    } finally { $api.Dispose() }
}
function Wait-Healthy($port, $mode, $hash) {
    for ($attempt = 0; $attempt -lt 10; $attempt++) {
        try { Assert-Healthy $port $mode $hash $true; return }
        catch { if ($attempt -eq 9) { throw }; Start-Sleep -Seconds 1 }
    }
}
function Set-Offline($transaction) {
    $message = 'Retire deployment ' + [IO.Path]::GetFileName($transaction)
    if ([IO.File]::Exists($offline)) {
        if ([IO.File]::ReadAllText($offline) -cne $message) { throw 'An operator owns the IIS offline marker.' }
        return
    }
    $marker = [IO.File]::Open($offline, 'CreateNew', 'Write', 'None')
    try {
        $bytes = [Text.Encoding]::UTF8.GetBytes($message)
        $marker.Write($bytes, 0, $bytes.Length)
    } finally { $marker.Dispose() }
}
function Release-Offline($transaction) {
    if ([IO.File]::Exists($offline)) {
        if ([IO.File]::ReadAllText($offline) -cne ('Retire deployment ' + [IO.Path]::GetFileName($transaction))) {
            throw 'An operator owns the IIS offline marker.'
        }
        # ANCM watches the removal of this transaction's temporary marker.
        [IO.File]::Delete($offline)
    }
}
function Copy-ManagedFile($source, $relative, $transaction) {
    $target = Get-FilePath $site $relative
    if ($relative -ne 'web.config') {
        Copy-File $source $target
        return
    }
    $staged = Join-Path $transaction ('launcher-' + [guid]::NewGuid().ToString('N'))
    Copy-File $source $staged
    [IO.File]::Replace($staged, $target, [NullString]::Value)
}
function Restore-Release($journal, $transaction) {
    Wait-Gated
    Set-Offline $transaction
    foreach ($relative in @($journal.Next | Where-Object { $_ -notin $journal.Prior })) {
        $target = Get-FilePath $site $relative
        if ([IO.File]::Exists($target)) { Park-File $target $transaction }
    }
    foreach ($relative in @($journal.Prior | Where-Object { $_ -ne 'web.config' }) + @('web.config')) {
        $snapshot = Get-FilePath (Join-Path $transaction 'backup') $relative
        $expected = $journal.PriorHashes.PSObject.Properties[$relative].Value
        if ((Get-Hash $snapshot) -ne $expected) { throw "Snapshot checksum differs at $relative." }
        Copy-ManagedFile $snapshot $relative $transaction
        if ($expected -ne (Get-Hash (Get-FilePath $site $relative))) { throw 'Recovery checksum differs.' }
    }
    Release-Offline $transaction
    Wait-Healthy $ProbePort $journal.Mode $journal.IndexHash
    Save-State $active @($journal.Active)
    $journal | Add-Member -NotePropertyName Outcome -NotePropertyValue Restored -Force
    Save-State $pending $journal
}
function Open-VerifiedRelease($transaction) {
    Wait-Gated
    $ready = Join-Path $transaction ('validated-' + [guid]::NewGuid().ToString('N'))
    [IO.File]::WriteAllText($ready, [IO.Path]::GetFileName($transaction))
    # This atomic rename is the commit. The next invocation archives the matching journal.
    [IO.File]::Move($ready, $permit)
}

if ($IngressPort -eq $ProbePort -or $HostName -notmatch '^[a-zA-Z0-9.-]+$') { throw 'Provide distinct local IIS ports and a planner host name.' }
$site = Get-Directory $SiteRoot
$state = Get-Directory $StateRoot
Assert-Separate $site $state
$permit = Join-Path $state 'public.open'
$pending = Join-Path $state 'pending.json'
$active = Join-Path $state 'active.json'
$offline = Join-Path $site 'app_offline.htm'
$lock = [IO.File]::Open((Join-Path $state 'install.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
$handler = [Net.Http.HttpClientHandler]::new()
$handler.UseProxy = $false
$handler.AllowAutoRedirect = $false
$http = [Net.Http.HttpClient]::new($handler)
$http.Timeout = [TimeSpan]::FromSeconds(5)
try {
    $committedArchive = $null
    if (Test-Path -LiteralPath $pending) {
        $saved = Get-Content -LiteralPath $pending -Raw | ConvertFrom-Json
        $savedId = ([guid]$saved.Id).ToString('N')
        if ([IO.File]::Exists($permit) -and [IO.File]::ReadAllText($permit) -ceq $savedId) {
            $archive = if ($saved.Outcome -eq 'Restored') { 'recovered.json' } else { 'completed.json' }
            $committedArchive = Join-Path (Join-Path $state $savedId) $archive
            if ($Recover -or $isRollback) { [IO.File]::Move($pending, $committedArchive) }
            if ($Recover) { Write-Host 'Activation was already committed.'; return }
        }
    }
    if ($Recover) {
        $journal = Get-Content -LiteralPath $pending -Raw | ConvertFrom-Json
        $transaction = Join-Path $state ([guid]$journal.Id).ToString('N')
        if (Test-Path -LiteralPath $permit) { Park-File $permit $transaction }
        Restore-Release $journal $transaction
        Open-VerifiedRelease $transaction
        Write-Host 'Previous release restored, verified and reopened.'
        return
    }

    if (((Test-Path -LiteralPath $pending) -and -not $committedArchive) -or
        (Test-Path -LiteralPath $offline) -or -not (Test-Path -LiteralPath $permit -PathType Leaf)) {
        throw 'A pending recovery, maintenance marker or unconfigured traffic gate blocks deployment.'
    }
    $targetMode = 'combined'
    if ($isRollback) {
        $snapshotTransaction = Get-FilePath $state $Rollback.ToString('N')
        $completed = Get-Content -LiteralPath (Join-Path $snapshotTransaction 'completed.json') -Raw | ConvertFrom-Json
        $source = Get-Directory (Join-Path $snapshotTransaction 'backup')
        $targetMode = $completed.Mode
    } else {
        $source = Get-Directory $PublishRoot
        Assert-Separate $state $source
    }
    Assert-Separate $site $source
    $next = @{}
    foreach ($file in (Get-ChildItem -LiteralPath $source -Recurse -File -Force)) {
        $relative = $file.FullName.Substring($source.Length + 1)
        $next[$relative] = Get-Hash (Get-FilePath $source $relative)
    }
    $requiredPaths = if ($targetMode -eq 'legacy') { 'web.config' }
        else { 'web.config','FinancialPlanner.Backend.dll','wwwroot\index.html','wwwroot\404.html' }
    foreach ($required in $requiredPaths) {
        if (-not $next.ContainsKey($required)) { throw "The artifact is missing $required." }
    }
    $targetHash = $next['wwwroot\index.html']
    if ($isRollback) {
        if ($targetMode -notin @('legacy', 'combined') -or $next.Count -ne $completed.Prior.Count) {
            throw 'The completed snapshot inventory is invalid.'
        }
        foreach ($relative in $completed.Prior) {
            if ($next[$relative] -ne $completed.PriorHashes.PSObject.Properties[$relative].Value) {
                throw "The completed snapshot checksum differs at $relative."
            }
        }
        $targetHash = $completed.IndexHash
    }
    $previous = @{}
    $record = @()
    $mode = 'legacy'
    $index = 'index.html'
    if (Test-Path -LiteralPath $active) {
        $record = Get-Content -LiteralPath $active -Raw | ConvertFrom-Json
        foreach ($entry in $record) { $previous[$entry.Path] = $entry.Hash }
    }
    if ($previous.Count) {
        $mode = 'combined'
        $index = 'wwwroot\index.html'
        foreach ($relative in $previous.Keys) {
            if ((Get-Hash (Get-FilePath $site $relative)) -ne $previous[$relative]) { throw "Deployed file drift detected at $relative." }
        }
    } else {
        $legacy = (Get-Content -LiteralPath $LegacyWebConfig -Raw).Trim() -replace '\r\n', [string][char]10
        $current = (Get-Content -LiteralPath (Get-FilePath $site 'web.config') -Raw).Trim() -replace '\r\n', [string][char]10
        $wwwroot = Join-Path $site 'wwwroot'
        $occupied = (Test-Path -LiteralPath $wwwroot) -and
            ((Get-Item -LiteralPath $wwwroot -Force).Attributes -band [IO.FileAttributes]::ReparsePoint -or
             (Get-ChildItem -LiteralPath $wwwroot -Recurse -Force | Where-Object {
                 -not $_.PSIsContainer -or ($_.Attributes -band [IO.FileAttributes]::ReparsePoint)
             } | Select-Object -First 1))
        if ($current -cne $legacy -or $occupied) { throw 'Expected the known static launcher and an unused wwwroot.' }
        $previous['web.config'] = Get-Hash (Get-FilePath $site 'web.config')
    }
    foreach ($relative in $next.Keys) {
        if ((Test-Path -LiteralPath (Get-FilePath $site $relative)) -and -not $previous.ContainsKey($relative)) {
            throw "The artifact collides with an unmanaged path at $relative."
        }
    }

    $oldHash = Get-Hash (Get-FilePath $site $index)
    if (-not $isRollback) {
        Assert-Healthy $IngressPort $mode $oldHash
        Assert-Healthy $ProbePort $mode $oldHash $true
        if ($committedArchive) { [IO.File]::Move($pending, $committedArchive) }
    }
    $id = [guid]::NewGuid().ToString('N')
    $transaction = Join-Path $state $id
    $backup = Join-Path $transaction 'backup'
    foreach ($relative in $previous.Keys) {
        Copy-File (Get-FilePath $site $relative) (Get-FilePath $backup $relative)
    }
    $journal = @{ Id = $id; Mode = $mode; IndexHash = $oldHash; Prior = @($previous.Keys); PriorHashes = $previous; Next = @($next.Keys); Active = @($record | Where-Object { $_ }) }
    Save-State $pending $journal
    $journal = Get-Content -LiteralPath $pending -Raw | ConvertFrom-Json
    Park-File $permit $transaction

    try {
        Wait-Gated
        if (-not $isRollback) { Assert-Healthy $ProbePort $mode $oldHash }
        if ($mode -eq 'combined') { Set-Offline $transaction }
        foreach ($relative in @($next.Keys | Where-Object { $_ -ne 'web.config' }) + @('web.config')) {
            $target = Get-FilePath $site $relative
            Copy-ManagedFile (Get-FilePath $source $relative) $relative $transaction
            if ((Get-Hash $target) -ne $next[$relative]) { throw "Installed checksum differs at $relative." }
        }
        foreach ($relative in @($previous.Keys | Where-Object { -not $next.ContainsKey($_) })) {
            Park-File (Get-FilePath $site $relative) $transaction
        }
        if ($mode -eq 'combined') { Release-Offline $transaction }
        Wait-Healthy $ProbePort $targetMode $targetHash
        $installed = @()
        if ($targetMode -eq 'combined') {
            $installed = @($next.Keys | ForEach-Object { @{ Path = $_; Hash = $next[$_] } })
        }
        Save-State $active $installed
        Open-VerifiedRelease $transaction
    } catch {
        $failure = $_
        try {
            Restore-Release $journal $transaction
            Open-VerifiedRelease $transaction
        } catch { throw "Deployment and recovery failed. Keep the traffic gate closed and run recovery after investigating. $($_.Exception.Message)" }
        throw "Deployment failed and the verified previous release was restored. $($failure.Exception.Message)"
    }
    Write-Host "Activated verified IIS release. Transaction $id."
} finally {
    $http.Dispose()
    $lock.Dispose()
}
