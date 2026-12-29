/**
 * Last good answer per query, for this tab only (memory, never disk: it is health data).
 * A page you have already opened shows at once and refreshes itself in the background.
 * Emptied on every sign-in or sign-out and after every write (lib/api.ts, AuthContext).
 */
const entries = new Map<string, unknown>()

export const queryCache = {
  get: <T>(key: string | null): T | null => (key !== null && entries.has(key) ? (entries.get(key) as T) : null),
  set: (key: string | null, value: unknown): void => {
    if (key !== null && value !== null) entries.set(key, value)
  },
  clear: (): void => entries.clear(),
}
