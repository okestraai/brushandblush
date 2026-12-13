import { useCallback, useEffect, useState } from 'react';
import type { AuthUser, ReviewModerationItem } from '@bb/contracts';
import { Badge, Button, EmptyState, StarRating, useToast } from '@bb/ui';
import { ApiError, decideReview, reviewModeration } from '../api';
import { shortDateTime } from '../lib/format';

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
      toast.show({ title: `${decision === 'approve' ? 'Approved' : 'Rejected'} the review. Logged.` });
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
    toast.show({ title: `Approved ${ok} of ${list.length}. Logged.` });
    onChanged();
    load();
  };

  if (error) return <EmptyState tone="error" title="Reviews didn't load." action={<Button size="sm" onClick={load}>Try again</Button>} />;
  if (!items) return <p className="text-ink-muted">Loading…</p>;
  return (
    <section>
      <h1 className="font-display text-2xl mb-1">Customer reviews</h1>
      <p className="text-sm text-ink-muted mb-3">Pending reviews, oldest first. {user.role === 'moderator' ? 'Photos are hidden until you show them (logged).' : 'Only moderators can see review photos.'}</p>
      {items.length === 0 && <EmptyState title="No reviews waiting." />}
      {picked.size > 0 && (
        <Button size="sm" className="mb-2" onClick={() => void bulkApprove()}>
          Approve selected ({picked.size})
        </Button>
      )}
      <ul className="space-y-2">
        {[...items].reverse().map((r) => {
          return (
            <li key={r.id} className="bg-surface border border-line rounded-xl p-3 text-sm">
              <div className="flex items-start gap-3">
                {textOnly(r) && <input type="checkbox" aria-label="Select for bulk approve" checked={picked.has(r.id)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} />}
                <div className="flex-1">
                  <p className="flex items-center gap-2">
                    <StarRating value={r.rating} size="sm" /> <b>{r.title ?? 'No title'}</b> {r.verifiedPurchase && <Badge tone="success">Verified purchase</Badge>}
                  </p>
                  <p className="line-clamp-3 mt-1">{r.body}</p>
                  <p className="text-xs text-ink-muted mt-1">
                    {r.authorName} · {shortDateTime(r.createdAt)} · on <b>{r.designTitle}</b> · {r.photoUrls.length} photo(s)
                    {r.signals ? ' · photo scan flagged' : ''}
                  </p>
                  {r.photoUrls.length > 0 &&
                    (shown.has(r.id) ? (
                      <div className="flex gap-2 mt-2">
                        {r.photoUrls.map((u) => (
                          <img key={u} src={u} alt="Customer photo" draggable={false} className="h-24 rounded object-cover" />
                        ))}
                      </div>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => setShown((s) => new Set(s).add(r.id))}>
                        Show photos
                      </Button>
                    ))}
                </div>
                <div className="flex flex-col gap-1 items-end">
                  <Button size="sm" onClick={() => void decide(r, 'approve')}>
                    Approve
                  </Button>
                  <select aria-label="Reject reason" className="h-8 rounded border border-line-strong text-xs" value={reason[r.id] ?? REJECT_REASONS[0]} onChange={(e) => setReason({ ...reason, [r.id]: e.target.value })}>
                    {REJECT_REASONS.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                  <Button size="sm" variant="danger" onClick={() => void decide(r, 'reject')}>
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
