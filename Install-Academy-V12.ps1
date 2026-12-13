$ErrorActionPreference = "Stop"

$Root = (Get-Location).Path
if (!(Test-Path (Join-Path $Root "package.json"))) {
    throw "Run this installer from the Chess Knockz project root (the folder containing package.json)."
}

$Skip = '\\(node_modules|\.git|android\\app\\build|dist|\.v12-backup)\\'
function Find-OneSource([string]$Name) {
    $matches = @(Get-ChildItem -Path $Root -Recurse -File -Filter $Name -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -notmatch $Skip })
    if ($matches.Count -ne 1) {
        throw "Expected exactly one $Name under $Root, found $($matches.Count). No files were changed."
    }
    return $matches[0].FullName
}

$PatchRoot = $PSScriptRoot
$Targets = @(
    @{ Source = (Join-Path $PatchRoot "LearnAcademy.jsx"); Target = (Find-OneSource "LearnAcademy.jsx") },
    @{ Source = (Join-Path $PatchRoot "LearnAcademyEnhancements.css"); Target = (Find-OneSource "LearnAcademyEnhancements.css") }
)

foreach ($item in $Targets) {
    if (!(Test-Path $item.Source)) { throw "Patch file missing: $($item.Source)" }
}

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
foreach ($item in $Targets) {
    $backup = "$($item.Target).$stamp.v12-backup"
    Copy-Item -LiteralPath $item.Target -Destination $backup
    Copy-Item -LiteralPath $item.Source -Destination $item.Target -Force
    Write-Host "Updated: $($item.Target)" -ForegroundColor Green
    Write-Host "Backup:  $backup" -ForegroundColor DarkGray
}

Write-Host "`nV12 source patch applied. Build and test before installing to the phone." -ForegroundColor Cyan
