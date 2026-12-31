param(
    [Parameter(Mandatory = $true)][string]$PublishRoot,
    [Parameter(Mandatory = $true)][string]$SiteRoot,
    [Parameter(Mandatory = $true)][string]$StateRoot,
    [Parameter(Mandatory = $true)][string]$LegacyWebConfig
)

$ErrorActionPreference = 'Stop'

function Get-Directory([string]$path) {
    $item = Get-Item -LiteralPath $path -Force
    if (-not $item.PSIsContainer -or -not $item.Parent) { throw 'Expected an existing non-root directory.' }
    for ($parent = $item; $parent; $parent = $parent.Parent) {
        if ($parent.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Deployment roots cannot traverse links.' }
    }
    $item.FullName
}
function Assert-Separate($first, $second) {
    if ($first -eq $second -or $first.StartsWith("$second\", [StringComparison]::OrdinalIgnoreCase) -or
        $second.StartsWith("$first\", [StringComparison]::OrdinalIgnoreCase)) {
        throw 'The site, deployment state and artifact must be separate directories.'
    }
}
function Get-FilePath($root, $relative) {
    if ($relative -notmatch '^[a-zA-Z0-9_.-]+(?:\\[a-zA-Z0-9_.-]+)*$' -or
        ($relative -split '\\') -match '(^\.|\.$|^(CON|NUL|PRN|AUX|COM[0-9]|LPT[0-9])(\.|$))' -or
        $relative -match '(?i)(?:^|\\)(appsettings[^\\]*\.json|app_offline\.htm)(?:\\|$)') {
        throw "Invalid managed path: $relative."
    }
    $path = $root
    foreach ($part in ($relative -split '\\')) {
        $path = Join-Path $path $part
        $item = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
        if ($item -and ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "A managed path traverses a link at $relative." }
    }
    $path
}
function Get-Hash($path) { (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash }
function Invoke-WithFileRetry([scriptblock]$operation) {
    for ($attempt = 0; $attempt -lt 15; $attempt++) {
        try { & $operation; return }
        catch [IO.IOException] { Start-Sleep -Seconds 2 }
    }
    & $operation
}
function Copy-File($source, $target) {
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
    Invoke-WithFileRetry { [IO.File]::Copy($source, $target, $true) }
}

$site = Get-Directory $SiteRoot
$source = Get-Directory $PublishRoot
$state = Get-Directory $StateRoot
Assert-Separate $site $source
Assert-Separate $site $state
Assert-Separate $source $state
if ([IO.Path]::GetPathRoot($site) -ne [IO.Path]::GetPathRoot($state)) {
    throw 'The site and deployment state must be on the same volume.'
}

$offline = Join-Path $site 'app_offline.htm'
$active = Get-FilePath $state 'active.json'
$lock = [IO.File]::Open((Get-FilePath $state 'deploy.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
try {
    if (Get-Item -LiteralPath $offline -Force -ErrorAction SilentlyContinue) {
        throw 'IIS already has an app_offline.htm marker. Check for maintenance or a failed deployment.'
    }

    $next = @{}
    foreach ($file in (Get-ChildItem -LiteralPath $source -Recurse -File -Force)) {
        $relative = $file.FullName.Substring($source.Length + 1)
        $next[$relative] = Get-Hash (Get-FilePath $source $relative)
    }
    foreach ($required in @('web.config', 'FinancialPlanner.Backend.dll', 'wwwroot\index.html', 'wwwroot\404.html')) {
        if (-not $next.ContainsKey($required)) { throw "The artifact is missing $required." }
    }

    $launcher = Get-FilePath $site 'web.config'
    $previous = @{}
    if (Test-Path -LiteralPath $active) {
        $record = Get-Content -LiteralPath $active -Raw | ConvertFrom-Json
        foreach ($entry in $record) {
            if ($entry.Hash -notmatch '^[a-fA-F0-9]{64}$' -or $previous.ContainsKey($entry.Path)) {
                throw 'The installed release inventory is invalid.'
            }
            $path = Get-FilePath $site $entry.Path
            if ((Get-Hash $path) -ne $entry.Hash) { throw "Deployed file drift detected at $($entry.Path)." }
            $previous[$entry.Path] = $entry.Hash
        }
        if (-not $previous.ContainsKey('web.config')) { throw 'The installed release inventory does not own the launcher.' }
    } else {
        $legacy = (Get-Content -LiteralPath $LegacyWebConfig -Raw).Trim() -replace '\r\n', [string][char]10
        $current = (Get-Content -LiteralPath $launcher -Raw).Trim() -replace '\r\n', [string][char]10
        if ($current -cne $legacy) { throw 'The existing IIS launcher does not match the static Vue launcher.' }
        $previous['web.config'] = Get-Hash $launcher
    }

    foreach ($relative in $next.Keys) {
        $target = Get-FilePath $site $relative
        if ((Test-Path -LiteralPath $target) -and -not $previous.ContainsKey($relative)) {
            throw "The artifact collides with an unmanaged path at $relative."
        }
        for ($parent = [IO.Path]::GetDirectoryName($target); $parent -ne $site; $parent = [IO.Path]::GetDirectoryName($parent)) {
            if (Test-Path -LiteralPath $parent -PathType Leaf) { throw "A file blocks the directory for $relative." }
        }
    }

    $snapshot = Join-Path $state ('backup-' + [guid]::NewGuid().ToString('N'))
    $backup = Join-Path $snapshot 'files'
    foreach ($relative in $previous.Keys) {
        Copy-File (Get-FilePath $site $relative) (Get-FilePath $backup $relative)
    }
    if (Test-Path -LiteralPath $active) { Copy-File $active (Join-Path $snapshot 'previous.json') }
    $inventory = @($next.Keys | Sort-Object | ForEach-Object { @{ Path = $_; Hash = $next[$_] } })
    $stagedInventory = Join-Path $snapshot 'installed.json'
    [IO.File]::WriteAllText($stagedInventory, (ConvertTo-Json -InputObject $inventory -Depth 3))
    $pendingInventory = Join-Path $snapshot 'active.json'
    Copy-File $stagedInventory $pendingInventory
    $stagedLauncher = Join-Path $snapshot 'launcher.config'
    Copy-File (Get-FilePath $source 'web.config') $stagedLauncher
    if ((Get-Hash $stagedLauncher) -ne $next['web.config']) { throw 'Staged IIS launcher checksum differs.' }

    Write-Host "Installing as $([Security.Principal.WindowsIdentity]::GetCurrent().Name). Previous files: $backup"
    $marker = [IO.File]::Open($offline, 'CreateNew', 'Write', 'None')
    try {
        try {
            $bytes = [Text.Encoding]::UTF8.GetBytes('<!doctype html><title>Maintenance</title><p>Planner maintenance is in progress.</p>')
            $marker.Write($bytes, 0, $bytes.Length)
        } finally { $marker.Dispose() }

        # Switch a static site to the ANCM handler before copying any backend files into it.
        if ($next['web.config'] -ne $previous['web.config']) {
            Invoke-WithFileRetry { [IO.File]::Replace($stagedLauncher, $launcher, [NullString]::Value) }
        }
        foreach ($relative in ($next.Keys | Where-Object { $_ -ne 'web.config' })) {
            if ($next[$relative] -eq $previous[$relative]) { continue }
            $target = Get-FilePath $site $relative
            Copy-File (Get-FilePath $source $relative) $target
            if ((Get-Hash $target) -ne $next[$relative]) { throw "Installed checksum differs at $relative." }
        }
        foreach ($relative in ($previous.Keys | Where-Object { -not $next.ContainsKey($_) })) {
            $retired = Get-FilePath (Join-Path $snapshot 'retired') $relative
            [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($retired)) | Out-Null
            $target = Get-FilePath $site $relative
            Invoke-WithFileRetry { [IO.File]::Move($target, $retired) }
        }
        if (Test-Path -LiteralPath $active) { [IO.File]::Replace($pendingInventory, $active, [NullString]::Value) }
        else { [IO.File]::Move($pendingInventory, $active) }

        # Release only the marker created by this install.
        [IO.File]::Delete($offline)
    } catch {
        throw "IIS install failed. Leave app_offline.htm in place while investigating. Previous files: $backup. $($_.Exception.Message)"
    }
    Write-Host 'IIS files installed and app_offline.htm removed.'
} finally {
    $lock.Dispose()
}
