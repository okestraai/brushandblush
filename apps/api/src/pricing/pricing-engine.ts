import type {
  CollectionAudience,
  ConfigField,
  ConfigSelection,
  DetailLevel,
  InkProfile,
  KitType,
  QuoteAdjustment,
  QuoteOption,
  QuoteResponse,
} from '@bb/contracts';

/**
 * Pure pricing + compatibility engine (M3: CFG-1..7, DIG-1). No I/O: PricingService loads the catalog and
 * settings from the database (docs/pricing.md values, ADM-6 editable) and calls these functions, so the
 * worked examples in docs/pricing.md are unit-testable exactly.
 *
 *   shipped line = [outline(size) + additional copy(size) x (copies - 1) + surface(medium) x copies] x (1 - volume tier)
 *                + supply set x ceil(copies / copies-per-set) (Full kit) + custom surcharge (custom designs) + add-ons
 *   download     = download(size), or the custom download price for custom designs (always one copy)
 *
 * DECISIONS "Copies replace the Duet/Shared formats": there is no format; the volume tiers of a group pack apply
 * to any line with enough copies, and with the default 1 set per 2 copies a 2-copy Full kit has one set.
 */

export interface PricingSize {
  id: string;
  code: string;
  label: string;
  widthIn: number;
  heightIn: number;
  basePriceCents: number;
  downloadPriceCents: number;
  additionalCopyCents: number;
  isDefault: boolean;
  sortOrder: number;
}

export interface PricingMedium {
  id: string;
  code: string;
  name: string;
  surface: string;
  inkProfile: InkProfile;
  kidsSafe: boolean;
  surchargeCents: number;
  sortOrder: number;
}

export interface PricingSupply {
  id: string;
  mediumId: string | null;
  kind: 'supply_set' | 'add_on';
  name: string;
  sku: string;
  setSize: number | null;
  stock: number;
  priceCents: number;
  kidsSafe: boolean;
}

export interface PricingRule {
  sizeId: string | null;
  mediumId: string | null;
  detailLevel: DetailLevel | null;
  audience: CollectionAudience | null;
  /** Legacy (formats were replaced by copies); a non-null format never matches. */
  format: string | null;
  kitType: KitType | null;
  allowed: boolean;
  reasonCode: string;
  reason: string;
}

export interface PricingSettings {
  customSurchargeCents: number;
  customDownloadCents: number;
  /** Ascending by minCopies. */
  groupTiers: Array<{ minCopies: number; pct: number }>;
  copiesPerSupplySet: number;
  maxCopies: number;
}

export interface PricingCatalog {
  sizes: PricingSize[];
  mediums: PricingMedium[];
  supplies: PricingSupply[];
  rules: PricingRule[];
  settings: PricingSettings;
}

export interface PricingDesign {
  id: string;
  audience: CollectionAudience;
  detailLevel: DetailLevel;
  isCustom: boolean;
  /** Sizes the design supports (PRD §5: only sizes matching its aspect ratio are offered at all). */
  sizeIds: string[];
  recommendedMediumIds: string[];
}

export type Selection = ConfigSelection;

export interface Block {
  field: ConfigField;
  reasonCode: string;
  reason: string;
}

export const KIT_LABELS: Record<KitType, string> = { outline_only: 'Outline only', full_kit: 'Full kit', download: 'Download' };
export const SHARED_SHEET_HINT = 'One large sheet can be shared.';
const KIT_ORDER: KitType[] = ['outline_only', 'full_kit', 'download'];

export const INK_NOTES: Record<InkProfile, string | null> = {
  light_grey: 'Lines printed in light grey so they vanish under colour.',
  waterproof: 'Lines printed in waterproof ink.',
  standard: null,
};

/** DIG-3: recommended home-print paper per medium (print guide). */
export const PRINT_ON: Record<string, string> = {
  coloured_pencils: 'smooth heavyweight paper (100 lb cover)',
  crayons: 'heavyweight paper (80 lb cover or more)',
  markers: 'bleed-resistant marker paper',
  watercolour: 'cold-press watercolour paper, 140 lb (300 gsm), printed on a laser printer or at a print shop',
  acrylic: 'heavy mixed-media paper or canvas paper, printed on a laser printer',
};

// ─── Lookups ───────────────────────────────────────────────────────────────────

export const sizeById = (cat: PricingCatalog, id: string) => cat.sizes.find((s) => s.id === id || s.code === id);
export const mediumById = (cat: PricingCatalog, id: string | null | undefined) =>
  id ? cat.mediums.find((m) => m.id === id || m.code === id) : undefined;

/**
 * Supply sets offered for a medium. Kids designs only ever see washable, kids-safe sets (CFG-6: non-washable
 * sets are never listed). Other designs get the standard set where both exist.
 */
export function supplySetsFor(cat: PricingCatalog, design: PricingDesign, mediumId: string | null): PricingSupply[] {
  if (!mediumId) return [];
  const sets = cat.supplies.filter((s) => s.kind === 'supply_set' && s.mediumId === mediumId && s.setSize !== null);
  const bySize = new Map<number, PricingSupply>();
  for (const s of sets) {
    if (design.audience === 'kids' && !s.kidsSafe) continue;
    const current = bySize.get(s.setSize!);
    // Couples: prefer the standard (non-washable) set when both exist; kids: only washable ones reach here.
    if (!current || (design.audience !== 'kids' && current.kidsSafe && !s.kidsSafe)) bySize.set(s.setSize!, s);
  }
  return [...bySize.values()].sort((a, b) => a.setSize! - b.setSize!);
}

export function supplyFor(cat: PricingCatalog, design: PricingDesign, mediumId: string | null, setSize: number | null): PricingSupply | undefined {
  const sets = supplySetsFor(cat, design, mediumId);
  return sets.find((s) => s.setSize === setSize) ?? (setSize === null ? sets[0] : undefined);
}

// ─── Compatibility (CFG-2, CFG-6, FUL-5) ───────────────────────────────────────

function ruleMatches(rule: PricingRule, design: PricingDesign, sel: Selection): boolean {
  if (rule.allowed) return false;
  // Formats are gone (copies replace them): a legacy format rule never matches.
  if (rule.format !== null) return false;
  if (sel.kitType === 'download' && rule.mediumId !== null && rule.sizeId !== null) {
    // For a download the medium only changes the print-guide advice: surface/size rules (acrylic at 5 x 7,
    // 16 x 20 markers) don't apply. Detail-level and kids rules still do.
    return false;
  }
  if (rule.sizeId !== null && rule.sizeId !== sel.sizeId) return false;
  if (rule.mediumId !== null && rule.mediumId !== sel.mediumId) return false;
  if (rule.detailLevel !== null && rule.detailLevel !== design.detailLevel) return false;
  if (rule.audience !== null && rule.audience !== design.audience) return false;
  if (rule.kitType !== null && rule.kitType !== sel.kitType) return false;
  return true;
}

/** Which selection fields a rule constrains (design-intrinsic dimensions can't be changed by the customer). */
function ruleFields(rule: PricingRule): ConfigField[] {
  const f: ConfigField[] = [];
  if (rule.sizeId) f.push('size');
  if (rule.mediumId) f.push('medium');
  if (rule.kitType) f.push('kitType');
  return f;
}

export const SOLD_OUT_REASON = 'Sold out right now. Try Outline only';
export const EVENTS_FORM_REASON = 'For bigger groups, tell us about your event';

/** Supply sets a Full kit line needs: one per N copies, rounded up (docs/pricing.md: N = 2). */
export function supplySetsNeeded(settings: PricingSettings, copies: number): number {
  return Math.ceil(Math.max(1, copies) / Math.max(1, settings.copiesPerSupplySet));
}

/** Every reason the selection can't be bought, most specific first. Empty = valid. */
export function blocksFor(cat: PricingCatalog, design: PricingDesign, sel: Selection): Block[] {
  const blocks: Block[] = [];
  const size = sizeById(cat, sel.sizeId);
  if (!size || !design.sizeIds.includes(size.id)) {
    blocks.push({ field: 'size', reasonCode: 'size_not_offered', reason: "This size isn't offered for this design" });
  }
  if (sel.kitType !== 'download' && (!sel.mediumId || !mediumById(cat, sel.mediumId))) {
    blocks.push({ field: 'medium', reasonCode: 'medium_required', reason: 'Choose what you will colour with' });
  }
  if (sel.copies > cat.settings.maxCopies) blocks.push({ field: 'copies', reasonCode: 'events_form_required', reason: EVENTS_FORM_REASON });
  for (const rule of cat.rules) {
    if (ruleMatches(rule, design, sel)) {
      const fields = ruleFields(rule);
      for (const field of fields.length ? fields : (['size'] as ConfigField[])) blocks.push({ field, reasonCode: rule.reasonCode, reason: rule.reason });
    }
  }
  const medium = mediumById(cat, sel.mediumId);
  if (medium && design.audience === 'kids' && !medium.kidsSafe && !blocks.some((b) => b.field === 'medium')) {
    blocks.push({ field: 'medium', reasonCode: 'kids_washable_only', reason: 'Kids kits use washable, non-toxic supplies' });
  }
  if (sel.kitType === 'full_kit') {
    const sets = supplySetsFor(cat, design, sel.mediumId);
    const needed = supplySetsNeeded(cat.settings, sel.copies);
    if (sets.length === 0 || sets.every((s) => s.stock < needed)) {
      blocks.push({ field: 'kitType', reasonCode: 'supply_sold_out', reason: SOLD_OUT_REASON });
    } else {
      const chosen = sets.find((s) => s.setSize === sel.supplySet);
      if (!chosen) blocks.push({ field: 'supplySet', reasonCode: 'supply_set_not_offered', reason: "This set size isn't offered" });
      else if (chosen.stock < needed) blocks.push({ field: 'supplySet', reasonCode: 'supply_set_sold_out', reason: SOLD_OUT_REASON });
    }
  }
  return blocks;
}

// ─── Prices (CFG-3, DIG-1, docs/pricing.md) ────────────────────────────────────

export interface LinePrice {
  cents: number;
  breakdown: Array<{ label: string; cents: number }>;
  volumeDiscountPct: number;
  supplySets: number;
}

/** CFG-7 volume tier. Takes the best tier reached, so out-of-order admin settings (M34-F04) never shrink a bigger pack's discount. */
export function groupTierPct(settings: PricingSettings, copies: number): number {
  let pct = 0;
  for (const t of settings.groupTiers) if (copies >= t.minCopies) pct = Math.max(pct, t.pct);
  return pct;
}

/** The tier reached at `copies` (with the copy count where the next one starts) and the next tier up. */
export function tierInfo(settings: PricingSettings, copies: number): { volumeTier: { pct: number; from: number; to: number | null } | null; nextTier: { pct: number; from: number } | null } {
  const tiers = [...settings.groupTiers].filter((t) => t.pct > 0).sort((a, b) => a.minCopies - b.minCopies);
  const pct = groupTierPct(settings, copies);
  const reached = tiers.filter((t) => copies >= t.minCopies && t.pct === pct).pop();
  const next = tiers.find((t) => t.minCopies > copies && t.pct > pct);
  return {
    volumeTier: reached ? { pct, from: reached.minCopies, to: next ? next.minCopies - 1 : settings.maxCopies } : null,
    nextTier: next ? { pct: next.pct, from: next.minCopies } : null,
  };
}

/** Outline prints for N copies of one design at one size and medium, before any volume discount. */
export function printCents(size: PricingSize, medium: PricingMedium | undefined, copies: number): number {
  return size.basePriceCents + size.additionalCopyCents * (copies - 1) + (medium?.surchargeCents ?? 0) * copies;
}

/**
 * Price of a whole line (all copies). `tierCopies` overrides the copy count used for the volume tier
 * (a group pack's children share the pack's total).
 */
export function linePrice(cat: PricingCatalog, design: PricingDesign, sel: Selection, tierCopies?: number): LinePrice {
  const size = sizeById(cat, sel.sizeId);
  if (!size) throw new Error(`unknown size ${sel.sizeId}`);
  if (sel.kitType === 'download') {
    const cents = design.isCustom ? cat.settings.customDownloadCents : size.downloadPriceCents;
    return { cents, breakdown: [{ label: `Download, ${size.label}`, cents }], volumeDiscountPct: 0, supplySets: 0 };
  }
  const copies = Math.max(1, sel.copies);
  const medium = mediumById(cat, sel.mediumId);
  const lines: Array<{ label: string; cents: number }> = [{ label: `Outline, ${size.label}`, cents: size.basePriceCents }];
  if (copies > 1) lines.push({ label: `${copies - 1} more ${copies - 1 === 1 ? 'copy' : 'copies'}`, cents: size.additionalCopyCents * (copies - 1) });
  if (medium && medium.surchargeCents > 0) lines.push({ label: `${medium.surface}${copies > 1 ? ` x ${copies}` : ''}`, cents: medium.surchargeCents * copies });
  const pct = groupTierPct(cat.settings, tierCopies ?? copies);
  if (pct > 0) {
    const print = printCents(size, medium, copies);
    lines.push({ label: `Group discount (${pct}% off prints)`, cents: -(print - Math.round((print * (100 - pct)) / 100)) });
  }
  let supplySets = 0;
  if (sel.kitType === 'full_kit') {
    const supply = supplyFor(cat, design, medium?.id ?? null, sel.supplySet);
    if (supply) {
      supplySets = supplySetsNeeded(cat.settings, copies);
      lines.push({ label: `${supply.name}${supplySets > 1 ? ` x ${supplySets}` : ''}`, cents: supply.priceCents * supplySets });
    }
  }
  if (design.isCustom) lines.push({ label: 'Custom outline', cents: cat.settings.customSurchargeCents });
  for (const id of new Set(sel.addOnIds)) {
    const addOn = cat.supplies.find((s) => s.id === id && s.kind === 'add_on');
    if (addOn) lines.push({ label: addOn.name, cents: addOn.priceCents });
  }
  return { cents: lines.reduce((n, l) => n + l.cents, 0), breakdown: lines, volumeDiscountPct: pct, supplySets };
}

// ─── Defaults and auto-adjust (purchase.md §1, §3.3) ───────────────────────────

const isValid = (cat: PricingCatalog, design: PricingDesign, sel: Selection) => blocksFor(cat, design, sel).length === 0;

function offeredSizes(cat: PricingCatalog, design: PricingDesign): PricingSize[] {
  return cat.sizes.filter((s) => design.sizeIds.includes(s.id)).sort((a, b) => a.sortOrder - b.sortOrder);
}

function mediumPreference(cat: PricingCatalog, design: PricingDesign): PricingMedium[] {
  const sorted = [...cat.mediums].sort((a, b) => a.sortOrder - b.sortOrder);
  const rec = design.recommendedMediumIds.map((id) => sorted.find((m) => m.id === id)).filter((m): m is PricingMedium => !!m);
  const pencils = sorted.filter((m) => m.code === 'coloured_pencils');
  const seen = new Set<string>();
  return [...rec, ...pencils, ...sorted].filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));
}

/** Candidate values for a field, nearest first, given the current value. */
function candidates(cat: PricingCatalog, design: PricingDesign, field: ConfigField, sel: Selection): Array<Partial<Selection>> {
  switch (field) {
    case 'size': {
      const sizes = offeredSizes(cat, design);
      const current = sizeById(cat, sel.sizeId);
      const idx = current ? sizes.findIndex((s) => s.id === current.id) : -1;
      if (idx === -1) {
        const area = (s: PricingSize) => s.widthIn * s.heightIn;
        const target = current ? area(current) : 80;
        return [...sizes].sort((a, b) => Math.abs(area(a) - target) - Math.abs(area(b) - target) || area(b) - area(a)).map((s) => ({ sizeId: s.id }));
      }
      // Next larger first, then smaller.
      return [...sizes.slice(idx + 1), ...sizes.slice(0, idx).reverse()].map((s) => ({ sizeId: s.id }));
    }
    case 'medium':
      return mediumPreference(cat, design)
        .filter((m) => m.id !== sel.mediumId)
        .map((m) => ({ mediumId: m.id }));
    case 'supplySet': {
      const needed = supplySetsNeeded(cat.settings, sel.copies);
      const sets = supplySetsFor(cat, design, sel.mediumId).filter((s) => s.setSize !== sel.supplySet && s.stock >= needed);
      return [...sets.map((s) => ({ supplySet: s.setSize as 12 | 24 })), { kitType: 'outline_only' as const, supplySet: null }];
    }
    case 'kitType':
      return sel.kitType === 'full_kit' ? [{ kitType: 'outline_only', supplySet: null }] : [{ kitType: 'outline_only' }, { kitType: 'download' }];
    case 'copies':
      return [{ copies: cat.settings.maxCopies }];
    default:
      return [];
  }
}

function tidy(cat: PricingCatalog, design: PricingDesign, sel: Selection): Selection {
  // M34-F05: an add-on is charged once per line, however often its id is sent.
  const out = { ...sel, addOnIds: [...new Set(sel.addOnIds)] };
  if (out.kitType !== 'full_kit') out.supplySet = null;
  else if (out.supplySet === null) {
    const sets = supplySetsFor(cat, design, out.mediumId);
    out.supplySet = ((sets.find((s) => s.stock > 0) ?? sets[0])?.setSize ?? 12) as 12 | 24;
  }
  if (out.kitType === 'download') {
    out.addOnIds = [];
    out.copies = 1;
  }
  out.copies = Math.max(1, out.copies);
  return out;
}

const FIELD_NAMES: Record<ConfigField, string> = { kitType: 'Delivery', size: 'Size', medium: 'Medium', supplySet: 'Supply set', copies: 'Copies' };

export function fieldValue(sel: Selection, field: ConfigField): string | null {
  switch (field) {
    case 'size':
      return sel.sizeId;
    case 'medium':
      return sel.mediumId;
    case 'kitType':
      return sel.kitType;
    case 'supplySet':
      return sel.supplySet === null ? null : String(sel.supplySet);
    case 'copies':
      return String(sel.copies);
  }
}

function valueLabel(cat: PricingCatalog, field: ConfigField, sel: Selection): string {
  switch (field) {
    case 'size':
      return sizeById(cat, sel.sizeId)?.label ?? sel.sizeId;
    case 'medium':
      return mediumById(cat, sel.mediumId)?.name ?? 'none';
    case 'kitType':
      return KIT_LABELS[sel.kitType];
    case 'supplySet':
      return sel.supplySet ? `${sel.supplySet} colours` : 'none';
    default:
      return String(sel.copies);
  }
}

/**
 * §3.3: the field the customer just touched wins; any other field that became invalid moves to its nearest
 * valid value and the change is reported. Nothing is ever left invalid when a valid combination exists.
 */
export function normalizeSelection(
  cat: PricingCatalog,
  design: PricingDesign,
  input: Selection,
  touched?: ConfigField,
): { selection: Selection; adjustments: QuoteAdjustment[] } {
  let sel = tidy(cat, design, input);
  const adjustments: QuoteAdjustment[] = [];
  const fallbackOrder: ConfigField[] = ['supplySet', 'medium', 'size', 'kitType', 'copies'];
  for (let guard = 0; guard < 12; guard++) {
    const blocks = blocksFor(cat, design, sel);
    if (blocks.length === 0) break;
    // Fix the first block through a field the customer didn't just touch.
    const block = blocks.find((b) => b.field !== touched) ?? blocks[0];
    const field = block.field === touched ? (fallbackOrder.find((f) => f !== touched && blocks.some((b) => b.field === f)) ?? block.field) : block.field;
    const options = candidates(cat, design, field, sel).map((o) => tidy(cat, design, { ...sel, ...o }));
    // Prefer a value that clears every block; else one that clears this block.
    const next =
      options.find((s) => isValid(cat, design, s)) ??
      options.find((s) => !blocksFor(cat, design, s).some((b) => b.reasonCode === block.reasonCode && b.field === field));
    if (!next) break;
    const changedField: ConfigField = next.kitType !== sel.kitType ? 'kitType' : field;
    adjustments.push({
      field: changedField,
      from: fieldValue(sel, changedField),
      to: fieldValue(next, changedField),
      reasonCode: block.reasonCode,
      message: `${FIELD_NAMES[changedField]} changed to ${valueLabel(cat, changedField, next)}. ${block.reason}.`,
    });
    sel = next;
  }
  return { selection: sel, adjustments };
}

/** purchase.md §1 defaults; copies default to 2 on Couples designs and 1 elsewhere (DECISIONS, copies). */
export function defaultSelection(cat: PricingCatalog, design: PricingDesign, partial: Partial<Selection> = {}): Selection {
  const sizes = offeredSizes(cat, design);
  const size = (partial.sizeId && sizeById(cat, partial.sizeId)) || sizes.find((s) => s.isDefault) || sizes[0] || cat.sizes[0];
  const medium = (partial.mediumId ? mediumById(cat, partial.mediumId) : undefined) ?? mediumPreference(cat, design)[0];
  return {
    designId: design.id,
    sizeId: size?.id ?? '',
    mediumId: medium?.id ?? null,
    kitType: partial.kitType ?? 'full_kit',
    supplySet: partial.supplySet ?? null,
    copies: partial.copies ?? (design.audience === 'couples' ? 2 : 1),
    addOnIds: partial.addOnIds ?? [],
  };
}

// ─── Quote (the configurator endpoint) ─────────────────────────────────────────

function option(value: string, label: string, blocks: Block[], priceCents: number | null, meta: string | null = null): QuoteOption {
  const block = blocks[0];
  return { value, label, allowed: !block, reason: block?.reason ?? null, reasonCode: block?.reasonCode ?? null, priceCents: block ? null : priceCents, meta };
}

/** Selection with one field replaced (dependent fields such as the supply set follow). */
function withField(cat: PricingCatalog, design: PricingDesign, sel: Selection, patch: Partial<Selection>): Selection {
  const supplySet = patch.supplySet !== undefined ? patch.supplySet : patch.kitType === 'full_kit' && sel.kitType !== 'full_kit' ? null : sel.supplySet;
  const copies = patch.kitType && patch.kitType !== 'download' && sel.kitType === 'download' ? defaultSelection(cat, design).copies : (patch.copies ?? sel.copies);
  return tidy(cat, design, { ...sel, ...patch, supplySet, copies });
}

export function sizeHint(size: PricingSize | undefined): string | null {
  return size && size.widthIn * size.heightIn >= 11 * 14 ? SHARED_SHEET_HINT : null;
}

export function buildQuote(cat: PricingCatalog, design: PricingDesign, input: Selection, touched?: ConfigField): QuoteResponse {
  const { selection: sel, adjustments } = normalizeSelection(cat, design, input, touched);
  const price = linePrice(cat, design, sel);
  const priceOf = (s: Selection) => linePrice(cat, design, s).cents;
  const only = (s: Selection, ...fields: ConfigField[]) => blocksFor(cat, design, s).filter((b) => fields.includes(b.field));

  const kitOptions = KIT_ORDER.map((kitType) => {
    const s = withField(cat, design, sel, { kitType });
    const meta =
      kitType === 'download' ? 'PDF + PNG, print at home' : kitType === 'outline_only' ? 'Printed outline + colour guide. Bring your own supplies.' : 'Outline, paper and supplies. Everything for the night.';
    return option(kitType, KIT_LABELS[kitType], only(s, 'kitType', 'supplySet', 'size', 'medium'), priceOf(s), meta);
  });
  const sizeOptions = offeredSizes(cat, design).map((size) => {
    const s = withField(cat, design, sel, { sizeId: size.id });
    return option(size.id, size.label, only(s, 'size'), priceOf(s), sizeHint(size));
  });
  const mediumOptions = [...cat.mediums]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((m) => {
      const s = withField(cat, design, sel, { mediumId: m.id });
      return option(m.id, m.name, only(s, 'medium'), priceOf(s), m.surface);
    });
  const baseSet = supplyFor(cat, design, sel.mediumId, null);
  const supplyOptions =
    sel.kitType === 'full_kit'
      ? supplySetsFor(cat, design, sel.mediumId).map((set) => {
          const s = withField(cat, design, sel, { supplySet: set.setSize as 12 | 24 });
          const delta = baseSet ? set.priceCents - baseSet.priceCents : 0;
          return option(String(set.setSize), `${set.setSize} colours`, only(s, 'supplySet'), priceOf(s), delta > 0 ? `+${delta}` : set.name);
        })
      : [];
  const addOnOptions =
    sel.kitType === 'download'
      ? []
      : cat.supplies
          .filter((s) => s.kind === 'add_on' && (design.audience !== 'kids' || s.kidsSafe))
          .map((a) => option(a.id, a.name, a.stock <= 0 ? [{ field: 'copies', reasonCode: 'add_on_sold_out', reason: 'Sold out right now' }] : [], a.priceCents, a.sku));

  const medium = mediumById(cat, sel.mediumId);
  const printOn = medium ? (PRINT_ON[medium.code] ?? medium.surface) : 'good heavyweight paper';
  const surface =
    sel.kitType === 'download'
      ? {
          label: printOn,
          inkProfile: null,
          inkNote: medium?.code === 'watercolour' ? 'Home inkjet ink can run under watercolour.' : null,
          line: `Print on: ${printOn}. See the print guide.`,
        }
      : {
          label: medium?.surface ?? '',
          inkProfile: medium?.inkProfile ?? null,
          inkNote: medium ? INK_NOTES[medium.inkProfile] : null,
          line: medium ? `You'll get: ${medium.surface}.${INK_NOTES[medium.inkProfile] ? ` ${INK_NOTES[medium.inkProfile]}` : ''}` : '',
        };
  const supply = sel.kitType === 'full_kit' ? supplyFor(cat, design, sel.mediumId, sel.supplySet) : undefined;
  const includes =
    sel.kitType === 'download'
      ? ['PDF at exact size, 300 DPI, plus a PNG', 'Colour guide', 'One-page print guide']
      : [
          `${sel.copies} printed ${sel.copies === 1 ? 'outline' : 'outlines'}${medium ? ` on ${medium.surface.toLowerCase()}` : ''}`,
          'Printed colour guide',
          'One-page how-to card',
          ...(supply ? [`${supply.name}${price.supplySets > 1 ? ` x ${price.supplySets}` : ''}`] : []),
        ];
  const kitPrice = (k: KitType) => {
    const o = kitOptions.find((x) => x.value === k)!;
    return o.allowed ? o.priceCents : null;
  };
  if (input.copies > cat.settings.maxCopies && !adjustments.some((a) => a.field === 'copies')) {
    adjustments.push({ field: 'copies', from: String(input.copies), to: String(sel.copies), reasonCode: 'events_form_required', message: `Copies changed to ${sel.copies}. ${EVENTS_FORM_REASON}.` });
  }
  return {
    designId: design.id,
    audience: design.audience,
    selection: sel,
    adjustments,
    unitPriceCents: price.cents,
    totalCents: price.cents,
    kitPrices: { outline_only: kitPrice('outline_only'), full_kit: kitPrice('full_kit'), download: kitPrice('download') },
    options: { kitType: kitOptions, size: sizeOptions, medium: mediumOptions, supplySet: supplyOptions, addOns: addOnOptions },
    surface,
    includes,
    breakdown: price.breakdown,
    maxCopies: cat.settings.maxCopies,
    volumeDiscountPct: price.volumeDiscountPct,
    sizeHint: sel.kitType === 'download' ? null : sizeHint(sizeById(cat, sel.sizeId)),
    firstCopyCents: sizeById(cat, sel.sizeId)?.basePriceCents ?? 0,
    additionalCopyCents: sizeById(cat, sel.sizeId)?.additionalCopyCents ?? 0,
    ...tierInfo(cat.settings, sel.kitType === 'download' ? 1 : sel.copies),
    supplySetCount: price.supplySets,
    customSurchargeCents: design.isCustom && sel.kitType !== 'download' ? cat.settings.customSurchargeCents : 0,
  };
}

// ─── Group packs (CFG-7) and supply de-dup (CFG-5) ─────────────────────────────

export class GroupPackError extends Error {
  constructor(
    readonly reasonCode: string,
    readonly reason: string,
  ) {
    super(reason);
  }
}

export interface GroupPackPricing {
  copies: number;
  tierPct: number;
  supplySets: number;
  supplySetUnitCents: number;
  /** Per design: line price for its copies after the pack's volume tier. */
  children: Array<{ designId: string; copies: number; lineCents: number }>;
  parentCents: number;
  totalCents: number;
}

/**
 * CFG-7: a mix of designs for a head count. Each design's copies are priced as outline prints (first copy +
 * additional copies + surface), the pack's total copies pick the volume tier, and the shared supplies (Full kit)
 * are sized to the head count: one set per N people, rounded up, on the parent line.
 */
export function priceGroupPack(
  cat: PricingCatalog,
  input: { headCount: number; sizeId: string; mediumId: string; kitType: 'outline_only' | 'full_kit'; supplySet: 12 | 24 | null; designs: Array<{ design: PricingDesign; copies: number }> },
): GroupPackPricing {
  const size = sizeById(cat, input.sizeId);
  const medium = mediumById(cat, input.mediumId);
  if (!size || !medium) throw new Error('unknown size or medium');
  // CFG-6: packs may mix kids and couples designs, but a kids design never gets a non-kids-safe medium,
  // and the shared supplies are the washable, kids-safe sets whenever any kids design is in the pack.
  const kidsDesign = input.designs.find((d) => d.design.audience === 'kids');
  if (kidsDesign && !medium.kidsSafe) throw new GroupPackError('kids_washable_only', 'Kids kits use washable, non-toxic supplies');
  const copies = input.designs.reduce((n, d) => n + d.copies, 0);
  const tierPct = groupTierPct(cat.settings, copies);
  const children = input.designs.map(({ design, copies: n }) => {
    const print = printCents(size, medium, n);
    const discounted = Math.round((print * (100 - tierPct)) / 100);
    return { designId: design.id, copies: n, lineCents: discounted + (design.isCustom ? cat.settings.customSurchargeCents : 0) };
  });
  let supplySets = 0;
  let supplySetUnitCents = 0;
  if (input.kitType === 'full_kit') {
    const strictest = kidsDesign?.design ?? input.designs[0].design;
    const set = supplyFor(cat, strictest, medium.id, input.supplySet);
    supplySets = supplySetsNeeded(cat.settings, input.headCount);
    supplySetUnitCents = set?.priceCents ?? 0;
  }
  const parentCents = supplySets * supplySetUnitCents;
  return { copies, tierPct, supplySets, supplySetUnitCents, children, parentCents, totalCents: parentCents + children.reduce((n, c) => n + c.lineCents, 0) };
}

/** CFG-5: sharing one set across N kits of a medium saves every set but the dearest one. */
export function supplySavingCents(setPrices: number[]): number {
  if (setPrices.length < 2) return 0;
  return setPrices.reduce((n, p) => n + p, 0) - Math.max(...setPrices);
}
