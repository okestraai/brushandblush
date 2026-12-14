import { describe, expect, it } from 'vitest';
import type { AdminKit } from '@bb/contracts';
import { addDesigns, draftFromKit, draftToInput, emptyDraft, fieldErrors, groupKits, kitErrorText, kitHints, kitSizeText, kitSizes, moveItem, pairingLabel, publishBlocker, slugify, type KitDesign } from './kits';

const design = (id: string, over: Partial<KitDesign> = {}): KitDesign => ({ id, slug: id, title: id, status: 'published', categorySlug: 'date-night', pairing: 'woman_man', previewUrl: null, ...over });
const kit = (over: Partial<AdminKit> = {}): AdminKit => ({
  id: 'k1',
  slug: 'sunset-lovers',
  name: 'Sunset lovers',
  description: '',
  kind: 'couples',
  pairing: 'woman_man',
  status: 'published',
  sortOrder: 0,
  discountPct: null,
  designs: [design('a'), design('b')],
  warnings: [],
  updatedAt: '',
  ...over,
});

describe('admin kits: editor helpers (BUN-7)', () => {
  it('BUN-7 slugify makes a web address from the kit name', () => {
    expect(slugify('Milestones & Memories!')).toBe('milestones-and-memories');
    expect(slugify("  Two women: our favourites ")).toBe('two-women-our-favourites');
    expect(slugify('Café crème')).toBe('cafe-creme');
    expect(slugify("Lovers' lane")).toBe('lovers-lane');
    expect(slugify('x'.repeat(100)).length).toBe(80);
    expect(slugify('***')).toBe('');
  });
  it('BUN-7 field errors mirror AdminKitInput', () => {
    expect(fieldErrors(emptyDraft())).toMatchObject({ name: expect.any(String), slug: expect.any(String), designs: expect.any(String) });
    const ok = { ...emptyDraft(), name: 'Date night', slug: 'date-night', designs: [design('a')] };
    expect(fieldErrors(ok)).toEqual({});
    expect(fieldErrors({ ...ok, slug: 'Date Night' }).slug).toMatch(/Lowercase/);
    expect(fieldErrors({ ...ok, discountPct: '51' }).discountPct).toBeDefined();
    expect(fieldErrors({ ...ok, discountPct: '' }).discountPct).toBeUndefined();
    expect(fieldErrors({ ...ok, sortOrder: '-1' }).sortOrder).toBeDefined();
  });
  it('BUN-7 draftToInput: blank discount uses the tiers; group kits have no pairing; designIds keep curator order', () => {
    const d = { ...draftFromKit(kit({ designs: [design('b'), design('a')] })), discountPct: ' ', sortOrder: '5' };
    expect(draftToInput(d)).toEqual({ slug: 'sunset-lovers', name: 'Sunset lovers', description: '', kind: 'couples', pairing: 'woman_man', status: 'published', sortOrder: 5, discountPct: null, designIds: ['b', 'a'] });
    expect(draftToInput({ ...d, kind: 'group', discountPct: '12' })).toMatchObject({ pairing: null, discountPct: 12 });
    expect(draftFromKit(kit({ discountPct: 15, pairing: null }))).toMatchObject({ discountPct: '15', pairing: null });
  });
  it('BUN-7 reorder, add without duplicates, group by kind', () => {
    const list = [design('a'), design('b'), design('c')];
    expect(moveItem(list, 0, 1).map((d) => d.id)).toEqual(['b', 'a', 'c']);
    expect(moveItem(list, 2, -1).map((d) => d.id)).toEqual(['a', 'c', 'b']);
    expect(moveItem(list, 0, -1)).toBe(list);
    expect(moveItem(list, 2, 1)).toBe(list);
    expect(addDesigns(list, [design('b'), design('d'), design('d')]).map((d) => d.id)).toEqual(['a', 'b', 'c', 'd']);
    const groups = groupKits([kit({ id: 'g', kind: 'group' }), kit({ id: 'c' })]);
    expect(groups.map((g) => [g.kind, g.kits.map((k) => k.id)])).toEqual([
      ['couples', ['c']],
      ['group', ['g']],
    ]);
    expect(pairingLabel(null)).toBe('Mixed');
    expect(pairingLabel('two_men')).toBe('Two men');
  });
  it('BUN-7 shows the server message for 4xx, with fallbacks by code', () => {
    expect(kitErrorText('slug_taken', 'Another kit already uses that web address')).toBe('Another kit already uses that web address');
    expect(kitErrorText('slug_taken', '409 Conflict')).toBe('Another kit already uses that web address.');
    expect(kitErrorText('couples_only', '')).toMatch(/couples designs only/);
  });
});

describe('admin kits: kit sizes and publish rules (BUN-2)', () => {
  it('BUN-2 couples kits offer every even size up to the published design count (first N in order)', () => {
    const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => design(id));
    expect(kitSizes('couples', six)).toEqual([2, 4, 6]);
    expect(kitSizes('couples', six.slice(0, 5))).toEqual([2, 4]);
    expect(kitSizes('couples', [...six.slice(0, 4), design('x', { status: 'draft' })])).toEqual([2, 4]);
    expect(kitSizes('group', six)).toEqual([]);
    expect(kitSizeText('couples', six)).toBe('Shoppers can pick 2, 4 or 6 designs: the first N in this order.');
    expect(kitSizeText('couples', six.slice(0, 4))).toBe('Shoppers can pick 2 or 4 designs: the first N in this order.');
    expect(kitSizeText('couples', six.slice(0, 2))).toBe('Shoppers get all 2 designs.');
    expect(kitSizeText('couples', six.slice(0, 1))).toMatch(/at least 2/);
    expect(kitSizeText('group', six)).toMatch(/number of people/);
  });
  it('BUN-2 hints flag an odd count, unpublished designs, too few designs and a pairing mismatch', () => {
    const texts = (h: ReturnType<typeof kitHints>) => h.map((x) => x.text).join(' | ');
    expect(kitHints({ kind: 'couples', pairing: 'woman_man', designs: [design('a'), design('b')] })).toEqual([]);
    expect(texts(kitHints({ kind: 'couples', pairing: 'woman_man', designs: [design('a'), design('b'), design('c')] }))).toMatch(/Odd number of designs \(3\)/);
    expect(texts(kitHints({ kind: 'group', pairing: null, designs: [design('a'), design('b'), design('c')] }))).not.toMatch(/Odd/);
    expect(texts(kitHints({ kind: 'couples', pairing: 'woman_man', designs: [design('a'), design('b', { status: 'draft' })] }))).toMatch(/1 design is not published.*at least 2/);
    expect(texts(kitHints({ kind: 'couples', pairing: 'two_women', designs: [design('a'), design('b')] }))).toMatch(/pairing/);
    expect(texts(kitHints({ kind: 'couples', pairing: null, designs: [design('a'), design('b', { pairing: 'two_men' })] }))).not.toMatch(/pairing/);
  });
  it('BUN-2 publish needs every design published, at least 2, and an even count for couples', () => {
    expect(publishBlocker({ kind: 'couples', designs: [design('a'), design('b')] })).toBeNull();
    expect(publishBlocker({ kind: 'couples', designs: [design('a'), design('b'), design('c')] })).toMatch(/even/);
    expect(publishBlocker({ kind: 'group', designs: [design('a'), design('b'), design('c')] })).toBeNull();
    expect(publishBlocker({ kind: 'group', designs: [design('a')] })).toMatch(/at least 2/);
    expect(publishBlocker({ kind: 'couples', designs: [design('a'), design('b', { status: 'retired' })] })).toMatch(/Publish every design/);
  });
});
