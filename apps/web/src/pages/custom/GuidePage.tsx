import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock, Sun, Users, Square, X } from 'lucide-react';
import { CUSTOM_WEB, type CustomConfigDto, type MyCustomDto } from '@bb/contracts';
import { Badge, Button, Card, Container, Divider, Eyebrow, ImageFrame, Reveal, Section, SectionHeader, Skeleton, cn } from '@bb/ui';
import { usePageTitle } from '../../lib/commerce';
import { lifestyle } from '../../lib/lifestyle';
import { customApi } from './api';

export const TIPS = [
  { icon: Sun, title: 'Good light', line: 'Daylight or a bright room. No heavy shadows.' },
  { icon: Users, title: 'Clear subjects', line: 'Faces and shapes easy to see. Up to about six people.' },
  { icon: Square, title: 'Simple background', line: 'A plain wall, a beach, a park. Less clutter, cleaner lines.' },
];

export function TipTiles({ compact = false }: { compact?: boolean }) {
  return (
    <ul className={compact ? 'flex flex-wrap gap-x-5 gap-y-2 text-small' : 'grid gap-8 sm:grid-cols-3 sm:gap-6'}>
      {TIPS.map(({ icon: Icon, title, line }) => (
        <li key={title} className={compact ? 'flex items-center gap-1.5' : 'flex flex-col'}>
          <span className={cn(!compact && 'mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft')}>
            <Icon aria-hidden strokeWidth={1.5} className="h-5 w-5 text-primary" />
          </span>
          <span className={compact ? 'font-medium' : 'font-display text-h3 font-normal'}>{title}</span>
          {!compact && <p className="mt-1.5 text-small text-ink-muted">{line}</p>}
        </li>
      ))}
    </ul>
  );
}

const CANT_USE = ['Screenshots or photos of a screen', 'Blurry or very dark photos', 'Famous people, film stills, logos or cartoon characters', "Artwork you didn't make", 'Nudity or anything sexual'];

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

  const cta = (
    <div>
      {config === undefined ? (
        <Skeleton className="h-[60px] w-full max-w-xs rounded-full" />
      ) : enabled ? (
        <>
          <Button size="xl" className="w-full sm:w-auto" onClick={() => navigate(CUSTOM_WEB.start)}>
            Choose a photo
          </Button>
          <p className="mt-3 text-small text-ink-muted">JPEG, PNG, HEIC or WebP, up to 25 MB.</p>
        </>
      ) : (
        <p className="text-lead text-ink-muted">Custom outlines are almost ready. Check back soon.</p>
      )}
    </div>
  );

  return (
    <div className="pb-28 sm:pb-0">
      {open && enabled && (
        <Container size="wide" className="pt-6">
          <Card tone="highlight" padding="sm" className="flex items-center justify-between gap-3 px-5">
            <span className="text-small">You have an outline waiting.</span>
            <Link className="text-small font-medium underline underline-offset-4 hover:text-primary" to={CUSTOM_WEB.upload(open.id)}>
              Continue
            </Link>
          </Card>
        </Container>
      )}

      {/* Hero */}
      <Section tone="bg" spacing="none" className="overflow-hidden bg-ivory-glow">
        <Container size="wide" className="grid items-center gap-12 pb-section pt-10 lg:grid-cols-12 lg:gap-16 lg:pt-16">
          <Reveal trigger="mount" className="lg:col-span-6">
            <div className="flex flex-wrap items-center gap-3">
              <Eyebrow rule>Custom outlines</Eyebrow>
              {config !== undefined && !enabled && <Badge tone="gold">Coming soon</Badge>}
            </div>
            <h1 className="mt-6 text-balance font-display text-display-l font-normal text-ink">
              Turn your photo into an <em className="font-light italic text-primary">outline</em>
            </h1>
            <p className="mt-6 max-w-lg text-pretty text-lead text-ink-muted">
              Upload one photo. We draw it as clean line art you colour in together. Takes about a minute.
            </p>
            <div className="mt-10 hidden sm:block">{cta}</div>
          </Reveal>
          <Reveal trigger="mount" delay={0.12} className="lg:col-span-6">
            <ImageFrame {...lifestyle('custom-photo', '(min-width: 1024px) 50vw, 100vw')} aspect="portrait" frame="arch" elevated priority className="mx-auto max-w-[520px]" />
          </Reveal>
        </Container>
      </Section>

      {/* Tips */}
      <Section tone="surface" aria-labelledby="tips">
        <Container>
          <Reveal>
            <SectionHeader id="tips" eyebrow="Before you upload" rule title={<>Photos that work <em>best</em></>} />
          </Reveal>
          <div className="mt-10 md:mt-14">
            <TipTiles />
          </div>
        </Container>
      </Section>

      {/* Rules + privacy */}
      <Section tone="sunken">
        <Container className="grid gap-12 lg:grid-cols-2 lg:gap-16">
          <section aria-labelledby="cant">
            <h2 id="cant" className="font-display text-h2 font-normal">
              We can't use
            </h2>
            <ul className="mt-6 divide-y divide-line border-y border-line">
              {CANT_USE.map((x) => (
                <li key={x} className="flex items-center gap-3 py-3.5 text-body">
                  <X aria-hidden strokeWidth={1.5} className="h-4 w-4 shrink-0 text-ink-muted" /> {x}
                </li>
              ))}
            </ul>
          </section>
          <Card tone="elevated" padding="xl" as="section" aria-labelledby="private" className="self-start">
            <span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft text-primary">
              <Lock strokeWidth={1.5} className="h-5 w-5" />
            </span>
            <h2 id="private" className="mt-5 font-display text-h2 font-normal">
              Your photo stays <em className="font-light italic text-primary">private</em>
            </h2>
            <Divider variant="rule" className="my-6" />
            <ul className="space-y-4 text-small text-ink-muted">
              <li>Only you can see your photo and outline. Trained moderators may check a photo if our system is unsure; every view is logged.</li>
              <li>We never use your photo to train models or in our marketing.</li>
              <li>We delete your photo 30 days after upload if you don't order, or 90 days after delivery if you do. You can delete it sooner.</li>
            </ul>
          </Card>
        </Container>
      </Section>

      {/* Closing CTA (desktop); phones get the sticky bar */}
      <Section tone="blush" spacing="compact" className={cn('hidden', enabled && 'sm:block')}>
        <Container size="reading" className="flex flex-col items-center text-center">
          <h2 className="font-display text-h1 font-normal">
            Ready when <em className="font-light italic text-primary">you</em> are
          </h2>
          <div className="mt-8">{cta}</div>
        </Container>
      </Section>
      <div className="fixed inset-x-0 bottom-0 z-sticky border-t border-line bg-surface/95 px-gutter py-3 pb-[max(.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:hidden">
        {config === undefined ? (
          <Skeleton className="h-12 w-full rounded-full" />
        ) : enabled ? (
          <Button fullWidth size="lg" onClick={() => navigate(CUSTOM_WEB.start)}>
            Choose a photo
          </Button>
        ) : (
          <p className="text-center text-small text-ink-muted">Custom outlines are almost ready. Check back soon.</p>
        )}
      </div>
    </div>
  );
}
