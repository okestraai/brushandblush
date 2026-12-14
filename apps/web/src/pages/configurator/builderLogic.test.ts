import { describe, expect, it } from 'vitest';
import type { CartDto, CartLine, ConfigSelection } from '@bb/contracts';
import {
  MAX_EXTRA_SCENES,
  STEPS,
  canAddScene,
  clearOrderReturn,
  extrasSummary,
  loadScenes,
  nextStep,
  orderLines,
  parseAddOns,
  parseStep,
  pickerAudience,
  prevStep,
  quoteRequestFrom,
  readOrderReturn,
  requestFromParams,
  returnPathFor,
  saveScenes,
  setAddOnQty,
  setOrderReturn,
  splitPreview,
  toCartLine,
  writeSelectionParams,
  type KeyValueStore,
  type SceneDesign,
  type SceneDraft,
} from './builderLogic';

class MemoryStore implements KeyValueStore {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

const sel = (p: Partial<ConfigSelection> = {}): ConfigSelection => ({
  designId: 'd1',
  sizeId: 'size-8x10',
  mediumId: 'm-pencils',
  kitType: 'full_kit',
  supplySet: 12,
  copies: 2,
  addOnIds: [],
  addOns: [],
  extraSupplySets: 0,
  ...p,
});
const design = (p: Partial<SceneDesign> = {}): SceneDesign => ({ id: 'd1', slug: 'd1', title: 'Sunset', audience: 'couples', previewUrl: null, ...p });

describe('Order builder steps (deep-linkable, back/forward)', () => {
  it('CFG-10: five steps in order; ?step= picks one; unknown steps fall back to the first', () => {
    expect(STEPS.map((s) => s.label)).toEqual(['Delivery & size', 'Medium', 'Supplies & extras', 'Add more', 'Review']);
    expect(parseStep(new URLSearchParams('step=extras'))).toBe('extras');
    expect(parseStep(new URLSearchParams('step=nope'))).toBe('size');
    expect(parseStep(new URLSearchParams(''))).toBe('size');
    expect(nextStep('size')).toBe('medium');
    expect(nextStep('review')).toBeNull();
    expect(prevStep('size')).toBeNull();
    expect(prevStep('more')).toBe('extras');
  });

  it('CFG-3: the selection round-trips through the URL, including extras and extra supply sets', () => {
    const s = sel({ addOns: [{ id: 'frame', qty: 2 }, { id: 'apron', qty: 1 }], extraSupplySets: 1 });
    const params = writeSelectionParams(new URLSearchParams('step=extras&utm=x'), s);
    expect(params.get('step')).toBe('extras');
    expect(params.get('utm')).toBe('x');
    expect(requestFromParams(params)).toEqual({ sizeId: 'size-8x10', mediumId: 'm-pencils', kitType: 'full_kit', copies: 2, supplySet: 12, addOns: s.addOns, extraSupplySets: 1 });
    // Downloads carry no copies, set or extras in the URL.
    const dl = writeSelectionParams(params, sel({ kitType: 'download', supplySet: null, copies: 1 }));
    expect(['copies', 'set', 'x', 'xs'].map((k) => dl.get(k))).toEqual([null, null, null, null]);
  });

  it('CFG-3: malformed URL params are ignored instead of breaking the page', () => {
    expect(parseAddOns('a:2,b,c:0,d:-1,e:abc,a:5,:3')).toEqual([
      { id: 'a', qty: 2 },
      { id: 'b', qty: 1 },
    ]);
    expect(requestFromParams(new URLSearchParams('kit=bogus&copies=-3&set=13&xs=zz'))).toEqual({});
  });
});

describe('Supplies & extras (CFG-4, CFG-5)', () => {
  it('CFG-4: setting a quantity adds, changes or removes an extra; order is kept', () => {
    let picks = setAddOnQty([], 'frame', 1);
    picks = setAddOnQty(picks, 'apron', 2);
    picks = setAddOnQty(picks, 'frame', 2);
    expect(picks).toEqual([
      { id: 'frame', qty: 2 },
      { id: 'apron', qty: 2 },
    ]);
    expect(setAddOnQty(picks, 'frame', 0)).toEqual([{ id: 'apron', qty: 2 }]);
  });

  it('CFG-4: the quote request carries the whole selection plus the patch (the server decides prices)', () => {
    const s = sel({ addOns: [{ id: 'frame', qty: 1 }], extraSupplySets: 2 });
    expect(quoteRequestFrom(s, { sizeId: 'size-11x14' })).toEqual({
      sizeId: 'size-11x14',
      mediumId: 'm-pencils',
      kitType: 'full_kit',
      supplySet: 12,
      copies: 2,
      addOns: [{ id: 'frame', qty: 1 }],
      extraSupplySets: 2,
    });
    expect(quoteRequestFrom(null, { kitType: 'download' })).toEqual({ kitType: 'download' });
  });

  it('CHK-1: cart lines never send extras with a download, nor extra sets without a Full kit', () => {
    const extras = { addOns: [{ id: 'frame', qty: 1 }], extraSupplySets: 1 };
    expect(toCartLine('d1', sel({ kitType: 'download', supplySet: null, copies: 3, ...extras }))).toMatchObject({ copies: 1, addOns: [], extraSupplySets: 0, supplySet: null });
    expect(toCartLine('d1', sel({ kitType: 'outline_only', supplySet: 12, ...extras }))).toMatchObject({ addOns: extras.addOns, extraSupplySets: 0, supplySet: null });
    expect(toCartLine('d1', sel(extras))).toMatchObject({ designId: 'd1', addOns: extras.addOns, extraSupplySets: 1, supplySet: 12, destination: 0 });
  });

  it('CHK-1: the cart shows each line\'s extras in words', () => {
    const line = {
      extraSupplySets: 1,
      addOns: [
        { id: 'f', sku: 'F', name: 'Frame, 8 x 10', qty: 2, unitPriceCents: 1800, totalCents: 3600, fitsSizeLabel: '8 x 10 in' },
        { id: 'a', sku: 'A', name: 'Apron', qty: 1, unitPriceCents: 1200, totalCents: 1200, fitsSizeLabel: null },
      ],
    };
    expect(extrasSummary(line)).toBe('1 extra supply set · Frame, 8 x 10 x 2 · Apron');
    expect(extrasSummary({ extraSupplySets: 0, addOns: [] })).toBe('');
  });
});

describe('Add more: other scenes and your own photo (CAT-7, CFG-5, PRD §6)', () => {
  const primary = design();
  it('CAT-7: the picker only offers the same audience; kids and couples never share an order built here', () => {
    expect(pickerAudience('kids')).toBe('kids');
    expect(pickerAudience('couples')).toBe('couples');
    expect(canAddScene(primary, [], design({ id: 'k1', audience: 'kids' }))).toEqual({ ok: false, reason: 'other_audience' });
    expect(canAddScene(design({ audience: 'kids' }), [], design({ id: 'c1', audience: 'couples' }))).toEqual({ ok: false, reason: 'other_audience' });
    expect(canAddScene(primary, [], design({ id: 'c2' }))).toEqual({ ok: true });
  });

  it('CFG-5: a scene is added once, never the page design itself, and at most MAX_EXTRA_SCENES', () => {
    expect(canAddScene(primary, [], primary)).toEqual({ ok: false, reason: 'same_as_this_design' });
    const scenes: SceneDraft[] = [{ design: design({ id: 'c2' }), selection: null }];
    expect(canAddScene(primary, scenes, design({ id: 'c2' }))).toEqual({ ok: false, reason: 'already_added' });
    const full = Array.from({ length: MAX_EXTRA_SCENES }, (_, i) => ({ design: design({ id: `s${i}` }), selection: null }));
    expect(canAddScene(primary, full, design({ id: 'new' }))).toEqual({ ok: false, reason: 'too_many' });
  });

  it('CFG-5: the order is this design first, then every quoted scene (unquoted scenes wait)', () => {
    const scenes: SceneDraft[] = [
      { design: design({ id: 'c2' }), selection: sel({ designId: 'c2', addOns: [{ id: 'brush', qty: 1 }] }) },
      { design: design({ id: 'c3' }), selection: null },
    ];
    const lines = orderLines('d1', sel(), scenes);
    expect(lines.map((l) => l.designId)).toEqual(['d1', 'c2']);
    expect(lines[1].addOns).toEqual([{ id: 'brush', qty: 1 }]);
    expect(orderLines('d1', null, [])).toEqual([]);
  });

  it('CHK-8: the review splits the server preview into lines added now and lines already in the cart', () => {
    const l = (id: string, draft: boolean) => ({ id, draft }) as CartLine;
    const preview = { lines: [l('a', false), l('new:0', true), l('new:1', true)] } as CartDto;
    const { adding, inCart } = splitPreview(preview);
    expect(adding.map((x) => x.id)).toEqual(['new:0', 'new:1']);
    expect(inCart.map((x) => x.id)).toEqual(['a']);
  });

  it('CFG-5: extra scenes survive a reload; junk in storage is ignored', () => {
    const store = new MemoryStore();
    const scenes: SceneDraft[] = [{ design: design({ id: 'c2', title: 'Beach' }), selection: sel({ designId: 'c2' }) }];
    saveScenes(store, 'd1', scenes);
    expect(loadScenes(store, 'd1')).toEqual(scenes);
    expect(loadScenes(store, 'other')).toEqual([]);
    store.setItem('bb_order_scenes:d1', '{"not":"an array"}');
    expect(loadScenes(store, 'd1')).toEqual([]);
    store.setItem('bb_order_scenes:d1', '[{"design":{"id":5}}]');
    expect(loadScenes(store, 'd1')).toEqual([]);
    saveScenes(store, 'd1', []);
    expect(store.data.has('bb_order_scenes:d1')).toBe(false);
  });

  it('M1-F09: "use your own photo" comes back only to a same-site path at the Add more step', () => {
    const store = new MemoryStore();
    const path = returnPathFor('/designs/sunset', new URLSearchParams('step=review&size=8x10'));
    expect(path).toBe('/designs/sunset?step=more&size=8x10');
    setOrderReturn(store, { path, designId: 'd1', title: 'Sunset' });
    expect(readOrderReturn(store)).toEqual({ path, designId: 'd1', title: 'Sunset' });
    clearOrderReturn(store);
    expect(readOrderReturn(store)).toBeNull();
    setOrderReturn(store, { path: '//evil.example/x', designId: 'd1', title: 'x' });
    expect(readOrderReturn(store)).toBeNull();
    store.setItem('bb_order_return', JSON.stringify({ path: 'https://evil.example', designId: 'd1' }));
    expect(readOrderReturn(store)).toBeNull();
  });
});
