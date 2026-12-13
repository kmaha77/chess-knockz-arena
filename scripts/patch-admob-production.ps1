$ErrorActionPreference = 'Stop'

$root = (Get-Location).Path
$admobPath = Join-Path $root 'src\admob.js'
$stringsPath = Join-Path $root 'android\app\src\main\res\values\strings.xml'

if (-not (Test-Path $admobPath)) { throw "Missing file: $admobPath. Run this script from the project root." }
if (-not (Test-Path $stringsPath)) { throw "Missing Android AdMob strings file: $stringsPath" }

$strings = Get-Content -LiteralPath $stringsPath -Raw
$expectedAppId = 'ca-app-pub-2226086560846857~3569414494'
if (-not $strings.Contains($expectedAppId)) {
    throw "The Android AdMob App ID does not match the previously supplied production source value. No files were changed. Verify the App ID in your AdMob account first."
}

$original = Get-Content -LiteralPath $admobPath -Raw
$demoBanner = 'ca-app-pub-3940256099942544/6300978111'
$productionBanner = 'ca-app-pub-2226086560846857/7887933455'
$productionInterstitial = 'ca-app-pub-2226086560846857/4732634576'

if (-not $original.Contains($demoBanner) -and -not $original.Contains($productionBanner)) {
    throw "The expected demo or production banner unit was not found. No files were changed. Inspect src/admob.js manually before proceeding."
}

$updated = $original.Replace($demoBanner, $productionBanner)
$updated = [regex]::Replace($updated, '(?m)(\bIS_TESTING\s*=\s*)true\s*;', '${1}false;')
$updated = [regex]::Replace($updated, '(\bisTesting\s*:\s*)true\b', '${1}false')

if ($updated.Contains($demoBanner)) { throw 'A Google demo banner ID remains after patching. No file was written.' }
if (-not $updated.Contains($productionBanner)) { throw 'The production banner ID is not present after patching. No file was written.' }
if (-not $updated.Contains($productionInterstitial)) { throw 'The previously supplied production interstitial ID is missing; verify the file manually. No file was written.' }

$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$backupPath = "$admobPath.backup_$stamp"
Copy-Item -LiteralPath $admobPath -Destination $backupPath
Set-Content -LiteralPath $admobPath -Value $updated -Encoding utf8 -NoNewline

Write-Host 'AdMob code updated with the previously supplied production unit IDs.' -ForegroundColor Green
Write-Host "Backup: $backupPath"
Write-Host "Banner: $productionBanner"
Write-Host "Interstitial: $productionInterstitial"
Write-Host 'Reminder: AdMob Test apps/Test devices are configured in the AdMob account, not by this source patch. Do not click your own ads.' -ForegroundColor Yellow
