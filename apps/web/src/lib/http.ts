import { AUTH_ROUTES } from '@bb/contracts';

/**
 * Commerce/account HTTP client. Auth lives in HTTP-only cookies (no tokens in JS). On a 401 the client refreshes
 * the session once and retries. The refresh is single-flight across tabs (M1 platform fix): a Web Lock serialises
 * refreshes between tabs, a BroadcastChannel tells the other tabs a refresh just happened so they retry instead of
 * refreshing again (the refresh token rotates, so two racing refreshes would log the user out).
 */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

const CHANNEL = 'bb-auth';
const LOCK = 'bb-auth-refresh';
const FRESH_MS = 5_000;
let lastRefreshAt = 0;
let inFlight: Promise<boolean> | null = null;
const channel: BroadcastChannel | null = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL) : null;
channel?.addEventListener('message', (e: MessageEvent<{ type: string; at: number; ok: boolean }>) => {
  if (e.data?.type === 'refreshed' && e.data.ok) lastRefreshAt = Math.max(lastRefreshAt, e.data.at);
});

async function doRefresh(): Promise<boolean> {
  // Another tab refreshed moments ago: the new cookies are already in the jar.
  if (Date.now() - lastRefreshAt < FRESH_MS) return true;
  const res = await fetch(AUTH_ROUTES.refresh, { method: 'POST', credentials: 'include', headers: { Accept: 'application/json' } }).catch(() => null);
  const ok = !!res?.ok;
  if (ok) lastRefreshAt = Date.now();
  channel?.postMessage({ type: 'refreshed', at: Date.now(), ok });
  return ok;
}

/** One refresh at a time per tab (shared promise) and across tabs (Web Locks; falls back to per-tab). */
export function refreshSession(): Promise<boolean> {
  if (inFlight) return inFlight;
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
  const run: Promise<boolean> = locks ? locks.request(LOCK, async () => doRefresh()).then((ok) => ok) : doRefresh();
  const p = run.finally(() => {
    inFlight = null;
  });
  inFlight = p;
  return p;
}

export async function http<T>(path: string, init: RequestInit & { json?: unknown } = {}, retried = false): Promise<T> {
  const { json, ...rest } = init;
  const res = await fetch(path, {
    credentials: 'include',
    ...rest,
    headers: { Accept: 'application/json', ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(rest.headers ?? {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 401 && !retried && !path.startsWith('/api/auth/')) {
    if (await refreshSession()) return http<T>(path, init, true);
  }
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => null)) as { code?: string; message?: string; details?: unknown } | null;
  if (!res.ok) throw new HttpError(res.status, body?.code ?? 'error', body?.message ?? res.statusText, body?.details);
  return body as T;
}
