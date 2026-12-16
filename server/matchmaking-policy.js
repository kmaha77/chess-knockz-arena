/**
 * Pure matchmaking policy. The server owns queue state and room persistence;
 * this module only chooses an eligible pair from a snapshot of queued entries.
 */
export function getPairRatingTolerance(first, second, now = Date.now()) {
  const firstRd = Number(first?.ratingDeviation) || 350;
  const secondRd = Number(second?.ratingDeviation) || 350;
  const base = Math.min(500, Math.max(60, Math.round((firstRd + secondRd) / 4)));
  const firstWait = Math.max(0, now - (Number(first?.queuedAt) || now));
  const secondWait = Math.max(0, now - (Number(second?.queuedAt) || now));
  // Widen only after BOTH players have waited. A long-waiting player must not
  // force a newly arrived player into a much wider rating band immediately.
  const sharedWait = Math.min(firstWait, secondWait);
  return Math.min(500, base + Math.floor(sharedWait / 10_000) * 40);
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

export function findCompatibleMatchPair(entries, now = Date.now()) {
  const waiting = [...entries]
    .filter(entry => entry && typeof entry.playerId === 'string' &&
      typeof entry.timeControl === 'string' && Number.isFinite(Number(entry.rating)) &&
      Number.isFinite(Number(entry.queuedAt)))
    .sort((a, b) => Number(a.queuedAt) - Number(b.queuedAt));

  const ratingGroups = new Map();
  for (const entry of waiting) {
    const group = ratingGroups.get(entry.timeControl) || [];
    group.push(entry);
    ratingGroups.set(entry.timeControl, group);
  }
  for (const group of ratingGroups.values()) {
    group.sort((a, b) => Number(a.rating) - Number(b.rating) ||
      Number(a.queuedAt) - Number(b.queuedAt));
  }

  // Give the oldest waiting player first opportunity. Within that clock pool,
  // inspect opponents outward from the nearest rating; this avoids a full
  // queue-wide Cartesian scan when many players are waiting.
  for (const first of waiting) {
    const group = ratingGroups.get(first.timeControl);
    const firstRating = Number(first.rating);
    const pivot = lowerBoundByRating(group, firstRating);
    let left = pivot - 1;
    let right = pivot;
    let best = null;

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
      if (best && ratingGap > best.ratingGap) break;
      if (second.playerId === first.playerId) continue;

      const tolerance = getPairRatingTolerance(first, second, now);
      if (ratingGap <= tolerance) {
        best = { first, second, ratingGap, tolerance };
        break; // this is the nearest eligible opponent for the oldest player
      }
    }
    if (best) return best;
  }
  return null;
}
