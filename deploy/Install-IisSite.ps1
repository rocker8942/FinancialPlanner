param(
    [Parameter(Mandatory = $true)][string]$PublishRoot,
    [Parameter(Mandatory = $true)][string]$SiteRoot,
    [Parameter(Mandatory = $true)][string]$LegacyWebConfig
)

$ErrorActionPreference = 'Stop'
$source = (Get-Item -LiteralPath $PublishRoot).FullName.TrimEnd('\')
$destination = (Get-Item -LiteralPath $SiteRoot).FullName.TrimEnd('\')
if ($destination -eq [IO.Path]::GetPathRoot($destination + '\').TrimEnd('\') -or
    $destination -eq $source -or $destination.StartsWith("$source\", [StringComparison]::OrdinalIgnoreCase) -or
    $source.StartsWith("$destination\", [StringComparison]::OrdinalIgnoreCase)) {
    throw 'The package and site must be separate directories.'
}

foreach ($file in @('web.config', 'FinancialPlanner.Backend.dll', 'wwwroot\index.html', 'wwwroot\404.html')) {
    if (-not (Test-Path -LiteralPath (Join-Path $source $file) -PathType Leaf)) {
        throw "The IIS package is missing $file."
    }
}

# Never mirror the site. Check the managed destination paths for junctions or links.
$sourceItems = Get-ChildItem -LiteralPath $source -Recurse -Force
$targetPaths = @($destination) + @($sourceItems | ForEach-Object {
    if ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'The package contains a link.' }
    Join-Path $destination $_.FullName.Substring($source.Length + 1)
})
foreach ($path in $targetPaths) {
    if ((Test-Path -LiteralPath $path) -and
        ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'A deployment path is a link. Review the IIS root before deploying.'
    }
}

$siteConfig = Join-Path $destination 'web.config'
$packageConfig = Join-Path $source 'web.config'
$configExists = Test-Path -LiteralPath $siteConfig
$activateConfig = $true
if ($configExists) {
    $current = (Get-Content -LiteralPath $siteConfig -Raw).Trim() -replace '\r\n', [string][char]10
    $legacy = (Get-Content -LiteralPath $LegacyWebConfig -Raw).Trim() -replace '\r\n', [string][char]10
    $published = (Get-Content -LiteralPath $packageConfig -Raw).Trim() -replace '\r\n', [string][char]10
    if ($current -ceq $published) {
        $activateConfig = $false
    } elseif ($current -cne $legacy) {
        throw 'The site web.config differs from both known launchers. Review and back it up before cutover.'
    }
}
if ($activateConfig -and (Test-Path -LiteralPath (Join-Path $destination 'wwwroot'))) {
    throw 'A first cutover requires an unused wwwroot path. Review existing site files before deploying.'
}

Write-Host "Deploying as $([Security.Principal.WindowsIdentity]::GetCurrent().Name)"
$marker = Join-Path $destination 'app_offline.htm'
# CreateNew refuses an operator's marker, a concurrent deploy, or an incomplete earlier copy.
try {
    $offline = [IO.File]::Open($marker, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
} catch {
    throw 'Could not acquire app_offline.htm. Check for existing maintenance, a failed deploy or missing site Modify access.'
}

$pendingConfig = $null
try {
    try {
        $message = [Text.Encoding]::UTF8.GetBytes('<!doctype html><title>Maintenance</title><p>Planner maintenance is in progress.</p>')
        $offline.Write($message, 0, $message.Length)
    } finally {
        $offline.Dispose()
    }

    # Bounded retries allow ANCM to release locks. During first cutover the static site retains
    # its existing files and launcher until the package copy has succeeded.
    & robocopy $source $destination /E /XJ /COPY:DAT /DCOPY:DA /IS /IT /R:15 /W:2 /XF web.config app_offline.htm 'appsettings*.json' /NJH /NJS /NFL /NDL
    if ($LASTEXITCODE -ge 4) { throw "IIS file copy failed or reported mismatches (robocopy exit code $LASTEXITCODE)." }

    if ($activateConfig) {
        $pendingConfig = Join-Path $destination ("web.config.deploy-" + [Guid]::NewGuid().ToString('N'))
        [IO.File]::Copy($packageConfig, $pendingConfig)
        if ($configExists) {
            [IO.File]::Replace($pendingConfig, $siteConfig, [NullString]::Value)
        } else {
            [IO.File]::Move($pendingConfig, $siteConfig)
        }
    }

    [IO.File]::Delete($marker)
    Write-Host 'IIS files installed and deployment marker removed.'
} catch {
    throw "Deployment failed. app_offline.htm is retained. Restore the previous release before clearing the marker. $($_.Exception.Message)"
} finally {
    if ($pendingConfig -and [IO.File]::Exists($pendingConfig)) { [IO.File]::Delete($pendingConfig) }
}
exit 0
