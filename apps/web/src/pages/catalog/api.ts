import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CATALOG_ROUTES,
  type CatalogNav,
  type DesignDetail,
  type DesignListResponse,
  type DesignSummary,
  type FilterOptions,
  type HomeResponse,
  type ReviewListResponse,
  type SharedWishlistDto,
  type SubmitReviewResponse,
  type WishlistDto,
  type WishlistShareResponse,
} from '@bb/contracts';

/** Catalog lane data access. Cookies carry auth; tokens never touch JS. */
export class ApiFailure extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { credentials: 'include', ...init, headers: { Accept: 'application/json', ...(init.headers ?? {}) } });
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
  if (!res.ok) throw new ApiFailure(res.status, body?.code ?? 'error', body?.message ?? res.statusText);
  return body as T;
}

export const catalogApi = {
  home: () => call<HomeResponse>(CATALOG_ROUTES.home),
  nav: () => call<CatalogNav>(CATALOG_ROUTES.nav),
  filters: () => call<FilterOptions>(CATALOG_ROUTES.filters),
  list: (params: URLSearchParams) => call<DesignListResponse>(`${CATALOG_ROUTES.designs}?${params}`),
  view: (slug: string, params: URLSearchParams) => call<DesignListResponse>(`${CATALOG_ROUTES.view(slug)}?${params}`),
  design: (slug: string) => call<DesignDetail>(CATALOG_ROUTES.design(slug)),
  similar: (slug: string) => call<DesignSummary[]>(CATALOG_ROUTES.similar(slug)),
  reviews: (slug: string, page = 1) => call<ReviewListResponse>(`${CATALOG_ROUTES.reviews(slug)}?page=${page}`),
  submitReview: (slug: string, form: FormData) => call<SubmitReviewResponse>(CATALOG_ROUTES.reviews(slug), { method: 'POST', body: form }),
  wishlist: () => call<WishlistDto>(CATALOG_ROUTES.wishlist),
  wishlistAdd: (designId: string) => call<WishlistDto>(CATALOG_ROUTES.wishlistItem(designId), { method: 'PUT' }),
  wishlistRemove: (designId: string) => call<WishlistDto>(CATALOG_ROUTES.wishlistItem(designId), { method: 'DELETE' }),
  share: (rotate = false) => call<WishlistShareResponse>(`${CATALOG_ROUTES.wishlistShare}${rotate ? '?rotate=1' : ''}`, { method: 'POST' }),
  unshare: () => call<void>(CATALOG_ROUTES.wishlistShare, { method: 'DELETE' }),
  sharedWishlist: (token: string) => call<SharedWishlistDto>(CATALOG_ROUTES.sharedWishlist(token)),
};

export type AsyncState<T> = { status: 'loading'; data: T | null } | { status: 'ready'; data: T } | { status: 'error'; data: T | null; error: ApiFailure | Error };

/** Loads `fn` whenever `key` changes. Keeps the previous data while reloading (listing spec: no skeleton flash). */
export function useAsync<T>(fn: () => Promise<T>, key: string): AsyncState<T> & { reload: () => void } {
  const [state, setState] = useState<AsyncState<T>>({ status: 'loading', data: null });
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    let live = true;
    setState((s) => ({ status: 'loading', data: s.data }));
    fnRef.current().then(
      (data) => live && setState({ status: 'ready', data }),
      (error: Error) => live && setState((s) => ({ status: 'error', data: s.data, error })),
    );
    return () => {
      live = false;
    };
  }, [key, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { ...state, reload };
}
