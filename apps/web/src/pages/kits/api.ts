import { useEffect, useRef, useState } from 'react';
import { KIT_ROUTES, type AddKitRequest, type CartDto, type KitDetail, type KitListQuery, type KitQuote, type KitQuoteRequest, type KitSummary } from '@bb/contracts';
import { HttpError, http } from '../../lib/http';

/** Kits data access (BUN-1..6). Every price comes from the server in integer cents. */
export const kitsApi = {
  list: (q: KitListQuery = {}) => {
    const p = new URLSearchParams();
    if (q.kind) p.set('kind', q.kind);
    if (q.pairing) p.set('pairing', q.pairing);
    if (q.category) p.set('category', q.category);
    const qs = p.toString();
    return http<KitSummary[]>(`${KIT_ROUTES.list}${qs ? `?${qs}` : ''}`);
  },
  detail: (slug: string) => http<KitDetail>(KIT_ROUTES.detail(slug)),
  forDesign: (designId: string) => http<KitSummary[]>(KIT_ROUTES.forDesign(designId)),
  quote: (body: Partial<KitQuoteRequest>) => http<KitQuote>(KIT_ROUTES.quote, { method: 'POST', json: body }),
  addToCart: (body: Partial<AddKitRequest>) => http<CartDto>(KIT_ROUTES.addToCart, { method: 'POST', json: body }),
};

export interface KitQuoteState {
  quote: KitQuote | null;
  pending: boolean;
  error: HttpError | Error | null;
}

/**
 * Re-quotes whenever `request` changes (light debounce, latest answer wins). `null` = nothing to quote yet
 * (e.g. fewer than two designs in the tray). The last good quote stays on screen while the next one loads.
 */
export function useKitQuote(request: Partial<KitQuoteRequest> | null, debounceMs = 180): KitQuoteState {
  const [state, setState] = useState<KitQuoteState>({ quote: null, pending: request !== null, error: null });
  const seq = useRef(0);
  const key = request ? JSON.stringify(request) : null;
  useEffect(() => {
    const n = ++seq.current;
    if (!key) {
      setState({ quote: null, pending: false, error: null });
      return;
    }
    setState((s) => ({ ...s, pending: true }));
    const t = window.setTimeout(() => {
      kitsApi.quote(JSON.parse(key) as Partial<KitQuoteRequest>).then(
        (quote) => n === seq.current && setState({ quote, pending: false, error: null }),
        (error: Error) => n === seq.current && setState((s) => ({ ...s, pending: false, error })),
      );
    }, debounceMs);
    return () => window.clearTimeout(t);
  }, [key, debounceMs]);
  return state;
}

export const isEventsError = (e: unknown): boolean => e instanceof HttpError && e.code === 'events_form_required';
export const isKitsOff = (e: unknown): boolean => e instanceof HttpError && e.code === 'kits_disabled';
