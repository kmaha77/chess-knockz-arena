[CmdletBinding()]
param(
    [string]$ProjectRoot = (Get-Location).Path
)

$ErrorActionPreference = 'Stop'

function Write-Info([string]$Message) { Write-Host $Message -ForegroundColor Cyan }
function Write-Ok([string]$Message) { Write-Host $Message -ForegroundColor Green }
function Write-Warn([string]$Message) { Write-Host $Message -ForegroundColor Yellow }

function Read-Utf8File([string]$Path) {
    return [System.IO.File]::ReadAllText($Path)
}

function Write-Utf8File([string]$Path, [string]$Content) {
    $encoding = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $Content, $encoding)
}

function Count-RegexMatches([string]$Content, [string]$Pattern) {
    return [regex]::Matches($Content, $Pattern).Count
}

function Replace-RegexOnce([string]$Content, [string]$Pattern, [string]$Replacement, [string]$Description) {
    $count = Count-RegexMatches $Content $Pattern
    if ($count -ne 1) {
        throw "Expected exactly one match for '$Description', found $count. No source files have been changed."
    }
    return [regex]::Replace($Content, $Pattern, [System.Text.RegularExpressions.MatchEvaluator]{ param($match) $Replacement })
}

$ProjectRoot = [System.IO.Path]::GetFullPath($ProjectRoot)
$indexPath = Join-Path $ProjectRoot 'index.js'
$appPath = Join-Path $ProjectRoot 'src\App.jsx'
$cssPath = Join-Path $ProjectRoot 'src\style.css'

Write-Info "Chess Knockz Rankings patch"
Write-Info "Project: $ProjectRoot"

foreach ($file in @($indexPath, $appPath, $cssPath)) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) {
        throw "Required file not found: $file. Open PowerShell in the Chess Knockz project root and run this script again."
    }
}

$indexText = Read-Utf8File $indexPath
$appText = Read-Utf8File $appPath
$cssText = Read-Utf8File $cssPath

if ($indexText.Contains('CK-RANKINGS-REDESIGN-V1') -or $appText.Contains('CK-RANKINGS-REDESIGN-V1') -or $cssText.Contains('CK-RANKINGS-REDESIGN-V1')) {
    throw 'The Rankings redesign marker already exists. This script will not apply the patch twice.'
}

# Backend route: keep the existing in-memory player store and Elo rules.
$leaderboardRoutePattern = '(?s)app\.get\(\s*''/api/leaderboard''\s*,\s*\(_request\s*,\s*response\)\s*=>\s*\{.*?\}\s*\);'
$leaderboardRouteReplacement = @'
// CK-RANKINGS-REDESIGN-V1: server-side country filtering; existing Arena Rating is unchanged.
function isLeaderboardEligiblePlayerCK(player) {
  if (!player || typeof player !== 'object') return false;
  if (player.isGuest === true || player.guest === true) return false;
  const accountType = String(player.accountType || player.authType || '').trim().toLowerCase();
  if (accountType === 'guest') return false;
  const name = String(player.name || '').trim().toLowerCase();
  return Boolean(name) && name !== 'guest' && name !== 'guest player' && !name.startsWith('guest ');
}

function leaderboardCountryKeyCK(value) {
  return String(value || '').trim().toLocaleLowerCase();
}

app.get('/api/leaderboard', (request, response) => {
  const eligiblePlayers = Object.values(store.players).filter(isLeaderboardEligiblePlayerCK);
  const countryMap = new Map();
  for (const player of eligiblePlayers) {
    const country = String(player.country || '').trim();
    const key = leaderboardCountryKeyCK(country);
    if (key && !countryMap.has(key)) countryMap.set(key, country);
  }
  const countries = Array.from(countryMap.values()).sort((a, b) => a.localeCompare(b));
  const requestedCountry = String(request.query.country || '').trim();
  const filteredPlayers = requestedCountry
    ? eligiblePlayers.filter(player => leaderboardCountryKeyCK(player.country) === leaderboardCountryKeyCK(requestedCountry))
    : eligiblePlayers;

  const players = filteredPlayers
    .sort((a, b) => b.rating - a.rating || b.wins - a.wins)
    .slice(0, 50)
    .map((player, index) => ({
      rank: index + 1,
      id: player.id,
      name: player.name,
      country: player.country || '',
      rating: player.rating,
      ratingDivision: getRatingDivision(player.rating).name,
      wins: player.wins || 0,
      losses: player.losses || 0,
      draws: player.draws || 0
    }));

  response.json({ players, countries });
});
'@

# Remove leaderboard from the 20-second public stats poll; keep arena stats polling intact.
$publicPollPattern = '(?s)const\s+loadPublicArenaData\s*=\s*\(\)\s*=>\s*\{\s*Promise\.all\(\s*\[\s*fetch\(`\$\{API\}/api/stats`\)\.then\(res\s*=>\s*res\.ok\s*\?\s*res\.json\(\)\s*:\s*null\)\s*,\s*fetch\(`\$\{API\}/api/leaderboard`\)\.then\(res\s*=>\s*res\.ok\s*\?\s*res\.json\(\)\s*:\s*null\)\s*\]\)\.then\(\(\[statsData,\s*lbData\]\)\s*=>\s*\{\s*if\s*\(cancelled\)\s*return;\s*if\s*\(statsData\s*&&\s*typeof\s+statsData\.onlinePlayers\s*===\s*''number''\)\s*\{\s*setArenaStats\(\{\s*onlinePlayers:\s*statsData\.onlinePlayers,\s*queuedPlayers:\s*statsData\.queuedPlayers\s*\|\|\s*0,\s*activeGames:\s*statsData\.activeGames\s*\|\|\s*0\s*\}\);\s*\}\s*if\s*\(Array\.isArray\(lbData\?\.players\)\)\s*\{\s*setServerLeaderboard\(sanitizeLeaderboard\(lbData\.players\)\);\s*\}\s*\}\)\.catch\(\(\)\s*=>\s*\{\}\);\s*\};'
$publicPollReplacement = @'
const loadPublicArenaData = () => {
      fetch(`${API}/api/stats`).then(res => res.ok ? res.json() : null).then(statsData => {
        if (cancelled) return;
        if (statsData && typeof statsData.onlinePlayers === 'number') {
          setArenaStats({
            onlinePlayers: statsData.onlinePlayers,
            queuedPlayers: statsData.queuedPlayers || 0,
            activeGames: statsData.activeGames || 0
          });
        }
      }).catch(() => {});
    };
'@

# Replace the old RankingsPage with the fixed five-row, server-filtered version.
$rankingsComponentPattern = '(?s)function\s+RankingsPage\s*\(\s*\{\s*serverLeaderboard\s*,\s*serverPlayer\s*,\s*arenaStats\s*,\s*onBack\s*,\s*onPlayOnline\s*\}\s*\)\s*\{.*?(?=function\s+AiSetupPage\s*\()'
$rankingsComponentReplacement = @'
/* CK-RANKINGS-REDESIGN-V1 */
function RankingsPage({ serverPlayer, accountMode, setServerLeaderboard, onBack }) {
  const [scope, setScope] = useState('worldwide');
  const [selectedCountry, setSelectedCountry] = useState(() => String(serverPlayer?.country || '').trim());
  const [availableCountries, setAvailableCountries] = useState([]);
  const [rankedList, setRankedList] = useState([]);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    if (scope !== 'country' || !availableCountries.length) return;
    const selectedMatch = availableCountries.find(country => country.toLowerCase() === selectedCountry.toLowerCase());
    if (selectedMatch) {
      if (selectedMatch !== selectedCountry) setSelectedCountry(selectedMatch);
      return;
    }
    const ownCountry = serverPlayer?.country
      ? availableCountries.find(country => country.toLowerCase() === String(serverPlayer.country).trim().toLowerCase())
      : null;
    setSelectedCountry(ownCountry || availableCountries[0]);
  }, [scope, availableCountries, selectedCountry, serverPlayer?.country]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setLoadError('');
    setPage(0);

    const query = scope === 'country' && selectedCountry
      ? `?country=${encodeURIComponent(selectedCountry)}`
      : '';

    fetch(`${API}/api/leaderboard${query}`, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Leaderboard request failed.');
        return response.json();
      })
      .then(data => {
        if (!active) return;
        const rows = sanitizeLeaderboard(data?.players);
        const countries = Array.isArray(data?.countries)
          ? data.countries.map(value => String(value || '').trim()).filter(Boolean)
          : Array.from(new Set(rows.map(player => String(player.country || '').trim()).filter(Boolean)));
        setRankedList(rows);
        setAvailableCountries(countries);
        if (scope === 'worldwide' && typeof setServerLeaderboard === 'function') {
          setServerLeaderboard(rows);
        }
      })
      .catch(error => {
        if (!active || error?.name === 'AbortError') return;
        setRankedList([]);
        setLoadError('Could not load rankings. Reopen this screen to try again.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [scope, selectedCountry, setServerLeaderboard]);

  const countryOptions = useMemo(() => {
    const unique = new Map();
    availableCountries.forEach(country => {
      const raw = String(country || '').trim();
      const key = raw.toLowerCase();
      if (raw && !unique.has(key)) unique.set(key, raw);
    });
    return Array.from(unique.values()).sort((a, b) => normalizeCountryLabel(a).localeCompare(normalizeCountryLabel(b)) || a.localeCompare(b));
  }, [availableCountries]);

  const isRegisteredPlayer = accountMode === 'email' && Boolean(serverPlayer?.id);
  const myEntry = isRegisteredPlayer
    ? rankedList.find(player => player.id === serverPlayer.id)
    : null;
  const pageCount = Math.max(1, Math.ceil(rankedList.length / 5));
  const visiblePlayers = rankedList.slice(page * 5, page * 5 + 5);
  const countryTitle = normalizeCountryLabel(selectedCountry) || selectedCountry;

  return (
    <div className="page-content rankings-page">
      <div className="rankings-titlebar">
        <button className="back-button" onClick={onBack}><ArrowLeft size={16} /> Back to battles</button>
        <div className="rankings-title-copy">
          <div className="eyebrow">COMPETITIVE ARENA</div>
          <h1>Arena Rankings</h1>
          <p>{scope === 'country' && selectedCountry ? `Top rated players in ${countryTitle}` : 'Top rated players worldwide'}</p>
        </div>
      </div>

      <div className="rankings-filter-row">
        <div className="rankings-tabs" role="group" aria-label="Ranking scope">
          <button type="button" className={scope === 'worldwide' ? 'active' : ''} onClick={() => setScope('worldwide')}>Worldwide</button>
          <button type="button" className={scope === 'country' ? 'active' : ''} onClick={() => setScope('country')}>Country</button>
        </div>
        {scope === 'country' && (
          <label className="rankings-country-filter">
            <CountryFlag country={selectedCountry} size={16} />
            <select value={selectedCountry} onChange={event => setSelectedCountry(event.target.value)} disabled={!countryOptions.length}>
              {countryOptions.length
                ? countryOptions.map(country => <option key={country} value={country}>{normalizeCountryLabel(country)}</option>)
                : <option value="">No countries available</option>}
            </select>
          </label>
        )}
      </div>

      <section className="rankings-standing">
        <div>
          <span className="rankings-overline">YOUR ARENA STANDING</span>
          <strong className="rankings-standing-rank">{myEntry ? `#${myEntry.rank}` : '—'}</strong>
          <small>{myEntry ? 'Current position' : isRegisteredPlayer ? 'Not in the displayed top 50' : 'Sign in to appear in rankings'}</small>
        </div>
        <div className="rankings-standing-rating">
          <span className="rankings-overline">ARENA RATING</span>
          <strong>{isRegisteredPlayer && Number.isFinite(Number(serverPlayer?.rating)) ? Number(serverPlayer.rating).toLocaleString() : '—'}</strong>
        </div>
      </section>

      <section className="rankings-board" aria-label="Arena leaderboard">
        <div className="rankings-board-heading">
          <div>
            <span className="rankings-overline">TOP PLAYERS</span>
            <h2>{scope === 'country' && selectedCountry ? countryTitle : 'Worldwide'}</h2>
          </div>
          <span className="rankings-count">{loading ? 'LOADING' : `${rankedList.length} PLAYERS`}</span>
        </div>

        <div className="rankings-column-labels">
          <span>PLAYER</span>
          <span>ARENA RATING</span>
        </div>

        {loading ? (
          <div className="rankings-message">Loading rankings…</div>
        ) : loadError ? (
          <div className="rankings-message rankings-error">{loadError}</div>
        ) : visiblePlayers.length ? (
          <div className="rankings-rows">
            {visiblePlayers.map(player => {
              const position = Number(player.rank) || 0;
              const isMe = isRegisteredPlayer && serverPlayer?.id === player.id;
              const positionLabel = position === 1 ? '🥇' : position === 2 ? '🥈' : position === 3 ? '🥉' : `#${position}`;
              return (
                <div className={`rankings-row ${isMe ? 'is-self' : ''}`} key={player.id}>
                  <span className={`rankings-position ${position <= 3 ? 'is-medal' : ''}`}>{positionLabel}</span>
                  <div className="rankings-player-copy">
                    <strong>{player.name || 'Chess Knockz Player'} {isMe && <em>YOU</em>}</strong>
                    <span className="rankings-country-line">
                      <CountryFlag country={player.country} size={14} />
                      {player.country ? normalizeCountryLabel(player.country) : 'Country not set'}
                      <i>·</i>
                      <span className="rankings-record">{Number(player.wins) || 0}W · {Number(player.draws) || 0}D · {Number(player.losses) || 0}L</span>
                    </span>
                  </div>
                  <div className="rankings-rating-value">
                    <strong>{Number(player.rating || 0).toLocaleString()}</strong>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rankings-message">No ranked players found in this category yet.</div>
        )}

        <div className="rankings-pagination">
          <span>{rankedList.length ? `Showing ${page * 5 + 1}–${Math.min(page * 5 + 5, rankedList.length)} of ${rankedList.length}` : 'No players to display'}</span>
          <div>
            <button type="button" onClick={() => setPage(value => Math.max(0, value - 1))} disabled={page <= 0 || loading}>Previous</button>
            <span>Page {Math.min(page + 1, pageCount)} / {pageCount}</span>
            <button type="button" onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))} disabled={page >= pageCount - 1 || loading}>Next</button>
          </div>
        </div>
      </section>
    </div>
  );
}

'@

# Fetch the top-50 list on demand for the existing Profile summary if no list has been loaded yet.
$profileEffectMarker = '/* CK-RANKINGS-PROFILE-LOAD */'
$profileEffect = @'
/* CK-RANKINGS-PROFILE-LOAD */
  useEffect(() => {
    if (page !== 'profile' || serverLeaderboard.length) return undefined;
    const controller = new AbortController();
    fetch(`${API}/api/leaderboard`, { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (Array.isArray(data?.players)) setServerLeaderboard(sanitizeLeaderboard(data.players));
      })
      .catch(error => { if (error?.name !== 'AbortError') { /* Profile summary can remain empty if offline. */ } });
    return () => controller.abort();
  }, [page, serverLeaderboard.length]);

'@

# Prepare all edits in memory first. If any source shape differs, nothing is written.
$indexPatched = Replace-RegexOnce $indexText $leaderboardRoutePattern $leaderboardRouteReplacement 'existing /api/leaderboard route'
$appPatched = Replace-RegexOnce $appText $publicPollPattern $publicPollReplacement '20-second public arena loader'
$appPatched = Replace-RegexOnce $appPatched $rankingsComponentPattern $rankingsComponentReplacement 'existing RankingsPage component'

$rankingsMountPattern = '<RankingsPage\s+serverLeaderboard=\{serverLeaderboard\}\s+serverPlayer=\{serverPlayer\}\s+arenaStats=\{arenaStats\}\s+onBack=\{\(\)\s*=>\s*navigateTo\(''home''\)\}\s+onPlayOnline=\{openOnline\}\s*\/>'
$rankingsMountReplacement = '<RankingsPage serverPlayer={serverPlayer} accountMode={accountMode} setServerLeaderboard={setServerLeaderboard} onBack={() => navigateTo(''home'')} />'
$appPatched = Replace-RegexOnce $appPatched $rankingsMountPattern $rankingsMountReplacement 'RankingsPage render binding'

if (-not $appPatched.Contains($profileEffectMarker)) {
    $ensureSessionPattern = '(?=async\s+function\s+ensurePlayerSession\s*\()'
    $appPatched = Replace-RegexOnce $appPatched $ensureSessionPattern $profileEffect 'profile leaderboard on-demand loader insertion point'
}

$cssAddition = @'

/* CK-RANKINGS-REDESIGN-V1 */
.rankings-page {
  width: min(960px, 100%);
  padding: 22px clamp(14px, 3vw, 30px) 16px;
}
.rankings-titlebar { display: grid; gap: 9px; margin-bottom: 15px; }
.rankings-titlebar .back-button { margin: 0; width: fit-content; }
.rankings-title-copy .eyebrow { margin-bottom: 4px; }
.rankings-title-copy h1 { margin: 0; font: 700 clamp(25px, 3vw, 34px)/1.1 'Space Grotesk', sans-serif; letter-spacing: -.8px; }
.rankings-title-copy p { margin: 5px 0 0; color: var(--muted); font-size: 11px; }
.rankings-filter-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.rankings-tabs { display: inline-flex; gap: 4px; padding: 4px; border: 1px solid var(--line); border-radius: 11px; background: var(--panel); }
.rankings-tabs button { min-height: 34px; border: 0; border-radius: 8px; padding: 0 15px; background: transparent; color: var(--muted); font-size: 11px; font-weight: 750; }
.rankings-tabs button.active { background: linear-gradient(135deg, #dfba6c, #b98b3b); color: #182235; box-shadow: 0 3px 10px #0002; }
.rankings-country-filter { display: flex; align-items: center; gap: 7px; min-width: 0; max-width: 230px; height: 38px; padding: 0 10px; border: 1px solid var(--line); border-radius: 9px; background: var(--panel); }
.rankings-country-filter select { min-width: 0; max-width: 190px; border: 0; outline: 0; background: transparent; color: var(--text); font-size: 11px; font-weight: 700; }
.rankings-country-filter option { color: #172033; }
.rankings-standing { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px 16px; margin-bottom: 13px; border: 1px solid #c69a454c; border-radius: 13px; background: linear-gradient(115deg, #c69a451b, var(--panel) 72%); }
.rankings-standing > div:first-child { display: grid; gap: 2px; }
.rankings-overline { display: block; color: var(--muted2); font-size: 8px; font-weight: 850; letter-spacing: 1.2px; }
.rankings-standing-rank { color: var(--text); font: 800 26px/1.1 'Space Grotesk', sans-serif; }
.rankings-standing small { color: var(--muted2); font-size: 9px; }
.rankings-standing-rating { display: grid; gap: 4px; text-align: right; }
.rankings-standing-rating strong { color: var(--gold); font: 800 23px/1 'Space Grotesk', sans-serif; }
.rankings-board { overflow: hidden; border: 1px solid var(--line); border-radius: 13px; background: var(--panel); box-shadow: var(--shadow); }
.rankings-board-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 15px 10px; }
.rankings-board-heading h2 { margin: 3px 0 0; color: var(--text); font: 700 16px/1.2 'Space Grotesk', sans-serif; }
.rankings-count { color: var(--muted2); font-size: 8px; font-weight: 800; letter-spacing: 1px; white-space: nowrap; }
.rankings-column-labels { display: flex; align-items: center; justify-content: space-between; padding: 7px 15px; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); background: var(--panel2); color: var(--muted2); font-size: 8px; font-weight: 850; letter-spacing: 1px; }
.rankings-rows { display: block; }
.rankings-row { display: grid; grid-template-columns: 34px minmax(0, 1fr) auto; align-items: center; gap: 10px; min-height: 59px; padding: 8px 15px; border-bottom: 1px solid var(--line); }
.rankings-row:last-child { border-bottom: 0; }
.rankings-row.is-self { background: #dcb15d12; box-shadow: inset 3px 0 0 var(--gold); }
.rankings-position { color: var(--muted); font: 800 12px 'Space Grotesk', sans-serif; text-align: center; }
.rankings-position.is-medal { font-size: 20px; }
.rankings-player-copy { display: grid; gap: 4px; min-width: 0; }
.rankings-player-copy > strong { overflow: hidden; color: var(--text); font-size: 11px; font-weight: 800; text-overflow: ellipsis; white-space: nowrap; }
.rankings-player-copy em { display: inline-block; margin-left: 5px; padding: 2px 5px; border-radius: 4px; background: #dcb15d24; color: var(--gold); font-size: 7px; font-style: normal; letter-spacing: .7px; vertical-align: 1px; }
.rankings-country-line { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; min-width: 0; color: var(--muted2); font-size: 9px; }
.rankings-country-line i { color: var(--muted2); font-style: normal; }
.rankings-record { color: var(--muted2); font-variant-numeric: tabular-nums; white-space: nowrap; }
.rankings-rating-value { min-width: 62px; text-align: right; }
.rankings-rating-value strong { color: var(--gold); font: 800 15px 'Space Grotesk', sans-serif; font-variant-numeric: tabular-nums; }
.rankings-message { display: grid; min-height: 190px; place-items: center; padding: 20px; color: var(--muted2); font-size: 11px; text-align: center; }
.rankings-error { color: #e38e98; }
.rankings-pagination { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 13px; border-top: 1px solid var(--line); background: var(--panel2); color: var(--muted2); font-size: 9px; }
.rankings-pagination > div { display: flex; align-items: center; gap: 8px; }
.rankings-pagination > div > span { min-width: 57px; color: var(--muted); text-align: center; font-variant-numeric: tabular-nums; }
.rankings-pagination button { min-height: 29px; padding: 0 9px; border: 1px solid var(--line); border-radius: 7px; background: var(--panel); color: var(--text); font-size: 9px; font-weight: 700; }
.rankings-pagination button:disabled { opacity: .35; cursor: not-allowed; }
@media (max-width: 680px) {
  .page-content.rankings-page { padding: 15px 12px 12px; }
  .rankings-titlebar { gap: 7px; margin-bottom: 12px; }
  .rankings-title-copy h1 { font-size: 25px; }
  .rankings-filter-row { margin-bottom: 10px; }
  .rankings-tabs button { min-height: 32px; padding: 0 12px; font-size: 10px; }
  .rankings-country-filter { height: 35px; max-width: 180px; padding: 0 7px; }
  .rankings-country-filter select { max-width: 145px; font-size: 10px; }
  .rankings-standing { padding: 10px 12px; margin-bottom: 10px; }
  .rankings-standing-rank { font-size: 23px; }
  .rankings-standing-rating strong { font-size: 21px; }
  .rankings-board-heading { padding: 10px 12px 8px; }
  .rankings-column-labels { padding: 6px 12px; }
  .rankings-row { grid-template-columns: 29px minmax(0, 1fr) auto; gap: 8px; min-height: 57px; padding: 7px 11px; }
  .rankings-position { font-size: 11px; }
  .rankings-position.is-medal { font-size: 18px; }
  .rankings-player-copy > strong { font-size: 10px; }
  .rankings-country-line { gap: 4px; font-size: 8px; }
  .rankings-rating-value { min-width: 54px; }
  .rankings-rating-value strong { font-size: 14px; }
  .rankings-pagination { padding: 8px 9px; font-size: 8px; }
  .rankings-pagination > div { gap: 5px; }
  .rankings-pagination button { min-height: 28px; padding: 0 7px; font-size: 8px; }
}
'@

if (-not $cssText.Contains('CK-RANKINGS-REDESIGN-V1')) {
    $cssPatched = $cssText + $cssAddition
} else {
    throw 'Rankings CSS marker already exists. No source files have been changed.'
}

# Make sure the request-binding edit is visible and all target files are still in their original state.
if (-not $appPatched.Contains('setServerLeaderboard={setServerLeaderboard}')) {
    throw 'Could not verify the RankingsPage state setter binding. No source files have been changed.'
}
if (-not $appPatched.Contains('CK-RANKINGS-PROFILE-LOAD')) {
    throw 'Could not verify the on-demand Profile leaderboard loader. No source files have been changed.'
}

# Create source backups before writing any modified file.
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupDir = Join-Path $ProjectRoot "backups\rankings-redesign-$stamp"
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
Copy-Item -LiteralPath $indexPath -Destination (Join-Path $backupDir 'index.js')
Copy-Item -LiteralPath $appPath -Destination (Join-Path $backupDir 'App.jsx')
Copy-Item -LiteralPath $cssPath -Destination (Join-Path $backupDir 'style.css')

try {
    Write-Utf8File $indexPath $indexPatched
    Write-Utf8File $appPath $appPatched
    Write-Utf8File $cssPath $cssPatched

    Write-Info 'Checking backend JavaScript syntax...'
    $node = Get-Command node -ErrorAction SilentlyContinue
    if ($node) {
        & node --check $indexPath
        if ($LASTEXITCODE -ne 0) { throw 'Backend JavaScript syntax check failed.' }
        Write-Ok 'Backend syntax check passed.'
    } else {
        Write-Warn 'Node.js was not found; skipped node --check.'
    }

    $viteCmd = Join-Path $ProjectRoot 'node_modules\.bin\vite.cmd'
    if (Test-Path -LiteralPath $viteCmd -PathType Leaf) {
        Write-Info 'Running Vite production build to verify the React/JSX patch...'
        & $viteCmd build
        if ($LASTEXITCODE -ne 0) { throw 'Vite production build failed. Source backups are available for rollback.' }
        Write-Ok 'Vite production build passed.'
    } else {
        Write-Warn 'Local Vite command not found. Source patch applied, but frontend build was not run.'
    }

    Write-Ok 'Rankings redesign patch applied successfully.'
    Write-Host "Backup folder: $backupDir" -ForegroundColor Green
    Write-Host 'Changed files: index.js, src\App.jsx, src\style.css' -ForegroundColor Green
    Write-Host 'Next: test Worldwide, Country, guest exclusion, pagination, dark mode, and mobile layout.' -ForegroundColor Green
}
catch {
    Write-Host "Patch verification failed: $($_.Exception.Message)" -ForegroundColor Red
    if (Test-Path -LiteralPath $backupDir) {
        Copy-Item -LiteralPath (Join-Path $backupDir 'index.js') -Destination $indexPath -Force
        Copy-Item -LiteralPath (Join-Path $backupDir 'App.jsx') -Destination $appPath -Force
        Copy-Item -LiteralPath (Join-Path $backupDir 'style.css') -Destination $cssPath -Force
        Write-Warn 'The source files were automatically restored from the backup.'
    }
    Write-Warn "Backup folder retained for inspection: $backupDir"
    throw
}
