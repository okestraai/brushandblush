/**
 * Seed: sizes, mediums, supplies, compatibility rules, Couples + Kids taxonomy (PRD §4, MVP scope),
 * the Groups merchandising view, an owner admin, and ~30 sample designs per collection with
 * placeholder art. Idempotent: safe to run repeatedly.
 *
 *   npm run db:seed                 (uses DATABASE_URL / STORAGE_DRIVER from .env)
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import bcrypt from 'bcryptjs';
import { PrismaClient, type AgeBand, type DetailLevel, type Orientation, type Pairing, type Prisma } from '@prisma/client';
import { DEFAULT_SEED_OWNER_PASSWORD, loadEnv, type Env } from '@bb/config';
import { LAUNCH_MERCH_VIEWS, LAUNCH_TAXONOMY, type StorageContainer } from '@bb/contracts';
import { placeholderSvg } from '../apps/api/src/providers/image/placeholder';
import { LocalStorageService } from '../apps/api/src/providers/storage/local-storage.service';
import { AzureStorageService } from '../apps/api/src/providers/storage/azure-storage.service';
import type { StorageService } from '../apps/api/src/providers/storage/storage-service';
import {
  COMPATIBILITY_RULES,
  COUPLE_PAIRINGS,
  COUPLES_DETAIL,
  EXTRA_SCENES,
  KIDS_AGE_BANDS,
  KIDS_DETAIL,
  LAUNCH_KITS,
  MEDIUMS,
  ORIENTATIONS,
  SAMPLE_SCENES,
  SIZES,
  SUPPLIES,
  slugify,
} from './seed-data';

export interface SeedOptions {
  /** Write placeholder SVGs to storage (default true). Tests pass false. */
  writeAssets?: boolean;
  log?: (msg: string) => void;
}

export interface SeedSummary {
  sizes: number;
  mediums: number;
  supplies: number;
  rules: number;
  collections: number;
  categories: number;
  designs: number;
  merchViews: number;
  kitsCreated: number;
}

function storageFor(env: Env): StorageService {
  return env.STORAGE_DRIVER === 'azure'
    ? new AzureStorageService(env.AZURE_STORAGE_CONNECTION_STRING)
    : new LocalStorageService(env.STORAGE_LOCAL_DIR, env.STORAGE_SIGNING_SECRET, env.API_PUBLIC_URL);
}

/** M1-F01b: refuse the dev default owner password in production (loadEnv refuses it too; runSeed takes any Env). */
export function assertSeedOwnerPasswordAllowed(env: Pick<Env, 'NODE_ENV' | 'SEED_OWNER_PASSWORD'>): void {
  if (env.NODE_ENV === 'production' && env.SEED_OWNER_PASSWORD === DEFAULT_SEED_OWNER_PASSWORD) {
    throw new Error('Refusing to seed: SEED_OWNER_PASSWORD is the dev default. Set a unique owner password for production.');
  }
}

/** Real sample outlines checked into prisma/seed-assets/<slug>/ (master.svg from vector_trace, coloured.png from coloured_example). */
const SEED_ASSETS_DIR = join(__dirname, 'seed-assets');

/** Sample colour guides (same shape the pipeline's metadata step writes) so dev orders print a real guide sheet. */
function sampleColourGuide(isKids: boolean, categorySlug: string): { palette: Array<{ name: string; hex: string }>; notes: string } {
  if (isKids)
    return {
      palette: [
        { name: 'Sunny yellow', hex: '#F6C945' },
        { name: 'Sky blue', hex: '#6BB6E8' },
        { name: 'Leaf green', hex: '#7CC47F' },
        { name: 'Berry pink', hex: '#E5739A' },
        { name: 'Pumpkin', hex: '#F39A4C' },
        { name: 'Grape', hex: '#9B7BC8' },
      ],
      notes: 'Big bright areas first, then the small ones. Any colour is the right colour.',
    };
  if (categorySlug === 'paint-night-scenery')
    return {
      palette: [
        { name: 'Apricot glow', hex: '#F2B880' },
        { name: 'Dusk rose', hex: '#D98C8C' },
        { name: 'Sunset coral', hex: '#E8735A' },
        { name: 'Plum shadow', hex: '#5B3A55' },
        { name: 'Twilight blue', hex: '#3E4C7A' },
        { name: 'Gold leaf', hex: '#C9A15B' },
      ],
      notes: 'Blend the sky from apricot at the horizon to rose and twilight blue at the top. Paint buildings and figures in plum shadow, and touch the water with gold leaf where the sun reflects.',
    };
  return {
    palette: [
      { name: 'Dusk rose', hex: '#D98C8C' },
      { name: 'Warm ivory', hex: '#F3E6D3' },
      { name: 'Sea glass', hex: '#9CC5B8' },
      { name: 'Plum shadow', hex: '#5B3A55' },
      { name: 'Gold leaf', hex: '#C9A15B' },
      { name: 'Soft sky', hex: '#A9C4E2' },
    ],
    notes: 'Start with the background, then skin and clothing, then the small details. Keep plum shadow for outlines of hair and the darkest folds.',
  };
}

type ColourGuide = { palette: Array<{ name: string; hex: string }>; notes: string };

/**
 * Showcase manifest (pipeline/scripts/sample-art.ts): the designs with real Higgsfield art, 3 per category.
 * Seed designs outside it are held (approved, off the store) until real art exists for them.
 */
function loadShowcase(): Map<string, { colourGuide?: ColourGuide }> | null {
  const p = join(SEED_ASSETS_DIR, 'samples.json');
  if (!existsSync(p)) return null;
  const m = JSON.parse(readFileSync(p, 'utf8')) as { designs: Array<{ slug: string; colourGuide?: ColourGuide }> };
  return new Map(m.designs.map((d) => [d.slug, d]));
}

/** SIZE-1: sizes the imaging worker's size gate passed for this master (seed-assets/<slug>/gate.json), if checked. */
function gatedSizes(slug: string): string[] | null {
  const p = join(SEED_ASSETS_DIR, slug, 'gate.json');
  if (!existsSync(p)) return null;
  const g = JSON.parse(readFileSync(p, 'utf8')) as { offered?: string[] };
  return Array.isArray(g.offered) && g.offered.length > 0 ? g.offered : null;
}

function realSampleArt(slug: string, title: string): { svg: string; w: number; h: number; colouredPng: Buffer | null; colouredDims: { w: number; h: number } } | null {
  const dir = join(SEED_ASSETS_DIR, slug);
  if (!existsSync(join(dir, 'master.svg'))) return null;
  const esc = title.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
  const svg = readFileSync(join(dir, 'master.svg'), 'utf8').replace(/<title>[^<]*<\/title>/, `<title>${esc}</title>`);
  const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  const pngPath = join(dir, 'coloured.png');
  const png = existsSync(pngPath) ? readFileSync(pngPath) : null;
  return { svg, w: vb ? Math.round(Number(vb[1])) : 896, h: vb ? Math.round(Number(vb[2])) : 1120, colouredPng: png, colouredDims: png ? { w: png.readUInt32BE(16), h: png.readUInt32BE(20) } : { w: 0, h: 0 } };
}

export async function runSeed(prisma: PrismaClient, env: Env, opts: SeedOptions = {}): Promise<SeedSummary> {
  const log = opts.log ?? (() => undefined);
  const writeAssets = opts.writeAssets ?? true;
  const storage = writeAssets ? storageFor(env) : null;
  if (storage) await storage.ensureContainers();

  // ── sizes, mediums, supplies ──────────────────────────────────────────────
  const sizeIds: Record<string, string> = {};
  for (const s of SIZES) {
    const row = await prisma.sizeOption.upsert({ where: { code: s.code }, create: { ...s }, update: { ...s } });
    sizeIds[s.code] = row.id;
  }
  const mediumIds: Record<string, string> = {};
  for (const m of MEDIUMS) {
    const row = await prisma.medium.upsert({ where: { code: m.code }, create: m, update: m });
    mediumIds[m.code] = row.id;
  }
  for (const s of SUPPLIES) {
    const data = { mediumId: s.medium ? mediumIds[s.medium] : null, kind: s.kind, name: s.name, setSize: s.setSize, priceCents: s.priceCents, kidsSafe: s.kidsSafe, stock: s.stock, fitsSizeId: s.fitsSize ? sizeIds[s.fitsSize] : null, active: s.active ?? true };
    await prisma.supplyItem.upsert({ where: { sku: s.sku }, create: { sku: s.sku, ...data }, update: data });
  }
  // Rules have no natural key: replace the set wholesale.
  await prisma.compatibilityRule.deleteMany();
  await prisma.compatibilityRule.createMany({
    data: COMPATIBILITY_RULES.map((r) => ({
      sizeId: r.size ? sizeIds[r.size] : null,
      mediumId: r.medium ? mediumIds[r.medium] : null,
      detailLevel: r.detailLevel,
      audience: r.audience,
      format: r.format,
      kitType: r.kitType,
      allowed: false,
      reasonCode: r.reasonCode,
      reason: r.reason,
    })),
  });
  log(`reference data: ${SIZES.length} sizes, ${MEDIUMS.length} mediums, ${SUPPLIES.length} supplies, ${COMPATIBILITY_RULES.length} rules`);

  // ── taxonomy ──────────────────────────────────────────────────────────────
  const categoryIds: Record<string, Record<string, string>> = {};
  const collectionRows: Record<string, { id: string; audience: 'couples' | 'kids' }> = {};
  let categoryCount = 0;
  for (const [ci, c] of LAUNCH_TAXONOMY.entries()) {
    const col = await prisma.collection.upsert({
      where: { storefront_slug: { storefront: c.storefront, slug: c.slug } },
      create: { storefront: c.storefront, slug: c.slug, name: c.name, audience: c.audience, sortOrder: ci },
      update: { name: c.name, audience: c.audience, sortOrder: ci },
    });
    collectionRows[c.slug] = { id: col.id, audience: col.audience };
    categoryIds[c.slug] = {};
    for (const [i, cat] of c.categories.entries()) {
      const row = await prisma.category.upsert({
        where: { storefront_collectionId_slug: { storefront: c.storefront, collectionId: col.id, slug: cat.slug } },
        create: { storefront: c.storefront, collectionId: col.id, slug: cat.slug, name: cat.name, sortOrder: i },
        update: { name: cat.name, sortOrder: i },
      });
      categoryIds[c.slug][cat.slug] = row.id;
      categoryCount++;
    }
  }

  // ── owner admin (TOTP enrolment happens on first sign-in, ADM-11) ────────
  // M1-F01b: never create a production owner with the public dev password; whoever signed in first would
  // enrol their own authenticator and own the store.
  assertSeedOwnerPasswordAllowed(env);
  const ownerHash = await bcrypt.hash(env.SEED_OWNER_PASSWORD, env.BCRYPT_ROUNDS);
  await prisma.user.upsert({
    where: { email: env.SEED_OWNER_EMAIL },
    create: { email: env.SEED_OWNER_EMAIL, name: 'Store owner', role: 'owner', passwordHash: ownerHash, emailVerifiedAt: new Date() },
    update: { role: 'owner' },
  });
  log(`owner admin: ${env.SEED_OWNER_EMAIL}`);

  // ── sample designs ────────────────────────────────────────────────────────
  let designCount = 0;
  // Every active size the gate passed is linked, kits-only ones too: kits check them per design (SIZE-1, SIZE-2).
  const allSizeCodes: string[] = SIZES.filter((s) => s.active).map((s) => s.code);
  const showcase = loadShowcase();
  let held = 0;
  // One row per design with resolved attributes: SAMPLE_SCENES derive theirs from position (n % 3, n % 2, as
  // always), then EXTRA_SCENES carry explicit ones and continue the per-collection index (so they rank after).
  type Row = { collectionSlug: string; categorySlug: string; title: string; detail: DetailLevel; orientation: Orientation; pairing: Pairing; ageBand: AgeBand | null; n: number };
  const rows: Row[] = [];
  const nextIndex: Record<string, number> = {};
  for (const { slug: collectionSlug, scenes } of SAMPLE_SCENES) {
    const isKids = collectionRows[collectionSlug].audience === 'kids';
    let n = 0;
    for (const [categorySlug, titles] of Object.entries(scenes)) {
      for (const title of titles) {
        rows.push({
          collectionSlug,
          categorySlug,
          title,
          detail: (isKids ? KIDS_DETAIL : COUPLES_DETAIL)[n % 3],
          orientation: ORIENTATIONS[n % 2],
          pairing: isKids ? 'not_applicable' : COUPLE_PAIRINGS[n % 3],
          ageBand: isKids ? KIDS_AGE_BANDS[n % 3] : null,
          n: n++,
        });
      }
    }
    nextIndex[collectionSlug] = n;
  }
  for (const e of EXTRA_SCENES) {
    rows.push({ collectionSlug: e.collection, categorySlug: e.category, title: e.title, detail: e.detail, orientation: e.orientation, pairing: e.pairing, ageBand: null, n: nextIndex[e.collection]++ });
  }
  for (const { collectionSlug, categorySlug, title, detail, orientation, pairing, ageBand, n } of rows) {
    const collection = collectionRows[collectionSlug];
    const isKids = collection.audience === 'kids';
    const slug = slugify(title);
    // SIZE-1: a gated master is sold only at the sizes it passed; intricate never at 5 x 7.
    const gated = gatedSizes(slug);
    const sizeCodes = allSizeCodes.filter((code) => (!gated || gated.includes(code)) && !(code === '5x7' && detail === 'intricate'));
    const featured = showcase ? showcase.get(slug) : undefined;
    const live = !showcase || featured !== undefined;
    if (!live) held++;
    const mediums = isKids
      ? ['crayons', 'markers', 'coloured_pencils']
      : detail === 'intricate'
        ? ['coloured_pencils', 'markers']
        : detail === 'simple'
          ? ['watercolour', 'acrylic', 'coloured_pencils']
          : ['coloured_pencils', 'watercolour', 'markers'];
    // Designs with real sample art rank first so the storefront shows real outlines before placeholders.
    const hasRealArt = existsSync(join(SEED_ASSETS_DIR, slug, 'master.svg'));
    const data: Omit<Prisma.DesignUncheckedCreateInput, 'slug' | 'storefront'> = {
      title,
      description: `${title}: a ${detail} ${isKids ? 'kids' : 'couples'} colouring outline.${hasRealArt ? '' : ' Placeholder art for development.'}`,
      collectionId: collection.id,
      categoryId: categoryIds[collectionSlug][categorySlug],
      audience: collection.audience,
      rating: isKids ? 'kids' : 'general',
      detailLevel: detail,
      ageBand,
      orientation,
      pairing,
      tags: [categorySlug, detail, ...(isKids ? ['kids'] : ['couples'])],
      status: live ? 'published' : 'approved',
      popularity: (hasRealArt ? 1000 : 100) - n,
      colourGuide: featured?.colourGuide ?? sampleColourGuide(isKids, categorySlug),
      publishedAt: live ? new Date(Date.UTC(2026, 11, 1) + n * 3_600_000) : null,
    };
    const design = await prisma.design.upsert({
      where: { storefront_slug: { storefront: 'main', slug } },
      create: { storefront: 'main', slug, ...data },
      update: data,
    });
    await prisma.designSize.deleteMany({ where: { designId: design.id } });
    await prisma.designSize.createMany({ data: sizeCodes.map((code) => ({ designId: design.id, sizeId: sizeIds[code] })) });
    await prisma.designMedium.deleteMany({ where: { designId: design.id } });
    await prisma.designMedium.createMany({ data: mediums.map((code) => ({ designId: design.id, mediumId: mediumIds[code] })) });

    const assets: Array<{ kind: 'preview' | 'coloured_example' | 'master'; container: StorageContainer; key: string }> = [
      { kind: 'preview', container: 'previews', key: `designs/${slug}/preview.svg` },
      { kind: 'coloured_example', container: 'previews', key: `designs/${slug}/coloured.svg` },
      { kind: 'master', container: 'masters', key: `designs/${slug}/master.svg` },
    ];
    await prisma.designAsset.deleteMany({ where: { designId: design.id } });
    // Real sample art (vector master + coloured example from the imaging worker) when prisma/seed-assets/<slug>
    // has it; otherwise placeholder art drawn from the title.
    const real = realSampleArt(slug, title);
    const { svg, w, h } = real ?? placeholderSvg(title, orientation, n + 1);
    for (const a of assets) {
      const colouredPng = a.kind === 'coloured_example' && real?.colouredPng;
      const key = colouredPng ? a.key.replace(/\.svg$/, '.png') : a.key;
      const contentType = colouredPng ? 'image/png' : 'image/svg+xml';
      const dims = colouredPng ? real!.colouredDims : { w, h };
      await prisma.designAsset.create({
        data: { designId: design.id, kind: a.kind, container: a.container, storageKey: key, contentType, widthPx: dims.w, heightPx: dims.h },
      });
      if (storage) await storage.put({ container: a.container, key, body: colouredPng ? real!.colouredPng! : Buffer.from(svg), contentType });
    }
    designCount++;
  }
  log(`designs: ${designCount} (${held} held for later)`);

  // Hold pipeline-generated designs published earlier without real art (dev mock runs) so the store shows only
  // the showcase. Same state as the admin Hold action: Catalog → Publish brings any of them back.
  if (showcase) {
    const { count } = await prisma.design.updateMany({
      where: { storefront: 'main', isCustom: false, status: 'published', generation: { isNot: null }, slug: { notIn: [...showcase.keys()] } },
      data: { status: 'approved', publishedAt: null },
    });
    if (count) log(`held ${count} published designs without showcase art`);
  }

  // ── Groups merchandising view: couples designs suited to parties ──────────
  for (const [i, v] of LAUNCH_MERCH_VIEWS.entries()) {
    const view = await prisma.merchView.upsert({
      where: { storefront_slug: { storefront: 'main', slug: v.slug } },
      create: { storefront: 'main', slug: v.slug, name: v.name, description: v.description, audience: v.audience, sortOrder: i },
      update: { name: v.name, description: v.description, audience: v.audience, sortOrder: i },
    });
    const picks = await prisma.design.findMany({
      where: { audience: v.audience, status: 'published', category: { slug: { in: ['date-night', 'at-the-beach', 'travel-and-cities', 'seasonal', 'nature-and-sunsets', 'paint-night-scenery'] } } },
      orderBy: { popularity: 'desc' },
      take: 12,
    });
    await prisma.merchViewDesign.deleteMany({ where: { viewId: view.id } });
    await prisma.merchViewDesign.createMany({ data: picks.map((d, idx) => ({ viewId: view.id, designId: d.id, sortOrder: idx })) });
  }

  // ── Curated kits (BUN-1): create missing kits only, so admin edits (BUN-7) survive a reseed ──
  let kitsCreated = 0;
  for (const [i, k] of LAUNCH_KITS.entries()) {
    const exists = await prisma.bundle.findUnique({ where: { storefront_slug: { storefront: 'main', slug: k.slug } } });
    if (exists) continue;
    const designs = await prisma.design.findMany({ where: { storefront: 'main', slug: { in: k.designs }, audience: 'couples', isCustom: false }, select: { id: true, slug: true, status: true } });
    const ordered = k.designs.map((s) => designs.find((d) => d.slug === s)).filter((d): d is (typeof designs)[number] => !!d);
    const live = ordered.filter((d) => d.status === 'published').length;
    // Publish only a complete kit (every design live; couples kits even); otherwise keep it as a draft to fix in admin.
    const publishable = live === k.designs.length && live >= 2 && (k.kind === 'group' || live % 2 === 0);
    await prisma.bundle.create({
      data: {
        storefront: 'main',
        slug: k.slug,
        name: k.name,
        description: k.description,
        kind: k.kind,
        pairing: k.pairing,
        status: publishable ? 'published' : 'draft',
        sortOrder: i * 10,
        designs: { create: ordered.map((d, idx) => ({ designId: d.id, sortOrder: idx })) },
      },
    });
    kitsCreated++;
    if (!publishable) log(`kit ${k.slug} saved as a draft: ${live} of ${k.designs.length} designs are published`);
  }

  return {
    sizes: SIZES.length,
    mediums: MEDIUMS.length,
    supplies: SUPPLIES.length,
    rules: COMPATIBILITY_RULES.length,
    collections: LAUNCH_TAXONOMY.length,
    categories: categoryCount,
    designs: designCount,
    merchViews: LAUNCH_MERCH_VIEWS.length,
    kitsCreated,
  };
}

if (require.main === module) {
  const env = loadEnv();
  const prisma = new PrismaClient();
  runSeed(prisma, env, { log: (m) => console.log(`[seed] ${m}`) })
    .then((summary) => console.log('[seed] done', summary))
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
