import { Global, HttpStatus, Injectable, Module } from '@nestjs/common';
import { isRatingWritable, ratingMatchesAudience, type DesignRating } from '@bb/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { ApiException } from '../common/api-exception';

export interface DesignPlacement {
  rating: DesignRating;
  collectionId: string;
  categoryId: string;
  ageBand?: string | null;
}

/**
 * Service-level guard every design write goes through (catalog admin M6, seeding pipeline M7).
 * It gives readable errors; the database enforces the same rules with CHECK constraints and composite
 * foreign keys, so a write that bypasses this service still fails.
 *
 *  - No adult rating in the MVP (DECISIONS 2026-12-13).
 *  - Kids separation: rating `kids` iff the collection's audience is `kids`; kids designs need an age band.
 *  - The category must belong to the collection.
 *
 * Returns the `audience` value to store on the design row.
 */
@Injectable()
export class DesignIntegrityService {
  constructor(private readonly prisma: PrismaService) {}

  async assertPlacement(p: DesignPlacement): Promise<{ audience: 'couples' | 'kids' }> {
    if (!isRatingWritable(p.rating)) {
      throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'rating_not_allowed', 'Adult ratings are not available in this store');
    }
    const category = await this.prisma.category.findUnique({ where: { id: p.categoryId }, include: { collection: true } });
    if (!category || category.collectionId !== p.collectionId) {
      throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'category_mismatch', 'The category does not belong to this collection');
    }
    const audience = category.collection.audience;
    if (!ratingMatchesAudience(p.rating, audience)) {
      throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'audience_mismatch', 'Kids designs belong in the Kids collection only, and only kids designs belong there');
    }
    if ((p.rating === 'kids') !== Boolean(p.ageBand)) {
      throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, 'age_band_required', 'Kids designs need an age band; other designs must not have one');
    }
    return { audience };
  }
}

@Global()
@Module({ providers: [DesignIntegrityService], exports: [DesignIntegrityService] })
export class IntegrityModule {}
