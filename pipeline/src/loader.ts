import { createHash } from 'node:crypto';
import { Prisma, type PrismaClient, type DesignStatus } from '@prisma/client';
import type { AgeBand, DesignRating, DetailLevel, Orientation, Pairing, StorageContainer } from '@bb/contracts';
import type { StorageService } from '../../apps/api/src/providers/storage/storage-service';
import { DesignIntegrityService } from '../../apps/api/src/integrity/design-integrity.service';
import type { DesignMetadata } from './llm-steps';

export const slugify = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

/** Deterministic per run + row, so a resumed run finds a design it already loaded instead of duplicating it. */
export const designSlug = (title: string, runId: string, rowKey: string): string =>
  `${slugify(title) || 'design'}-${createHash('sha256').update(`${runId}|${rowKey}`).digest('hex').slice(0, 8)}`;

export interface LoadInput {
  runId: string;
  rowKey: string;
  slug: string;
  collectionId: string;
  categoryId: string;
  rating: DesignRating;
  detailLevel: DetailLevel;
  ageBand: AgeBand | null;
  orientation: Orientation;
  pairing: Pairing;
  metadata: DesignMetadata;
  scene: string;
  template: { id: string; version: number };
  prompt: string;
  negativePrompt: string;
  provider: string;
  modelVersion: string;
  seed: number | null;
  llmModel: string;
  llmOutput: unknown;
  checks: Record<string, unknown>;
  checksPassed: boolean;
  phash: string;
  svg: string;
  masters: Array<{ code: string; svg: string }>;
  offeredSizeCodes: string[];
  previewPng: Buffer;
  colouredPng: Buffer;
  sourceImage: { bytes: Buffer; contentType: string };
  cleanedPng: Buffer;
  status: Extract<DesignStatus, 'in_review' | 'published'>;
  mediumCodes: string[];
}

/** PRD §18 steps 8-9: store assets (vector masters, previews rendered from them), then write the design with its generation record. */
export async function loadDesign(prisma: PrismaClient, storage: StorageService, input: LoadInput): Promise<{ id: string; slug: string }> {
  const integrity = new DesignIntegrityService(prisma as never);
  await integrity.assertPlacement({ rating: input.rating, collectionId: input.collectionId, categoryId: input.categoryId, ageBand: input.ageBand });
  const base = `designs/${input.slug}`;
  const sourceExt = input.sourceImage.contentType.includes('jpeg') ? 'jpg' : input.sourceImage.contentType.includes('webp') ? 'webp' : 'png';
  const files: Array<{ container: StorageContainer; key: string; body: Buffer; contentType: string }> = [
    { container: 'masters', key: `${base}/master.svg`, body: Buffer.from(input.svg), contentType: 'image/svg+xml' },
    ...input.masters.map((m) => ({ container: 'masters' as const, key: `${base}/master-${m.code}.svg`, body: Buffer.from(m.svg), contentType: 'image/svg+xml' })),
    { container: 'previews', key: `${base}/preview.png`, body: input.previewPng, contentType: 'image/png' },
    { container: 'previews', key: `${base}/coloured.png`, body: input.colouredPng, contentType: 'image/png' },
    // Audit only (DECISIONS: the generated raster is never printed or shown): the provider output and the cleaned raster.
    { container: 'masters', key: `${base}/source.${sourceExt}`, body: input.sourceImage.bytes, contentType: input.sourceImage.contentType },
    { container: 'masters', key: `${base}/cleaned.png`, body: input.cleanedPng, contentType: 'image/png' },
  ];
  for (const f of files) await storage.put(f);

  const sizes = await prisma.sizeOption.findMany({ where: { code: { in: input.offeredSizeCodes } } });
  const mediums = await prisma.medium.findMany({ where: { code: { in: input.mediumCodes } } });
  const sizeId = new Map(sizes.map((s) => [s.code, s.id]));
  const now = new Date();
  const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
  const collection = await prisma.collection.findUniqueOrThrow({ where: { id: input.collectionId } });

  return prisma.$transaction(async (tx) => {
    const design = await tx.design.create({
      data: {
        storefront: 'main',
        slug: input.slug,
        title: input.metadata.title,
        description: input.metadata.description,
        collectionId: input.collectionId,
        categoryId: input.categoryId,
        audience: collection.audience,
        rating: input.rating,
        detailLevel: input.detailLevel,
        ageBand: input.ageBand,
        orientation: input.orientation,
        pairing: input.pairing,
        tags: input.metadata.tags,
        colourGuide: json(input.metadata.colourGuide),
        status: input.status,
        publishedAt: input.status === 'published' ? now : null,
      },
    });
    if (sizes.length) await tx.designSize.createMany({ data: sizes.map((s) => ({ designId: design.id, sizeId: s.id })) });
    if (mediums.length) await tx.designMedium.createMany({ data: mediums.map((m) => ({ designId: design.id, mediumId: m.id })) });
    await tx.designAsset.createMany({
      data: [
        { designId: design.id, kind: 'master', container: 'masters', storageKey: `${base}/master.svg`, contentType: 'image/svg+xml' },
        ...input.masters
          .filter((m) => sizeId.has(m.code))
          .map((m) => ({ designId: design.id, kind: 'master' as const, sizeId: sizeId.get(m.code)!, container: 'masters', storageKey: `${base}/master-${m.code}.svg`, contentType: 'image/svg+xml' })),
        { designId: design.id, kind: 'preview', container: 'previews', storageKey: `${base}/preview.png`, contentType: 'image/png' },
        { designId: design.id, kind: 'coloured_example', container: 'previews', storageKey: `${base}/coloured.png`, contentType: 'image/png' },
      ],
    });
    await tx.designGeneration.create({
      data: {
        designId: design.id,
        runId: input.runId,
        rowKey: input.rowKey,
        scene: input.scene,
        templateId: input.template.id,
        templateVersion: input.template.version,
        prompt: input.prompt,
        negativePrompt: input.negativePrompt,
        generator: input.provider,
        modelVersion: input.modelVersion,
        seed: input.seed,
        llmModel: input.llmModel,
        llmOutput: json(input.llmOutput),
        checks: json({ ...input.checks, audit: { sourceKey: `${base}/source.${sourceExt}`, cleanedKey: `${base}/cleaned.png` } }),
        checksPassed: input.checksPassed,
        perceptualHash: input.phash,
        // MOD-3: proposed by the pipeline from the category; a human confirms it in review.
        proposedRating: input.rating,
      },
    });
    return { id: design.id, slug: design.slug };
  });
}

/** Hashes of every catalog design in the collection (including rejected ones), for duplicate detection. */
export async function existingHashes(prisma: PrismaClient, collectionId: string): Promise<Array<{ id: string; hash: string }>> {
  const rows = await prisma.designGeneration.findMany({ where: { perceptualHash: { not: null }, design: { collectionId } }, select: { designId: true, perceptualHash: true } });
  return rows.map((r) => ({ id: r.designId, hash: r.perceptualHash! }));
}

/** Recommended mediums per design, same rules as the dev seed: kids get kids-safe media only (CFG-6). */
export function mediumsFor(audience: 'couples' | 'kids', detail: DetailLevel): string[] {
  if (audience === 'kids') return ['crayons', 'markers', 'coloured_pencils'];
  if (detail === 'intricate') return ['coloured_pencils', 'markers'];
  if (detail === 'simple') return ['watercolour', 'acrylic', 'coloured_pencils'];
  return ['coloured_pencils', 'watercolour', 'markers'];
}
