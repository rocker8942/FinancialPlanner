param(
    [Parameter(Mandatory = $true)][string]$PublishRoot,
    [Parameter(Mandatory = $true)][string]$TestRoot
)

$ErrorActionPreference = 'Stop'
if (Test-Path -LiteralPath $TestRoot) { throw 'Use a new disposable test directory.' }

$site = Join-Path $TestRoot 'site'
$state = Join-Path $TestRoot 'state'
$first = Join-Path $TestRoot 'first'
$second = Join-Path $TestRoot 'second'
New-Item -ItemType Directory -Path $site, $state, $first, $second | Out-Null
Copy-Item -Path (Join-Path $PublishRoot '*') -Destination $first -Recurse
Copy-Item -Path (Join-Path $PublishRoot '*') -Destination $second -Recurse

$legacy = Join-Path $PSScriptRoot '../Frontend/public/web.config'
$installer = Join-Path $PSScriptRoot 'Install-IisSite.ps1'
$arguments = @{ SiteRoot = $site; StateRoot = $state; LegacyWebConfig = $legacy }
$launcher = Join-Path $site 'web.config'
$marker = Join-Path $site 'app_offline.htm'
$manifest = Join-Path $state 'active.json'
Copy-Item -LiteralPath $legacy -Destination $launcher
Set-Content -LiteralPath (Join-Path $site 'index.html') -Value 'legacy Vue'
Set-Content -LiteralPath (Join-Path $site 'appsettings.Production.json') -Value '{}'
Set-Content -LiteralPath (Join-Path $first 'wwwroot/old-release.txt') -Value 'retired content'
$settingsHash = (Get-FileHash -LiteralPath (Join-Path $site 'appsettings.Production.json')).Hash

function Assert-Hash($target, $expected) {
    if ((Get-FileHash -LiteralPath $target).Hash -ne (Get-FileHash -LiteralPath $expected).Hash) {
        throw "File differs at $target."
    }
}
function Expect-InstallFailure($artifact, $message) {
    try { & $installer -PublishRoot $artifact @arguments }
    catch {
        if ($_.Exception.Message -like "*$message*") { return }
        throw
    }
    throw 'Expected the installer to fail.'
}

Set-Content -LiteralPath $marker -Value 'operator maintenance'
Expect-InstallFailure $first 'already has an app_offline.htm'
if ((Get-Content -LiteralPath $marker) -ne 'operator maintenance') { throw 'Operator marker was changed.' }
Move-Item -LiteralPath $marker -Destination (Join-Path $TestRoot 'operator-marker.htm')
Expect-InstallFailure $state 'must be separate directories'
Assert-Hash $launcher $legacy

& $installer -PublishRoot $first @arguments
Assert-Hash $launcher (Join-Path $first 'web.config')
Assert-Hash (Join-Path $site 'wwwroot/index.html') (Join-Path $first 'wwwroot/index.html')
if ((Get-Content -LiteralPath (Join-Path $site 'index.html')) -ne 'legacy Vue') { throw 'Legacy file changed.' }
if (Test-Path -LiteralPath $marker) { throw 'First install left its marker.' }

Add-Content -LiteralPath (Join-Path $second 'web.config') -Value '<!-- next generated launcher -->'
& $installer -PublishRoot $second @arguments
Assert-Hash $launcher (Join-Path $second 'web.config')
if (Test-Path -LiteralPath (Join-Path $site 'wwwroot/old-release.txt')) { throw 'Retired path is still served.' }
$retired = @(Get-ChildItem -LiteralPath $state -File -Recurse -Filter 'old-release.txt' |
    Where-Object FullName -Like '*\retired\*')
if ($retired.Count -ne 1) { throw 'Expected one parked stale file.' }
Assert-Hash $retired[0].FullName (Join-Path $first 'wwwroot/old-release.txt')
if ($settingsHash -ne (Get-FileHash -LiteralPath (Join-Path $site 'appsettings.Production.json')).Hash) {
    throw 'Server settings changed.'
}
if (Test-Path -LiteralPath $marker) { throw 'Repeat install left its marker.' }

$manifestHash = (Get-FileHash -LiteralPath $manifest).Hash
Set-Content -LiteralPath (Join-Path $site 'wwwroot/operator-owned.txt') -Value 'keep'
Set-Content -LiteralPath (Join-Path $second 'wwwroot/operator-owned.txt') -Value 'collision'
Expect-InstallFailure $second 'collides with an unmanaged path'
if ((Get-Content -LiteralPath (Join-Path $site 'wwwroot/operator-owned.txt')) -ne 'keep') {
    throw 'Unmanaged file changed.'
}
Move-Item -LiteralPath (Join-Path $second 'wwwroot/operator-owned.txt') -Destination $TestRoot
Add-Content -LiteralPath $launcher -Value '<!-- unexpected server edit -->'
Expect-InstallFailure $second 'Deployed file drift'
if ((Test-Path -LiteralPath $marker) -or (Get-FileHash -LiteralPath $manifest).Hash -ne $manifestHash) {
    throw 'Failed preflight changed deployment state.'
}

Write-Host 'First and repeat install, stale file relocation, preservation and failure checks passed.'
