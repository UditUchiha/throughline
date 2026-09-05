/**
 * `sessionStorage` is per-tab: a conversation survives a refresh, but two tabs never share one,
 * and a returning visitor never resumes one the server may have pruned.
 * Every accessor is guarded because it throws when the browser blocks site data.
 */
const STORAGE_KEY = 'throughline.session';

export interface StoredSession {
  sessionId: string;
  /** Counted locally: the API caps stored turns, so `memory_read` would stop at the cap. */
  turn: number;
}

export function readStoredSession(): StoredSession | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;

    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;

    const { sessionId, turn } = parsed as Partial<StoredSession>;
    // Validated, not cast: it is sent to the API, and anything could be stored under this key.
    if (typeof sessionId !== 'string' || sessionId.length === 0) return null;

    return { sessionId, turn: typeof turn === 'number' && turn > 0 ? turn : 1 };
  } catch {
    return null;
  }
}

export function storeSession(session: StoredSession): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // React state still holds the session; only surviving a refresh is lost.
  }
}

export function clearStoredSession(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // See above.
  }
}
