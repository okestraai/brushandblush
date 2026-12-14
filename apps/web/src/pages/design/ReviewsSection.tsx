import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BadgeCheck, MessageSquareQuote } from 'lucide-react';
import { REVIEW_LIMITS, REVIEW_PHOTO_TYPES, type ReviewDto, type ReviewListResponse } from '@bb/contracts';
import { Button, Card, Eyebrow, FileDrop, Skeleton, StarRating } from '@bb/ui';
import { ApiFailure, catalogApi } from '../catalog/api';
import { LoadError } from '../catalog/components';

const monthYear = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

const fieldClasses =
  'mt-1.5 block w-full rounded-field border border-line-strong bg-surface px-4 text-body text-ink shadow-e1 transition-[border-color] duration-base hover:border-ink-muted focus:border-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-bg';

function ReviewItem({ r }: { r: ReviewDto }) {
  return (
    <li className="py-7 first:pt-0">
      <article className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <StarRating value={r.rating} size="sm" />
          <p className="text-micro text-ink-muted">{monthYear(r.createdAt)}</p>
        </div>
        {r.title && <h3 className="font-display text-h3 font-normal text-ink">{r.title}</h3>}
        {r.body && <p className="max-w-reading whitespace-pre-line text-body text-ink">{r.body}</p>}
        {r.photoUrls.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Customer photos">
            {r.photoUrls.map((u, i) => (
              <li key={u}>
                <img src={u} alt={`Finished piece photo ${i + 1} from ${r.authorName}`} loading="lazy" className="h-24 w-24 rounded-image object-cover shadow-hairline" />
              </li>
            ))}
          </ul>
        )}
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ink-muted">
          <span className="font-medium text-ink">{r.authorName}</span>
          {r.verifiedPurchase && (
            <span className="inline-flex items-center gap-1 text-success">
              <BadgeCheck aria-hidden className="h-4 w-4" />
              Bought this kit
            </span>
          )}
        </p>
      </article>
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

  const hasSummary = Boolean(first && first.summary.count > 0 && first.summary.average !== null);

  return (
    <section aria-labelledby="reviews" className="grid scroll-mt-28 gap-10 lg:grid-cols-12 lg:gap-16">
      <div className="lg:col-span-4">
        <div className="lg:sticky lg:top-28">
          <Eyebrow rule>From the painters</Eyebrow>
          <h2 id="reviews" className="mt-4 font-display text-h2 font-normal text-ink">
            Reviews
          </h2>
          {hasSummary && first && first.summary.average !== null ? (
            <div className="mt-6 flex items-end gap-4">
              <p className="font-display text-display font-light leading-none text-ink">{first.summary.average.toFixed(1)}</p>
              <div className="space-y-1 pb-1.5">
                <StarRating value={first.summary.average} size="md" />
                <p className="text-small text-ink-muted">
                  {first.summary.count} {first.summary.count === 1 ? 'review' : 'reviews'}
                </p>
              </div>
            </div>
          ) : (
            null
          )}

          <div className="mt-6">
            {submit.status === 'done' ? (
              <Card tone="sunken" padding="md" role="status">
                Thanks! Your review is being checked and will appear once it’s approved.
              </Card>
            ) : (
              !formOpen && (
                <div className="space-y-2">
                  <Button variant="outline" onClick={openForm}>
                    {items.length ? 'Write a review' : 'Be the first to review it'}
                  </Button>
                  {signed === 'no' && (
                    <p className="text-small">
                      <Link to={`/sign-in?next=${encodeURIComponent(location.pathname + '#reviews')}`} className="font-medium text-primary underline underline-offset-4">
                        Sign in
                      </Link>{' '}
                      to write a review.
                    </p>
                  )}
                </div>
              )
            )}
          </div>
        </div>
      </div>

      <div className="space-y-8 lg:col-span-8">
        {formOpen && submit.status !== 'done' && (
          <Card as="section" tone="elevated" padding="lg" aria-labelledby="write-review">
            <h3 id="write-review" className="font-display text-h3 font-normal">
              Your review
            </h3>
            <form className="mt-5 space-y-5" onSubmit={onSubmit} noValidate>
              <StarRating value={rating} onChange={setRating} legend="Your rating" error={submit.ratingError ? submit.message : undefined} />
              <label className="block">
                <span className="text-small font-semibold">Title (optional)</span>
                <input name="title" maxLength={REVIEW_LIMITS.titleMax} className={`${fieldClasses} min-h-[48px]`} />
              </label>
              <label className="block">
                <span className="text-small font-semibold">How did it go?</span>
                <textarea name="body" rows={4} maxLength={REVIEW_LIMITS.bodyMax} className={`${fieldClasses} py-3`} />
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
                        <li key={`${p.name}-${i}`} className="flex items-center gap-2 rounded-field bg-surface-2 py-1 pl-3 pr-1 text-small">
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

        {load === 'loading' && !first && (
          <div aria-hidden className="space-y-6">
            <Skeleton shape="text" lines={3} />
            <Skeleton shape="text" lines={3} />
          </div>
        )}
        {load === 'error' && !first && <LoadError onRetry={() => fetchPage(1)} />}
        {first && items.length === 0 && !formOpen && (
          <div className="flex flex-col items-start gap-4 rounded-card border border-dashed border-line-strong/50 p-8 sm:flex-row sm:items-center">
            <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent-soft text-ink ring-1 ring-accent/50">
              <MessageSquareQuote className="h-5 w-5" strokeWidth={1.5} />
            </span>
            <div>
              <h3 className="font-display text-h3 font-normal text-ink">No reviews yet. Made this one?</h3>
              <p className="mt-1 text-small text-ink-muted">Tell others how it went once you've finished your piece.</p>
            </div>
          </div>
        )}
        {items.length > 0 && (
          <ul className="divide-y divide-line">
            {items.map((r) => (
              <ReviewItem key={r.id} r={r} />
            ))}
          </ul>
        )}
        {first && items.length < first.total && (
          <div>
            {load === 'error' && (
              <p role="alert" className="mb-2 text-small text-danger">
                Couldn’t load more reviews.
              </p>
            )}
            <Button variant="secondary" loading={load === 'loading'} onClick={() => fetchPage(pages.length + 1)}>
              More reviews
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
