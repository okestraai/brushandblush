import { HealthResponse } from '@bb/contracts';

/** Every call sends cookies (auth lives in HTTP-only cookies; no tokens in JS). */
export async function apiGet<T>(path: string, parse: (v: unknown) => T): Promise<T> {
  const res = await fetch(path, { credentials: 'include', headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return parse(await res.json());
}

export const fetchHealth = () => apiGet('/api/health', (v) => HealthResponse.parse(v));
