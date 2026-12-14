// Combines saved progress from this device and the player's account without losing anything.
// Every rule is order-independent, so two devices always settle on the same result.
export const COMPLETED_KEY = "squaroku-completed-puzzles-v1";
export const RESULTS_KEY = "squaroku-dot-results-v1";
export const ATTEMPTS_KEY = "squaroku-attempts-v1";
export const FLAG_KEYS = ["squaroku-guide-seen-v1", "squaroku-hide-rotation-tip"];
export const SYNCED_KEYS = [COMPLETED_KEY, RESULTS_KEY, ATTEMPTS_KEY, ...FLAG_KEYS];

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function parse(key, raw) {
  if (typeof raw !== "string") return undefined;
  if (FLAG_KEYS.includes(key)) return raw === "1" ? "1" : undefined;
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (key === ATTEMPTS_KEY) {
    return Array.isArray(value) && value.every((entry) => isObject(entry) && typeof entry.id === "string")
      ? value : undefined;
  }
  if (key === RESULTS_KEY) {
    return isObject(value) && Object.values(value).every((n) => Number.isSafeInteger(n) && n >= 0) ? value : undefined;
  }
  return isObject(value) ? value : undefined;
}

// A finished attempt beats an unfinished copy of the same attempt.
const attemptRank = (entry) => (entry.completedDay !== undefined ? 2 : 0) + (entry.dots !== null && entry.dots !== undefined ? 1 : 0);
function betterAttempt(a, b) {
  const rankA = attemptRank(a), rankB = attemptRank(b);
  if (rankA !== rankB) return rankA > rankB ? a : b;
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
}

function mergeValue(key, a, b) {
  if (a === undefined) return b;
  if (b === undefined) return a;
  if (FLAG_KEYS.includes(key)) return "1";
  if (key === COMPLETED_KEY) return Object.fromEntries([...Object.keys(a), ...Object.keys(b)].map((k) => [k, true]));
  if (key === RESULTS_KEY) {
    const merged = { ...a };
    for (const [k, n] of Object.entries(b)) merged[k] = k in merged ? Math.min(merged[k], n) : n;
    return merged;
  }
  // Attempts keep the account's order, then add this device's new ones.
  const byId = new Map();
  for (const entry of [...b, ...a]) byId.set(entry.id, byId.has(entry.id) ? betterAttempt(byId.get(entry.id), entry) : entry);
  return [...byId.values()];
}

// Compares meaning rather than text, so key or attempt order never triggers another save.
function canonical(key, value) {
  if (value === undefined) return "";
  if (FLAG_KEYS.includes(key)) return value;
  if (key === ATTEMPTS_KEY) return JSON.stringify([...value].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)));
  if (key === COMPLETED_KEY) return JSON.stringify(Object.keys(value).sort());
  return JSON.stringify(Object.entries(value).sort(([x], [y]) => (x < y ? -1 : 1)));
}

// local and remote map storage keys to stored strings. Returns the merged strings and which sides changed.
export function mergeProgress(local = {}, remote = {}) {
  const merged = {};
  let localChanged = false, remoteChanged = false;
  for (const key of SYNCED_KEYS) {
    const a = parse(key, local[key]), b = parse(key, remote[key]);
    const value = mergeValue(key, a, b);
    if (value === undefined) {
      // Unreadable data on both sides is left alone rather than overwritten.
      if (typeof local[key] === "string") merged[key] = local[key];
      continue;
    }
    const same = (side) => side !== undefined && canonical(key, side) === canonical(key, value);
    const sameLocal = same(a), sameRemote = same(b);
    merged[key] = sameLocal ? local[key] : sameRemote ? remote[key] : typeof value === "string" ? value : JSON.stringify(value);
    if (!sameLocal) localChanged = true;
    if (!sameRemote) remoteChanged = true;
  }
  return { merged, localChanged, remoteChanged };
}
