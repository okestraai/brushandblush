import type { AdminDesignRow, AdminKit, AdminKitInput, BundleKind, BundleStatus, Pairing } from '@bb/contracts';
import type { BadgeTone } from '@bb/ui';

/** BUN-7 kit editor helpers. Pure, so the rules the curator sees are unit-tested (lib/kits.test.ts). */

export type KitDesign = AdminKit['designs'][number];
export type KitPairing = Exclude<Pairing, 'not_applicable'>;

export const KIT_SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** "Milestones & Memories!" -> "milestones-and-memories". Max 80 characters (AdminKitInput.slug). */
export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

export const PAIRING_LABELS: Record<KitPairing | 'mixed', string> = {
  woman_man: 'Woman & man',
  two_women: 'Two women',
  two_men: 'Two men',
  mixed: 'Mixed',
};

/** Kit pairing (null = mixed) or a design's pairing in words. */
export function pairingLabel(p: Pairing | null): string {
  if (p === null) return PAIRING_LABELS.mixed;
  if (p === 'not_applicable') return 'Not applicable';
  return PAIRING_LABELS[p];
}

export const KIT_KIND_LABELS: Record<BundleKind, string> = { couples: 'Couples kits', group: 'Group kits' };

export function kitStatusTone(s: BundleStatus): BadgeTone {
  if (s === 'published') return 'success';
  if (s === 'hidden') return 'warning';
  return 'neutral';
}

/**
 * BUN-2: the kit sizes a shopper can pick for a couples kit: every even number from 2 up to the number of
 * published designs (a smaller size takes the first N in curator order). Group kits have no sizes.
 */
export function kitSizes(kind: BundleKind, designs: Array<Pick<KitDesign, 'status'>>): number[] {
  if (kind !== 'couples') return [];
  const live = designs.filter((d) => d.status === 'published').length;
  const out: number[] = [];
  for (let n = 2; n <= live; n += 2) out.push(n);
  return out;
}

/** "Shoppers can pick 2, 4 or 6 designs: the first N in this order." */
export function kitSizeText(kind: BundleKind, designs: Array<Pick<KitDesign, 'status'>>): string {
  if (kind === 'group') return 'Shoppers enter the number of people; everyone paints from the same designs.';
  const sizes = kitSizes(kind, designs);
  if (sizes.length === 0) return 'Add at least 2 published designs so shoppers can pick a kit size.';
  if (sizes.length === 1) return `Shoppers get all ${sizes[0]} designs.`;
  const list = `${sizes.slice(0, -1).join(', ')} or ${sizes[sizes.length - 1]}`;
  return `Shoppers can pick ${list} designs: the first N in this order.`;
}

export interface KitDraft {
  name: string;
  slug: string;
  description: string;
  kind: BundleKind;
  pairing: KitPairing | null;
  status: BundleStatus;
  sortOrder: string;
  discountPct: string;
  designs: KitDesign[];
}

export function emptyDraft(): KitDraft {
  return { name: '', slug: '', description: '', kind: 'couples', pairing: 'woman_man', status: 'draft', sortOrder: '0', discountPct: '', designs: [] };
}

export function draftFromKit(k: AdminKit): KitDraft {
  return {
    name: k.name,
    slug: k.slug,
    description: k.description,
    kind: k.kind,
    pairing: k.pairing === 'not_applicable' ? null : k.pairing,
    status: k.status,
    sortOrder: String(k.sortOrder),
    discountPct: k.discountPct === null ? '' : String(k.discountPct),
    designs: k.designs,
  };
}

export function designFromRow(r: AdminDesignRow): KitDesign {
  return { id: r.id, slug: r.slug, title: r.title, status: r.retiredAt ? 'retired' : r.status, categorySlug: r.category ?? '', pairing: r.pairing, previewUrl: r.previewUrl };
}

export interface Hint {
  tone: 'warning' | 'danger';
  text: string;
}

/** Field errors that block saving at all (mirrors AdminKitInput). */
export function fieldErrors(d: KitDraft): Partial<Record<'name' | 'slug' | 'description' | 'sortOrder' | 'discountPct' | 'designs', string>> {
  const e: ReturnType<typeof fieldErrors> = {};
  const name = d.name.trim();
  if (name.length < 2 || name.length > 80) e.name = 'Between 2 and 80 characters.';
  const slug = d.slug.trim();
  if (slug.length < 2 || slug.length > 80) e.slug = 'Between 2 and 80 characters.';
  else if (!KIT_SLUG_RE.test(slug)) e.slug = 'Lowercase letters, numbers and dashes.';
  if (d.description.trim().length > 600) e.description = 'At most 600 characters.';
  if (!/^\d+$/.test(d.sortOrder.trim()) || Number(d.sortOrder) > 10_000) e.sortOrder = 'A whole number from 0 to 10000.';
  if (d.discountPct.trim() !== '' && (!/^\d+$/.test(d.discountPct.trim()) || Number(d.discountPct) > 50)) e.discountPct = 'A whole number from 0 to 50, or blank for the tiers.';
  if (d.designs.length === 0) e.designs = 'Add at least one design.';
  else if (d.designs.length > 30) e.designs = 'At most 30 designs.';
  return e;
}

/**
 * BUN-2 / BUN-7: problems a curator should see before saving. The server's `warnings` remain the source of truth after
 * save; these mirror them (and its publish rule) so the editor reacts as designs move.
 */
export function kitHints(d: Pick<KitDraft, 'kind' | 'pairing' | 'designs'>): Hint[] {
  const out: Hint[] = [];
  const live = d.designs.filter((x) => x.status === 'published').length;
  const notLive = d.designs.length - live;
  if (notLive) out.push({ tone: 'warning', text: `${notLive} ${notLive === 1 ? 'design is' : 'designs are'} not published; shoppers won't see ${notLive === 1 ? 'it' : 'them'}.` });
  if (d.kind === 'couples' && live % 2 === 1) out.push({ tone: 'warning', text: `Odd number of designs (${live}). Couples kits need an even number; the last one is left out of the largest kit size.` });
  if (live < 2) out.push({ tone: 'warning', text: 'A kit needs at least 2 published designs.' });
  if (d.kind === 'couples' && d.pairing && d.designs.some((x) => x.pairing !== d.pairing)) out.push({ tone: 'warning', text: "Some designs don't match the kit's pairing." });
  return out;
}

/** Mirrors the server's publish rule (kit_not_publishable): null when the kit can be published. */
export function publishBlocker(d: Pick<KitDraft, 'kind' | 'designs'>): string | null {
  const live = d.designs.filter((x) => x.status === 'published').length;
  if (live !== d.designs.length) return 'Publish every design in the kit first, or remove the unpublished ones.';
  if (live < 2) return 'A kit needs at least 2 published designs.';
  if (d.kind === 'couples' && live % 2 === 1) return 'Couples kits need an even number of designs (BUN-2).';
  return null;
}

/** The body for POST /api/admin/kits (and PATCH, which takes the same fields; designIds replaces the ordered list). */
export function draftToInput(d: KitDraft): AdminKitInput {
  return {
    slug: d.slug.trim(),
    name: d.name.trim(),
    description: d.description.trim(),
    kind: d.kind,
    pairing: d.kind === 'couples' ? d.pairing : null,
    status: d.status,
    sortOrder: Number(d.sortOrder.trim() || '0'),
    discountPct: d.discountPct.trim() === '' ? null : Number(d.discountPct.trim()),
    designIds: d.designs.map((x) => x.id),
  };
}

/** Move one item up (-1) or down (+1); out-of-range moves return the list unchanged. */
export function moveItem<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const to = index + delta;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return list;
  const next = list.slice();
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** Appends designs not already in the kit, keeping curator order. */
export function addDesigns(list: KitDesign[], add: KitDesign[]): KitDesign[] {
  const seen = new Set(list.map((d) => d.id));
  const out = list.slice();
  for (const d of add) {
    if (seen.has(d.id)) continue;
    seen.add(d.id);
    out.push(d);
  }
  return out;
}

/** Couples first, then group; server order (sortOrder, name) within each. */
export function groupKits(kits: AdminKit[]): Array<{ kind: BundleKind; label: string; kits: AdminKit[] }> {
  return (['couples', 'group'] as const).map((kind) => ({ kind, label: KIT_KIND_LABELS[kind], kits: kits.filter((k) => k.kind === kind) }));
}

/** Words for the API's kit error codes (the server message is shown when there is one). */
export function kitErrorText(code: string, message: string): string {
  if (message && !/^\d{3} /.test(message)) return message;
  if (code === 'slug_taken') return 'Another kit already uses that web address.';
  if (code === 'couples_only') return 'Kits hold couples designs only (no kids designs, no custom outlines).';
  if (code === 'kit_not_publishable') return 'This kit cannot be published yet. Save it as a draft and fix the warnings.';
  return 'Could not save the kit.';
}
