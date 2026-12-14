import { isSafeRedirectPath, type AddCartItemRequest, type AddOnPick, type CartDto, type CartLine, type CollectionAudience, type ConfigSelection, type KitType, type QuoteRequest } from '@bb/contracts';

/**
 * Order builder logic (design page): steps, deep-link state, extras quantities, extra scenes and the
 * "use your own photo" round trip. Pure functions, no React and no prices: every amount shown comes from the
 * server (quote per scene, cart preview for the whole order). Tested in builderLogic.test.ts.
 */

export const STEPS = [
  { id: 'size', label: 'Delivery & size' },
  { id: 'medium', label: 'Medium' },
  { id: 'extras', label: 'Supplies & extras' },
  { id: 'more', label: 'Add more' },
  { id: 'review', label: 'Review' },
] as const;
export type StepId = (typeof STEPS)[number]['id'];

export const STEP_PARAM = 'step';
/** Extra scenes per order on top of the one on this page (bulk add takes 10 lines). */
export const MAX_EXTRA_SCENES = 5;

export function isStepId(v: string | null | undefined): v is StepId {
  return STEPS.some((s) => s.id === v);
}

export function stepIndex(id: StepId): number {
  return STEPS.findIndex((s) => s.id === id);
}

/** `?step=` from the URL; anything unknown is the first step. */
export function parseStep(params: URLSearchParams): StepId {
  const v = params.get(STEP_PARAM);
  return isStepId(v) ? v : 'size';
}

export function nextStep(id: StepId): StepId | null {
  const i = stepIndex(id);
  return i < STEPS.length - 1 ? STEPS[i + 1].id : null;
}

export function prevStep(id: StepId): StepId | null {
  const i = stepIndex(id);
  return i > 0 ? STEPS[i - 1].id : null;
}

// ─── Deep-linkable selection (`/designs/:slug?step=extras&size=8x10&medium=…&x=id:2,id:1&xs=1`) ─────────────

const KITS: KitType[] = ['outline_only', 'full_kit', 'download'];

/** "id:2,id2:1" -> picks. Malformed parts are ignored (invalid params never break the page; purchase.md §1). */
export function parseAddOns(v: string | null): AddOnPick[] {
  if (!v) return [];
  const out: AddOnPick[] = [];
  for (const part of v.split(',').slice(0, 20)) {
    const [id, q] = part.split(':');
    const qty = q === undefined ? 1 : Math.floor(Number(q));
    if (!id || id.length > 64 || !Number.isFinite(qty) || qty < 1 || out.some((p) => p.id === id)) continue;
    out.push({ id, qty: Math.min(qty, 20) });
  }
  return out;
}

export function serialiseAddOns(picks: AddOnPick[]): string {
  return picks.map((p) => `${p.id}:${p.qty}`).join(',');
}

/** Quote request from the URL (the old configurator's size / medium / kit / copies params still work). */
export function requestFromParams(params: URLSearchParams): QuoteRequest {
  const r: QuoteRequest = {};
  const size = params.get('size');
  const medium = params.get('medium');
  const kit = params.get('kit');
  const copies = Number(params.get('copies'));
  const set = Number(params.get('set'));
  const xs = Number(params.get('xs'));
  if (size) r.sizeId = size.slice(0, 64);
  if (medium) r.mediumId = medium.slice(0, 64);
  if (kit && (KITS as string[]).includes(kit)) r.kitType = kit as KitType;
  if (Number.isInteger(copies) && copies >= 1) r.copies = Math.min(copies, 1000);
  if (set === 12 || set === 24) r.supplySet = set;
  const addOns = parseAddOns(params.get('x'));
  if (addOns.length) r.addOns = addOns;
  if (Number.isInteger(xs) && xs >= 1) r.extraSupplySets = Math.min(xs, 10);
  return r;
}

/** Writes the selection into the URL params, keeping everything else (and the step). */
export function writeSelectionParams(params: URLSearchParams, sel: ConfigSelection): URLSearchParams {
  const out = new URLSearchParams(params);
  out.set('size', sel.sizeId);
  out.set('kit', sel.kitType);
  if (sel.mediumId) out.set('medium', sel.mediumId);
  else out.delete('medium');
  if (sel.kitType === 'download') out.delete('copies');
  else out.set('copies', String(sel.copies));
  if (sel.kitType === 'full_kit' && sel.supplySet) out.set('set', String(sel.supplySet));
  else out.delete('set');
  const picks = sel.addOns ?? [];
  if (picks.length) out.set('x', serialiseAddOns(picks));
  else out.delete('x');
  if ((sel.extraSupplySets ?? 0) > 0) out.set('xs', String(sel.extraSupplySets));
  else out.delete('xs');
  return out;
}

/** The request that re-quotes a selection with one patch (the touched field wins on the server). */
export function quoteRequestFrom(sel: ConfigSelection | null, patch: QuoteRequest = {}): QuoteRequest {
  const base: QuoteRequest = sel
    ? { sizeId: sel.sizeId, mediumId: sel.mediumId, kitType: sel.kitType, supplySet: sel.supplySet, copies: sel.copies, addOns: sel.addOns ?? [], extraSupplySets: sel.extraSupplySets ?? 0 }
    : {};
  return { ...base, ...patch };
}

// ─── Extras ────────────────────────────────────────────────────────────────────

/** New picks with one extra set to `qty` (0 removes it). Order is kept; a new extra goes last. */
export function setAddOnQty(picks: AddOnPick[], id: string, qty: number): AddOnPick[] {
  const n = Math.max(0, Math.floor(qty));
  const has = picks.some((p) => p.id === id);
  if (n === 0) return picks.filter((p) => p.id !== id);
  return has ? picks.map((p) => (p.id === id ? { ...p, qty: n } : p)) : [...picks, { id, qty: n }];
}

export function qtyOf(picks: AddOnPick[] | undefined, id: string): number {
  return picks?.find((p) => p.id === id)?.qty ?? 0;
}

/** "1 extra supply set · Frame, 8 x 10 x 2 · Apron" for a cart line or order item (labels only, no prices). */
export function extrasSummary(line: { addOns: Array<{ name: string; qty: number }>; extraSupplySets: number }): string {
  const parts = [
    ...(line.extraSupplySets > 0 ? [`${line.extraSupplySets} extra supply ${line.extraSupplySets === 1 ? 'set' : 'sets'}`] : []),
    ...line.addOns.map((a) => `${a.name}${a.qty > 1 ? ` x ${a.qty}` : ''}`),
  ];
  return parts.join(' · ');
}

// ─── Cart lines ───────────────────────────────────────────────────────────────

export function toCartLine(designId: string, sel: ConfigSelection): AddCartItemRequest {
  return {
    designId,
    sizeId: sel.sizeId,
    mediumId: sel.mediumId,
    kitType: sel.kitType,
    supplySet: sel.kitType === 'full_kit' ? sel.supplySet : null,
    copies: sel.kitType === 'download' ? 1 : sel.copies,
    addOnIds: [],
    addOns: sel.kitType === 'download' ? [] : (sel.addOns ?? []),
    extraSupplySets: sel.kitType === 'full_kit' ? (sel.extraSupplySets ?? 0) : 0,
    destination: 0,
  };
}

// ─── Extra scenes ("Add another scene") ─────────────────────────────────────────

export interface SceneDesign {
  id: string;
  slug: string;
  title: string;
  audience: CollectionAudience;
  previewUrl: string | null;
}

export interface SceneDraft {
  design: SceneDesign;
  /** The server-normalised selection from the scene's last quote; null until it has been quoted. */
  selection: ConfigSelection | null;
}

/**
 * CAT-7: Kids and Couples are never mixed in one picker or one order built here. A kids design page only offers
 * kids scenes and a couples page only couples scenes.
 */
export function pickerAudience(primary: CollectionAudience): CollectionAudience {
  return primary === 'kids' ? 'kids' : 'couples';
}

export type SceneRefusal = 'same_as_this_design' | 'already_added' | 'other_audience' | 'too_many';

export function canAddScene(primary: SceneDesign, scenes: SceneDraft[], candidate: SceneDesign): { ok: true } | { ok: false; reason: SceneRefusal } {
  if (candidate.id === primary.id) return { ok: false, reason: 'same_as_this_design' };
  if (scenes.some((s) => s.design.id === candidate.id)) return { ok: false, reason: 'already_added' };
  if (pickerAudience(candidate.audience) !== pickerAudience(primary.audience)) return { ok: false, reason: 'other_audience' };
  if (scenes.length >= MAX_EXTRA_SCENES) return { ok: false, reason: 'too_many' };
  return { ok: true };
}

export const SCENE_REFUSAL_TEXT: Record<SceneRefusal, string> = {
  same_as_this_design: 'This is the design you are ordering. Change its copies instead.',
  already_added: 'Already in this order.',
  other_audience: 'Kids and couples designs are ordered separately.',
  too_many: `Up to ${MAX_EXTRA_SCENES} more scenes per order. Add these, then start another.`,
};

/** Every line the builder will add: this design first, then each quoted extra scene. */
export function orderLines(primaryId: string, primary: ConfigSelection | null, scenes: SceneDraft[]): AddCartItemRequest[] {
  const lines: AddCartItemRequest[] = [];
  if (primary) lines.push(toCartLine(primaryId, primary));
  for (const s of scenes) if (s.selection) lines.push(toCartLine(s.design.id, s.selection));
  return lines;
}

/** Lines of a server preview split into what this builder adds now and what was already in the cart. */
export function splitPreview(preview: CartDto): { adding: CartLine[]; inCart: CartLine[] } {
  return { adding: preview.lines.filter((l) => l.draft), inCart: preview.lines.filter((l) => !l.draft) };
}

// ─── Session persistence (scenes survive a reload and the photo round trip) ────

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const scenesKey = (designId: string) => `bb_order_scenes:${designId}`;

export function saveScenes(store: KeyValueStore, designId: string, scenes: SceneDraft[]): void {
  try {
    if (scenes.length) store.setItem(scenesKey(designId), JSON.stringify(scenes.slice(0, MAX_EXTRA_SCENES)));
    else store.removeItem(scenesKey(designId));
  } catch {
    /* storage full or blocked: scenes just don't survive a reload */
  }
}

export function loadScenes(store: KeyValueStore, designId: string): SceneDraft[] {
  try {
    const raw = store.getItem(scenesKey(designId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s): s is SceneDraft => !!s && typeof s === 'object' && typeof (s as SceneDraft).design?.id === 'string' && typeof (s as SceneDraft).design?.title === 'string')
      .slice(0, MAX_EXTRA_SCENES);
  } catch {
    return [];
  }
}

export function clearScenes(store: KeyValueStore, designId: string): void {
  try {
    store.removeItem(scenesKey(designId));
  } catch {
    /* ignore */
  }
}

/** "Use your own photo": where to come back to once the custom outline is in the cart. */
export interface OrderReturn {
  path: string;
  designId: string;
  title: string;
}

const RETURN_KEY = 'bb_order_return';

export function setOrderReturn(store: KeyValueStore, ret: OrderReturn): void {
  if (!isSafeRedirectPath(ret.path)) return;
  try {
    store.setItem(RETURN_KEY, JSON.stringify(ret));
  } catch {
    /* ignore */
  }
}

/** The pending return, if any and if safe to navigate to (M1-F09: only same-site paths). */
export function readOrderReturn(store: KeyValueStore): OrderReturn | null {
  try {
    const raw = store.getItem(RETURN_KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as Partial<OrderReturn>;
    if (typeof r.path !== 'string' || !isSafeRedirectPath(r.path) || typeof r.designId !== 'string') return null;
    return { path: r.path, designId: r.designId, title: typeof r.title === 'string' ? r.title.slice(0, 200) : 'your order' };
  } catch {
    return null;
  }
}

export function clearOrderReturn(store: KeyValueStore): void {
  try {
    store.removeItem(RETURN_KEY);
  } catch {
    /* ignore */
  }
}

/** The path to come back to: this page at the "Add more" step. */
export function returnPathFor(pathname: string, params: URLSearchParams): string {
  const p = new URLSearchParams(params);
  p.set(STEP_PARAM, 'more');
  return `${pathname}?${p}`;
}
