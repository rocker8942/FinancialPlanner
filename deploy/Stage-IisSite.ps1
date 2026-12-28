param(
    [Parameter(Mandatory = $true)][string]$FrontendDist,
    [Parameter(Mandatory = $true)][string]$PublishRoot
)

$ErrorActionPreference = 'Stop'
$hostConfig = Join-Path $PublishRoot 'web.config'
$originalHash = (Get-FileHash -LiteralPath $hostConfig).Hash
$config = [xml](Get-Content -LiteralPath $hostConfig -Raw)
$server = $config.configuration.location.'system.webServer'
$hostSettings = @($config.SelectNodes('//aspNetCore/environmentVariables/environmentVariable'))
if ($server.handlers.add.modules -ne 'AspNetCoreModuleV2' -or
    $server.handlers.add.path -ne '*' -or
    $server.aspNetCore.processPath -ne 'dotnet' -or
    $server.aspNetCore.arguments -ne '.\FinancialPlanner.Backend.dll' -or
    $server.aspNetCore.hostingModel -ne 'inprocess' -or
    $server.aspNetCore.stdoutLogEnabled -ne 'false' -or
    $hostSettings.Count -ne 1 -or
    $hostSettings[0].name -cne 'PlannerHosting__SingleSite' -or
    $hostSettings[0].value -cne 'true' -or
    $server.rewrite -or
    $server.httpErrors.existingResponse -ne 'PassThrough' -or
    $server.httpErrors.errorMode -ne 'Custom') {
    throw 'Publish did not generate the expected framework-dependent IIS launcher.'
}

$wwwroot = Join-Path $PublishRoot 'wwwroot'
if (Test-Path -LiteralPath $wwwroot) {
    throw 'Stage into a fresh publish with no existing webroot.'
}
& robocopy $FrontendDist $wwwroot /E /XJ /R:2 /W:1 /XF web.config _redirects .htaccess /NJH /NJS /NFL /NDL
if ($LASTEXITCODE -ge 8) { throw "Could not stage Vue files (robocopy exit code $LASTEXITCODE)." }

foreach ($file in @('FinancialPlanner.Backend.dll', 'FinancialPlanner.Backend.runtimeconfig.json',
        'wwwroot\index.html', 'wwwroot\404.html')) {
    if (-not (Test-Path -LiteralPath (Join-Path $PublishRoot $file) -PathType Leaf)) {
        throw "The IIS package is missing $file."
    }
}
if ((Get-FileHash -LiteralPath $hostConfig).Hash -ne $originalHash) {
    throw 'Vue staging changed the generated IIS launcher.'
}
$rootConfig = (Get-Item -LiteralPath $hostConfig).FullName
$forbidden = Get-ChildItem -LiteralPath $PublishRoot -File -Recurse -Force | Where-Object {
    $_.Name -like 'appsettings*.json' -or $_.Extension -eq '.map' -or
    $_.Name -like '.env*' -or $_.Name -in @('app_offline.htm', 'launchSettings.json') -or
    ($_.Name -eq 'web.config' -and $_.FullName -ne $rootConfig)
}
if ($forbidden) { throw 'The IIS package contains excluded configuration or debug files.' }
exit 0
