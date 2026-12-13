$ErrorActionPreference = 'Stop'

function Invoke-Step([string]$Command, [string[]]$Arguments) {
  Write-Host "`n> $Command $($Arguments -join ' ')" -ForegroundColor Cyan
  & $Command @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "Command failed with exit code ${LASTEXITCODE}: $Command $($Arguments -join ' ')"
  }
}

$ProjectRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
Push-Location $ProjectRoot
try {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js is not installed or is not on PATH.' }
  if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { throw 'npm is not installed or is not on PATH.' }
  if (-not (Get-Command java -ErrorAction SilentlyContinue)) { throw 'Java is not installed or is not on PATH. Install Android Studio and its bundled JDK.' }

  $NodeVersion = (node --version).Trim().TrimStart('v')
  $Major = [int]($NodeVersion.Split('.')[0])
  $Minor = [int]($NodeVersion.Split('.')[1])
  if ($Major -lt 20 -or ($Major -eq 20 -and $Minor -lt 6)) { throw "Node.js 20.6+ is required; found $NodeVersion." }

  if (-not $env:VITE_MULTIPLAYER_URL) {
    $ConfiguredUrl = Read-Host 'Enter the deployed multiplayer server HTTPS URL (example: https://api.yourdomain.com). Leave blank for an offline-only APK'
    if ($ConfiguredUrl) { $env:VITE_MULTIPLAYER_URL = $ConfiguredUrl.Trim().TrimEnd('/') }
  }
  if ($env:VITE_MULTIPLAYER_URL) {
    $ParsedUrl = $null
    if (-not [Uri]::TryCreate($env:VITE_MULTIPLAYER_URL, [UriKind]::Absolute, [ref]$ParsedUrl)) { throw 'VITE_MULTIPLAYER_URL must be a valid absolute URL.' }
    if ($ParsedUrl.Scheme -ne 'https' -or $ParsedUrl.Host -in @('localhost','127.0.0.1')) { throw 'For Android multiplayer, VITE_MULTIPLAYER_URL must be a public HTTPS URL. localhost points to the phone, not your PC.' }
    Write-Host "Building with multiplayer endpoint: $env:VITE_MULTIPLAYER_URL" -ForegroundColor Green
  } else {
    Write-Warning 'Building offline-only: online matchmaking and friend rooms remain disabled until a public HTTPS multiplayer URL is configured and the APK is rebuilt.'
  }

  $RequiredPackages = @('node_modules\react', 'node_modules\react-dom', 'node_modules\vite', 'node_modules\chess.js', 'node_modules\@capacitor\android')
  $MissingPackages = @($RequiredPackages | Where-Object { -not (Test-Path (Join-Path $ProjectRoot $_)) })
  $RequiredEngineFiles = @('public\engine\stockfish-19-lite-single.js', 'public\engine\stockfish-19-lite-single.wasm')
  $MissingEngineFiles = @($RequiredEngineFiles | Where-Object { -not (Test-Path (Join-Path $ProjectRoot $_)) })
  if ($MissingPackages.Count -gt 0) {
    Write-Host 'Installing missing dependencies (preferring the local npm cache)...' -ForegroundColor Yellow
    Invoke-Step 'npm' @('install', '--prefer-offline', '--no-audit', '--no-fund', '--maxsockets=1', '--fetch-retries=4', '--fetch-timeout=300000')
  } else {
    Write-Host 'Required app dependencies are already present; skipping redundant npm install.' -ForegroundColor Green
  }
  if ($MissingEngineFiles.Count -gt 0) { throw "Stockfish engine files missing: $($MissingEngineFiles -join ', ')" }
  Invoke-Step 'node' @('--test', 'tests/source-contract.test.js')
  Invoke-Step 'npm' @('test')
  Invoke-Step 'npm' @('run', 'build')

  if (-not (Test-Path (Join-Path $ProjectRoot 'android'))) {
    Invoke-Step 'npm' @('run', 'android:add')
  }
  Invoke-Step 'npm' @('run', 'android:sync')
  Invoke-Step 'node' @('scripts/apply-android-icon.mjs')

  $GradleWrapper = Join-Path $ProjectRoot 'android\gradlew.bat'
  if (-not (Test-Path $GradleWrapper)) { throw 'Capacitor did not generate android\gradlew.bat. Open Android Studio and inspect the generated project.' }
  Push-Location (Join-Path $ProjectRoot 'android')
  try {
    Invoke-Step '.\gradlew.bat' @('assembleDebug')
  } finally {
    Pop-Location
  }

  $Apk = Join-Path $ProjectRoot 'android\app\build\outputs\apk\debug\app-debug.apk'
  if (-not (Test-Path $Apk)) { throw 'Gradle completed but the expected debug APK was not found.' }
  Write-Host "`nDebug APK created: $Apk" -ForegroundColor Green
} finally {
  Pop-Location
}
