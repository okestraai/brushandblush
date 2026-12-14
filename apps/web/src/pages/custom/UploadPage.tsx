import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Hourglass, Image as ImageIcon } from 'lucide-react';
import { CUSTOM_WEB, type CustomJobDto, type CustomUploadDto, type DetailLevel } from '@bb/contracts';
import { Button, EmptyState, OptionCard, OptionGroup, ProgressBar, Sheet, Skeleton, Stepper, buttonClasses, useToast } from '@bb/ui';
import { HttpError } from '../../lib/http';
import { usePageTitle } from '../../lib/commerce';
import { DETAIL_OPTIONS, REFUSALS, STEPS, customApi } from './api';
import { CropStep, type CropValue } from './CropStep';
import { TipTiles } from './GuidePage';

const STAGE_TEXT: Record<NonNullable<CustomJobDto['stage']>, string> = {
  waiting: 'Getting started…',
  tracing: 'Tracing the shapes…',
  cleaning: 'Cleaning up lines…',
  checking: 'Final check…',
};

/**
 * `/custom/uploads/:uploadId` (flows/custom.md §5–§11): one route whose state comes from the server, so refresh,
 * Back and email links all land on the right step. Polls every 2 s while something is in progress.
 */
export function CustomUploadPage() {
  const { uploadId = '' } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [dto, setDto] = useState<CustomUploadDto | null>(null);
  const [failures, setFailures] = useState(0);
  const [missing, setMissing] = useState(false);
  const [crop, setCrop] = useState<CropValue | null>(null);
  const [level, setLevel] = useState<DetailLevel>('medium');
  const [choosingStyle, setChoosingStyle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [regenOpen, setRegenOpen] = useState(false);
  const [since, setSince] = useState(Date.now());
  const [now, setNow] = useState(Date.now());
  const [convertError, setConvertError] = useState<string | null>(null);
  usePageTitle('Your photo');

  const load = useCallback(async () => {
    try {
      const d = await customApi.upload(uploadId);
      setDto(d);
      setFailures(0);
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) setMissing(true);
      else if (e instanceof HttpError && e.status === 401) navigate(`/sign-in?next=${encodeURIComponent(CUSTOM_WEB.upload(uploadId))}`);
      else setFailures((n) => n + 1);
    }
  }, [uploadId, navigate]);

  useEffect(() => void load(), [load]);

  const job = dto?.jobs[dto.jobs.length - 1] ?? null;
  const working = dto?.status === 'checking' || (dto?.status === 'ready' && job && (job.status === 'queued' || job.status === 'running'));
  useEffect(() => {
    if (!working || failures >= 3) return;
    const t = setInterval(() => {
      void load();
      setNow(Date.now());
    }, 2000);
    return () => clearInterval(t);
  }, [working, failures, load]);

  const lastJobId = useRef<string | null>(null);
  useEffect(() => {
    if (job && job.id !== lastJobId.current) {
      lastJobId.current = job.id;
      setSince(Date.now());
      setSelected(null);
    }
  }, [job]);

  const another = () => navigate(CUSTOM_WEB.start);

  const convert = async (detailLevel: DetailLevel, use: CropValue | null = crop) => {
    if (!use) return;
    setBusy(true);
    setConvertError(null);
    try {
      setDto(await customApi.convert(uploadId, use.rect, use.orientation, detailLevel));
      setChoosingStyle(false);
      setRegenOpen(false);
    } catch (e) {
      setConvertError(e instanceof HttpError ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const pick = async () => {
    if (!job || !selected) return;
    const v = job.variants.find((x) => x.id === selected);
    if (!v) return;
    setBusy(true);
    try {
      const r = await customApi.pick(uploadId, job.id, v.index);
      navigate(r.href);
    } catch {
      toast.show({ title: "Couldn't save your outline. Try again.", tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  if (missing) {
    return (
      <Shell>
        <EmptyState title="We can't find that" description="This photo isn't on your account." action={<Link className={buttonClasses({})} to={CUSTOM_WEB.guide}>Start with a photo</Link>} />
      </Shell>
    );
  }
  if (failures >= 3 && !dto) {
    return (
      <Shell>
        <EmptyState tone="error" title="We lost touch with the server" description="Your photo is safe." action={<Button onClick={() => void load()}>Refresh</Button>} />
      </Shell>
    );
  }
  if (!dto) {
    return (
      <Shell>
        <Skeleton className="h-64 w-full" />
      </Shell>
    );
  }

  // ── refused (§6): never the photo, copy keyed by refusalCode only ──
  if (dto.status === 'refused' || dto.status === 'deleted') {
    const r = REFUSALS[dto.refusalCode ?? 'generic'];
    if (dto.status === 'deleted') {
      return (
        <Shell>
          <EmptyState title="This photo has been deleted" description="Upload it again to make a new outline." action={<Button onClick={another}>Upload a photo</Button>} />
        </Shell>
      );
    }
    return (
      <Shell>
        <div role="alert">
          <EmptyState
            title={r.title}
            description={
              <>
                <p>{r.body}</p>
                {r.actions.includes('tips') && (
                  <div className="mt-3">
                    <TipTiles compact />
                  </div>
                )}
              </>
            }
            action={
              r.actions.includes('contact') ? (
                <Link className={buttonClasses({})} to="/contact">
                  Contact us
                </Link>
              ) : r.actions.includes('rules') ? (
                <Link className={buttonClasses({})} to="/legal/photo-rules">
                  Read our photo rules
                </Link>
              ) : (
                <Button onClick={another}>Choose another photo</Button>
              )
            }
            secondaryAction={
              r.actions.includes('rules') ? (
                <Button variant="secondary" onClick={another}>
                  Choose another photo
                </Button>
              ) : r.actions.includes('tips') ? (
                <Link className={buttonClasses({ variant: 'secondary' })} to={CUSTOM_WEB.guide}>
                  See photo tips
                </Link>
              ) : undefined
            }
          />
        </div>
      </Shell>
    );
  }

  // ── in review (§7) ──
  if (dto.status === 'in_review') {
    return (
      <Shell step={1}>
        <EmptyState
          icon={<Hourglass aria-hidden />}
          title="We're taking a closer look"
          description={
            <>
              <p>
                Our system wasn't sure about this photo, so a person on our team will check it. You'll get an email{' '}
                {dto.reviewSlow ? "within 2 business days. We're busier than usual." : 'within one business day.'} Nothing to do until then.
              </p>
              <p className="mt-2 text-small">Only trained moderators see photos in review, and every view is logged.</p>
            </>
          }
          action={
            <Link className={buttonClasses({})} to={CUSTOM_WEB.myDesigns}>
              Go to my designs
            </Link>
          }
          secondaryAction={
            <Button variant="secondary" onClick={another}>
              Try a different photo
            </Button>
          }
        />
      </Shell>
    );
  }

  // ── checking (§5): a neutral illustration, never the photo ──
  if (dto.status === 'checking') {
    const slow = Date.now() - new Date(dto.createdAt).getTime() > 30_000;
    return (
      <Shell step={1}>
        <div className="space-y-4 text-center" aria-busy="true">
          <ImageIcon aria-hidden className="mx-auto h-16 w-16 text-ink-muted" />
          <h1 className="font-display text-h1 font-normal text-balance">Checking your photo</h1>
          <p className="text-ink-muted">This usually takes a few seconds.</p>
          <ul className="mx-auto w-fit space-y-1 text-left" aria-live="polite">
            <li>✓ Uploaded</li>
            <li>Checking it's a good fit…</li>
            <li className="text-ink-muted">Getting it ready</li>
          </ul>
          {failures >= 3 && (
            <p role="alert">
              We lost touch with the server. Your photo is safe.{' '}
              <button className="font-medium underline underline-offset-4 hover:text-primary" onClick={() => void load()}>
                Refresh
              </button>
            </p>
          )}
          {slow && (
            <p>
              Still checking. You can leave this page; we'll email you when it's ready.{' '}
              <Link className="font-medium underline underline-offset-4 hover:text-primary" to={CUSTOM_WEB.myDesigns}>
                Go to my designs
              </Link>
            </p>
          )}
        </div>
      </Shell>
    );
  }

  // ── ready: crop -> style -> generating -> variants ──
  const succeeded = dto.jobs.filter((j) => j.status === 'ready');
  const current = job && job.status !== 'failed' ? job : null;

  if (!crop && !current && succeeded.length === 0) {
    return (
      <Shell step={2}>
        {dto.workingImageUrl && dto.widthPx && dto.heightPx ? (
          <CropStep
            uploadId={uploadId}
            imageUrl={dto.workingImageUrl}
            widthPx={dto.widthPx}
            heightPx={dto.heightPx}
            manyFaces={dto.faceCount === 'many'}
            initialSizes={dto.printableSizes}
            onNext={(v) => {
              setCrop(v);
              setChoosingStyle(true);
            }}
            onAnother={another}
          />
        ) : (
          <Skeleton className="h-80 w-full" />
        )}
      </Shell>
    );
  }

  if (choosingStyle || (!current && crop && succeeded.length === 0 && !(job?.status === 'failed'))) {
    return (
      <Shell step={3}>
        <OptionGroup legend="How much detail?" layout="stack" value={level} onChange={(v) => setLevel(v as DetailLevel)}>
          {DETAIL_OPTIONS.map((o) => (
            <OptionCard key={o.value} value={o.value} title={o.title} description={o.description} meta={o.meta} />
          ))}
        </OptionGroup>
        {convertError && (
          <p role="alert" className="text-danger">
            {convertError}
          </p>
        )}
        <BottomBar>
          <Button fullWidth size="lg" loading={busy} onClick={() => void convert(level)}>
            Draw my outline
          </Button>
        </BottomBar>
      </Shell>
    );
  }

  // generating (§10)
  if (current && (current.status === 'queued' || current.status === 'running')) {
    const elapsed = now - since;
    if (current.failure === 'service_down') {
      return (
        <Shell step={4}>
          <EmptyState
            tone="error"
            title="Our drawing tool is down right now"
            description="We'll email you as soon as it's back and your outline is ready."
            action={
              <Link className={buttonClasses({})} to={CUSTOM_WEB.myDesigns}>
                Go to my designs
              </Link>
            }
          />
        </Shell>
      );
    }
    return (
      <Shell step={4}>
        <div className="space-y-4" aria-busy="true">
          <h1 className="font-display text-h1 font-normal text-balance">Drawing your outline</h1>
          <ProgressBar label="Drawing your outline" hideLabel value={current.stage && current.stage !== 'waiting' ? current.progress : undefined} status={STAGE_TEXT[current.stage ?? 'waiting']} />
          <p className="text-ink-muted" aria-live="polite">
            {elapsed > 120_000 ? (
              <>
                Still working. You can leave; we'll email you when it's ready.{' '}
                <Link className="font-medium underline underline-offset-4 hover:text-primary" to={CUSTOM_WEB.myDesigns}>
                  Go to my designs
                </Link>
              </>
            ) : elapsed > 60_000 ? (
              'Taking a little longer than usual.'
            ) : (
              'Usually under a minute.'
            )}
          </p>
        </div>
      </Shell>
    );
  }

  // failed (§10)
  if (job && job.status === 'failed' && job.failure === 'retryable') {
    return (
      <Shell step={4}>
        <EmptyState
          tone="error"
          title="Our drawing tool stopped partway"
          description="That one's on us. Trying again doesn't use one of your tries."
          action={
            <Button
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  setDto(await customApi.retry(uploadId, job.id));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Try again
            </Button>
          }
        />
      </Shell>
    );
  }

  // variants (§11)
  const shown = job && job.status === 'ready' ? job : succeeded[succeeded.length - 1];
  const earlier = succeeded.filter((j) => j.id !== shown?.id);
  const selectedVariant = shown?.variants.find((v) => v.id === selected) ?? null;
  const sizeLabel = (id: string | null) => dto.printableSizes.find((s) => s.id === id)?.label ?? 'small sizes';
  return (
    <Shell step={4}>
      <h1 className="font-display text-h1 font-normal text-balance">Pick your outline</h1>
      {shown && (
        <OptionGroup legend="Versions" hideLegend layout="grid" columns={3} value={selected} onChange={setSelected}>
          {shown.variants.map((v) => (
            <OptionCard
              key={v.id}
              value={v.id}
              title={`Version ${v.letter}`}
              description={`${v.level[0].toUpperCase()}${v.level.slice(1)} detail`}
              meta={`Prints sharply up to ${sizeLabel(v.maxSizeId)}`}
              icon={<img src={v.previewUrl} alt={`Outline version ${v.letter}, ${v.level} detail`} className="w-full rounded-image bg-surface shadow-hairline" loading="lazy" />}
            />
          ))}
        </OptionGroup>
      )}
      {shown && shown.withheldCount > 0 && <p className="text-small text-ink-muted">We left out a version that didn't pass our final check.</p>}
      {earlier.length > 0 && (
        <details>
          <summary className="cursor-pointer">Earlier versions</summary>
          <ul className="mt-2 grid grid-cols-3 gap-2">
            {earlier.flatMap((j) =>
              j.variants.map((v) => (
                <li key={v.id}>
                  <button
                    type="button"
                    className="w-full"
                    onClick={async () => {
                      setBusy(true);
                      try {
                        navigate((await customApi.pick(uploadId, j.id, v.index)).href);
                      } catch {
                        toast.show({ title: "Couldn't save your outline. Try again.", tone: 'error' });
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <img src={v.previewUrl} alt={`Earlier outline version ${v.letter}, ${v.level} detail. Use this one.`} className="rounded-image bg-surface shadow-hairline" />
                  </button>
                </li>
              )),
            )}
          </ul>
        </details>
      )}
      {dto.regenerationsLeft > 0 ? (
        <div>
          <Button variant="secondary" onClick={() => setRegenOpen(true)}>
            Try again
          </Button>
          <p className="mt-1 text-small text-ink-muted">
            {dto.regenerationsLeft} of {dto.regenerationCap} tries left for this photo
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <p>You've used all {dto.regenerationCap} tries for this photo.</p>
          <Button variant="secondary" onClick={another}>
            Try a different photo
          </Button>
        </div>
      )}
      <BottomBar>
        <Button fullWidth size="lg" disabled={!selectedVariant} loading={busy} onClick={() => void pick()}>
          {selectedVariant ? `Use version ${selectedVariant.letter}` : 'Use this outline'}
        </Button>
      </BottomBar>
      <Sheet
        open={regenOpen}
        onClose={() => setRegenOpen(false)}
        title="Try again with"
        side="bottom"
        footer={
          <Button
            fullWidth
            loading={busy}
            onClick={() => void convert(level, crop ?? (shown ? { rect: shown.crop, orientation: shown.orientation } : null))}
          >
            Draw again
          </Button>
        }
      >
        <OptionGroup legend="Detail" hideLegend layout="stack" value={level} onChange={(v) => setLevel(v as DetailLevel)}>
          {DETAIL_OPTIONS.map((o) => (
            <OptionCard key={o.value} value={o.value} title={o.title} description={o.description} />
          ))}
        </OptionGroup>
        {convertError && (
          <p role="alert" className="text-danger">
            {convertError}
          </p>
        )}
      </Sheet>
    </Shell>
  );
}

function Shell({ children, step }: { children: React.ReactNode; step?: number }) {
  return (
    <div className="mx-auto w-full max-w-reading space-y-8 px-gutter pb-36 pt-8 sm:pb-section lg:pt-14">
      {step !== undefined && <Stepper steps={STEPS} current={step} label="Custom outline steps" />}
      {children}
    </div>
  );
}

function BottomBar({ children }: { children: React.ReactNode }) {
  return <div className="fixed inset-x-0 bottom-0 z-sticky border-t border-line bg-surface/95 px-gutter py-3 pb-[max(.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:static sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">{children}</div>;
}
