import { describe, expect, it } from 'vitest';
import type { CartLine, KitQuote } from '@bb/contracts';
import {
  KIT_FORMAT_LABEL,
  cartLineTitle,
  cartLineTotal,
  includedDesignIds,
  isArtOnly,
  kitCardSubtitle,
  kitEyebrow,
  kitSizesLabel,
  nextTierText,
  orderItemTitle,
  orderKitSummary,
  parentLineSummary,
  requestFromSelection,
  savingBadge,
  toggleTray,
  topLevelItems,
  trayHint,
} from './kitLogic';

const line = (over: Partial<CartLine>): CartLine =>
  ({
    id: 'l1',
    lineType: 'single',
    parentId: null,
    headCount: null,
    designTitle: 'Sunset pier',
    sizeLabel: '8 x 10 in',
    kitType: 'outline_only',
    mediumName: 'Watercolour',
    supplySet: null,
    lineTotalCents: 5000,
    kit: null,
    children: [],
    ...over,
  }) as CartLine;

describe('BUN-1 kit cards', () => {
  it('BUN-1 eyebrow names the kind, pairing or mix', () => {
    expect(kitEyebrow({ kind: 'group', pairing: null, categorySlugs: ['a'] })).toBe('Group kit');
    expect(kitEyebrow({ kind: 'couples', pairing: 'two_women', categorySlugs: ['a', 'b'] })).toBe('Couples kit · Two women');
    expect(kitEyebrow({ kind: 'couples', pairing: null, categorySlugs: ['a', 'b'] })).toBe('Couples kit · Mixed');
    expect(kitEyebrow({ kind: 'couples', pairing: null, categorySlugs: ['a'] })).toBe('Couples kit');
    expect(kitEyebrow({ kind: 'couples', pairing: 'woman_man', categorySlugs: ['a', 'b'] })).toBe('Couples kit · Mixed');
    expect(kitEyebrow({ kind: 'couples', pairing: 'woman_man', categorySlugs: ['a'] })).toBe('Couples kit');
  });
});

describe('BUN-2 couples kits come in even sizes', () => {
  it('BUN-2 lists the kit sizes in words', () => {
    expect(kitSizesLabel([4, 6])).toBe('4 or 6 designs');
    expect(kitSizesLabel([6, 2, 4])).toBe('2, 4 or 6 designs');
    expect(kitSizesLabel([2])).toBe('2 designs');
    expect(kitSizesLabel([])).toBe('');
  });
  it('BUN-2 includes the first N designs for the chosen kit size', () => {
    expect([...includedDesignIds(['a', 'b', 'c', 'd'], 2)]).toEqual(['a', 'b']);
    expect([...includedDesignIds(['a', 'b'], null)]).toEqual(['a', 'b']);
  });
});

describe('BUN-3 group kits ask for the head count', () => {
  it('BUN-3 group card shows the people range', () => {
    expect(kitCardSubtitle({ kind: 'group', kitSizes: [], designCount: 3 })).toBe('For groups of 2–30');
    expect(kitCardSubtitle({ kind: 'group', kitSizes: [], designCount: 3 }, 40)).toBe('For groups of 2–40');
    expect(kitCardSubtitle({ kind: 'couples', kitSizes: [4, 6], designCount: 6 })).toBe('4 or 6 designs');
  });
  it('BUN-3 keeps the head count when re-quoting from a selection', () => {
    const sel: KitQuote['selection'] = { kitType: 'full_kit', kitSize: null, headCount: 8, sizeId: 's', mediumId: 'm', supplySet: 12, copiesEach: 1 };
    expect(requestFromSelection(sel)).toMatchObject({ headCount: 8, kitSize: undefined, mediumId: 'm', supplySet: 12 });
  });
});

describe('BUN-4 art-only formats', () => {
  it('BUN-4 outline_only is labelled Prints only; prints and downloads are art only', () => {
    expect(KIT_FORMAT_LABEL.outline_only).toBe('Prints only');
    expect(isArtOnly('outline_only')).toBe(true);
    expect(isArtOnly('download')).toBe(true);
    expect(isArtOnly('full_kit')).toBe(false);
  });
  it('BUN-4 download selection sends no medium', () => {
    const sel: KitQuote['selection'] = { kitType: 'download', kitSize: 4, headCount: null, sizeId: 's', mediumId: null, supplySet: null, copiesEach: 1 };
    expect(requestFromSelection(sel).mediumId).toBeUndefined();
  });
});

describe('BUN-5 build-your-own tray', () => {
  const a = { id: 'a' };
  const b = { id: 'b' };
  const c = { id: 'c' };
  it('BUN-5 toggles designs in and out, keeping order', () => {
    expect(toggleTray([a], b)).toEqual([a, b]);
    expect(toggleTray([a, b], a)).toEqual([b]);
  });
  it('BUN-5 never goes past the maximum', () => {
    expect(toggleTray([a, b], c, 2)).toEqual([a, b]);
    expect(toggleTray([a, b], b, 2)).toEqual([a]);
  });
  it('BUN-5 tray hint asks for two designs first', () => {
    expect(trayHint(0)).toMatch(/2 or more/);
    expect(trayHint(1)).toBe('Add 1 more design to make a bundle.');
    expect(trayHint(3)).toBe('3 designs chosen.');
    expect(trayHint(12, 12)).toMatch(/the most/);
  });
});

describe('BUN-6 savings', () => {
  it('BUN-6 next-tier nudge', () => {
    expect(nextTierText({ pct: 15, from: 4 }, 3)).toBe('Add 1 more design to save 15%');
    expect(nextTierText({ pct: 20, from: 6 }, 3)).toBe('Add 3 more designs to save 20%');
    expect(nextTierText(null, 3)).toBeNull();
    expect(nextTierText({ pct: 20, from: 14 }, 3, 12)).toBeNull();
    expect(nextTierText({ pct: 20, from: 3 }, 3)).toBeNull();
  });
  it('BUN-6 saving badge only when there is a saving', () => {
    expect(savingBadge(20)).toBe('Save up to 20%');
    expect(savingBadge(0)).toBeNull();
  });
});

describe('BUN-1 kit lines in cart and orders', () => {
  const kids = [line({ id: 'c1', lineType: 'bundle_child' }), line({ id: 'c2', lineType: 'bundle_child' })];
  it('BUN-1 titles kits by kit name, build-your-own as Your art bundle', () => {
    expect(cartLineTitle(line({ lineType: 'bundle', kit: { id: 'k', slug: 'sunset-lovers', name: 'Sunset lovers' } }))).toBe('Sunset lovers');
    expect(cartLineTitle(line({ lineType: 'bundle', kit: null }))).toBe('Your art bundle');
    expect(cartLineTitle(line({ lineType: 'group_pack', headCount: 8 }))).toBe('Group pack for 8');
    expect(cartLineTitle(line({ lineType: 'group_pack', headCount: 8, kit: { id: 'k', slug: 'g', name: 'Garden party' } }))).toBe('Garden party');
    expect(cartLineTitle(line({}))).toBe('Sunset pier');
  });
  it('BUN-1 kit sub-line lists designs, size and format', () => {
    expect(parentLineSummary(line({ lineType: 'bundle', children: kids }))).toBe('2 designs · 8 × 10 in · Prints only · paper for watercolour');
    expect(parentLineSummary(line({ lineType: 'bundle', kitType: 'download', mediumName: null, children: kids }))).toBe('2 designs · 8 × 10 in · Download');
    expect(parentLineSummary(line({ lineType: 'bundle', kitType: 'full_kit', supplySet: 12, children: kids }))).toBe('2 designs · 8 × 10 in · Full kit · Watercolour · 12 colours');
    expect(parentLineSummary(line({ lineType: 'group_pack', headCount: 8, kitType: 'full_kit', kit: { id: 'k', slug: 'g', name: 'G' }, children: kids }))).toBe('Group pack for 8 · 8 × 10 in · Full kit · Watercolour');
  });
  it('BUN-6 parent lines already carry the kit total', () => {
    expect(cartLineTotal(line({ lineType: 'bundle', lineTotalCents: 9000, children: kids }))).toBe(9000);
  });
  it('BUN-1 order views list top-level items with the kit name', () => {
    const items = [
      { lineType: 'bundle' as const, kitName: 'Sunset lovers', designTitle: 'x' },
      { lineType: 'bundle_child' as const, kitName: 'Sunset lovers', designTitle: 'y' },
      { lineType: 'single' as const, kitName: null, designTitle: 'z' },
    ];
    expect(topLevelItems(items).map(orderItemTitle)).toEqual(['Sunset lovers', 'z']);
    expect(orderItemTitle({ lineType: 'bundle', kitName: null, designTitle: 'x' })).toBe('Art bundle');
    expect(orderKitSummary({ lineType: 'bundle', sizeLabel: '8 x 10', kitType: 'download' }, 4)).toBe('4 designs · 8 × 10 · Download');
  });
});
