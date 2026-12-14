import { SETTINGS } from '@bb/contracts';
import { COMPATIBILITY_RULES, MEDIUMS, SIZES, SUPPLIES } from '../../../../prisma/seed-data';
import {
  ADD_ON_MAX_QTY,
  addOnsOf,
  addOnsOffered,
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
  BundleError,
  bundleTierPct,
  nextBundleTier,
  priceBundle,
  spreadCopies,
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
    supplies: SUPPLIES.map((s) => ({ id: s.sku, mediumId: s.medium, kind: s.kind, name: s.name, sku: s.sku, setSize: s.setSize, stock: s.stock, priceCents: s.priceCents, kidsSafe: s.kidsSafe, fitsSizeId: s.fitsSize ?? null })),
    rules: COMPATIBILITY_RULES.map((r) => ({ sizeId: r.size, mediumId: r.medium, detailLevel: r.detailLevel, audience: r.audience, format: r.format, kitType: r.kitType, allowed: false, reasonCode: r.reasonCode, reason: r.reason })),
    settings: {
      customSurchargeCents: n('CUSTOM_SURCHARGE_CENTS'),
      customDownloadCents: n('CUSTOM_DOWNLOAD_CENTS'),
      groupTiers: [
        { minCopies: n('GROUP_TIER1_COPIES'), pct: n('GROUP_TIER1_PCT') },
        { minCopies: n('GROUP_TIER2_COPIES'), pct: n('GROUP_TIER2_PCT') },
        { minCopies: n('GROUP_TIER3_COPIES'), pct: n('GROUP_TIER3_PCT') },
      ],
      bundleTiers: [
        { minDesigns: n('BUNDLE_TIER1_DESIGNS'), pct: n('BUNDLE_TIER1_PCT') },
        { minDesigns: n('BUNDLE_TIER2_DESIGNS'), pct: n('BUNDLE_TIER2_PCT') },
        { minDesigns: n('BUNDLE_TIER3_DESIGNS'), pct: n('BUNDLE_TIER3_PCT') },
      ],
      bundleMaxDesigns: n('BUNDLE_MAX_DESIGNS'),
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

const sel = (p: Partial<Selection>): Selection => ({ designId: 'd', sizeId: '8x10', mediumId: 'coloured_pencils', kitType: 'full_kit', supplySet: 12, copies: 1, addOnIds: [], addOns: [], extraSupplySets: 0, ...p });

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

describe('Supplies & extras in the order builder (CFG-2, CFG-3, CFG-4, CFG-6, FUL-5)', () => {
  const cat = seedCatalog();
  const ids = (list: Array<{ id: string }>) => list.map((x) => x.id);

  it('CFG-4: a frame is offered only in the frame size that matches the print size', () => {
    expect(ids(addOnsOffered(cat, couples, sel({ sizeId: '8x10' }))).filter((id) => id.startsWith('ADD-FRAME'))).toEqual(['ADD-FRAME-8X10']);
    expect(ids(addOnsOffered(cat, couples, sel({ sizeId: '16x20' }))).filter((id) => id.startsWith('ADD-FRAME'))).toEqual(['ADD-FRAME-16X20']);
    // No 5 x 7 frame in the catalogue: no frame at all.
    expect(ids(addOnsOffered(cat, couples, sel({ sizeId: '5x7' }))).some((id) => id.startsWith('ADD-FRAME'))).toBe(false);
    const q = buildQuote(cat, couples, sel({ sizeId: '11x14' }));
    expect(q.extras.addOns.filter((a) => a.group === 'frame').map((a) => a.id)).toEqual(['ADD-FRAME-11X14']);
    expect(q.options.addOns.map((o) => o.value)).not.toContain('ADD-FRAME-8X10');
  });

  it('CFG-4: downloads offer no extras and no extra supply sets; a download with extras is refused on write', () => {
    const q = buildQuote(cat, couples, sel({ kitType: 'download', supplySet: null }));
    expect(q.extras).toEqual({ addOns: [], extraSupplySet: null, extrasCents: 0 });
    expect(blocksFor(cat, couples, sel({ kitType: 'download', supplySet: null, addOns: [{ id: 'ADD-APRON', qty: 1 }] })).map((b) => b.reasonCode)).toContain('add_on_download');
    // Switching to download in the builder drops them and says so.
    const n = normalizeSelection(cat, couples, sel({ kitType: 'download', supplySet: null, addOns: [{ id: 'ADD-APRON', qty: 1 }] }), 'kitType');
    expect(n.selection.addOns).toEqual([]);
    expect(n.adjustments.some((a) => a.field === 'addOns' && a.reasonCode === 'add_on_download')).toBe(true);
  });

  it('CFG-3: extras are priced per unit with quantities, never discounted by the volume tier (exact cents)', () => {
    // 2 copies, pencils, Full kit (12) = 3700; + two 8 x 10 frames (2 x 1800) + an apron (1200) = 8500.
    const s = sel({ copies: 2, addOns: [{ id: 'ADD-FRAME-8X10', qty: 2 }, { id: 'ADD-APRON', qty: 1 }] });
    const price = linePrice(cat, couples, s);
    expect(price.cents).toBe(8500);
    expect(price.breakdown).toEqual(expect.arrayContaining([{ label: 'Frame, 8 x 10 x 2', cents: 3600 }, { label: 'Apron', cents: 1200 }]));
    // 6 copies get 10% off prints only: the frames and the brush sets stay full price.
    const six = sel({ copies: 6, addOns: [{ id: 'ADD-BRUSH', qty: 3 }] });
    const plain = linePrice(cat, couples, sel({ copies: 6 })).cents;
    expect(linePrice(cat, couples, six).cents - plain).toBe(3 * 600);
    const q = buildQuote(cat, couples, s);
    expect(q.totalCents).toBe(8500);
    expect(q.extras.extrasCents).toBe(4800);
    expect(q.extras.addOns.find((a) => a.id === 'ADD-FRAME-8X10')).toMatchObject({ qty: 2, maxQty: 2, unitPriceCents: 1800, lineCents: 3600, allowed: true });
    expect(q.includes).toEqual(expect.arrayContaining(['Frame, 8 x 10 x 2', 'Apron']));
  });

  it('CFG-2: frames are one per copy; other extras at most ADD_ON_MAX_QTY; the builder clamps and explains', () => {
    expect(blocksFor(cat, couples, sel({ copies: 1, addOns: [{ id: 'ADD-FRAME-8X10', qty: 2 }] })).map((b) => b.reasonCode)).toEqual(['add_on_qty_max']);
    expect(blocksFor(cat, couples, sel({ addOns: [{ id: 'ADD-TABLE', qty: ADD_ON_MAX_QTY + 1 }] })).map((b) => b.reasonCode)).toEqual(['add_on_qty_max']);
    const n = normalizeSelection(cat, couples, sel({ copies: 3, addOns: [{ id: 'ADD-FRAME-8X10', qty: 3 }] }));
    const fewer = normalizeSelection(cat, couples, { ...n.selection, copies: 1 }, 'copies');
    expect(fewer.selection.addOns).toEqual([{ id: 'ADD-FRAME-8X10', qty: 1 }]);
    expect(fewer.adjustments.find((a) => a.field === 'addOns')?.message).toMatch(/one per copy/);
  });

  it('CFG-2: changing the size swaps the frame to the one that fits, or removes it when none does', () => {
    const at8 = sel({ sizeId: '8x10', addOns: [{ id: 'ADD-FRAME-8X10', qty: 1 }, { id: 'ADD-APRON', qty: 1 }] });
    const to11 = normalizeSelection(cat, couples, { ...at8, sizeId: '11x14' }, 'size');
    expect(to11.selection.addOns).toEqual([{ id: 'ADD-FRAME-11X14', qty: 1 }, { id: 'ADD-APRON', qty: 1 }]);
    expect(to11.adjustments.find((a) => a.field === 'addOns')).toMatchObject({ from: 'ADD-FRAME-8X10', to: 'ADD-FRAME-11X14', reasonCode: 'frame_size_mismatch' });
    const to5 = normalizeSelection(cat, couples, { ...at8, sizeId: '5x7' }, 'size');
    expect(to5.selection.addOns).toEqual([{ id: 'ADD-APRON', qty: 1 }]);
    expect(to5.adjustments.find((a) => a.field === 'addOns')?.message).toMatch(/None fits 5 x 7/);
    // A frame that doesn't fit is refused on write (the cart never trusts the browser).
    expect(blocksFor(cat, couples, { ...at8, sizeId: '11x14' }).map((b) => b.reasonCode)).toContain('frame_size_mismatch');
    // The size cards are priced with the swapped frame (11 x 14 frame, not the 8 x 10 one).
    const q = buildQuote(cat, couples, at8);
    const s11 = q.options.size.find((o) => o.value === '11x14')!;
    expect(s11.priceCents).toBe(linePrice(cat, couples, to11.selection).cents);
  });

  it('CFG-6: kids designs only see kids-safe extras, and a non-kids-safe extra is refused for them', () => {
    const withKnife: PricingCatalog = {
      ...cat,
      supplies: [...cat.supplies, { id: 'ADD-KNIFE', mediumId: null, kind: 'add_on', name: 'Palette knife set', sku: 'ADD-KNIFE', setSize: null, stock: 50, priceCents: 700, kidsSafe: false, fitsSizeId: null }],
    };
    expect(ids(addOnsOffered(withKnife, kids, sel({ mediumId: 'crayons' })))).not.toContain('ADD-KNIFE');
    expect(ids(addOnsOffered(withKnife, couples, sel({})))).toContain('ADD-KNIFE');
    expect(buildQuote(withKnife, kids, sel({ mediumId: 'crayons' })).extras.addOns.every((a) => a.id !== 'ADD-KNIFE')).toBe(true);
    expect(blocksFor(withKnife, kids, sel({ mediumId: 'crayons', addOns: [{ id: 'ADD-KNIFE', qty: 1 }] })).map((b) => b.reasonCode)).toContain('add_on_not_kids_safe');
    const n = normalizeSelection(withKnife, kids, sel({ mediumId: 'crayons', addOns: [{ id: 'ADD-KNIFE', qty: 1 }] }));
    expect(n.selection.addOns).toEqual([]);
  });

  it('FUL-5: a sold-out extra is shown disabled with a reason; more than in stock is refused or clamped', () => {
    const low: PricingCatalog = { ...cat, supplies: cat.supplies.map((x) => (x.id === 'ADD-APRON' ? { ...x, stock: 0 } : x.id === 'ADD-BRUSH' ? { ...x, stock: 2 } : x)) };
    const q = buildQuote(low, couples, sel({}));
    expect(q.extras.addOns.find((a) => a.id === 'ADD-APRON')).toMatchObject({ allowed: false, reason: 'Sold out right now', reasonCode: 'add_on_sold_out', maxQty: 0 });
    expect(q.extras.addOns.find((a) => a.id === 'ADD-BRUSH')).toMatchObject({ allowed: true, maxQty: 2 });
    expect(blocksFor(low, couples, sel({ addOns: [{ id: 'ADD-APRON', qty: 1 }] })).map((b) => b.reasonCode)).toEqual(['add_on_sold_out']);
    expect(blocksFor(low, couples, sel({ addOns: [{ id: 'ADD-BRUSH', qty: 3 }] }))[0]).toMatchObject({ reasonCode: 'add_on_sold_out', reason: 'Extra brush set: only 2 left' });
    const n = normalizeSelection(low, couples, sel({ addOns: [{ id: 'ADD-BRUSH', qty: 3 }, { id: 'ADD-APRON', qty: 1 }] }));
    expect(n.selection.addOns).toEqual([{ id: 'ADD-BRUSH', qty: 2 }]);
    expect(blocksFor(cat, couples, sel({ addOns: [{ id: 'NOT-A-THING', qty: 1 }] })).map((b) => b.reasonCode)).toEqual(['add_on_unknown']);
  });

  it('CFG-5: extra supply sets (Full kit only) are priced per set, limited by stock, and upgrade 12 -> 24 is the supply set option', () => {
    // 2 copies, pencils, Full kit (12) = 3700 with one included set; one extra set +900.
    const s = sel({ copies: 2, extraSupplySets: 1 });
    expect(linePrice(cat, couples, s).cents).toBe(4600);
    expect(linePrice(cat, couples, s).breakdown).toContainEqual({ label: 'Extra Coloured pencil set (12) + sharpener', cents: 900 });
    const q = buildQuote(cat, couples, s);
    expect(q.extras.extraSupplySet).toMatchObject({ setSize: 12, unitPriceCents: 900, count: 1, maxCount: 10, allowed: true });
    // Upgrade to 24 colours: the extra set follows the chosen set size.
    expect(linePrice(cat, couples, { ...s, supplySet: 24 }).cents).toBe(3700 - 900 + 1500 + 1500);
    expect(q.options.supplySet.map((o) => o.value)).toEqual(['12', '24']);
    // Not on Outline only.
    expect(blocksFor(cat, couples, sel({ kitType: 'outline_only', supplySet: null, extraSupplySets: 1 })).map((b) => b.reasonCode)).toEqual(['extra_sets_full_kit_only']);
    expect(buildQuote(cat, couples, sel({ kitType: 'outline_only', supplySet: null })).extras.extraSupplySet).toBeNull();
    // Stock: 3 pencil sets, 2 copies use 1, so at most 2 extra.
    const tight: PricingCatalog = { ...cat, supplies: cat.supplies.map((x) => (x.id === 'PEN-12' ? { ...x, stock: 3 } : x)) };
    expect(buildQuote(tight, couples, sel({ copies: 2 })).extras.extraSupplySet?.maxCount).toBe(2);
    expect(blocksFor(tight, couples, sel({ copies: 2, extraSupplySets: 3 })).map((b) => b.reasonCode)).toEqual(['extra_sets_sold_out']);
    expect(normalizeSelection(tight, couples, sel({ copies: 2, extraSupplySets: 3 })).selection.extraSupplySets).toBe(2);
  });

  it('M34-F05: legacy addOnIds and addOns merge; an id is charged once per line with its quantity', () => {
    expect(addOnsOf({ addOns: [{ id: 'ADD-APRON', qty: 3 }], addOnIds: ['ADD-APRON', 'ADD-TABLE', 'ADD-TABLE'] })).toEqual([
      { id: 'ADD-APRON', qty: 3 },
      { id: 'ADD-TABLE', qty: 1 },
    ]);
    const q = buildQuote(cat, couples, sel({ addOns: [{ id: 'ADD-APRON', qty: 2 }, { id: 'ADD-APRON', qty: 5 }] }));
    expect(q.selection.addOns).toEqual([{ id: 'ADD-APRON', qty: 2 }]);
    expect(q.selection.addOnIds).toEqual(['ADD-APRON']);
  });
});

describe('BUN-6 kits and bundles: docs/pricing.md "Kits and bundles" worked examples (exact cents)', () => {
  const cat = seedCatalog();
  const kit = (n: number): PricingDesign[] => Array.from({ length: n }, (_, i) => ({ ...couples, id: `d-kit-${i}` }));

  it('BUN-4 prints only: 4 designs at 8 x 10, coloured pencils, 15% off the art = $61.20 (saves $10.80)', () => {
    const p = priceBundle(cat, { designs: kit(4), sizeId: '8x10', mediumId: 'coloured_pencils', kitType: 'outline_only', supplySet: null, copiesEach: 1 });
    expect(p).toMatchObject({ tierPct: 15, parentCents: 0, totalCents: 6120, separateCents: 7200, savingCents: 1080, nextTier: { pct: 20, from: 6 } });
    expect(p.children.map((c) => c.lineCents)).toEqual([1530, 1530, 1530, 1530]);
  });

  it('BUN-1 Full kit: the couple shares one supply set: 4 designs + one pencil set (12) = $70.20 (saves $37.80)', () => {
    const p = priceBundle(cat, { designs: kit(4), sizeId: '8x10', mediumId: 'coloured_pencils', kitType: 'full_kit', supplySet: 12, copiesEach: 1 });
    expect(p).toMatchObject({ supplySets: 1, supplySetUnitCents: 900, parentCents: 900, totalCents: 7020, separateCents: 10800, savingCents: 3780 });
  });

  it('BUN-4 download bundle: 6 designs at 8 x 10, 20% off = $28.80, no medium, no supplies', () => {
    const p = priceBundle(cat, { designs: kit(6), sizeId: '8x10', mediumId: null, kitType: 'download', supplySet: null, copiesEach: 2 });
    expect(p).toMatchObject({ tierPct: 20, totalCents: 2880, separateCents: 3600, supplySets: 0, nextTier: null });
    expect(p.children.every((c) => c.copies === 1)).toBe(true);
  });

  it('BUN-2 two copies of each (side by side): 2 designs, watercolour Full kit = $78.80 (saves $21.20)', () => {
    const p = priceBundle(cat, { designs: kit(2), sizeId: '8x10', mediumId: 'watercolour', kitType: 'full_kit', supplySet: 12, copiesEach: 2 });
    expect(p).toMatchObject({ tierPct: 10, totalCents: 7880, separateCents: 10000, savingCents: 2120 });
    expect(p.children.map((c) => [c.copies, c.artCents, c.lineCents])).toEqual([[2, 3600, 3240], [2, 3600, 3240]]);
  });

  it('BUN-7 a kit discount set in admin replaces the tier', () => {
    expect(priceBundle(cat, { designs: kit(2), sizeId: '8x10', mediumId: null, kitType: 'download', supplySet: null, copiesEach: 1, discountPct: 25 })).toMatchObject({ tierPct: 25, totalCents: 900, nextTier: null });
  });

  it('BUN-6 tiers: best tier reached, next tier for the tray', () => {
    expect([1, 2, 3, 4, 5, 6, 12].map((n) => bundleTierPct(cat.settings, n))).toEqual([0, 10, 10, 15, 15, 20, 20]);
    expect(nextBundleTier(cat.settings, 3)).toEqual({ pct: 15, from: 4 });
    expect(nextBundleTier(cat.settings, 6)).toBeNull();
  });

  it('BUN-8 / CAT-7: kids designs and custom outlines are refused; size limits hold', () => {
    const base = { sizeId: '8x10', mediumId: 'coloured_pencils', kitType: 'outline_only' as const, supplySet: null, copiesEach: 1 };
    const code = (designs: PricingDesign[]) => {
      try {
        priceBundle(cat, { ...base, designs });
        return 'ok';
      } catch (e) {
        return e instanceof BundleError ? e.reasonCode : 'other';
      }
    };
    expect(code([couples, kids])).toBe('couples_only');
    expect(code([couples, custom])).toBe('couples_only');
    expect(code([couples])).toBe('bundle_too_small');
    expect(code([couples, couples])).toBe('bundle_duplicate');
    expect(code(kit(13))).toBe('bundle_too_large');
    expect(code(kit(12))).toBe('ok');
  });

  it('BUN-3 group kits spread the head count evenly over the designs', () => {
    expect(spreadCopies(8, 3)).toEqual([3, 3, 2]);
    expect(spreadCopies(2, 4)).toEqual([1, 1]);
    expect(spreadCopies(30, 4)).toEqual([8, 8, 7, 7]);
  });
});
