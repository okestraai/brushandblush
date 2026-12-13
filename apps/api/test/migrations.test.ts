import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { $Enums } from '@prisma/client';
import * as C from '@bb/contracts';

const MIGRATIONS = join(__dirname, '..', '..', '..', 'prisma', 'migrations');

describe('Migrations and contracts', () => {
  it('every migration is reversible (has a down.sql)', () => {
    const dirs = readdirSync(MIGRATIONS).filter((d) => statSync(join(MIGRATIONS, d)).isDirectory());
    expect(dirs.length).toBeGreaterThan(0);
    for (const d of dirs) expect(existsSync(join(MIGRATIONS, d, 'down.sql')), `${d}/down.sql`).toBe(true);
  });

  it('contract enums match the Prisma enums exactly', () => {
    const pairs: Array<[string, readonly string[], Record<string, string>]> = [
      ['Storefront', C.STOREFRONTS, $Enums.Storefront],
      ['DesignRating', C.DESIGN_RATINGS, $Enums.DesignRating],
      ['UserRole', C.USER_ROLES, $Enums.UserRole],
      ['OrderStatus', C.ORDER_STATUSES, $Enums.OrderStatus],
      ['CollectionAudience', C.CollectionAudience.options, $Enums.CollectionAudience],
      ['DetailLevel', C.DetailLevel.options, $Enums.DetailLevel],
      ['AgeBand', C.AgeBand.options, $Enums.AgeBand],
      ['Orientation', C.Orientation.options, $Enums.Orientation],
      ['Pairing', C.Pairing.options, $Enums.Pairing],
      ['DesignStatus', C.DesignStatus.options, $Enums.DesignStatus],
      ['AssetKind', C.AssetKind.options, $Enums.AssetKind],
      ['KitType', C.KitType.options, $Enums.KitType],
      ['KitFormat', C.KitFormat.options, $Enums.KitFormat],
      ['PaymentStatus', C.PaymentStatus.options, $Enums.PaymentStatus],
      ['ShipmentStatus', C.ShipmentStatus.options, $Enums.ShipmentStatus],
      ['PromoType', C.PromoType.options, $Enums.PromoType],
      ['ModerationSubject', C.ModerationSubject.options, $Enums.ModerationSubject],
      ['ModerationStatus', C.ModerationStatus.options, $Enums.ModerationStatus],
      ['ModerationDecision', C.ModerationDecision.options, $Enums.ModerationDecision],
      ['UploadStatus', C.UploadStatus.options, $Enums.UploadStatus],
      ['JobStatus', C.JobStatus.options, $Enums.JobStatus],
      ['SupplyKind', C.SupplyKind.options, $Enums.SupplyKind],
      ['InkProfile', C.InkProfile.options, $Enums.InkProfile],
      ['CartLineType', C.CartLineType.options, $Enums.CartLineType],
      ['ReviewStatus', C.ReviewStatus.options, $Enums.ReviewStatus],
      ['ModerationQueue', C.ModerationQueue.options, $Enums.ModerationQueue],
    ];
    for (const [name, contract, prisma] of pairs) expect([...contract].sort(), name).toEqual(Object.values(prisma).sort());
  });
});
