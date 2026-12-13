import { SETTINGS } from '@bb/contracts';
import { COMPATIBILITY_RULES, MEDIUMS, SIZES, SUPPLIES } from '../../../../prisma/seed-data';
import {
  blocksFor,
  buildQuote,
  defaultSelection,
  groupTierPct,
  linePrice,
  normalizeSelection,
  priceGroupPack,
  sizeHint,
  supplySavingCents,
  tierInfo,
  GroupPackError,
  type PricingCatalog,
  type PricingDesign,
  type Selection,
} from './pricing-engine';

/** Catalog straight from the seed data (docs/pricing.md values), ids = codes. */
function seedCatalog(): PricingCatalog {
  const n = (k: keyof typeof SETTINGS) => Number(SETTINGS[k].default);
  return {
    sizes: SIZES.map((s) => ({ id: s.code, code: s.code, label: s.label, widthIn: s.widthIn, heightIn: s.heightIn, basePriceCents: s.basePriceCents, downloadPriceCents: s.downloadPriceCents, additionalCopyCents: s.additionalCopyCents, isDefault: s.isDefault, sortOrder: s.sortOrder })),
    mediums: MEDIUMS.map((m) => ({ id: m.code, ...m })),
    supplies: SUPPLIES.map((s) => ({ id: s.sku, mediumId: s.medium, kind: s.kind, name: s.name, sku: s.sku, setSize: s.setSize, stock: s.stock, priceCents: s.priceCents, kidsSafe: s.kidsSafe })),
    rules: COMPATIBILITY_RULES.map((r) => ({ sizeId: r.size, mediumId: r.medium, detailLevel: r.detailLevel, audience: r.audience, format: r.format, kitType: r.kitType, allowed: false, reasonCode: r.reasonCode, reason: r.reason })),
    settings: {
      customSurchargeCents: n('CUSTOM_SURCHARGE_CENTS'),
      customDownloadCents: n('CUSTOM_DOWNLOAD_CENTS'),
      groupTiers: [
        { minCopies: n('GROUP_TIER1_COPIES'), pct: n('GROUP_TIER1_PCT') },
        { minCopies: n('GROUP_TIER2_COPIES'), pct: n('GROUP_TIER2_PCT') },
        { minCopies: n('GROUP_TIER3_COPIES'), pct: n('GROUP_TIER3_PCT') },
      ],
      copiesPerSupplySet: n('COPIES_PER_SUPPLY_SET'),
      maxCopies: n('MAX_COPIES'),
    },
  };
}

const ALL_SIZES = ['5x7', '8x10', '11x14', '16x20'];
const couples: PricingDesign = { id: 'd-couples', audience: 'couples', detailLevel: 'medium', isCustom: false, sizeIds: ALL_SIZES, recommendedMediumIds: [] };
const kids: PricingDesign = { id: 'd-kids', audience: 'kids', detailLevel: 'simple', isCustom: false, sizeIds: ALL_SIZES, recommendedMediumIds: [] };
const custom: PricingDesign = { ...couples, id: 'd-custom', isCustom: true };
const intricate: PricingDesign = { ...couples, id: 'd-intricate', detailLevel: 'intricate' };

const sel = (p: Partial<Selection>): Selection => ({ designId: 'd', sizeId: '8x10', mediumId: 'coloured_pencils', kitType: 'full_kit', supplySet: 12, copies: 1, addOnIds: [], ...p });

describe('docs/pricing.md worked examples (CFG-3, DIG-1, exact cents)', () => {
  const cat = seedCatalog();
  it.each([
    ['2 copies, coloured pencils, Full kit (12)', couples, sel({ copies: 2, mediumId: 'coloured_pencils' }), 3700],
    ['2 copies, watercolour, Full kit', couples, sel({ copies: 2, mediumId: 'watercolour' }), 5000],
    ['2 copies, acrylic, Full kit', couples, sel({ copies: 2, mediumId: 'acrylic' }), 6800],
    ['1 copy, outline only, markers', couples, sel({ copies: 1, mediumId: 'markers', kitType: 'outline_only', supplySet: null }), 2000],
    ['Download', couples, sel({ kitType: 'download', supplySet: null }), 600],
    ['Custom, 2 copies, watercolour, Full kit', custom, sel({ copies: 2, mediumId: 'watercolour' }), 6500],
  ])('%s = %i cents', (_label, design, s, cents) => {
    expect(linePrice(cat, design, s).cents).toBe(cents);
    expect(buildQuote(cat, design, s).totalCents).toBe(cents);
  });

  it('custom download uses the custom download price ($14)', () => {
    expect(linePrice(cat, custom, sel({ kitType: 'download', supplySet: null })).cents).toBe(1400);
  });
});

describe('Copies (DECISIONS "Copies replace the Duet/Shared formats")', () => {
  const cat = seedCatalog();
  it('defaults to 2 copies on Couples designs and 1 elsewhere', () => {
    expect(defaultSelection(cat, couples).copies).toBe(2);
    expect(defaultSelection(cat, kids).copies).toBe(1);
  });
  it('one supply set per 2 copies, rounded up', () => {
    expect(linePrice(cat, couples, sel({ copies: 3 })).supplySets).toBe(2);
    expect(linePrice(cat, couples, sel({ copies: 4 })).supplySets).toBe(2);
    expect(linePrice(cat, couples, sel({ copies: 1 })).supplySets).toBe(1);
  });
  it('11x14 and 16x20 show the shared-sheet hint, smaller sizes do not', () => {
    expect(sizeHint(cat.sizes.find((s) => s.code === '11x14'))).toMatch(/shared/);
    expect(sizeHint(cat.sizes.find((s) => s.code === '16x20'))).toMatch(/shared/);
    expect(sizeHint(cat.sizes.find((s) => s.code === '8x10'))).toBeNull();
  });
  it('downloads are always one copy', () => {
    const q = buildQuote(cat, couples, sel({ kitType: 'download', copies: 5, supplySet: null }));
    expect(q.selection.copies).toBe(1);
    expect(q.totalCents).toBe(600);
  });
  it('quote returns first/additional copy prices, supply count and tiers (ux contract)', () => {
    const q = buildQuote(cat, couples, sel({ copies: 7 }));
    expect(q.firstCopyCents).toBe(1800);
    expect(q.additionalCopyCents).toBe(1000);
    expect(q.supplySetCount).toBe(4);
    expect(q.volumeTier).toEqual({ pct: 10, from: 6, to: 11 });
    expect(q.nextTier).toEqual({ pct: 15, from: 12 });
    expect(buildQuote(cat, custom, sel({ copies: 2 })).customSurchargeCents).toBe(1500);
  });
});

describe('Compatibility (CFG-1, CFG-2, CFG-6)', () => {
  const cat = seedCatalog();
  it('CFG-2: acrylic at 5x7 is blocked with a reason; picking 5x7 moves acrylic to the nearest valid medium', () => {
    const blocks = blocksFor(cat, couples, sel({ sizeId: '5x7', mediumId: 'acrylic' }));
    expect(blocks.map((b) => b.reasonCode)).toContain('canvas_min_8x10');
    const { selection, adjustments } = normalizeSelection(cat, couples, sel({ sizeId: '5x7', mediumId: 'acrylic' }), 'size');
    expect(selection.sizeId).toBe('5x7');
    expect(selection.mediumId).not.toBe('acrylic');
    expect(adjustments[0]).toMatchObject({ field: 'medium', reasonCode: 'canvas_min_8x10' });
  });
  it('CFG-2: picking acrylic while at 5x7 moves the size up instead', () => {
    const { selection } = normalizeSelection(cat, couples, sel({ sizeId: '5x7', mediumId: 'acrylic' }), 'medium');
    expect(selection.mediumId).toBe('acrylic');
    expect(selection.sizeId).toBe('8x10');
  });
  it('CFG-2: intricate designs never offer 5x7', () => {
    const q = buildQuote(cat, intricate, sel({}));
    expect(q.options.size.find((o) => o.value === '5x7')).toMatchObject({ allowed: false, reasonCode: 'intricate_min_8x10' });
  });
  it('every quote option carries allowed/reason/reasonCode', () => {
    const q = buildQuote(cat, couples, sel({ sizeId: '16x20' }));
    for (const o of [...q.options.size, ...q.options.medium, ...q.options.kitType]) {
      expect(typeof o.allowed).toBe('boolean');
      if (!o.allowed) expect(o.reason && o.reasonCode).toBeTruthy();
    }
    expect(q.options.medium.find((o) => o.value === 'markers')).toMatchObject({ allowed: false, reasonCode: 'large_needs_heavy_surface' });
  });
  it('CFG-1: the medium sets the surface and ink note', () => {
    const q = buildQuote(cat, couples, sel({ mediumId: 'watercolour' }));
    expect(q.surface.label).toMatch(/Cold-press/);
    expect(q.surface.inkProfile).toBe('waterproof');
  });
  it('CFG-6: kids designs block acrylic and only list washable sets', () => {
    const q = buildQuote(cat, kids, sel({ mediumId: 'markers' }));
    expect(q.options.medium.find((o) => o.value === 'acrylic')?.allowed).toBe(false);
    expect(q.includes.join(' ')).toMatch(/Washable marker/);
  });
  it('DIG-1: downloads ignore surface/size rules (acrylic at 5x7 is fine as print-guide advice)', () => {
    expect(blocksFor(cat, couples, sel({ kitType: 'download', sizeId: '5x7', mediumId: 'acrylic', supplySet: null }))).toEqual([]);
  });
  it('CFG-7: more than 30 copies routes to the events form', () => {
    expect(blocksFor(cat, couples, sel({ copies: 31 })).map((b) => b.reasonCode)).toContain('events_form_required');
    expect(buildQuote(cat, couples, sel({ copies: 31 })).selection.copies).toBe(30);
  });
  it('sold-out supplies block Full kit with a reason (FUL-5)', () => {
    const c = seedCatalog();
    c.supplies = c.supplies.map((s) => (s.mediumId === 'watercolour' ? { ...s, stock: 0 } : s));
    expect(blocksFor(c, couples, sel({ mediumId: 'watercolour' })).map((b) => b.reasonCode)).toContain('supply_sold_out');
  });
});

describe('Group packs and tiers (CFG-7, CFG-5, CFG-6)', () => {
  const cat = seedCatalog();
  it('tiers at 6/12/20 copies give 10/15/20% off outline prints', () => {
    expect([5, 6, 11, 12, 19, 20, 30].map((c) => groupTierPct(cat.settings, c))).toEqual([0, 10, 10, 15, 15, 20, 20]);
  });
  it('M34-F04: out-of-order tier settings never shrink a bigger pack discount', () => {
    const s = { ...cat.settings, groupTiers: [{ minCopies: 20, pct: 20 }, { minCopies: 6, pct: 10 }, { minCopies: 12, pct: 15 }] };
    expect(groupTierPct(s, 25)).toBe(20);
    expect(tierInfo(s, 13).volumeTier).toEqual({ pct: 15, from: 12, to: 19 });
  });
  it('M34-F05: a duplicated add-on id is charged once', () => {
    const once = linePrice(cat, couples, sel({ addOnIds: ['ADD-APRON'] })).cents;
    const q = buildQuote(cat, couples, sel({ addOnIds: ['ADD-APRON', 'ADD-APRON'] }));
    expect(q.totalCents).toBe(once);
    expect(q.selection.addOnIds).toEqual(['ADD-APRON']);
  });
  it('a pack prices each design, applies the pack tier, and sizes shared supplies to the head count', () => {
    const p = priceGroupPack(cat, { headCount: 6, sizeId: '8x10', mediumId: 'coloured_pencils', kitType: 'full_kit', supplySet: 12, designs: [{ design: couples, copies: 3 }, { design: { ...couples, id: 'd2' }, copies: 3 }] });
    // each design: 1800 + 2 x 1000 = 3800, 10% off -> 3420; 3 sets of PEN-12 = 2700
    expect(p.tierPct).toBe(10);
    expect(p.children.map((c) => c.lineCents)).toEqual([3420, 3420]);
    expect(p.supplySets).toBe(3);
    expect(p.totalCents).toBe(3420 * 2 + 2700);
  });
  it('CFG-6: a pack with a kids design refuses a non-kids-safe medium and packs washable sets', () => {
    expect(() => priceGroupPack(cat, { headCount: 4, sizeId: '8x10', mediumId: 'acrylic', kitType: 'full_kit', supplySet: 12, designs: [{ design: kids, copies: 2 }, { design: couples, copies: 2 }] })).toThrow(GroupPackError);
    const p = priceGroupPack(cat, { headCount: 4, sizeId: '8x10', mediumId: 'markers', kitType: 'full_kit', supplySet: 12, designs: [{ design: couples, copies: 2 }, { design: kids, copies: 2 }] });
    expect(p.supplySetUnitCents).toBe(1100); // MRK-12-W, not MRK-12
  });
  it('CFG-5: sharing sets saves all but the dearest', () => {
    expect(supplySavingCents([900, 1500])).toBe(900);
    expect(supplySavingCents([900])).toBe(0);
  });
});
