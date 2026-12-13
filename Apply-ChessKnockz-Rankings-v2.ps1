$ErrorActionPreference = 'Stop'

Write-Host "Chess Knockz - Rankings fixed-window patch v2" -ForegroundColor Cyan
$root = (Get-Location).Path
$indexPath = Join-Path $root 'index.js'
$appPath = Join-Path $root 'src\App.jsx'
$cssPath = Join-Path $root 'src\style.css'
$packagePath = Join-Path $root 'package.json'

foreach ($path in @($indexPath, $appPath, $cssPath, $packagePath)) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "Required project file not found: $path. Run this script from the project root."
    }
}

$indexText = [System.IO.File]::ReadAllText($indexPath)
$appText = [System.IO.File]::ReadAllText($appPath)
$cssText = [System.IO.File]::ReadAllText($cssPath)

# Strict anchors: abort before writing anything if this is not the expected source version.
$routeStart = $indexText.IndexOf("app.get('/api/leaderboard'")
$routeEnd = if ($routeStart -ge 0) { $indexText.IndexOf("app.get('/api/matches'", $routeStart) } else { -1 }
$componentStart = $appText.IndexOf('function RankingsPage(')
$componentEnd = if ($componentStart -ge 0) { $appText.IndexOf('function AiSetupPage(', $componentStart) } else { -1 }
$cssMarker = '/* CHESS KNOCKZ RANKINGS FIXED-WINDOW V2 */'

if ($routeStart -lt 0 -or $routeEnd -lt 0 -or $routeEnd -le $routeStart) {
    throw 'Could not safely locate the leaderboard route and the following matches route. No files were changed.'
}
if ($componentStart -lt 0 -or $componentEnd -lt 0 -or $componentEnd -le $componentStart) {
    throw 'Could not safely locate the RankingsPage and AiSetupPage component boundaries. No files were changed.'
}
if ($cssText.Contains($cssMarker)) {
    throw 'Rankings v2 CSS marker already exists. Refusing to apply the patch twice.'
}
if (-not $appText.Contains('sanitizeLeaderboard(') -or -not $appText.Contains('isNonGuestPlayer(')) {
    throw 'Expected leaderboard sanitising helpers were not found. No files were changed.'
}
$publicPlayerAnchor = "id: player.id, name: player.name, country: player.country || '', rating: player.rating,"
if (-not $indexText.Contains($publicPlayerAnchor) -or $indexText.IndexOf($publicPlayerAnchor) -ne $indexText.LastIndexOf($publicPlayerAnchor)) {
    throw 'Could not uniquely locate the expected publicPlayer fields. No files were changed.'
}

$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupDir = Join-Path $root "backups\rankings-fixed-window-v2-$timestamp"
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
Copy-Item -LiteralPath $indexPath -Destination (Join-Path $backupDir 'index.js')
Copy-Item -LiteralPath $appPath -Destination (Join-Path $backupDir 'App.jsx')
Copy-Item -LiteralPath $cssPath -Destination (Join-Path $backupDir 'style.css')
Write-Host "Backup created: $backupDir" -ForegroundColor Green

$newLeaderboardRoute = @'
app.get('/api/leaderboard', (request, response) => {
  const allPlayers = Object.values(store.players);
  // Guest sessions can play, but only registered accounts belong on public rankings.
  const eligiblePlayers = allPlayers.filter(player =>
    String(player.accountType || (player.passwordHash ? 'email' : 'guest')).toLowerCase() !== 'guest'
  );
  const countryMap = new Map();
  for (const player of eligiblePlayers) {
    const country = String(player.country || '').trim();
    if (!country) continue;
    const key = country.toLocaleLowerCase();
    if (!countryMap.has(key)) countryMap.set(key, country);
  }

  const countryQuery = String(request.query.country || '').trim().toLocaleLowerCase();
  const scopedPlayers = countryQuery
    ? eligiblePlayers.filter(player => String(player.country || '').trim().toLocaleLowerCase() === countryQuery)
    : eligiblePlayers.slice();
  const players = scopedPlayers
    .sort((a, b) => b.rating - a.rating || b.wins - a.wins)
    .slice(0, 50)
    .map((player, index) => ({ rank: index + 1, ...publicPlayer(player) }));

  response.json({
    players,
    countries: Array.from(countryMap.values()).sort((a, b) => a.localeCompare(b))
  });
});

'@

$newRankingsPage = @'
function RankingsPage({ serverLeaderboard, serverPlayer, arenaStats, onBack, onPlayOnline }) {
  const [scope, setScope] = useState('worldwide');
  const [selectedCountry, setSelectedCountry] = useState(() => serverPlayer?.country || 'India');
  const [countryOptions, setCountryOptions] = useState([]);
  const [countryRows, setCountryRows] = useState([]);
  const [countryLoading, setCountryLoading] = useState(false);
  const [countryError, setCountryError] = useState('');
  const [page, setPage] = useState(0);

  const worldwideRows = useMemo(
    () => sanitizeLeaderboard(serverLeaderboard),
    [serverLeaderboard]
  );

  useEffect(() => {
    let active = true;
    async function loadCountryOptions() {
      try {
        const response = await fetch(`${API}/api/leaderboard`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to load country list.');
        if (active) setCountryOptions(Array.isArray(data.countries) ? data.countries : []);
      } catch (_) {
        // The selector can still use countries present in the current top 50.
      }
    }
    loadCountryOptions();
    return () => { active = false; };
  }, []);

  const availableCountries = useMemo(() => {
    const byKey = new Map();
    const addCountry = value => {
      const raw = String(value || '').trim();
      if (!raw) return;
      const key = raw.toLocaleLowerCase();
      if (!byKey.has(key)) byKey.set(key, raw);
    };
    countryOptions.forEach(addCountry);
    worldwideRows.forEach(player => addCountry(player.country));
    addCountry(serverPlayer?.country);
    return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
  }, [countryOptions, worldwideRows, serverPlayer]);

  useEffect(() => {
    if (!availableCountries.length) return;
    const selectedExists = availableCountries.some(
      country => country.toLocaleLowerCase() === String(selectedCountry).toLocaleLowerCase()
    );
    if (!selectedExists) setSelectedCountry(availableCountries[0]);
  }, [availableCountries, selectedCountry]);

  useEffect(() => {
    if (scope !== 'country' || !selectedCountry) return undefined;
    let active = true;
    setCountryRows([]);

    async function loadCountryLeaderboard() {
      setCountryLoading(true);
      setCountryError('');
      try {
        const response = await fetch(`${API}/api/leaderboard?country=${encodeURIComponent(selectedCountry)}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Unable to load country rankings.');
        if (active) setCountryRows(sanitizeLeaderboard(data.players));
      } catch (error) {
        if (active) {
          setCountryRows([]);
          setCountryError(error?.message || 'Country rankings are temporarily unavailable.');
        }
      } finally {
        if (active) setCountryLoading(false);
      }
    }

    loadCountryLeaderboard();
    const refreshId = setInterval(loadCountryLeaderboard, 20000);
    return () => {
      active = false;
      clearInterval(refreshId);
    };
  }, [scope, selectedCountry]);

  useEffect(() => { setPage(0); }, [scope, selectedCountry]);

  const rankedList = scope === 'country' ? countryRows : worldwideRows;
  const myEntry = serverPlayer && isNonGuestPlayer(serverPlayer)
    ? rankedList.find(player => player.id === serverPlayer.id)
    : null;
  const pageSize = 5;
  const pageCount = Math.max(1, Math.ceil(rankedList.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const visiblePlayers = rankedList.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const firstVisibleRank = rankedList.length ? currentPage * pageSize + 1 : 0;
  const lastVisibleRank = Math.min((currentPage + 1) * pageSize, rankedList.length);
  const isCountryView = scope === 'country';
  const isCountryLoading = isCountryView && countryLoading;

  return (
    <div className="page-content bento-page ranking-page">
      <div className="ranking-topbar">
        <button className="back-button" onClick={onBack}><ArrowLeft size={15} /> Back</button>
        <div className="ranking-title-block">
          <span className="eyebrow">ARENA LADDER</span>
          <h1>Arena Rankings</h1>
        </div>
        <button className="primary-button ranking-play-button" onClick={onPlayOnline}>
          <Swords size={15} /> Play ranked
        </button>
      </div>

      <div className="ranking-filterbar">
        <div className="choice-pair ranking-scope">
          <button type="button" className={scope === 'worldwide' ? 'selected' : ''} onClick={() => { setScope('worldwide'); setPage(0); }}>Worldwide</button>
          <button type="button" className={scope === 'country' ? 'selected' : ''} onClick={() => { setScope('country'); setPage(0); }}>Country</button>
        </div>
        {isCountryView && (
          <label className="ranking-country-select">
            <CountryFlag country={selectedCountry} size={16} />
            <select value={selectedCountry} onChange={event => { setSelectedCountry(event.target.value); setPage(0); }}>
              {(availableCountries.length ? availableCountries : ['India']).map(country => (
                <option key={country} value={country}>{normalizeCountryLabel(country)}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      <section className="bento-card ranking-board">
        <div className="ranking-board-header">
          <div>
            <span className="eyebrow">{isCountryView ? 'COUNTRY STANDINGS' : 'GLOBAL STANDINGS'}</span>
            <h2>{isCountryView ? normalizeCountryLabel(selectedCountry) : 'Top players worldwide'}</h2>
          </div>
          <span className="ranking-count">TOP 50</span>
        </div>

        {serverPlayer && isNonGuestPlayer(serverPlayer) && (
          <div className="ranking-self-strip">
            <div className="ranking-self-rating">
              <small>YOUR ARENA RATING</small>
              <strong>{Number(serverPlayer.rating || 0).toLocaleString()} <em>ELO</em></strong>
            </div>
            <div className="ranking-self-position">
              <strong>{myEntry ? `#${myEntry.rank}` : '—'}</strong>
              <small>{myEntry ? 'Your current standing' : 'Not in this displayed Top 50'}</small>
            </div>
          </div>
        )}

        {isCountryLoading ? (
          <div className="ranking-state">Loading {normalizeCountryLabel(selectedCountry)} rankings…</div>
        ) : countryError && isCountryView ? (
          <div className="ranking-state ranking-error">{countryError}</div>
        ) : visiblePlayers.length ? (
          <div className="ranking-list">
            {visiblePlayers.map((player, index) => {
              const displayRank = Number(player.rank) || currentPage * pageSize + index + 1;
              const isMe = serverPlayer?.id === player.id && isNonGuestPlayer(serverPlayer);
              const rankTier = displayRank <= 3 ? `rank-tier-${displayRank}` : '';
              const record = `${Number(player.wins) || 0}W · ${Number(player.draws) || 0}D · ${Number(player.losses) || 0}L`;
              return (
                <div className={`ranking-row ${rankTier} ${isMe ? 'is-self' : ''}`} key={player.id}>
                  <span className="ranking-position">#{displayRank}</span>
                  <div className="ranking-player-copy">
                    <strong>
                      <CountryFlag country={player.country} size={15} />
                      <span>{player.name}</span>
                      {isMe && <em className="you-chip">YOU</em>}
                    </strong>
                    <small>{player.country ? `${normalizeCountryLabel(player.country)} · ` : ''}{record}</small>
                  </div>
                  <div className="ranking-rating">
                    <strong>{Number(player.rating || 0).toLocaleString()}</strong>
                    <small>ARENA</small>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="ranking-state">
            {isCountryView ? `No ranked players are listed for ${normalizeCountryLabel(selectedCountry)} yet.` : 'No ranked players are available yet. Complete a public online match to enter the Arena ladder.'}
          </div>
        )}

        <div className="ranking-pagination">
          <span>{rankedList.length ? `Showing ${firstVisibleRank}–${lastVisibleRank} of ${rankedList.length}` : 'No entries'}</span>
          <div>
            <button type="button" disabled={currentPage <= 0 || isCountryLoading} onClick={() => setPage(value => Math.max(0, value - 1))}>Previous</button>
            <small>Page {currentPage + 1} / {pageCount}</small>
            <button type="button" disabled={currentPage >= pageCount - 1 || isCountryLoading} onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))}>Next</button>
          </div>
        </div>
      </section>
    </div>
  );
}

'@

$rankingCss = @'

/* CHESS KNOCKZ RANKINGS FIXED-WINDOW V2 */
.ranking-page {
  height: clamp(420px, calc(100dvh - 170px), 700px);
  min-height: 420px;
  max-height: 700px;
  box-sizing: border-box;
  overflow: hidden;
  gap: 10px;
}
.ranking-topbar { display:flex; align-items:center; gap:12px; flex:0 0 auto; min-height:40px; }
.ranking-topbar .back-button { flex:0 0 auto; margin:0; }
.ranking-title-block { min-width:0; flex:1; display:flex; flex-direction:column; gap:2px; }
.ranking-title-block .eyebrow { font-size:9px; letter-spacing:.14em; }
.ranking-title-block h1 { margin:0; font:700 clamp(18px,2vw,23px) 'Space Grotesk',sans-serif; line-height:1.1; }
.ranking-play-button { flex:0 0 auto; padding:9px 13px; font-size:12px; white-space:nowrap; }
.ranking-filterbar { flex:0 0 auto; display:flex; align-items:center; justify-content:space-between; gap:10px; min-height:40px; }
.ranking-scope { margin:0; flex:0 0 auto; }
.ranking-scope button { min-height:34px; padding:7px 14px; font-size:12px; }
.ranking-country-select { display:flex; align-items:center; gap:8px; min-width:0; max-width:55%; padding:5px 10px; border:1px solid var(--line); border-radius:10px; background:var(--panel); font-size:12px; }
.ranking-country-select select { min-width:0; max-width:100%; border:0; outline:0; color:inherit; background:transparent; font:600 12px Inter,sans-serif; }
.ranking-country-select option { color:#0f172a; }
.ranking-board { flex:1 1 auto; min-height:0; display:flex; flex-direction:column; overflow:hidden; padding:13px 16px 11px; }
.ranking-board-header { display:flex; align-items:center; justify-content:space-between; gap:12px; flex:0 0 auto; margin-bottom:8px; }
.ranking-board-header .eyebrow { font-size:8px; }
.ranking-board-header h2 { margin:3px 0 0; font:700 17px 'Space Grotesk',sans-serif; line-height:1.1; }
.ranking-count { flex:0 0 auto; padding:5px 9px; border:1px solid rgba(212,175,55,.32); border-radius:999px; color:var(--gold2); font-size:9px; font-weight:800; letter-spacing:.08em; }
.ranking-self-strip { flex:0 0 auto; display:flex; align-items:center; justify-content:space-between; gap:12px; padding:7px 11px; margin-bottom:7px; border:1px solid rgba(212,175,55,.28); border-radius:11px; background:rgba(212,175,55,.07); }
.ranking-self-rating,.ranking-self-position { display:flex; flex-direction:column; gap:2px; min-width:0; }
.ranking-self-rating small,.ranking-self-position small { font-size:8px; color:var(--muted); letter-spacing:.08em; }
.ranking-self-rating strong { color:var(--gold2); font-size:16px; font-variant-numeric:tabular-nums; }
.ranking-self-rating em { font-size:8px; font-style:normal; }
.ranking-self-position { text-align:right; }
.ranking-self-position strong { font-size:13px; }
.ranking-list { display:flex; flex:1 1 auto; flex-direction:column; gap:6px; min-height:0; overflow:hidden; }
.ranking-row { display:grid; grid-template-columns:42px minmax(0,1fr) 72px; align-items:center; gap:10px; flex:1 1 0; min-height:43px; max-height:60px; padding:6px 11px; border:1px solid var(--line); border-radius:11px; background:var(--panel2); }
.ranking-row.is-self { border-color:var(--gold); background:rgba(212,175,55,.10); }
.ranking-row.rank-tier-1 { border-color:rgba(245,180,0,.55); background:linear-gradient(100deg,rgba(245,180,0,.13),var(--panel2) 50%); }
.ranking-row.rank-tier-2 { border-color:rgba(148,163,184,.4); }
.ranking-row.rank-tier-3 { border-color:rgba(180,120,70,.42); }
.ranking-position { color:var(--gold2); font:800 14px 'Space Grotesk',sans-serif; font-variant-numeric:tabular-nums; }
.ranking-row.rank-tier-2 .ranking-position { color:#aebdce; }
.ranking-row.rank-tier-3 .ranking-position { color:#cd9366; }
.ranking-player-copy { display:flex; flex-direction:column; min-width:0; gap:3px; }
.ranking-player-copy strong { display:flex; align-items:center; gap:7px; min-width:0; font-size:12px; }
.ranking-player-copy strong>span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.ranking-player-copy small { overflow:hidden; color:var(--muted); font-size:9px; text-overflow:ellipsis; white-space:nowrap; }
.ranking-rating { display:flex; flex-direction:column; align-items:flex-end; gap:2px; }
.ranking-rating strong { color:var(--gold2); font-size:15px; font-variant-numeric:tabular-nums; }
.ranking-rating small { color:var(--muted2); font-size:7px; font-weight:800; letter-spacing:.12em; }
.ranking-state { flex:1 1 auto; min-height:0; display:flex; align-items:center; justify-content:center; padding:12px; color:var(--muted); text-align:center; font-size:12px; }
.ranking-error { color:#fca5a5; }
.ranking-pagination { flex:0 0 auto; display:flex; align-items:center; justify-content:space-between; gap:8px; padding-top:8px; margin-top:7px; border-top:1px solid var(--line); }
.ranking-pagination>span { color:var(--muted); font-size:9px; }
.ranking-pagination>div { display:flex; align-items:center; gap:9px; }
.ranking-pagination button { min-height:28px; padding:5px 9px; border:1px solid var(--line); border-radius:8px; background:var(--panel2); color:inherit; font:600 10px Inter,sans-serif; }
.ranking-pagination button:disabled { opacity:.38; cursor:not-allowed; }
.ranking-pagination small { color:var(--muted); font-size:9px; white-space:nowrap; }
.app-shell.light .ranking-self-strip { background:rgba(212,175,55,.08); }
.app-shell.light .ranking-row { background:#f7f9fc; }
.app-shell.light .ranking-row.rank-tier-1 { background:linear-gradient(100deg,rgba(245,180,0,.13),#fff 65%); }
.app-shell.light .ranking-pagination button { background:#f7f9fc; }
@media (max-width:680px) {
  .ranking-page { height:clamp(410px,calc(100dvh - 175px),680px); min-height:410px; gap:8px; }
  .ranking-topbar { gap:8px; min-height:36px; }
  .ranking-topbar .back-button { padding:7px 8px; font-size:11px; }
  .ranking-title-block h1 { font-size:18px; }
  .ranking-play-button { padding:8px 9px; font-size:10px; }
  .ranking-filterbar { min-height:36px; gap:7px; }
  .ranking-scope button { min-height:32px; padding:6px 11px; font-size:11px; }
  .ranking-country-select { max-width:58%; padding:5px 7px; }
  .ranking-country-select select { font-size:11px; }
  .ranking-board { padding:10px 10px 9px; }
  .ranking-board-header h2 { font-size:15px; }
  .ranking-self-strip { padding:6px 9px; margin-bottom:6px; }
  .ranking-row { grid-template-columns:34px minmax(0,1fr) 64px; gap:7px; min-height:42px; padding:5px 8px; }
  .ranking-position { font-size:12px; }
  .ranking-player-copy strong { font-size:11px; gap:5px; }
  .ranking-player-copy small { font-size:8px; }
  .ranking-rating strong { font-size:13px; }
  .ranking-pagination { padding-top:7px; margin-top:6px; }
  .ranking-pagination>div { gap:6px; }
  .ranking-pagination button { min-height:27px; padding:5px 7px; font-size:9px; }
}
@media (max-height:700px) {
  .ranking-page { height:clamp(400px,calc(100dvh - 150px),620px); min-height:400px; }
  .ranking-board { padding-top:9px; padding-bottom:8px; }
  .ranking-board-header { margin-bottom:5px; }
  .ranking-self-strip { padding-top:5px; padding-bottom:5px; margin-bottom:5px; }
  .ranking-row { min-height:39px; }
  .ranking-pagination { padding-top:5px; margin-top:5px; }
}
'@

try {
    # Replace route using the next route as a hard boundary; no regex or brace matching.
    $newIndex = $indexText.Substring(0, $routeStart) + $newLeaderboardRoute + $indexText.Substring($routeEnd)

    # Replace exactly the RankingsPage component, bounded by the next component declaration.
    $newApp = $appText.Substring(0, $componentStart) + $newRankingsPage + $appText.Substring($componentEnd)

    $newCss = $cssText.TrimEnd() + "`r`n`r`n" + $cssMarker + $rankingCss.Substring($rankingCss.IndexOf(".ranking-page")) + "`r`n"

    $utf8NoBom = New-Object System.Text.UTF8Encoding -ArgumentList $false
    $newIndex = $newIndex.Replace($publicPlayerAnchor, "id: player.id, name: player.name, accountType: player.accountType || (player.passwordHash ? 'email' : 'guest'),`r`n    country: player.country || '', rating: player.rating,")

    [System.IO.File]::WriteAllText($indexPath, $newIndex, $utf8NoBom)
    [System.IO.File]::WriteAllText($appPath, $newApp, $utf8NoBom)
    [System.IO.File]::WriteAllText($cssPath, $newCss, $utf8NoBom)

    Write-Host "Checking backend JavaScript syntax..." -ForegroundColor Cyan
    & node --check $indexPath
    if ($LASTEXITCODE -ne 0) { throw 'Backend JavaScript syntax check failed.' }

    $package = Get-Content -LiteralPath $packagePath -Raw | ConvertFrom-Json
    if ($package.scripts -and $package.scripts.build) {
        Write-Host "Running application build..." -ForegroundColor Cyan
        & npm run build
        if ($LASTEXITCODE -ne 0) { throw 'Application build failed.' }
    } else {
        Write-Warning 'No build script was defined in package.json; skipped the frontend build.'
    }

    Write-Host "`nPATCH APPLIED AND VERIFIED." -ForegroundColor Green
    Write-Host "Backup: $backupDir" -ForegroundColor Green
    Write-Host "Changed: index.js, src\App.jsx, src\style.css" -ForegroundColor Green
    Write-Host "Registered accounts only; country rankings query the full country pool; worldwide rankings remain capped at the server's Top 50." -ForegroundColor Green
} catch {
    Write-Host "`nPatch verification failed. Restoring original source files..." -ForegroundColor Red
    Copy-Item -LiteralPath (Join-Path $backupDir 'index.js') -Destination $indexPath -Force
    Copy-Item -LiteralPath (Join-Path $backupDir 'App.jsx') -Destination $appPath -Force
    Copy-Item -LiteralPath (Join-Path $backupDir 'style.css') -Destination $cssPath -Force
    Write-Host "Original files restored. Backup retained: $backupDir" -ForegroundColor Yellow
    throw
}
