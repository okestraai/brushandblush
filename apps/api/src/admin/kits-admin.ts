import { Body, Controller, Delete, Get, Header, HttpCode, HttpStatus, Injectable, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Prisma } from '@prisma/client';
import { ADMIN_AREAS, AdminKitInput, AdminKitPatch, type AdminKit, type StaffRole } from '@bb/contracts';
import { CurrentAuth, Roles } from '../auth/decorators';
import type { AuthContext } from '../auth/auth.types';
import { ZodPipe } from '../common/zod.pipe';
import { clientIp } from '../common/request';
import { ApiException } from '../common/api-exception';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AssetService } from '../assets/asset.service';

const KIT_INCLUDE = {
  designs: {
    orderBy: { sortOrder: 'asc' },
    include: {
      design: {
        select: {
          id: true,
          slug: true,
          title: true,
          status: true,
          pairing: true,
          retiredAt: true,
          category: { select: { slug: true } },
          assets: { where: { kind: 'preview', container: 'previews' }, select: { id: true }, orderBy: { createdAt: 'asc' }, take: 1 },
        },
      },
    },
  },
} satisfies Prisma.BundleInclude;
type KitRow = Prisma.BundleGetPayload<{ include: typeof KIT_INCLUDE }>;
interface Actor {
  userId: string;
  ip: string | null;
}

/**
 * BUN-7: curated kits in admin. Every write is audit-logged (ADM-10). A kit holds catalog couples designs only
 * (BUN-8, CAT-7; the database trigger enforces it too). A kit can be saved as a draft with problems; publishing needs a
 * valid kit: couples kits an even number (2+) of published designs (BUN-2), group kits at least 2 published designs.
 */
/** Kit slugs that would collide with storefront routes under /kits. */
const RESERVED_SLUGS = new Set(['build', 'for-design', 'quote']);
function assertSlugFree(slug: string): void {
  if (RESERVED_SLUGS.has(slug)) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'slug_reserved', 'That web address is used by the store. Choose another.');
}

@Injectable()
export class KitsAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly assets: AssetService,
  ) {}

  private warnings(row: Pick<KitRow, 'kind' | 'pairing' | 'designs'>): string[] {
    const live = row.designs.filter((d) => d.design.status === 'published' && !d.design.retiredAt);
    const out: string[] = [];
    const notLive = row.designs.length - live.length;
    if (notLive) out.push(`${notLive} ${notLive === 1 ? 'design is' : 'designs are'} not published; shoppers won't see ${notLive === 1 ? 'it' : 'them'}.`);
    if (row.kind === 'couples' && live.length % 2 === 1) out.push('Couples kits need an even number of designs; the last one is left out of the largest kit size.');
    if (live.length < 2) out.push('A kit needs at least 2 published designs.');
    if (row.pairing && row.designs.some((d) => d.design.pairing !== row.pairing)) out.push("Some designs don't match the kit's pairing.");
    return out;
  }

  private toDto(row: KitRow): AdminKit {
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      description: row.description,
      kind: row.kind,
      pairing: row.pairing,
      status: row.status,
      sortOrder: row.sortOrder,
      discountPct: row.discountPct,
      designs: row.designs.map(({ design: d }) => ({
        id: d.id,
        slug: d.slug,
        title: d.title,
        status: d.retiredAt ? 'retired' : d.status,
        categorySlug: d.category?.slug ?? '',
        pairing: d.pairing,
        previewUrl: d.assets[0] ? this.assets.publicPreviewPath(d.assets[0].id) : null,
      })),
      warnings: this.warnings(row),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async list(): Promise<AdminKit[]> {
    const rows = await this.prisma.bundle.findMany({ where: { storefront: 'main' }, include: KIT_INCLUDE, orderBy: [{ kind: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }] });
    return rows.map((r) => this.toDto(r));
  }

  private async load(id: string): Promise<KitRow> {
    const row = await this.prisma.bundle.findFirst({ where: { id, storefront: 'main' }, include: KIT_INCLUDE });
    if (!row) throw new ApiException(HttpStatus.NOT_FOUND, 'not_found', 'Kit not found');
    return row;
  }

  async get(id: string): Promise<AdminKit> {
    return this.toDto(await this.load(id));
  }

  /** BUN-8: only catalog couples designs, never retired; returns them in the given order. */
  private async checkDesigns(ids: string[]) {
    const unique = [...new Set(ids)];
    if (unique.length !== ids.length) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'validation_failed', 'A design is in the kit twice');
    const rows = await this.prisma.design.findMany({ where: { id: { in: unique }, storefront: 'main' }, select: { id: true, audience: true, isCustom: true, status: true, retiredAt: true, pairing: true } });
    if (rows.length !== unique.length) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'validation_failed', 'Some designs were not found');
    if (rows.some((d) => d.audience !== 'couples' || d.isCustom)) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'couples_only', 'Kits hold couples designs only (no kids designs, no custom outlines)');
    if (rows.some((d) => d.status === 'retired' || d.retiredAt)) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'validation_failed', 'Retired designs cannot be added to a kit');
    const byId = new Map(rows.map((r) => [r.id, r]));
    return unique.map((id) => byId.get(id)!);
  }

  private assertPublishable(kind: 'couples' | 'group', designs: Array<{ status: string }>): void {
    const live = designs.filter((d) => d.status === 'published').length;
    if (live !== designs.length) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'kit_not_publishable', 'Publish every design in the kit first, or remove the unpublished ones');
    if (live < 2) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'kit_not_publishable', 'A kit needs at least 2 published designs');
    if (kind === 'couples' && live % 2 === 1) throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'kit_not_publishable', 'Couples kits need an even number of designs (BUN-2)');
  }

  async create(input: AdminKitInput, actor: Actor): Promise<AdminKit> {
    assertSlugFree(input.slug);
    const designs = await this.checkDesigns(input.designIds);
    if (input.status === 'published') this.assertPublishable(input.kind, designs);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const created = await tx.bundle.create({
          data: {
            storefront: 'main',
            slug: input.slug,
            name: input.name,
            description: input.description,
            kind: input.kind,
            pairing: input.kind === 'couples' ? input.pairing : null,
            status: input.status,
            sortOrder: input.sortOrder,
            // Group kits price on the group pack tiers (DECISIONS 2026-12-14), so they carry no kit discount.
            discountPct: input.kind === 'group' ? null : input.discountPct,
            designs: { create: designs.map((d, i) => ({ designId: d.id, sortOrder: i })) },
          },
        });
        await this.audit.record({ actorId: actor.userId, action: 'kit.create', subjectType: 'bundle', subjectId: created.id, after: input, ip: actor.ip }, tx);
        return created;
      });
      return this.get(row.id);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ApiException(HttpStatus.CONFLICT, 'slug_taken', 'Another kit already uses that web address');
      throw e;
    }
  }

  async update(id: string, patch: AdminKitPatch, actor: Actor): Promise<AdminKit> {
    const before = await this.load(id);
    const kind = patch.kind ?? before.kind;
    if (patch.slug !== undefined) assertSlugFree(patch.slug);
    const designs = patch.designIds ? await this.checkDesigns(patch.designIds) : before.designs.map((d) => ({ id: d.design.id, status: d.design.retiredAt ? 'retired' : d.design.status }));
    const status = patch.status ?? before.status;
    if (status === 'published') this.assertPublishable(kind, designs);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.bundle.update({
          where: { id },
          data: {
            ...(patch.slug !== undefined ? { slug: patch.slug } : {}),
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.description !== undefined ? { description: patch.description } : {}),
            kind,
            pairing: kind === 'couples' ? (patch.pairing !== undefined ? patch.pairing : before.pairing) : null,
            status,
            ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
            ...(kind === 'group' ? { discountPct: null } : patch.discountPct !== undefined ? { discountPct: patch.discountPct } : {}),
          },
        });
        if (patch.designIds) {
          await tx.bundleDesign.deleteMany({ where: { bundleId: id } });
          await tx.bundleDesign.createMany({ data: designs.map((d, i) => ({ bundleId: id, designId: d.id, sortOrder: i })) });
        }
        await this.audit.record(
          { actorId: actor.userId, action: 'kit.update', subjectType: 'bundle', subjectId: id, before: { ...this.toDto(before), warnings: undefined }, after: patch, ip: actor.ip },
          tx,
        );
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ApiException(HttpStatus.CONFLICT, 'slug_taken', 'Another kit already uses that web address');
      throw e;
    }
    return this.get(id);
  }

  /** Carts keep their kit lines (priced as a plain bundle); orders keep their snapshot. */
  async remove(id: string, actor: Actor): Promise<void> {
    const before = await this.load(id);
    await this.prisma.$transaction(async (tx) => {
      await tx.bundle.delete({ where: { id } });
      await this.audit.record({ actorId: actor.userId, action: 'kit.delete', subjectType: 'bundle', subjectId: id, before: { ...this.toDto(before), warnings: undefined }, ip: actor.ip }, tx);
    });
  }
}

const catalogRoles = (): StaffRole[] => {
  const roles: readonly StaffRole[] = ADMIN_AREAS.catalog.roles;
  return roles.length ? [...roles] : ['owner'];
};
const actorOf = (auth: AuthContext, req: Request): Actor => ({ userId: auth.userId, ip: clientIp(req) });

/** BUN-7: /api/admin/kits. Catalogue staff read; content managers (and the owner) write. */
@Controller('admin/kits')
export class KitsAdminController {
  constructor(private readonly kits: KitsAdminService) {}

  @Get()
  @Roles(...catalogRoles())
  @Header('Cache-Control', 'private, no-store')
  list(): Promise<AdminKit[]> {
    return this.kits.list();
  }

  @Get(':id')
  @Roles(...catalogRoles())
  @Header('Cache-Control', 'private, no-store')
  get(@Param('id') id: string): Promise<AdminKit> {
    return this.kits.get(id);
  }

  @Post()
  @Roles('content_manager')
  create(@Body(new ZodPipe(AdminKitInput)) body: AdminKitInput, @CurrentAuth() auth: AuthContext, @Req() req: Request): Promise<AdminKit> {
    return this.kits.create(body, actorOf(auth, req));
  }

  @Patch(':id')
  @Roles('content_manager')
  update(@Param('id') id: string, @Body(new ZodPipe(AdminKitPatch)) body: AdminKitPatch, @CurrentAuth() auth: AuthContext, @Req() req: Request): Promise<AdminKit> {
    return this.kits.update(id, body, actorOf(auth, req));
  }

  @Delete(':id')
  @Roles('content_manager')
  @HttpCode(200)
  async remove(@Param('id') id: string, @CurrentAuth() auth: AuthContext, @Req() req: Request): Promise<{ ok: true }> {
    await this.kits.remove(id, actorOf(auth, req));
    return { ok: true };
  }
}
