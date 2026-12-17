import { PrismaClient } from '@prisma/client';
import { loadEnv } from '@bb/config';
import { isAdultRating, LAUNCH_TAXONOMY } from '@bb/contracts';
import bcrypt from 'bcryptjs';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runSeed } from '../../../prisma/seed';
import { SAMPLE_DESIGN_SLUGS } from '../../../prisma/seed-data';

// Other suites add their own rows to the shared test DB; assertions about designs look at seeded ones.
const seeded = { slug: { in: SAMPLE_DESIGN_SLUGS } };

describe('Seed integrity (PRD §4, §5)', () => {
  const prisma = new PrismaClient();
  const env = loadEnv();
  let summary: Awaited<ReturnType<typeof runSeed>>;

  beforeAll(async () => {
    summary = await runSeed(prisma, env, { writeAssets: false });
  });
  afterAll(() => prisma.$disconnect());

  it('loads Couples and Kids only (Intimate removed from MVP), with every PRD §4 category', async () => {
    const collections = await prisma.collection.findMany({ include: { categories: true } });
    expect(collections.map((c) => c.slug).sort()).toEqual(['couples', 'kids']);
    for (const c of LAUNCH_TAXONOMY) {
      const row = collections.find((x) => x.slug === c.slug)!;
      expect(row.categories.map((x) => x.slug).sort()).toEqual(c.categories.map((x) => x.slug).sort());
    }
    expect(collections.every((c) => c.storefront === 'main')).toBe(true);
  });

  it('publishes the showcase with real art: 3 per kids category, 6 per couples category (4 man+woman), the rest held', async () => {
    const categories = await prisma.category.findMany({ include: { collection: true, designs: { where: { ...seeded, status: 'published' }, include: { assets: true } } } });
    for (const c of categories) {
      const couples = c.collection.audience === 'couples';
      expect(c.designs, c.slug).toHaveLength(couples ? 6 : 3);
      // CAT-6: every pairing stays represented; the extra designs are man+woman (owner, 2026-12-14).
      if (couples) expect(c.designs.map((d) => d.pairing).sort(), c.slug).toEqual(['two_men', 'two_women', 'woman_man', 'woman_man', 'woman_man', 'woman_man']);
      // Real art: a traced master in git, and the coloured PNG once pulled from Azure Blob (sample-art pull).
      for (const d of c.designs) {
        const dir = join(__dirname, '../../../prisma/seed-assets', d.slug);
        expect(existsSync(join(dir, 'master.svg')), d.slug).toBe(true);
        if (existsSync(join(dir, 'coloured.png'))) expect(d.assets.find((a) => a.kind === 'coloured_example')?.contentType, d.slug).toBe('image/png');
      }
    }
    const held = await prisma.design.findMany({ where: { ...seeded, status: { not: 'published' } } });
    expect(held.every((d) => d.status === 'approved' && d.publishedAt === null)).toBe(true);
    const empty = await prisma.category.findMany({ where: { designs: { none: {} } } });
    expect(empty).toEqual([]);
  });

  it('SIZE-1: a gated sample is offered only at the sizes its master passed', async () => {
    const designs = await prisma.design.findMany({ where: { ...seeded, status: 'published' }, include: { sizes: { include: { size: true } } } });
    for (const d of designs) {
      const gate = join(__dirname, '../../../prisma/seed-assets', d.slug, 'gate.json');
      if (!existsSync(gate)) continue;
      const offered = (JSON.parse(readFileSync(gate, 'utf8')) as { offered: string[] }).offered;
      for (const s of d.sizes) expect(offered, `${d.slug} ${s.size.code}`).toContain(s.size.code);
    }
  });

  it('stores no adult rating anywhere', async () => {
    const designs = await prisma.design.findMany({ select: { rating: true } });
    expect(designs.some((d) => isAdultRating(d.rating))).toBe(false);
  });

  it('kids designs are rated kids, carry an age band, and never recommend non-kids-safe media (CFG-6)', async () => {
    const kidsDesigns = await prisma.design.findMany({ where: { ...seeded, audience: 'kids' }, include: { mediums: { include: { medium: true } } } });
    for (const d of kidsDesigns) {
      expect(d.rating).toBe('kids');
      expect(d.ageBand).not.toBeNull();
      expect(d.mediums.every((m) => m.medium.kidsSafe)).toBe(true);
    }
  });

  it('couples designs cover every pairing (CAT-6)', async () => {
    const pairings = await prisma.design.groupBy({ by: ['pairing'], where: { ...seeded, audience: 'couples' }, _count: true });
    expect(pairings.map((p) => p.pairing).sort()).toEqual(['two_men', 'two_women', 'woman_man']);
  });

  it('SIZE-2 loads four sizes: 11 x 14 (default) and 16 x 20 sell singly, 5 x 7 and 8 x 10 are kits-only; integer-cent prices', async () => {
    const sizes = await prisma.sizeOption.findMany({ orderBy: { sortOrder: 'asc' } });
    expect(sizes.map((s) => s.code)).toEqual(['5x7', '8x10', '11x14', '16x20']);
    expect(sizes.every((s) => s.active)).toBe(true);
    expect(sizes.filter((s) => s.kitsOnly).map((s) => s.code)).toEqual(['5x7', '8x10']);
    expect(sizes.filter((s) => s.isDefault).map((s) => s.code)).toEqual(['11x14']);
    // Frames are a single-design extra: no 8 x 10 frame is sold.
    expect((await prisma.supplyItem.findUniqueOrThrow({ where: { sku: 'ADD-FRAME-8X10' } })).active).toBe(false);
    for (const s of sizes) {
      expect(Number.isInteger(s.basePriceCents) && s.basePriceCents > 0).toBe(true);
      expect(Number.isInteger(s.downloadPriceCents) && s.downloadPriceCents > 0).toBe(true);
    }
  });

  it('maps each medium to its surface (CFG-1) and only acrylic is not kids-safe', async () => {
    const mediums = await prisma.medium.findMany();
    expect(mediums).toHaveLength(5);
    expect(mediums.find((m) => m.code === 'acrylic')).toMatchObject({ surface: 'Canvas panel', kidsSafe: false, inkProfile: 'waterproof' });
    expect(mediums.find((m) => m.code === 'coloured_pencils')).toMatchObject({ inkProfile: 'light_grey' });
    expect(mediums.filter((m) => !m.kidsSafe).map((m) => m.code)).toEqual(['acrylic']);
  });

  it('has the PRD compatibility rules (CFG-2, CFG-6), each with a reason', async () => {
    const rules = await prisma.compatibilityRule.findMany({ include: { size: true, medium: true } });
    const has = (pred: (r: (typeof rules)[number]) => boolean) => rules.some((r) => !r.allowed && r.reason.length > 0 && pred(r));
    expect(has((r) => r.size?.code === '5x7' && r.medium?.code === 'acrylic')).toBe(true);
    expect(has((r) => r.size?.code === '5x7' && r.detailLevel === 'intricate' && r.medium === null)).toBe(true);
    expect(has((r) => r.audience === 'kids' && r.medium?.code === 'acrylic' && r.size === null)).toBe(true);
  });

  it('every rule has a stable reason code and short UI copy; no format rules (copies replace formats)', async () => {
    const rules = await prisma.compatibilityRule.findMany({ include: { size: true } });
    for (const r of rules) {
      expect(r.reasonCode).toMatch(/^[a-z0-9_]+$/);
      expect(r.reason.length).toBeLessThanOrEqual(60);
    }
    // DECISIONS 2026-12-13 "Copies replace the Duet/Shared formats": Shared is a hint on 11 x 14 / 16 x 20, not a rule.
    expect(rules.filter((r) => r.format !== null)).toEqual([]);
  });

  it('never offers 5 x 7 for intricate designs', async () => {
    const offending = await prisma.design.findMany({ where: { detailLevel: 'intricate', sizes: { some: { size: { code: '5x7' } } } } });
    expect(offending).toEqual([]);
  });

  it('every design has preview, coloured example and master assets, and at least one size and medium', async () => {
    const designs = await prisma.design.findMany({ where: seeded, include: { assets: true, sizes: true, mediums: true } });
    for (const d of designs) {
      expect(d.assets.map((a) => a.kind).sort()).toEqual(['coloured_example', 'master', 'preview']);
      expect(d.sizes.length).toBeGreaterThan(0);
      expect(d.mediums.length).toBeGreaterThan(0);
    }
  });

  it('kids supplies have washable options for every kids-safe medium', async () => {
    const supplies = await prisma.supplyItem.findMany({ where: { kind: 'supply_set', kidsSafe: true }, include: { medium: true } });
    expect(new Set(supplies.map((s) => s.medium!.code))).toEqual(new Set(['coloured_pencils', 'crayons', 'markers', 'watercolour']));
  });

  it('Groups is a merchandising view of couples designs only (never kids)', async () => {
    const view = await prisma.merchView.findFirstOrThrow({ where: { slug: 'groups' }, include: { designs: { include: { design: true } } } });
    expect(view.audience).toBe('couples');
    expect(view.designs.length).toBeGreaterThan(0);
    expect(view.designs.every((d) => d.design.audience === 'couples')).toBe(true);
  });

  it('creates the owner admin with a bcrypt password and no TOTP yet', async () => {
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: env.SEED_OWNER_EMAIL } });
    expect(owner.role).toBe('owner');
    expect(await bcrypt.compare(env.SEED_OWNER_PASSWORD, owner.passwordHash!)).toBe(true);
    expect(owner.totpEnabledAt).toBeNull();
  });

  it('is idempotent', async () => {
    const again = await runSeed(prisma, env, { writeAssets: false });
    expect(again).toEqual(summary);
    expect(await prisma.design.count({ where: seeded })).toBe(summary.designs);
    expect(SAMPLE_DESIGN_SLUGS).toHaveLength(summary.designs);
    expect(await prisma.user.count({ where: { email: env.SEED_OWNER_EMAIL } })).toBe(1);
  });
});
