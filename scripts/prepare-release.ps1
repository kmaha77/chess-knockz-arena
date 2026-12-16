$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $ProjectRoot
try {
    if (-not (Test-Path 'package.json')) { throw 'Run this script from the extracted Chess Knockz project.' }

    Write-Host '== Installing Node dependencies ==' -ForegroundColor Cyan
    npm ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw "npm ci --no-audit --no-fund failed with exit code $LASTEXITCODE" }

    Write-Host '== Installing puzzle validation dependencies ==' -ForegroundColor Cyan
    python -m pip install -r scripts/puzzle-requirements.txt
    if ($LASTEXITCODE -ne 0) { throw "Python dependency installation failed with exit code $LASTEXITCODE" }

    $PuzzlePath = Join-Path $ProjectRoot 'public/puzzles/puzzle-bank.json'
    $BuildBank = $true
    if (Test-Path $PuzzlePath) {
        try {
            $Bank = Get-Content $PuzzlePath -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($Bank.puzzles.Count -eq 25000) {
                $BuildBank = $false
                Write-Host 'Found an existing 25,000-record puzzle bank; validating it.' -ForegroundColor Green
            } else {
                Write-Host "Existing puzzle bank has $($Bank.puzzles.Count) records; rebuilding exactly 25,000." -ForegroundColor Yellow
            }
        } catch {
            Write-Host 'Existing puzzle bank is unreadable; rebuilding it.' -ForegroundColor Yellow
        }
    }
    if ($BuildBank) {
        Write-Host '== Building exactly 25,000 official Lichess CC0 puzzles ==' -ForegroundColor Cyan
        python scripts/build-puzzle-bank.py --count 25000
        if ($LASTEXITCODE -ne 0) { throw "Puzzle generation failed with exit code $LASTEXITCODE" }
    }

    Write-Host '== Validating all puzzle records ==' -ForegroundColor Cyan
    python scripts/validate-puzzle-bank.py
    if ($LASTEXITCODE -ne 0) { throw "Puzzle validation failed with exit code $LASTEXITCODE" }

    Write-Host '== Checking backend JavaScript syntax ==' -ForegroundColor Cyan
    npm run check
    if ($LASTEXITCODE -ne 0) { throw "Source syntax check failed with exit code $LASTEXITCODE" }

    Write-Host '== Running automated unit/contract tests ==' -ForegroundColor Cyan
    npm test
    if ($LASTEXITCODE -ne 0) { throw "Automated tests failed with exit code $LASTEXITCODE" }

    Write-Host '== Building production frontend ==' -ForegroundColor Cyan
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Production build failed with exit code $LASTEXITCODE" }

    $DistPuzzlePath = Join-Path $ProjectRoot 'dist/puzzles/puzzle-bank.json'
    if (-not (Test-Path $DistPuzzlePath)) { throw 'The Vite build did not copy the offline puzzle bank into dist/puzzles.' }
    $DistBank = Get-Content $DistPuzzlePath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($DistBank.puzzles.Count -ne 25000) { throw "Production bundle contains $($DistBank.puzzles.Count) puzzles, not 25,000." }

    Write-Host ''
    Write-Host 'RELEASE PREPARATION PASSED' -ForegroundColor Green
    Write-Host '25,000 validated puzzles are included in the production bundle.' -ForegroundColor Green
    Write-Host 'Automated test suite and production Vite build passed.' -ForegroundColor Green
    Write-Host 'Run the live multiplayer test against the intended staging server with npm run test:multiplayer:live.' -ForegroundColor Yellow
} finally {
    Pop-Location
}
