// Budget only disposable API snapshots. Space is shared with login hints, drafts and reading places.
// Count UTF-16 code units, including keys, rather than relying on a browser-specific quota.
export const responseCachePrefix = "rinspace-response-cache";
const prefix = responseCachePrefix + ":";
const limit = 1024 * 1024;
const maxEntry = limit / 2;

export function writeCachedSnapshot(key: string, data: unknown) {
  if (!key.startsWith(prefix)) return;
  try {
    const storage = window.localStorage;
    const value = JSON.stringify({ cachedAt: Date.now(), data });
    const size = key.length + value.length;
    const cacheable = size <= maxEntry;
    let total = cacheable ? size : 0;
    const previous = [];
    for (const name of Object.keys(storage)) {
      if (!name.startsWith(prefix) || name === key) continue;
      const raw = storage.getItem(name);
      if (!raw) continue;
      // The timestamp is written first. Avoid decoding full article bodies just to evict old entries.
      const time = Number(/^\{"cachedAt":(\d+)/.exec(raw)?.[1] ?? 0);
      const length = name.length + raw.length;
      previous.push({ name, time, length });
      total += length;
    }
    if (total > limit) {
      previous.sort((a, b) => a.time - b.time);
      for (const entry of previous) {
        storage.removeItem(entry.name);
        total -= entry.length;
        if (total <= limit) break;
      }
    }
    if (cacheable) storage.setItem(key, value);
    else storage.removeItem(key);
  } catch {
    // A full or disabled store must not interrupt the response from the network.
  }
}
