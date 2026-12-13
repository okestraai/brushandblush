/** Small HTTP helpers shared by the image providers. Never log headers: they carry API keys. */
export type FetchLike = typeof fetch;
export type Sleep = (ms: number) => Promise<void>;
export const realSleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Retry-After in ms (seconds or an HTTP date), capped; null when absent. */
export function retryAfterMs(res: Response, capMs = 120_000): number | null {
  const v = res.headers.get('retry-after');
  if (!v) return null;
  const secs = Number(v);
  if (Number.isFinite(secs)) return Math.min(capMs, Math.max(0, secs * 1000));
  const at = Date.parse(v);
  return Number.isFinite(at) ? Math.min(capMs, Math.max(0, at - Date.now())) : null;
}

export async function fetchWithTimeout(fetchImpl: FetchLike, url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function safeText(res: Response, max = 200): Promise<string> {
  return (await res.text().catch(() => '')).slice(0, max);
}

/** Find output image URLs in a provider answer whose exact shape may vary by model. */
export function findImageUrls(body: unknown): string[] {
  const out: string[] = [];
  const visit = (v: unknown, key = ''): void => {
    if (typeof v === 'string') {
      if (/^https?:\/\//.test(v) && (/url$/i.test(key) || /\.(png|jpe?g|webp)(\?|$)/i.test(v))) out.push(v);
      return;
    }
    if (Array.isArray(v)) v.forEach((x) => visit(x, key));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!/status_url|cancel_url|webhook/i.test(k)) visit(x, k);
  };
  visit(body);
  return [...new Set(out)];
}
