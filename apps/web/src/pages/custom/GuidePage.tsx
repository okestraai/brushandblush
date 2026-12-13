import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock, Sun, Users, Square, X } from 'lucide-react';
import { CUSTOM_WEB, type CustomConfigDto, type MyCustomDto } from '@bb/contracts';
import { Badge, Button, Card, Skeleton } from '@bb/ui';
import { usePageTitle } from '../../lib/commerce';
import { customApi } from './api';

export const TIPS = [
  { icon: Sun, title: 'Good light', line: 'Daylight or a bright room. No heavy shadows.' },
  { icon: Users, title: 'Clear subjects', line: 'Faces and shapes easy to see. Up to about six people.' },
  { icon: Square, title: 'Simple background', line: 'A plain wall, a beach, a park. Less clutter, cleaner lines.' },
];

export function TipTiles({ compact = false }: { compact?: boolean }) {
  return (
    <ul className={compact ? 'flex flex-wrap gap-3 text-sm' : 'grid gap-3 sm:grid-cols-3'}>
      {TIPS.map(({ icon: Icon, title, line }) => (
        <li key={title} className={compact ? 'flex items-center gap-1.5' : 'rounded-xl bg-surface border border-line p-4'}>
          <Icon aria-hidden className="h-5 w-5 text-primary" />
          <span className="font-medium">{title}</span>
          {!compact && <p className="text-sm text-ink-muted mt-1">{line}</p>}
        </li>
      ))}
    </ul>
  );
}

/** Step 1, `/custom` (flows/custom.md §0, §3). Off switch -> "Coming soon"; the upload is never offered on doubt. */
export function CustomGuidePage() {
  usePageTitle('Turn your photo into an outline');
  const navigate = useNavigate();
  const [config, setConfig] = useState<CustomConfigDto | null | undefined>(undefined);
  const [open, setOpen] = useState<MyCustomDto['uploads'][number] | null>(null);

  useEffect(() => {
    void customApi.config().then(setConfig);
    customApi.mine().then(
      (m) => setOpen(m.uploads.find((u) => u.status === 'checking' || u.status === 'ready' || u.status === 'in_review') ?? null),
      () => undefined, // guest
    );
  }, []);

  const enabled = !!config?.enabled;

  return (
    <main className="mx-auto max-w-3xl px-4 pb-28 pt-6 space-y-8">
      {open && enabled && (
        <Card tone="highlight" padding="sm" className="flex items-center justify-between gap-3">
          <span>You have an outline waiting.</span>
          <Link className="font-medium underline" to={CUSTOM_WEB.upload(open.id)}>
            Continue
          </Link>
        </Card>
      )}
      <header className="space-y-2">
        <h1 className="font-display text-3xl">Turn your photo into an outline</h1>
        <p className="text-ink-muted">Upload one photo. We draw it as clean line art you colour in together. Takes about a minute.</p>
        {config !== undefined && !enabled && <Badge tone="neutral">Coming soon</Badge>}
      </header>

      <section aria-labelledby="tips" className="space-y-3">
        <h2 id="tips" className="font-semibold">
          Photos that work best
        </h2>
        <TipTiles />
      </section>

      <section aria-labelledby="cant" className="space-y-2">
        <h2 id="cant" className="font-semibold">
          We can't use
        </h2>
        <ul className="space-y-1 text-ink">
          {['Screenshots or photos of a screen', 'Blurry or very dark photos', 'Famous people, film stills, logos or cartoon characters', "Artwork you didn't make", 'Nudity or anything sexual'].map((x) => (
            <li key={x} className="flex items-center gap-2">
              <X aria-hidden className="h-4 w-4" /> {x}
            </li>
          ))}
        </ul>
      </section>

      <Card tone="sunken" className="space-y-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <Lock aria-hidden className="h-4 w-4" /> Your photo stays private
        </h2>
        <ul className="list-disc pl-5 text-sm space-y-1">
          <li>Only you can see your photo and outline. Trained moderators may check a photo if our system is unsure; every view is logged.</li>
          <li>We never use your photo to train models or in our marketing.</li>
          <li>We delete your photo 30 days after upload if you don't order, or 90 days after delivery if you do. You can delete it sooner.</li>
        </ul>
      </Card>

      <div className="fixed inset-x-0 bottom-0 border-t border-line bg-surface p-4 sm:static sm:border-0 sm:bg-transparent sm:p-0">
        {config === undefined ? (
          <Skeleton className="h-12 w-full rounded-full" />
        ) : enabled ? (
          <>
            <Button fullWidth size="lg" onClick={() => navigate(CUSTOM_WEB.start)}>
              Choose a photo
            </Button>
            <p className="mt-2 text-center text-sm text-ink-muted">JPEG, PNG, HEIC or WebP, up to 25 MB.</p>
          </>
        ) : (
          <p className="text-center text-ink-muted">Custom outlines are almost ready. Check back soon.</p>
        )}
      </div>
    </main>
  );
}
