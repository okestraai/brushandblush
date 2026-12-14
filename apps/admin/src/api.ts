import {
  AUTH_ROUTES,
  AuthResult,
  AuthUser,
  CATALOG_ROUTES,
  KIT_ROUTES,
  HealthResponse,
  TotpSetupResponse,
  type AdminArea,
  type AdminDesignRow,
  type AdminKit,
  type AdminKitInput,
  type AdminKitPatch,
  type AdminPrintPackage,
  type AuditRow,
  type BulkApproveResponse,
  type BulkSampleResponse,
  type DesignRating,
  type AgeBand,
  type OrderDto,
  type PromoCodeBody,
  type ReviewDecisionBody,
  type ReviewModerationItem,
  type ReviewQueueItem,
} from '@bb/contracts';

/** Errors carry the API's `code` so screens can switch on it (e.g. `second_reviewer_required`, `bulk_off`). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

/** Every call sends cookies (auth lives in HTTP-only cookies; no tokens in JS). */
async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: 'include',
    headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const e = (json ?? {}) as { code?: string; message?: string; details?: unknown };
    throw new ApiError(res.status, e.code ?? 'error', e.message ?? `${res.status} ${res.statusText}`, e.details);
  }
  return json as T;
}

export async function apiGet<T>(path: string, parse: (v: unknown) => T = (v) => v as T): Promise<T> {
  return parse(await call<unknown>('GET', path));
}
export const apiPost = <T>(path: string, body: unknown = {}) => call<T>('POST', path, body);
export const apiPatch = <T>(path: string, body: unknown) => call<T>('PATCH', path, body);
export const apiPut = <T>(path: string, body: unknown) => call<T>('PUT', path, body);

const qs = (params: Record<string, string | number | undefined | null>) => {
  const p = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return p.length ? `?${p.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&')}` : '';
};

export const fetchHealth = () => apiGet('/api/health', (v) => HealthResponse.parse(v));

// ── auth (ADM-11: staff always finish with TOTP) ──
export const me = () => apiGet(AUTH_ROUTES.me, (v) => AuthUser.parse(v));
export const signIn = (email: string, password: string) => apiPost<unknown>(AUTH_ROUTES.signIn, { email, password }).then((v) => AuthResult.parse(v));
export const mfaVerify = (mfaToken: string, code: string) => apiPost<unknown>(AUTH_ROUTES.mfaVerify, { mfaToken, code }).then((v) => AuthResult.parse(v));
export const mfaSetup = (mfaToken: string) => apiPost<unknown>(AUTH_ROUTES.mfaSetup, { mfaToken }).then((v) => TotpSetupResponse.parse(v));
export const mfaEnable = (mfaToken: string, code: string) => apiPost<unknown>(AUTH_ROUTES.mfaEnable, { mfaToken, code }).then((v) => AuthResult.parse(v));
export const signOut = () => apiPost(AUTH_ROUTES.signOut);

// ── shell ──
export const areas = () => apiGet<{ role: string; areas: AdminArea[] }>('/api/admin/areas');
export const counts = () => apiGet<{ review: number; needsSecond: number; uploads: number; reviews: number }>('/api/admin/counts');

// ── review queue (ADM-3, SEED-7) ──
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
export const reviewQueue = (q: { collection?: string; categoryId?: string; stage: string; page?: number }) => apiGet<Page<ReviewQueueItem>>(`/api/admin/review/queue${qs({ ...q, pageSize: 48 })}`);
export const decide = (id: string, body: ReviewDecisionBody) => apiPost<{ status: string; stage: string | null }>(`/api/admin/review/designs/${encodeURIComponent(id)}/decision`, body);
export const bulkSample = (body: { collection?: string; categoryId?: string }) => apiPost<BulkSampleResponse>('/api/admin/review/bulk-sample', body);
export const bulkApprove = (token: string) => apiPost<BulkApproveResponse>('/api/admin/review/bulk-approve', { token });
export const bulkReject = (ids: string[], note?: string) => apiPost<{ rejected: number; skipped: number }>('/api/admin/review/bulk-reject', { ids, note });

export interface TaxonomyCollection {
  id: string;
  slug: string;
  name: string;
  audience: string;
  categories: Array<{ id: string; slug: string; name: string }>;
}
export const taxonomy = () => apiGet<TaxonomyCollection[]>('/api/admin/taxonomy');

// ── catalog (ADM-4, ADM-5) ──
export const designs = (q: { q?: string; status?: string; collection?: string; page?: number; pageSize?: number }) => apiGet<Page<AdminDesignRow>>(`/api/admin/designs${qs(q)}`);
export const updateDesign = (id: string, body: Record<string, unknown>) => apiPatch(`/api/admin/designs/${id}`, body);
export const changeRating = (id: string, body: { rating: DesignRating; categoryId?: string; ageBand?: AgeBand | null; reason: string }) => apiPost(`/api/admin/designs/${id}/rating`, body);
export const designAction = (id: string, action: 'retire' | 'hold' | 'publish', reason?: string) => apiPost(`/api/admin/designs/${id}/${action}`, reason ? { reason } : {});
export const scheduleDesign = (id: string, publishAt: string) => apiPost(`/api/admin/designs/${id}/schedule`, { publishAt });

// ── curated kits (BUN-7): catalog roles read, content managers write; every write is audit-logged server-side ──
export const kits = () => apiGet<AdminKit[]>(KIT_ROUTES.admin);
export const kit = (id: string) => apiGet<AdminKit>(KIT_ROUTES.adminOne(id));
export const createKit = (body: AdminKitInput) => apiPost<AdminKit>(KIT_ROUTES.admin, body);
export const updateKit = (id: string, body: AdminKitPatch) => apiPatch<AdminKit>(KIT_ROUTES.adminOne(id), body);
export const deleteKit = (id: string) => call<{ ok: true }>('DELETE', KIT_ROUTES.adminOne(id));

// ── prices (ADM-6): base prices are commerce's /api/pricing/admin ──
export interface PriceList {
  sizes: Array<{ id: string; code: string; label: string; basePriceCents: number; additionalCopyCents: number; downloadPriceCents: number }>;
  mediums: Array<{ id: string; code: string; name: string; surface: string; surchargeCents: number }>;
  supplies: Array<{ id: string; sku: string; name: string; kind: string; priceCents: number; stock: number; active: boolean; kidsSafe: boolean }>;
}
export const priceList = () => apiGet<PriceList>('/api/pricing/admin');
export const patchPrice = (kind: 'sizes' | 'mediums' | 'supplies', id: string, body: Record<string, number | boolean>) => apiPatch(`/api/pricing/admin/${kind}/${id}`, body);
export interface Promo extends Omit<PromoCodeBody, 'expiresAt'> {
  id: string;
  usesCount: number;
  expiresAt: string | null;
}
export const promos = () => apiGet<Promo[]>('/api/admin/promos');
export const createPromo = (body: Partial<PromoCodeBody>) => apiPost<Promo>('/api/admin/promos', body);
export const setPromoActive = (id: string, active: boolean) => apiPatch<Promo>(`/api/admin/promos/${id}`, { active });

// ── orders (ADM-7) ──
export interface AdminOrderRow {
  id: string;
  number: string;
  email: string;
  status: string;
  totalCents: number;
  itemCount: number;
  createdAt: string;
}
export interface AdminOrderDetail {
  order: OrderDto;
  refundableCents: number;
  refundedCents: number;
  notes: Array<{ id: string; body: string; authorEmail: string | null; at: string }>;
  problems: Array<{ id: string; kind: string; description: string; status: string; at: string }>;
  events: Array<{ from: string | null; to: string; reason: string | null; at: string }>;
}
export const orders = (q: { q?: string; status?: string; page?: number }) => apiGet<Page<AdminOrderRow>>(`/api/admin/orders${qs(q)}`);
export const order = (number: string) => apiGet<AdminOrderDetail>(`/api/admin/orders/${encodeURIComponent(number)}`);
export const orderAction = (number: string, action: 'notes' | 'hold' | 'release' | 'refund' | 'reprint', body: unknown) => apiPost(`/api/admin/orders/${encodeURIComponent(number)}/${action}`, body);

// ── ADM-7 print package (print file at canvas size, colour guide, packing slip, ZIP) ──
export type { AdminPrintPackage };
export const printPackage = (number: string) => apiGet<AdminPrintPackage>(`/api/admin/orders/${encodeURIComponent(number)}/package`);
export const renderItemFiles = (number: string, itemId: string) => apiPost<{ queued: true }>(`/api/admin/orders/${encodeURIComponent(number)}/items/${encodeURIComponent(itemId)}/render`);

/**
 * Downloads a staff-only file (cookie auth) and saves it under the server's filename. Fetching first (instead of a
 * plain link) turns "not ready yet" into an ApiError the screen can show, rather than a JSON page.
 */
export async function downloadFile(href: string): Promise<string> {
  const res = await fetch(href, { credentials: 'include' });
  if (!res.ok) {
    const e = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
    throw new ApiError(res.status, e.code ?? 'error', e.message ?? `${res.status} ${res.statusText}`);
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? href.split('/').pop() ?? 'download';
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return name;
}

// ── settings (owner) ──
export interface SettingView {
  key: string;
  value: string | number | boolean;
  isDefault: boolean;
  definition: { group: string; label: string; description: string; type: 'integer' | 'boolean' | 'text'; default: unknown; min?: number; max?: number };
}
export const settings = () => apiGet<SettingView[]>('/api/admin/settings');
export const putSetting = (key: string, value: unknown) => apiPut<SettingView>(`/api/admin/settings/${key}`, { value });

// ── audit (ADM-10) and pipeline runs (SEED-4) ──
export const audit = (q: { action?: string; subjectId?: string; before?: string }) => apiGet<{ items: AuditRow[]; nextBefore: string | null }>(`/api/admin/audit${qs(q)}`);
export interface SeedRunRow {
  id: string;
  scope: string;
  status: string;
  costCents: number;
  costCapCents: number;
  startedAt: string;
  finishedAt: string | null;
  report: { totals?: { loaded: number; skipped: number; failed: number; candidatesGenerated: number; candidatesPassed: number } } | null;
}
export const seedRuns = () => apiGet<SeedRunRow[]>('/api/admin/seed-runs');

// ── customer review moderation (CAT-10; catalog-gate's endpoints) ──
export const reviewModeration = (status = 'pending', page = 1) =>
  apiGet<{ items: ReviewModerationItem[]; total: number; page: number; pageSize: number }>(`${CATALOG_ROUTES.reviewModeration}${qs({ status, page })}`);
export const decideReview = (id: string, decision: 'approve' | 'reject', note?: string) => apiPost(CATALOG_ROUTES.reviewDecision(id), { decision, note });
