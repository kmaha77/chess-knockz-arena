let worker = null;
let ready = null;
let activeSearch = null;
let cancellationVersion = 0;

function retireEngine(instance) {
  if (worker === instance) { worker = null; ready = null; }
  try { instance.terminate(); } catch { /* Worker may already have stopped. */ }
}

function getEngine() {
  if (worker) return { worker, ready };
  const next = new Worker('/engine/stockfish-19-lite-single.js');
  worker = next;
  ready = new Promise((resolve, reject) => {
    let stage = 'uci';
    const timer = setTimeout(() => fail(new Error('Stockfish initialization timed out')), 15000);
    const cleanup = () => {
      clearTimeout(timer);
      next.removeEventListener('message', onMessage);
      next.removeEventListener('error', onError);
    };
    const fail = error => {
      cleanup();
      if (worker === next) { worker = null; ready = null; }
      try { next.terminate(); } catch { /* Worker may already have stopped. */ }
      reject(error);
    };
    const onError = event => fail(new Error(event?.message || 'Stockfish worker failed to initialize'));
    const onMessage = event => {
      const line = String(event.data || '');
      if (stage === 'uci' && line.includes('uciok')) {
        stage = 'ready';
        next.postMessage('isready');
      } else if (stage === 'ready' && line.includes('readyok')) {
        cleanup();
        resolve(next);
      }
    };
    next.addEventListener('message', onMessage);
    next.addEventListener('error', onError);
    next.postMessage('uci');
  });
  return { worker: next, ready };
}

export async function bestMove(fen, skill = 8, depth = 10) {
  const requestVersion = cancellationVersion;
  const engine = getEngine();
  await engine.ready;
  if (requestVersion !== cancellationVersion) return null;
  if (activeSearch) await activeSearch.done;
  if (requestVersion !== cancellationVersion) return null;
  // The worker may have been replaced while a prior initialization was pending.
  const current = worker;
  if (!current) throw new Error('Stockfish worker is unavailable');

  return new Promise((resolve, reject) => {
    const search = {};
    let settled = false;
    const cleanup = () => {
      clearTimeout(search.timer);
      current.removeEventListener('message', search.onMessage);
      current.removeEventListener('error', search.onError);
      if (activeSearch === search) activeSearch = null;
      search.release?.();
    };
    const finish = (error, move) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error); else resolve(move);
    };
    search.done = new Promise(release => { search.release = release; });
    search.timer = setTimeout(() => {
      try { current.postMessage('stop'); } catch { /* Worker may already have stopped. */ }
      finish(new Error('Engine search timed out'));
      retireEngine(current);
    }, 30000);
    search.onMessage = event => {
      const line = String(event.data || '');
      if (line.startsWith('bestmove ')) {
        const move = line.split(/\s+/)[1];
        finish(null, move && move !== '(none)' ? move : null);
      }
    };
    search.onError = event => {
      finish(new Error(event?.message || 'Stockfish worker failed during search'));
      retireEngine(current);
    };
    activeSearch = search;
    current.addEventListener('message', search.onMessage);
    current.addEventListener('error', search.onError);
    current.postMessage(`setoption name Skill Level value ${Math.max(0, Math.min(20, Number(skill) || 0))}`);
    current.postMessage(`position fen ${fen}`);
    current.postMessage(`go depth ${Math.max(1, Math.min(30, Number(depth) || 10))}`);
  });
}

export function stopEngine() {
  cancellationVersion += 1;
  if (worker && activeSearch) {
    // Stockfish returns a bestmove after `stop`; the search promise settles and
    // a new position can safely queue behind it without overlapping UCI searches.
    try { worker.postMessage('stop'); } catch { /* Worker may have terminated. */ }
  }
}
