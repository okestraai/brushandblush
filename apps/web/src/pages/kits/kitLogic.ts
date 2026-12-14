import { isChildLine, isParentLine, type BundleKitType, type CartLine, type KitQuote, type KitQuoteRequest, type KitSummary, type OrderItemDto } from '@bb/contracts';

/*
 * Kits (BUN-1..6): pure helpers for the kit pages, the build-your-own tray, the cart, checkout and order views.
 * No data access and no pricing: every price is the server's (KitQuote / CartDto).
 */

/** Fallbacks until the first quote answers (the server's settings win: quote.maxHeadCount / quote.maxDesigns). */
export const DEFAULT_MAX_HEAD_COUNT = 30;
export const DEFAULT_MAX_DESIGNS = 12;
export const MIN_BUNDLE_DESIGNS = 2;

export const PAIRING_LABEL: Record<string, string> = { woman_man: 'Woman & man', two_women: 'Two women', two_men: 'Two men' };

/** UI names for the kit formats (BUN-4: the API's `outline_only` is "Prints only" on kits). */
export const KIT_FORMAT_LABEL: Record<BundleKitType, string> = { full_kit: 'Full kit', outline_only: 'Prints only', download: 'Download' };
export const isArtOnly = (t: BundleKitType | string): boolean => t === 'outline_only' || t === 'download';

/** Format cards: what each format is, in one line (art-only formats say so plainly, BUN-4). */
export const KIT_FORMAT_NOTE: Record<BundleKitType, string> = {
  full_kit: 'Every print plus one shared supply set.',
  outline_only: 'Art only, no supplies. Printed and posted.',
  download: 'Art only, no supplies. PDF and PNG to print at home.',
};

/** "2 or 4 designs", "2, 4 or 6 designs" (BUN-2: couples kits come in even sizes). */
export function kitSizesLabel(sizes: number[]): string {
  const s = [...new Set(sizes)].sort((a, b) => a - b);
  if (s.length === 0) return '';
  if (s.length === 1) return `${s[0]} designs`;
  return `${s.slice(0, -1).join(', ')} or ${s[s.length - 1]} designs`;
}

/** Card sub-line: kit sizes for couples kits, the head-count range for group kits (BUN-3). */
export function kitCardSubtitle(kit: Pick<KitSummary, 'kind' | 'kitSizes' | 'designCount'>, maxHeadCount = DEFAULT_MAX_HEAD_COUNT): string {
  if (kit.kind === 'group') return `For groups of 2–${maxHeadCount}`;
  return kitSizesLabel(kit.kitSizes) || `${kit.designCount} designs`;
}

/** Card eyebrow: "Couples kit", "Couples kit · Two women", "Group kit". */
export function kitEyebrow(kit: Pick<KitSummary, 'kind' | 'pairing' | 'categorySlugs'>): string {
  if (kit.kind === 'group') return 'Group kit';
  const parts = ['Couples kit'];
  // Woman & man is the default couple; the pairing kits say who's in them, mixed kits say so.
  if (kit.pairing && kit.pairing !== 'woman_man' && PAIRING_LABEL[kit.pairing]) parts.push(PAIRING_LABEL[kit.pairing]);
  else if (kit.categorySlugs.length > 1) parts.push('Mixed');
  return parts.join(' · ');
}

/** "Save up to 20%" or null when the kit saves nothing (BUN-6). */
export function savingBadge(pct: number): string | null {
  return pct > 0 ? `Save up to ${Math.round(pct)}%` : null;
}

/**
 * The tier nudge under the tray (BUN-6): "Add 1 more design to save 15%". Null when there is no next tier, or the
 * next tier would go past the bundle's maximum.
 */
export function nextTierText(nextTier: KitQuote['nextTier'], count: number, maxDesigns = DEFAULT_MAX_DESIGNS): string | null {
  if (!nextTier) return null;
  const more = nextTier.from - count;
  if (more <= 0 || nextTier.from > maxDesigns) return null;
  return `Add ${more} more ${more === 1 ? 'design' : 'designs'} to save ${nextTier.pct}%`;
}

/** What the tray says before a quote is possible (BUN-5: two designs minimum). */
export function trayHint(count: number, maxDesigns = DEFAULT_MAX_DESIGNS): string {
  if (count === 0) return `Pick ${MIN_BUNDLE_DESIGNS} or more designs, from any category.`;
  if (count < MIN_BUNDLE_DESIGNS) return `Add ${MIN_BUNDLE_DESIGNS - count} more ${MIN_BUNDLE_DESIGNS - count === 1 ? 'design' : 'designs'} to make a bundle.`;
  if (count >= maxDesigns) return `That's the most for one bundle (${maxDesigns} designs).`;
  return `${count} designs chosen.`;
}

/** Add or remove a design from the tray, keeping the order chosen; adding past the maximum is a no-op. */
export function toggleTray<T extends { id: string }>(tray: T[], item: T, maxDesigns = DEFAULT_MAX_DESIGNS): T[] {
  if (tray.some((x) => x.id === item.id)) return tray.filter((x) => x.id !== item.id);
  if (tray.length >= maxDesigns) return tray;
  return [...tray, item];
}

/** Request fields from a resolved selection, so one change keeps everything else where the server left it. */
export function requestFromSelection(sel: KitQuote['selection']): Partial<KitQuoteRequest> {
  return {
    kitType: sel.kitType,
    sizeId: sel.sizeId,
    mediumId: sel.mediumId ?? undefined,
    supplySet: sel.supplySet,
    copiesEach: sel.copiesEach,
    kitSize: sel.kitSize ?? undefined,
    headCount: sel.headCount ?? undefined,
  };
}

/** Couples kit page: which designs the chosen kit size includes (the first N in curator order). */
export function includedDesignIds(designIds: string[], kitSize: number | null | undefined): Set<string> {
  return new Set(kitSize ? designIds.slice(0, kitSize) : designIds);
}

/* ── Cart, checkout and order lines ──────────────────────────────────────────────────────────── */

const pretty = (label: string) => label.replace(/(\d)\s*x\s*(\d)/gi, '$1 × $2');

/** Title of a top-level cart line: the kit name for kits and kit group packs, else the pack or design. */
export function cartLineTitle(line: Pick<CartLine, 'lineType' | 'kit' | 'headCount' | 'designTitle'>): string {
  if (line.lineType === 'bundle') return line.kit?.name ?? 'Your art bundle';
  if (line.lineType === 'group_pack') return line.kit?.name ?? `Group pack for ${line.headCount ?? ''}`.trim();
  return line.designTitle;
}

/** Sub-line of a kit or pack: "4 designs · 8 × 10 · Prints only" or "Group pack for 8 · 8 × 10 · Full kit · Watercolour". */
export function parentLineSummary(line: Pick<CartLine, 'lineType' | 'kit' | 'headCount' | 'sizeLabel' | 'kitType' | 'mediumName' | 'supplySet' | 'children'>): string {
  const format = line.lineType === 'bundle' ? (KIT_FORMAT_LABEL[line.kitType as BundleKitType] ?? line.kitType) : line.kitType === 'full_kit' ? 'Full kit' : 'Prints only';
  const lead = line.lineType === 'group_pack' ? (line.kit ? `Group pack for ${line.headCount}` : null) : `${line.children.length} ${line.children.length === 1 ? 'design' : 'designs'}`;
  // Prints only: the medium only decides the paper, so say that rather than implying supplies.
  const medium = line.kitType === 'download' || !line.mediumName ? null : line.kitType === 'outline_only' ? `paper for ${line.mediumName.toLowerCase()}` : line.mediumName;
  return [lead, pretty(line.sizeLabel), format, medium, line.kitType === 'full_kit' && line.supplySet ? `${line.supplySet} colours` : null]
    .filter(Boolean)
    .join(' · ');
}

/**
 * What a top-level cart line costs. Parent lines (kits, group packs) already carry the whole total, children
 * included, exactly as the server's subtotal counts them.
 */
export const cartLineTotal = (line: Pick<CartLine, 'lineTotalCents'>): number => line.lineTotalCents;

export const isKitLine = (line: Pick<CartLine, 'lineType'>): boolean => isParentLine(line.lineType);

/** Order views: top-level items only (children are listed under their kit or pack). */
export const topLevelItems = <T extends Pick<OrderItemDto, 'lineType'>>(items: T[]): T[] => items.filter((i) => !isChildLine(i.lineType));

export function orderItemTitle(item: Pick<OrderItemDto, 'lineType' | 'kitName' | 'designTitle'>): string {
  if (item.lineType === 'bundle') return item.kitName ?? 'Art bundle';
  if (item.lineType === 'group_pack') return item.kitName ?? 'Group pack';
  return item.designTitle;
}

/** Order item sub-line for a kit: "4 designs · 8 × 10 · Prints only". */
export function orderKitSummary(item: Pick<OrderItemDto, 'lineType' | 'sizeLabel' | 'kitType'>, childCount: number): string {
  const format = item.lineType === 'bundle' ? (KIT_FORMAT_LABEL[item.kitType as BundleKitType] ?? item.kitType) : item.kitType === 'full_kit' ? 'Full kit' : 'Prints only';
  const lead = item.lineType === 'group_pack' ? `Group pack, ${childCount} ${childCount === 1 ? 'design' : 'designs'}` : `${childCount} ${childCount === 1 ? 'design' : 'designs'}`;
  return [lead, pretty(item.sizeLabel), format].join(' · ');
}
