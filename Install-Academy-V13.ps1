$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Patch = Join-Path $PSScriptRoot "src"
$Targets = @("LearnAcademy.jsx", "LearnAcademyEnhancements.css")
$Backup = Join-Path $Root ("patch-backups\academy-v13-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
foreach ($Name in $Targets) {
    $Target = Join-Path $Root ("src\" + $Name)
    $Source = Join-Path $Patch $Name
    if (!(Test-Path $Source)) { throw "Patch source missing: $Source" }
    if (!(Test-Path $Target)) { throw "Active project file missing: $Target" }
}
New-Item -ItemType Directory -Path $Backup -Force | Out-Null
foreach ($Name in $Targets) {
    Copy-Item (Join-Path $Root ("src\" + $Name)) (Join-Path $Backup $Name) -Force
}
foreach ($Name in $Targets) {
    Copy-Item (Join-Path $Patch $Name) (Join-Path $Root ("src\" + $Name)) -Force
}
Write-Host "V13 applied to the two exact active source files." -ForegroundColor Green
Write-Host "Backup: $Backup"
