import { useCallback, useEffect, useState } from 'react';
import type { AuthUser, ReviewModerationItem } from '@bb/contracts';
import { AlertTriangle, BadgeCheck, Check, Eye, MessageSquareQuote, X } from 'lucide-react';
import { Badge, Button, EmptyState, RichSelect, StarRating, cn, useToast } from '@bb/ui';
import { ApiError, decideReview, reviewModeration } from '../api';
import { shortDateTime } from '../lib/format';
import { PageHeader, PageSkeleton, TableCard, checkboxClass } from '../ui/kit';

const REJECT_REASONS = ['Not about the product', 'Offensive or abusive', 'Personal information', 'Spam or advertising', 'Photo not allowed'];

/**
 * Customer review moderation (admin.md §4; CAT-10) on catalog-gate's endpoints: GET /api/reviews/moderation and
 * POST /api/reviews/:id/decision. Photos are only returned to moderators and stay hidden until "Show photos".
 * Bulk approve is for text-only reviews with no flags; anything with photos is decided one by one.
 */
export function CustomerReviewsPage({ user, onChanged }: { user: AuthUser; onChanged: () => void }) {
  const toast = useToast();
  const [items, setItems] = useState<ReviewModerationItem[] | null>(null);
  const [error, setError] = useState(false);
  const [shown, setShown] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState<Record<string, string>>({});

  const load = useCallback(() => {
    setError(false);
    reviewModeration('pending').then(
      (r) => {
        setItems(r.items);
        setPicked(new Set());
      },
      () => setError(true),
    );
  }, []);
  useEffect(load, [load]);

  const decide = async (r: ReviewModerationItem, decision: 'approve' | 'reject') => {
    try {
      await decideReview(r.id, decision, decision === 'reject' ? reason[r.id] ?? REJECT_REASONS[0] : undefined);
      toast.show({ title: `${decision === 'approve' ? 'Approved' : 'Rejected'} the review. Logged.`, tone: 'success' });
      onChanged();
      load();
    } catch (e) {
      toast.show({ title: e instanceof ApiError ? e.message : 'Decision failed', tone: 'error' });
    }
  };
  const textOnly = (r: ReviewModerationItem) => r.photoUrls.length === 0 && !r.signals;
  const bulkApprove = async () => {
    const list = (items ?? []).filter((r) => picked.has(r.id) && textOnly(r));
    let ok = 0;
    for (const r of list) {
      try {
        await decideReview(r.id, 'approve');
        ok++;
      } catch {
        /* counted below */
      }
    }
    toast.show({ title: `Approved ${ok} of ${list.length}. Logged.`, tone: 'success' });
    onChanged();
    load();
  };

  if (error)
    return (
      <TableCard>
        <EmptyState tone="error" icon={<AlertTriangle />} title="Reviews didn't load." action={<Button size="sm" onClick={load}>Try again</Button>} />
      </TableCard>
    );
  if (!items) return <PageSkeleton label="Loading reviews" />;
  return (
    <section className="space-y-6">
      <PageHeader
        title={
          <>
            Customer reviews
            <Badge casing="text" className="font-body tabular-nums">
              {items.length} pending
            </Badge>
          </>
        }
        description={`Pending reviews, oldest first. ${user.role === 'moderator' ? 'Photos are hidden until you show them (logged).' : 'Only moderators can see review photos.'}`}
        actions={
          picked.size > 0 && (
            <Button size="sm" leadingIcon={<Check />} onClick={() => void bulkApprove()}>
              Approve selected ({picked.size})
            </Button>
          )
        }
      />
      {items.length === 0 && (
        <TableCard>
          <EmptyState icon={<MessageSquareQuote />} title="No reviews waiting." description="New reviews land here before they show on the store." />
        </TableCard>
      )}
      <ul className="space-y-3">
        {[...items].reverse().map((r) => {
          const isPicked = picked.has(r.id);
          return (
            <li key={r.id} className={cn('rounded-card border bg-surface shadow-e1 transition-colors', isPicked ? 'border-primary/40 bg-primary-soft/30' : 'border-line/80')}>
              <div className="flex items-start gap-4 p-5">
                <div className="w-5 pt-0.5">
                  {textOnly(r) && (
                    <input
                      type="checkbox"
                      className={checkboxClass}
                      aria-label="Select for bulk approve"
                      checked={isPicked}
                      onChange={(e) =>
                        setPicked((p) => {
                          const n = new Set(p);
                          if (e.target.checked) n.add(r.id);
                          else n.delete(r.id);
                          return n;
                        })
                      }
                    />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <StarRating value={r.rating} size="sm" />
                    <h2 className="font-display text-[1.0625rem] font-normal text-ink">{r.title ?? 'No title'}</h2>
                    {r.verifiedPurchase && (
                      <Badge casing="text" tone="success" icon={<BadgeCheck />}>
                        Verified purchase
                      </Badge>
                    )}
                    {Boolean(r.signals) && (
                      <Badge casing="text" tone="warning" icon={<AlertTriangle />}>
                        Photo scan flagged
                      </Badge>
                    )}
                  </div>
                  <p className="mt-2 line-clamp-3 max-w-reading text-small text-ink">{r.body}</p>
                  <p className="mt-2 text-micro text-ink-muted">
                    {r.authorName} · {shortDateTime(r.createdAt)} · on <span className="font-medium text-ink">{r.designTitle}</span> · {r.photoUrls.length} photo(s)
                  </p>
                  {r.photoUrls.length > 0 &&
                    (shown.has(r.id) ? (
                      <div className="mt-3 flex gap-2">
                        {r.photoUrls.map((u) => (
                          <img key={u} src={u} alt="Customer photo" draggable={false} className="h-24 rounded-image object-cover shadow-hairline" />
                        ))}
                      </div>
                    ) : (
                      <Button size="sm" variant="ghost" className="mt-2 -ml-3" leadingIcon={<Eye />} onClick={() => setShown((s) => new Set(s).add(r.id))}>
                        Show photos
                      </Button>
                    ))}
                </div>
                <div className="flex w-56 shrink-0 flex-col gap-2 border-l border-line pl-4">
                  <Button size="sm" leadingIcon={<Check />} onClick={() => void decide(r, 'approve')}>
                    Approve
                  </Button>
                  <RichSelect size="sm" label="Reject reason" hideLabel value={reason[r.id] ?? REJECT_REASONS[0]} onValueChange={(v) => setReason({ ...reason, [r.id]: v })} options={REJECT_REASONS.map((x) => ({ value: x, label: x }))} />
                  <Button size="sm" variant="danger" leadingIcon={<X />} onClick={() => void decide(r, 'reject')}>
                    Reject
                  </Button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
