$ErrorActionPreference = 'Stop'

$ProjectRoot = 'C:\Users\VenkatzK\Downloads\Chess_Knockz_Duel_Arena_0.6.0_REPAIRED_SOURCE_v2'
$AppId = 'com.chessknockz.duelarena'
$PreferredDevice = 'RZGL212K3TJ'

function Stop-WithMessage([string]$Message) {
    Write-Host "`nFAILED: $Message" -ForegroundColor Red
    exit 1
}

try {
    if (-not (Test-Path -LiteralPath $ProjectRoot -PathType Container)) {
        Stop-WithMessage "Project folder not found: $ProjectRoot"
    }
    Set-Location -LiteralPath $ProjectRoot

    Write-Host "`n=== CHESS KNOCKZ: BUILD, SYNC, INSTALL ===" -ForegroundColor Cyan
    Write-Host "Project: $ProjectRoot"

    foreach ($tool in @('node', 'npm', 'java')) {
        if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
            Stop-WithMessage "$tool is not available on PATH. Install/configure it, then rerun this script."
        }
    }

    if (-not (Test-Path '.\package.json')) { Stop-WithMessage 'package.json is missing.' }
    if (-not (Test-Path '.\capacitor.config.json')) { Stop-WithMessage 'capacitor.config.json is missing.' }
    if (-not (Test-Path '.\android\gradlew.bat')) { Stop-WithMessage 'Android Gradle wrapper is missing.' }

    $CapConfig = Get-Content '.\capacitor.config.json' -Raw | ConvertFrom-Json
    if ($CapConfig.appId -ne $AppId) {
        Stop-WithMessage "Unexpected application ID in Capacitor config: $($CapConfig.appId)"
    }

    Write-Host "`n[1/5] Building web application..." -ForegroundColor Yellow
    & npm run build
    if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'npm run build failed.' }
    if (-not (Test-Path '.\dist\index.html')) { Stop-WithMessage 'Web build did not produce dist/index.html.' }

    Write-Host "`n[2/5] Synchronizing Capacitor Android project..." -ForegroundColor Yellow
    & npx cap sync android
    if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Capacitor Android sync failed.' }

    Write-Host "`n[3/5] Building Android debug APK..." -ForegroundColor Yellow
    Push-Location '.\android'
    try {
        & .\gradlew.bat assembleDebug
        if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'Gradle assembleDebug failed.' }
    }
    finally {
        Pop-Location
    }

    $ApkPath = Join-Path $ProjectRoot 'android\app\build\outputs\apk\debug\app-debug.apk'
    if (-not (Test-Path -LiteralPath $ApkPath -PathType Leaf)) {
        Stop-WithMessage "Expected APK was not created: $ApkPath"
    }

    $Apk = Get-Item -LiteralPath $ApkPath
    $Hash = (Get-FileHash -LiteralPath $ApkPath -Algorithm SHA256).Hash
    Write-Host "APK: $($Apk.FullName)" -ForegroundColor Green
    Write-Host "Size: $([math]::Round($Apk.Length / 1MB, 2)) MB"
    Write-Host "SHA256: $Hash"

    Write-Host "`n[4/5] Locating Android Debug Bridge and connected device..." -ForegroundColor Yellow
    $AdbPath = $null
    $AdbCommand = Get-Command adb -ErrorAction SilentlyContinue
    if ($AdbCommand) { $AdbPath = $AdbCommand.Source }

    if (-not $AdbPath) {
        $AdbCandidates = @(
            (Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'),
            (Join-Path $env:USERPROFILE 'AppData\Local\Android\Sdk\platform-tools\adb.exe'),
            'C:\platform-tools\adb.exe',
            'C:\Android\platform-tools\adb.exe'
        )
        if ($env:ANDROID_HOME) { $AdbCandidates += (Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe') }
        if ($env:ANDROID_SDK_ROOT) { $AdbCandidates += (Join-Path $env:ANDROID_SDK_ROOT 'platform-tools\adb.exe') }
        $AdbPath = $AdbCandidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
    }

    if (-not $AdbPath) {
        Stop-WithMessage 'adb.exe was not found. Install Android SDK Platform-Tools or add its folder to PATH. The APK has been built and remains at the path shown above.'
    }

    & $AdbPath start-server | Out-Host
    $DeviceOutput = & $AdbPath devices
    $DeviceOutput | Out-Host
    $DeviceLines = @($DeviceOutput | Select-String '^([^\s]+)\s+(device|offline|unauthorized)$')
    $ReadySerials = @()
    foreach ($line in $DeviceLines) {
        if ($line.Matches[0].Groups[2].Value -eq 'device') {
            $ReadySerials += $line.Matches[0].Groups[1].Value
        }
    }

    if ($ReadySerials.Count -eq 0) {
        Stop-WithMessage 'No authorized Android device is connected. Check USB debugging, unlock the phone, accept the RSA prompt, and rerun this script. APK build succeeded; nothing was installed.'
    }

    if ($ReadySerials -contains $PreferredDevice) {
        $TargetSerial = $PreferredDevice
    } elseif ($ReadySerials.Count -eq 1) {
        $TargetSerial = $ReadySerials[0]
    } else {
        Stop-WithMessage "Multiple Android devices are connected ($($ReadySerials -join ', ')) and the preferred device $PreferredDevice is not connected. Disconnect others or update PreferredDevice in this script. APK build succeeded; nothing was installed."
    }

    Write-Host "Selected device: $TargetSerial" -ForegroundColor Green

    Write-Host "`n[5/5] Installing APK (replacing app while preserving app data)..." -ForegroundColor Yellow
    & $AdbPath -s $TargetSerial install -r $ApkPath
    if ($LASTEXITCODE -ne 0) {
        Stop-WithMessage 'ADB installation failed. The existing app was not automatically uninstalled, so its data is protected. Review the ADB error above.'
    }

    Write-Host "`nVerifying installed package..." -ForegroundColor Yellow
    $PackagePath = & $AdbPath -s $TargetSerial shell pm path $AppId
    if ($LASTEXITCODE -ne 0 -or -not ($PackagePath -match 'package:')) {
        Stop-WithMessage 'APK installation command returned success, but package verification failed.'
    }
    $PackagePath | Out-Host

    Write-Host "`nLaunching Chess Knockz..." -ForegroundColor Yellow
    & $AdbPath -s $TargetSerial shell monkey -p $AppId 1
    if ($LASTEXITCODE -ne 0) {
        Write-Warning 'Installed successfully, but automatic launch did not complete. Open Chess Knockz manually on the phone.'
    }

    Write-Host "`nSUCCESS: APK built, synchronized, installed, and package verified." -ForegroundColor Green
    Write-Host "Device: $TargetSerial"
    Write-Host "APK: $ApkPath"
    Write-Host "SHA256: $Hash"
}
catch {
    Write-Host "`nUNEXPECTED ERROR: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
