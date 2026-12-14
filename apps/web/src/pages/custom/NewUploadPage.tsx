import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { CUSTOM_ACCEPTED_MIME, CUSTOM_CONSENT_TEXT, CUSTOM_CONSENT_VERSION, CUSTOM_MAX_BYTES, CUSTOM_WEB, AUTH_ROUTES, type CustomRefusalCode } from '@bb/contracts';
import { Button, Card, EmptyState, Eyebrow, FileDrop, ProgressBar, Sheet, Stepper, buttonClasses, type FileRejection } from '@bb/ui';
import { HttpError, http } from '../../lib/http';
import { usePageTitle } from '../../lib/commerce';
import { REFUSALS, STEPS, customApi, uploadPhoto, type UploadHandle } from './api';

const mb = (n: number) => (n / 1_000_000).toFixed(1);
const PREVIEWABLE = ['image/jpeg', 'image/png', 'image/webp'];

/** Steps 2–4, `/custom/new` (flows/custom.md §4): choose, consent, upload. Signed-in only. */
export function CustomNewPage() {
  usePageTitle('Your photo');
  const navigate = useNavigate();
  const location = useLocation();
  const [file, setFile] = useState<File | null>(null);
  const [thumb, setThumb] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [consentError, setConsentError] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [blocked, setBlocked] = useState<CustomRefusalCode | null>(null);
  const [help, setHelp] = useState(false);
  const [off, setOff] = useState(false);
  const handle = useRef<UploadHandle | null>(null);
  const consentRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Uploads belong to an account: sign in before choosing a photo (custom.md §1).
    http(AUTH_ROUTES.me).catch(() => navigate(`/sign-in?next=${encodeURIComponent(location.pathname)}`, { replace: true }));
    void customApi.config().then((c) => setOff(!c?.enabled));
  }, [navigate, location.pathname]);

  useEffect(() => () => void (thumb && URL.revokeObjectURL(thumb)), [thumb]);

  const choose = (files: File[]) => {
    setError(files.length > 1 ? "One photo at a time. We've kept the first one." : null);
    const f = files[0];
    setFile(f);
    setThumb(PREVIEWABLE.includes(f.type) ? URL.createObjectURL(f) : null);
  };

  const reject = (rs: FileRejection[]) => setError(rs[0]?.message ?? null);

  const submit = () => {
    if (!file) return;
    if (!consent) {
      setConsentError(true);
      consentRef.current?.focus();
      return;
    }
    setError(null);
    setProgress(0);
    handle.current = uploadPhoto(file, CUSTOM_CONSENT_VERSION, setProgress);
    handle.current.promise.then(
      (dto) => {
        // Never keep the local copy around once the server has it (custom.md §5).
        setThumb(null);
        navigate(CUSTOM_WEB.upload(dto.id), { replace: true });
      },
      (e: unknown) => {
        setProgress(null);
        if (e instanceof HttpError) {
          if (e.code === 'cancelled') return;
          if (e.status === 429) return setBlocked('rate_limited');
          if (e.status === 413) return setError(`That photo is ${mb(file.size)} MB. The limit is 25 MB. Try a smaller copy (most phones have a 'Large' or 'Medium' share size).`);
          if (e.status === 415) return setError("That file type won't work. Choose a JPEG, PNG, HEIC or WebP photo.");
          if (e.status === 401) return navigate(`/sign-in?next=${encodeURIComponent(location.pathname)}`);
          if (e.code === 'consent_outdated' || e.code === 'consent_required') return setConsentError(true);
        }
        setError('The upload stopped. Check your connection and try again.');
      },
    );
  };

  if (off) {
    return (
      <div className="mx-auto w-full max-w-reading px-gutter py-section">
        <EmptyState title="Custom outlines are almost ready" description="Check back soon." action={<Link className={buttonClasses({ variant: "secondary" })} to={CUSTOM_WEB.guide}>Back</Link>} />
      </div>
    );
  }
  if (blocked) {
    const r = REFUSALS[blocked];
    return (
      <div className="mx-auto w-full max-w-reading px-gutter py-section">
        <EmptyState title={r.title} description={r.body} action={<Link className="font-medium underline underline-offset-4 hover:text-primary" to="/contact">Contact us</Link>} />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-reading space-y-8 px-gutter pb-32 pt-8 sm:pb-section lg:pt-14">
      <Stepper steps={STEPS} current={0} label="Custom outline steps" />
      <header>
        <Eyebrow rule>Custom outline</Eyebrow>
        <h1 className="mt-4 text-balance font-display text-h1 font-normal">
          Choose your <em className="font-light italic text-primary">photo</em>
        </h1>
      </header>
      {!file ? (
        <FileDrop
          label="Choose a photo"
          hint="JPEG, PNG, HEIC or WebP, up to 25 MB."
          accept={[...CUSTOM_ACCEPTED_MIME]}
          extensions={['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif']}
          maxBytes={CUSTOM_MAX_BYTES}
          onFiles={choose}
          onReject={reject}
          messages={{
            type: () => "That file type won't work. Choose a JPEG, PNG, HEIC or WebP photo.",
            size: (f) => `That photo is ${mb(f.size)} MB. The limit is 25 MB. Try a smaller copy (most phones have a 'Large' or 'Medium' share size).`,
            empty: () => "We couldn't read that file. Try choosing it again.",
            count: () => "One photo at a time. We've kept the first one.",
          }}
        />
      ) : (
        <Card padding="md" className="flex items-center gap-4">
          {thumb ? <img src={thumb} alt="Your chosen photo" className="h-24 w-24 rounded-image object-cover shadow-frame" /> : <span className="rounded-tag bg-surface-2 px-3 py-1 text-small">{file.name}</span>}
          <div className="text-small">
            <p>
              {file.name} · {mb(file.size)} MB
            </p>
            {progress === null && (
              <button type="button" className="font-medium underline underline-offset-4 hover:text-primary" onClick={() => setFile(null)}>
                Change photo
              </button>
            )}
          </div>
        </Card>
      )}
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}

      <div className="space-y-1">
        <label className="flex items-start gap-3">
          <input
            ref={consentRef}
            type="checkbox"
            className="mt-1 h-5 w-5 shrink-0 accent-primary"
            checked={consent}
            aria-invalid={consentError}
            aria-describedby={consentError ? 'consent-error' : undefined}
            onChange={(e) => {
              setConsent(e.target.checked);
              if (e.target.checked) setConsentError(false);
            }}
          />
          <span>{CUSTOM_CONSENT_TEXT}</span>
        </label>
        <button type="button" className="text-small font-medium underline underline-offset-4 hover:text-primary" onClick={() => setHelp(true)}>
          What does this mean?
        </button>
        {consentError && (
          <p id="consent-error" role="alert" className="text-small text-danger">
            Tick the box to confirm you can use this photo.
          </p>
        )}
      </div>

      {progress !== null && (
        <div className="flex items-center gap-3">
          <ProgressBar className="flex-1" label="Uploading" value={progress} status={`Uploading… ${progress}%`} />
          <Button variant="ghost" size="sm" onClick={() => handle.current?.cancel()}>
            Cancel
          </Button>
        </div>
      )}

      <div className="fixed inset-x-0 bottom-0 z-sticky border-t border-line bg-surface/95 px-gutter py-3 pb-[max(.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:static sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
        <Button fullWidth size="lg" disabled={!file} loading={progress !== null} onClick={submit}>
          Upload and check
        </Button>
      </div>

      <Sheet open={help} onClose={() => setHelp(false)} title="What does this mean?" side="bottom">
        <p>
          If someone in the photo hasn't agreed, don't upload it. Anyone can ask us to remove an image of them; see our{' '}
          <Link className="font-medium underline underline-offset-4 hover:text-primary" to="/legal/takedown">
            takedown page
          </Link>
          .
        </p>
      </Sheet>
    </div>
  );
}
