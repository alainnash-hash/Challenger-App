// A one-value memory cache that forgets after a while. For gym-wide settings that every member reads the same
// (the time zone, the season's dates), never for anything about a member: a warm server answers from memory
// and skips a database round trip. A stale value is at most `ttlMs` old.
export function ttlCache<T>(ttlMs: number, now: () => number = Date.now) {
  let held: { value: T; at: number } | undefined;
  return {
    get(): T | undefined {
      return held && now() - held.at < ttlMs ? held.value : undefined;
    },
    set(value: T) {
      held = { value, at: now() };
    },
    clear() {
      held = undefined;
    },
  };
}
