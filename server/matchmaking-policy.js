/**
 * Pure matchmaking policy. The server owns queue state, offer lifecycle,
 * player consent and room persistence; this module selects candidate pairs.
 */
export const AUTOMATIC_MATCH_RATING_GAP = 150;

/**
 * Automatic matching uses a fixed visible-rating gap. Glicko-2 deviation and
 * queue age must never silently bypass mutual consent for a wider-rating match.
 * Wider same-clock pairs are handled by findNearestConsentMatchPair instead.
 */
export function getPairRatingTolerance(_first, _second, _now = Date.now()) {
  return AUTOMATIC_MATCH_RATING_GAP;
}

export function matchmakingPairKey(firstId, secondId) {
  return [String(firstId), String(secondId)].sort().join('::');
}

function validQueueEntries(entries) {
  return [...entries].filter(entry => entry && typeof entry.playerId === 'string' &&
    typeof entry.timeControl === 'string' && Number.isFinite(Number(entry.rating)) &&
    Number.isFinite(Number(entry.queuedAt)));
}

function groupByExactClock(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const group = groups.get(entry.timeControl) || [];
    group.push(entry);
    groups.set(entry.timeControl, group);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => Number(a.rating) - Number(b.rating) ||
      Number(a.queuedAt) - Number(b.queuedAt));
  }
  return groups;
}

function lowerBoundByRating(entries, rating) {
  let low = 0;
  let high = entries.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (Number(entries[middle].rating) < rating) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * Automatic pairing: exact same clock and within the dynamically widened
 * rating window (hard-capped at 500). Oldest ticket gets first opportunity;
 * its nearest eligible opponent is preferred.
 */
export function findCompatibleMatchPair(entries, now = Date.now(), excludedPairKeys = new Set()) {
  const waiting = validQueueEntries(entries);
  const ratingGroups = groupByExactClock(waiting);
  let best = null;

  // Inspect the nearest eligible rival for each player, then choose the globally
  // closest normal-range pair. Older queue time breaks equal-gap ties.
  for (const first of waiting) {
    const group = ratingGroups.get(first.timeControl);
    const firstRating = Number(first.rating);
    const pivot = lowerBoundByRating(group, firstRating);
    let left = pivot - 1;
    let right = pivot;

    while (left >= 0 || right < group.length) {
      const leftEntry = left >= 0 ? group[left] : null;
      const rightEntry = right < group.length ? group[right] : null;
      const leftGap = leftEntry ? Math.abs(firstRating - Number(leftEntry.rating)) : Infinity;
      const rightGap = rightEntry ? Math.abs(firstRating - Number(rightEntry.rating)) : Infinity;
      const takeLeft = leftGap <= rightGap;
      const second = takeLeft ? leftEntry : rightEntry;
      const ratingGap = takeLeft ? leftGap : rightGap;
      if (takeLeft) left -= 1; else right += 1;

      if (ratingGap > 500) break;
      if (second.playerId === first.playerId) continue;
      if (excludedPairKeys.has(matchmakingPairKey(first.playerId, second.playerId))) continue;
      const tolerance = getPairRatingTolerance(first, second, now);
      if (ratingGap > tolerance) continue;

      const oldestQueuedAt = Math.min(Number(first.queuedAt), Number(second.queuedAt));
      if (!best || ratingGap < best.ratingGap ||
        (ratingGap === best.ratingGap && oldestQueuedAt < best.oldestQueuedAt)) {
        best = { first, second, ratingGap, tolerance, oldestQueuedAt };
      }
      break; // nearest eligible opponent for this player has been found
    }
  }
  if (!best) return null;
  const { oldestQueuedAt: _oldestQueuedAt, ...pair } = best;
  return pair;
}

/**
 * Consent fallback: when no automatic pair exists, select the globally
 * closest-rated pair on an exact same clock, regardless of rating gap.
 * Both players must consent before the server creates a room.
 * excludedPairKeys contains pairs in a temporary post-decline/timeout cooldown.
 */
export function findNearestConsentMatchPair(entries, _now = Date.now(), excludedPairKeys = new Set()) {
  const waiting = validQueueEntries(entries);
  const ratingGroups = groupByExactClock(waiting);
  let best = null;

  for (const group of ratingGroups.values()) {
    for (let i = 0; i < group.length - 1; i += 1) {
      const first = group[i];
      const firstRating = Number(first.rating);
      for (let j = i + 1; j < group.length; j += 1) {
        const second = group[j];
        const ratingGap = Math.abs(Number(second.rating) - firstRating);
        if (best && ratingGap > best.ratingGap) break;
        if (first.playerId === second.playerId) continue;
        if (excludedPairKeys.has(matchmakingPairKey(first.playerId, second.playerId))) continue;

        const firstQueuedAt = Number(first.queuedAt);
        const secondQueuedAt = Number(second.queuedAt);
        const oldestQueuedAt = Math.min(firstQueuedAt, secondQueuedAt);
        if (!best || ratingGap < best.ratingGap ||
          (ratingGap === best.ratingGap && oldestQueuedAt < best.oldestQueuedAt)) {
          best = { first, second, ratingGap, oldestQueuedAt };
        }
        // The first non-cooled candidate to the right is this player's nearest
        // valid candidate; farther candidates cannot improve its rating gap.
        break;
      }
    }
  }
  if (!best) return null;
  const { oldestQueuedAt: _oldestQueuedAt, ...pair } = best;
  return pair;
}

export function getMatchmakingBlockReason(entries, _now = Date.now()) {
  const waiting = validQueueEntries(entries);
  if (waiting.length < 2) return 'INSUFFICIENT_ELIGIBLE_PLAYERS';
  const groups = groupByExactClock(waiting);
  if (![...groups.values()].some(group => group.length > 1)) return 'TIME_CONTROL_POOLS_SPLIT';
  // The caller tries a consent candidate before using this diagnostic. Reaching
  // this branch means all available same-clock pairs are temporarily cooling.
  return 'CONSENT_MATCH_REQUIRED_OR_PAIR_COOLDOWN';
}
