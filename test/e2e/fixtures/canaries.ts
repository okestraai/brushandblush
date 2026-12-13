import { db } from './db';
import { canary, runId } from './run';

/**
 * Canary designs for the privacy suite (gate-integrity-plan §3). Each carries a QACANARY token in title,
 * description, tags and slug. Created straight in the DB (no admin API yet); removed in teardown.
 * None of them may ever appear to anonymous shoppers or to customer B.
 */
export interface Canaries {
  draft: { id: string; slug: string; token: string };
  inReview: { id: string; slug: string; token: string };
  approved: { id: string; slug: string; token: string };
  scheduled: { id: string; slug: string; token: string };
  retired: { id: string; slug: string; token: string };
  customA: { id: string; slug: string; token: string; ownerId: string };
}

export async function createCanaries(customerAId: string): Promise<Canaries> {
  const prisma = db();
  const couples = await prisma.collection.findFirstOrThrow({ where: { slug: 'couples' } });
  const category = await prisma.category.findFirstOrThrow({ where: { collectionId: couples.id } });
  const base = { collectionId: couples.id, categoryId: category.id, audience: 'couples' as const, rating: 'general' as const, detailLevel: 'medium' as const, orientation: 'portrait' as const };
  const make = async (kind: string, extra: Record<string, unknown>) => {
    const token = canary(kind);
    const slug = token.toLowerCase();
    const row = await prisma.design.create({ data: { ...base, slug, title: `${token} title`, description: `${token} description`, tags: [token], ...extra } });
    return { id: row.id, slug, token };
  };
  const draft = await make('draft', { status: 'draft' });
  const inReview = await make('inreview', { status: 'in_review' });
  const approved = await make('approved', { status: 'approved' });
  const scheduled = await make('scheduled', { status: 'published', publishedAt: new Date(Date.now() + 30 * 86_400_000), scheduledAt: new Date(Date.now() + 30 * 86_400_000) });
  const retired = await make('retired', { status: 'retired', publishedAt: new Date(Date.now() - 86_400_000), retiredAt: new Date() });
  const tokenA = canary('custom-a');
  const custom = await prisma.design.create({
    data: { slug: tokenA.toLowerCase(), title: `${tokenA} title`, description: `${tokenA} description`, tags: [tokenA], audience: 'couples', rating: 'general', detailLevel: 'medium', orientation: 'portrait', isCustom: true, ownerUserId: customerAId, status: 'published' },
  });
  return { draft, inReview, approved, scheduled, retired, customA: { id: custom.id, slug: custom.slug, token: tokenA, ownerId: customerAId } };
}

/** Teardown: designs whose slug carries this run's canary token. */
export async function deleteCanaries(id = runId()): Promise<number> {
  const { count } = await db().design.deleteMany({ where: { slug: { contains: `-${id}`.toLowerCase(), startsWith: 'qacanary-' } } });
  return count;
}
