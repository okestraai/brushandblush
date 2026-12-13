import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { MessageSquare } from 'lucide-react';
import { REVIEW_LIMITS, REVIEW_PHOTO_TYPES, type ReviewDto, type ReviewListResponse } from '@bb/contracts';
import { Badge, Button, Card, EmptyState, FileDrop, Skeleton, StarRating } from '@bb/ui';
import { ApiFailure, catalogApi } from '../catalog/api';
import { LoadError } from '../catalog/components';

const monthYear = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

function ReviewItem({ r }: { r: ReviewDto }) {
  return (
    <li className="border-b border-line py-4">
      <div className="flex flex-wrap items-center gap-2">
        <StarRating value={r.rating} size="sm" />
        {r.title && <strong className="text-body">{r.title}</strong>}
        {r.verifiedPurchase && <Badge tone="success">Bought this kit</Badge>}
      </div>
      {r.body && <p className="mt-2 whitespace-pre-line text-body">{r.body}</p>}
      {r.photoUrls.length > 0 && (
        <ul className="mt-3 flex gap-2" aria-label="Customer photos">
          {r.photoUrls.map((u, i) => (
            <li key={u}>
              <img src={u} alt={`Finished piece photo ${i + 1} from ${r.authorName}`} loading="lazy" className="h-24 w-24 rounded-control object-cover" />
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-micro text-ink-muted">
        {r.authorName} · {monthYear(r.createdAt)}
      </p>
    </li>
  );
}

type Signed = 'unknown' | 'yes' | 'no';

/**
 * CAT-10: approved reviews + the form (flows/reviews-and-wishlists.md A1-A3). Sign-in is checked before the form opens,
 * so typed text is never lost. Photos only when the API allows them (never on kids designs, G-39).
 */
export function ReviewsSection({ slug, textOnly = false }: { slug: string; title: string; textOnly?: boolean }) {
  const location = useLocation();
  const [pages, setPages] = useState<ReviewListResponse[]>([]);
  const [load, setLoad] = useState<'loading' | 'ready' | 'error'>('loading');
  const [signed, setSigned] = useState<Signed>('unknown');
  const [formOpen, setFormOpen] = useState(false);
  const [rating, setRating] = useState<number | null>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [submit, setSubmit] = useState<{ status: 'idle' | 'sending' | 'done' | 'error'; message?: string; ratingError?: boolean }>({ status: 'idle' });

  const fetchPage = (page: number) => {
    setLoad('loading');
    catalogApi.reviews(slug, page).then(
      (r) => {
        setPages((p) => (page === 1 ? [r] : [...p, r]));
        setLoad('ready');
      },
      () => setLoad('error'),
    );
  };
  useEffect(() => {
    setPages([]);
    fetchPage(1);
  }, [slug]);

  const first = pages[0];
  const items = pages.flatMap((p) => p.items);
  const photosEnabled = !textOnly && Boolean(first?.photosEnabled);

  const openForm = async () => {
    if (signed !== 'yes') {
      const res = await fetch('/api/auth/me', { credentials: 'include' }).catch(() => null);
      const ok = Boolean(res?.ok);
      setSigned(ok ? 'yes' : 'no');
      if (!ok) return;
    }
    setFormOpen(true);
  };

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!rating) return setSubmit({ status: 'error', message: 'Choose a star rating.', ratingError: true });
    const form = new FormData(e.currentTarget);
    form.set('rating', String(rating));
    form.delete('photos');
    if (photosEnabled) photos.forEach((p) => form.append('photos', p));
    setSubmit({ status: 'sending' });
    try {
      await catalogApi.submitReview(slug, form);
      setSubmit({ status: 'done' });
    } catch (err) {
      const f = err instanceof ApiFailure ? err : null;
      if (f?.status === 401) setSigned('no');
      setSubmit({ status: 'error', message: f?.status === 401 ? 'Your session ended. Sign in again in a new tab, then send; your text is kept here.' : (f?.message ?? 'Couldn’t send that. Please try again.') });
    }
  };

  return (
    <section aria-labelledby="reviews" className="mt-12">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="reviews" className="font-display text-h2">
          Reviews
        </h2>
        {first && first.summary.count > 0 && first.summary.average !== null && (
          <p className="flex items-center gap-2 text-small">
            <StarRating value={first.summary.average} size="sm" /> {first.summary.average.toFixed(1)} · {first.summary.count} {first.summary.count === 1 ? 'review' : 'reviews'}
          </p>
        )}
      </div>

      {load === 'loading' && !first && (
        <div aria-hidden className="mt-4">
          <Skeleton shape="text" lines={4} />
        </div>
      )}
      {load === 'error' && !first && <LoadError onRetry={() => fetchPage(1)} />}
      {first && items.length === 0 && (
        <EmptyState icon={<MessageSquare aria-hidden className="h-8 w-8" />} title="No reviews yet. Made this one?" headingLevel={3} />
      )}
      {items.length > 0 && (
        <ul className="mt-2">
          {items.map((r) => (
            <ReviewItem key={r.id} r={r} />
          ))}
        </ul>
      )}
      {first && items.length < first.total && (
        <div className="mt-4">
          {load === 'error' && (
            <p role="alert" className="mb-2 text-small text-danger">
              Couldn’t load more reviews.
            </p>
          )}
          <Button variant="secondary" size="sm" loading={load === 'loading'} onClick={() => fetchPage(pages.length + 1)}>
            More reviews
          </Button>
        </div>
      )}

      <div className="mt-6">
        {submit.status === 'done' ? (
          <Card tone="sunken" padding="md" role="status">
            Thanks! Your review is being checked and will appear once it’s approved.
          </Card>
        ) : !formOpen ? (
          <div className="space-y-2">
            <Button variant="secondary" onClick={openForm}>
              {items.length ? 'Write a review' : 'Be the first to review it'}
            </Button>
            {signed === 'no' && (
              <p className="text-small">
                <Link to={`/sign-in?next=${encodeURIComponent(location.pathname + '#reviews')}`} className="underline">
                  Sign in
                </Link>{' '}
                to write a review.
              </p>
            )}
          </div>
        ) : (
          <Card as="section" padding="md" aria-labelledby="write-review">
            <h3 id="write-review" className="font-display text-h3">
              Your review
            </h3>
            <form className="mt-4 space-y-4" onSubmit={onSubmit} noValidate>
              <StarRating value={rating} onChange={setRating} legend="Your rating" error={submit.ratingError ? submit.message : undefined} />
              <label className="block">
                <span className="text-small font-semibold">Title (optional)</span>
                <input name="title" maxLength={REVIEW_LIMITS.titleMax} className="mt-1 block w-full rounded-control border border-line-strong bg-surface px-3 min-h-tap text-body" />
              </label>
              <label className="block">
                <span className="text-small font-semibold">How did it go?</span>
                <textarea name="body" rows={4} maxLength={REVIEW_LIMITS.bodyMax} className="mt-1 block w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-body" />
              </label>
              {textOnly ? (
                <p className="text-small text-ink-muted">Reviews of kids designs are text only, to keep children’s photos off the site.</p>
              ) : photosEnabled ? (
                <div>
                  <FileDrop
                    label="Photos of your finished piece (optional)"
                    hint="JPEG, PNG or WebP, up to 4, 8 MB each. Please photograph the artwork only."
                    multiple
                    maxFiles={REVIEW_LIMITS.maxPhotos}
                    currentCount={photos.length}
                    maxBytes={REVIEW_LIMITS.maxPhotoBytes}
                    accept={[...REVIEW_PHOTO_TYPES]}
                    onFiles={(f) => setPhotos((p) => [...p, ...f].slice(0, REVIEW_LIMITS.maxPhotos))}
                  />
                  {photos.length > 0 && (
                    <ul className="mt-2 flex flex-wrap gap-2" aria-label="Chosen photos">
                      {photos.map((p, i) => (
                        <li key={`${p.name}-${i}`} className="flex items-center gap-2 rounded-control bg-surface-2 px-2 py-1 text-small">
                          {p.name}
                          <Button type="button" variant="ghost" size="sm" onClick={() => setPhotos((all) => all.filter((_, j) => j !== i))}>
                            Remove<span className="sr-only"> {p.name}</span>
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}
              {submit.status === 'error' && !submit.ratingError && (
                <p role="alert" className="text-small text-danger">
                  {submit.message}
                </p>
              )}
              <div className="flex gap-3">
                <Button type="submit" loading={submit.status === 'sending'}>
                  Send review
                </Button>
                <Button type="button" variant="ghost" onClick={() => setFormOpen(false)}>
                  Cancel
                </Button>
              </div>
              <p className="text-micro text-ink-muted">Reviews are checked before they appear.</p>
            </form>
          </Card>
        )}
      </div>
    </section>
  );
}
