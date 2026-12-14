import { Link } from 'react-router-dom';
import { ArrowRight, Brush, Package, Sparkles, Truck } from 'lucide-react';
import type { DesignListResponse, HomeResponse } from '@bb/contracts';
import {
  Badge,
  Carousel,
  Container,
  Divider,
  Eyebrow,
  ImageFrame,
  PriceTag,
  Reveal,
  RevealGroup,
  RevealItem,
  Section,
  SectionHeader,
  buttonClasses,
  cn,
  focusRing,
} from '@bb/ui';
import { lifestyle, type LifestyleImage } from '../../lib/lifestyle';
import { catalogApi, useAsync } from './api';
import { DesignCard, GridSkeleton, LoadError, useTitle } from './components';
import { kitsApi } from '../kits/api';
import { KitCard, KitCardSkeleton } from '../kits/components';

const TILE_COPY: Record<HomeResponse['tiles'][number]['key'], string> = {
  couples: 'Sunsets, slow dances and lazy Sundays, drawn for you to colour together.',
  groups: 'Showers, birthdays, team nights. One host, everyone paints.',
  kids: 'Dinosaurs, rockets and sea creatures, with washable supplies.',
  custom: 'Your first date or your dog, turned into an outline.',
};
const TILE_ART: Record<HomeResponse['tiles'][number]['key'], { image: LifestyleImage; eyebrow: string }> = {
  couples: { image: 'for-two', eyebrow: 'Couples' },
  groups: { image: 'groups', eyebrow: 'Groups & parties' },
  kids: { image: 'kids', eyebrow: 'Kids' },
  custom: { image: 'custom-photo', eyebrow: 'Custom' },
};
/** Static fallback so the four entries render even if the API is slow (they are static content, STO-5). */
const FALLBACK_TILES: HomeResponse['tiles'] = [
  { key: 'couples', title: 'For two', href: '/couples', available: true },
  { key: 'groups', title: 'For the group', href: '/groups', available: true },
  { key: 'kids', title: 'For little artists', href: '/kids', available: true },
  { key: 'custom', title: 'From your photo', href: '/custom', available: true },
];

const STEPS = [
  { title: 'Pick a scene', body: 'Hundreds of hand-finished outlines, drawn for two. Filter by who’s in it, detail and size.' },
  { title: 'Choose your medium', body: 'Pencils, watercolour, markers or acrylic. We match the paper so nothing runs or buckles.' },
  { title: 'Colour together', body: 'Scan the card in your kit for a session timer and a playlist. Then take your time.' },
];

const KIT_CONTENTS = [
  { title: 'Your scene, ready to colour', body: 'Printed on paper matched to your medium.' },
  { title: 'Your medium of choice', body: 'Coloured pencils, watercolour, markers or acrylic.' },
  { title: 'Brushes for paint kits', body: 'The right sizes for broad washes and fine detail.' },
  { title: 'A colour guide', body: 'Every shade named, so you never wonder what goes where.' },
  { title: 'A how-to card', body: 'With a QR code for your session timer and playlist.' },
];

/** Decorative swatch card on the hero (every colour named, PRD §17). */
const PALETTE = [
  { name: 'Dusk rose', hex: '#C9707F' },
  { name: 'Apricot glow', hex: '#EDA66B' },
  { name: 'Plum shadow', hex: '#5C2F4E' },
  { name: 'Gold leaf', hex: '#C19A57' },
];

const PAINT_NIGHT_QUERY = new URLSearchParams({ collection: 'couples', category: 'paint-night-scenery', pageSize: '4' });

/** STO-1: Couples, then Groups, Kids and Custom. "Loved this week" is couples-only (CAT-7). */
export function HomePage() {
  useTitle('At-home colouring kits for two');
  const home = useAsync(() => catalogApi.home(), 'home');
  const paintNight = useAsync<DesignListResponse>(() => catalogApi.list(PAINT_NIGHT_QUERY), 'home-paint-night');
  const tiles = home.data?.tiles ?? FALLBACK_TILES;
  const tile = (key: HomeResponse['tiles'][number]['key']) => tiles.find((t) => t.key === key) ?? FALLBACK_TILES.find((t) => t.key === key)!;
  const customAvailable = tile('custom').available;

  return (
    <>
      {home.data?.banner && (
        <p role="note" className="bg-primary-soft px-gutter py-3 text-center text-small text-ink">
          {home.data.banner}
        </p>
      )}

      {/* 1 · Editorial hero (brand-v2 §8.2) */}
      <Section tone="bg" spacing="none" className="overflow-hidden bg-ivory-glow">
        <Container size="wide" className="grid items-center gap-12 pb-section pt-10 lg:grid-cols-12 lg:gap-16 lg:pt-16">
          <Reveal trigger="mount" className="lg:col-span-6 xl:col-span-5">
            <Eyebrow rule>At-home colouring kits for two</Eyebrow>
            <h1 className="mt-6 text-balance font-display text-display-xl font-normal text-ink">
              Paint <em className="font-light italic text-primary">something</em> together
            </h1>
            <p className="mt-7 max-w-md text-pretty text-lead text-ink-muted">
              Pre-drawn scenes, the right paper and paints, delivered to your door. Light a candle, put on a playlist, no art skills needed.
            </p>
            <div className="mt-10 flex flex-col gap-3 sm:flex-row">
              <Link to="/couples" className={buttonClasses({ size: 'xl' })}>
                Find your scene
              </Link>
              <Link to="/custom" className={buttonClasses({ variant: 'outline', size: 'xl' })}>
                Colour your own photo
              </Link>
            </div>
            <ul className="mt-10 flex flex-wrap gap-x-7 gap-y-3 text-small text-ink-muted">
              {[
                { icon: Truck, text: 'Free shipping over $60' },
                { icon: Package, text: 'Everything in one box' },
                { icon: Sparkles, text: 'No art skills needed' },
              ].map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-2">
                  <Icon aria-hidden strokeWidth={1.5} className="h-4 w-4 text-accent" />
                  {text}
                </li>
              ))}
            </ul>
          </Reveal>
          <Reveal trigger="mount" delay={0.12} className="relative lg:col-span-6 xl:col-span-7">
            <ImageFrame {...lifestyle('hero-paint-night', '(min-width: 1024px) 55vw, 100vw')} aspect="portrait" frame="arch" elevated priority className="mx-auto max-w-[620px]" />
            <div className="absolute -bottom-8 left-0 hidden w-[230px] rounded-card bg-surface/95 p-5 shadow-frame backdrop-blur-md sm:block lg:-left-4 xl:left-4">
              <p className="text-eyebrow uppercase text-ink-muted">Tonight’s palette</p>
              <ul className="mt-4 space-y-2.5">
                {PALETTE.map((c) => (
                  <li key={c.name} className="flex items-center gap-3 text-small text-ink">
                    <span aria-hidden className="h-6 w-6 rounded-full shadow-hairline" style={{ backgroundColor: c.hex }} />
                    {c.name}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        </Container>
      </Section>

      {/* 2 · Choose your evening: image-led bento (§8.3) */}
      <Section tone="surface" aria-labelledby="choose">
        <Container size="wide">
          <Reveal>
            <SectionHeader id="choose" eyebrow="Collections" rule title={<>Choose your <em>evening</em></>} description="Date night on the sofa, a birthday table of twelve, a rainy afternoon with the kids. There’s a kit for that." />
          </Reveal>
          <RevealGroup as="ul" className="mt-10 grid gap-4 sm:grid-cols-2 sm:gap-6 md:mt-14 lg:grid-cols-12">
            {(['couples', 'groups', 'kids', 'custom'] as const).map((key) => {
              const t = tile(key);
              const art = TILE_ART[key];
              const big = key === 'couples';
              const wide = key === 'groups';
              return (
                <RevealItem
                  as="li"
                  key={key}
                  className={cn(big && 'sm:col-span-2 lg:col-span-6 lg:row-span-2', wide && 'sm:col-span-2 lg:col-span-6', !big && !wide && 'lg:col-span-3')}
                >
                  <Link to={t.href} className={cn('group relative block h-full overflow-hidden rounded-card', focusRing)}>
                    <ImageFrame
                      {...lifestyle(art.image, big ? '(min-width: 1024px) 50vw, 100vw' : wide ? '(min-width: 1024px) 50vw, 100vw' : '(min-width: 1024px) 25vw, 50vw')}
                      aspect={big ? 'portrait' : wide ? 'landscape' : 'portrait'}
                      zoomOnHover
                      scrim
                      className={cn('h-full', big && 'lg:[&>div]:aspect-auto lg:[&>div]:h-full')}
                    />
                    <span aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-t from-overlay/70 via-overlay/15 to-transparent" />
                    <span className="absolute inset-x-0 bottom-0 flex flex-col gap-2 p-6 lg:p-8">
                      <span className="flex items-center gap-3">
                        <Eyebrow as="span" tone="inverse" className="text-on-dusk/85">
                          {art.eyebrow}
                        </Eyebrow>
                        {!t.available && <Badge tone="outline">Coming soon</Badge>}
                      </span>
                      <span className={cn('font-display font-normal text-on-dusk', big ? 'text-display' : 'text-h2')}>{t.title}</span>
                      {(big || wide) && <span className="max-w-md text-body text-on-dusk/85">{TILE_COPY[key]}</span>}
                      <span className="mt-1 inline-flex items-center gap-1.5 text-small font-medium text-on-dusk underline-offset-4 group-hover:underline">
                        {t.available ? 'Shop now' : 'Take a look'}
                        <ArrowRight aria-hidden className="h-4 w-4 transition-transform duration-base group-hover:translate-x-0.5" />
                      </span>
                    </span>
                    {!big && !wide && <span className="sr-only">{TILE_COPY[key]}</span>}
                  </Link>
                </RevealItem>
              );
            })}
          </RevealGroup>
        </Container>
      </Section>

      {/* 3 · Featured designs rail */}
      {!(home.status === 'ready' && home.data.featured.length === 0) && (
        <Section tone="bg" aria-labelledby="loved" aria-busy={home.status === 'loading'}>
          <Container size="wide">
            <Reveal>
              <SectionHeader
                id="loved"
                eyebrow="Loved this week"
                rule
                title={<>Scenes everyone is <em>colouring</em></>}
                action={
                  <Link to="/couples?sort=popular" className={buttonClasses({ variant: 'outline' })}>
                    See all couples scenes
                  </Link>
                }
              />
            </Reveal>
            <div className="mt-10 md:mt-14">
              {home.status === 'loading' && !home.data && <GridSkeleton count={4} />}
              {home.status === 'error' && <LoadError onRetry={home.reload} />}
              {home.data && home.data.featured.length > 0 && (
                <Carousel label="Loved this week">
                  {home.data.featured.slice(0, 8).map((d, i) => (
                    <DesignCard key={d.id} d={d} eager={i < 2} sizes="(min-width: 1280px) 25vw, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, 78vw" />
                  ))}
                </Carousel>
              )}
            </div>
          </Container>
        </Section>
      )}

      {/* 3b · Curated kits (BUN-1): couples and group kits only, never kids. Hidden on error or when there are none. */}
      <HomeKitsRow />

      {/* 4 · How it works (dusk) */}
      <Section tone="dusk" aria-labelledby="how" className="overflow-hidden">
        <Container size="wide">
          <Reveal>
            <SectionHeader
              id="how"
              tone="inverse"
              size="display"
              align="center"
              eyebrow="How it works"
              title={<>Three steps to a <em>slow</em> evening</>}
            />
          </Reveal>
          <RevealGroup as="ol" className="mx-auto mt-14 grid max-w-6xl gap-12 md:mt-20 md:grid-cols-3 md:gap-10 lg:gap-16">
            {STEPS.map((s, i) => (
              <RevealItem as="li" key={s.title} className="flex flex-col">
                <span aria-hidden className="font-display text-display font-light italic leading-none text-gold-on-dusk">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <Divider variant="rule" className="my-6 w-full" />
                <h3 className="font-display text-h3 font-normal text-on-dusk">
                  <span className="sr-only">Step {i + 1}: </span>
                  {s.title}
                </h3>
                <p className="mt-3 text-body text-on-dusk-muted">{s.body}</p>
              </RevealItem>
            ))}
          </RevealGroup>
          <div className="mt-14 flex justify-center md:mt-20">
            <Link to="/couples" className={buttonClasses({ variant: 'inverse', size: 'lg' })}>
              Find your scene
            </Link>
          </div>
        </Container>
      </Section>

      {/* 5 · What's in the kit */}
      <Section tone="sunken" aria-labelledby="kit">
        <Container size="wide" className="grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
          <Reveal className="lg:col-span-7">
            <ImageFrame {...lifestyle('kit-flatlay', '(min-width: 1024px) 58vw, 100vw')} aspect="wide" elevated caption="The full kit: outline, paper, your medium, brushes and a colour guide. Aprons and frames are optional extras." />
          </Reveal>
          <Reveal delay={0.1} className="lg:col-span-5">
            <SectionHeader id="kit" eyebrow="What’s in the kit" rule title={<>Everything for the evening, in <em>one box</em></>} />
            <ul className="mt-8 divide-y divide-line border-y border-line">
              {KIT_CONTENTS.map((k) => (
                <li key={k.title} className="flex gap-4 py-4">
                  <span aria-hidden className="mt-2.5 h-1.5 w-1.5 shrink-0 rotate-45 bg-accent" />
                  <span>
                    <span className="block font-display text-[1.125rem] font-normal leading-snug text-ink">{k.title}</span>
                    <span className="mt-0.5 block text-small text-ink-muted">{k.body}</span>
                  </span>
                </li>
              ))}
            </ul>
            <Link to="/couples" className={cn(buttonClasses({ variant: 'link' }), 'mt-8')}>
              Browse scenes and build your kit
            </Link>
          </Reveal>
        </Container>
      </Section>

      {/* 6 · Paint-night scenery spotlight, with the finished result */}
      <Section tone="bg" aria-labelledby="paint-night" className="overflow-hidden">
        <Container size="wide" className="grid items-center gap-12 lg:grid-cols-12 lg:gap-20">
          <Reveal className="relative lg:order-2 lg:col-span-6">
            <ImageFrame {...lifestyle('finished-skyline', '(min-width: 1024px) 50vw, 100vw')} aspect="portrait" elevated className="mx-auto max-w-[560px]" />
          </Reveal>
          <Reveal delay={0.1} className="lg:order-1 lg:col-span-6">
            <SectionHeader
              id="paint-night"
              eyebrow="Paint night scenery"
              rule
              size="display"
              title={<>Frame-worthy by the <em>end</em> of the night</>}
              description="City skylines, palms at golden hour, moonlight on the bay. Big skies and simple shapes that look wonderful in paint, even on a first go."
            />
            {paintNight.data && paintNight.data.items.length > 0 && (
              <ul className="mt-10 divide-y divide-line border-y border-line">
                {paintNight.data.items.slice(0, 4).map((d) => (
                  <li key={d.id}>
                    <Link
                      to={`/designs/${encodeURIComponent(d.slug)}`}
                      className={cn('group flex min-h-[64px] items-center justify-between gap-4 rounded-[4px] py-4', focusRing)}
                    >
                      <span className="font-display text-h3 font-normal text-ink decoration-ink/30 underline-offset-4 group-hover:underline">{d.title}</span>
                      <span className="flex items-center gap-4">
                        <PriceTag cents={d.fromPriceCents} prefix="from " size="sm" />
                        <ArrowRight aria-hidden strokeWidth={1.5} className="h-4 w-4 text-ink-muted transition-transform duration-base group-hover:translate-x-0.5" />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-10 flex flex-col gap-3 sm:flex-row">
              <Link to="/couples/paint-night-scenery" className={buttonClasses({ size: 'lg' })}>
                Shop paint night scenery
              </Link>
              <Link to="/groups/pack" className={buttonClasses({ variant: 'outline', size: 'lg' })}>
                Host a paint party
              </Link>
            </div>
          </Reveal>
        </Container>
      </Section>

      {/* 7 · From your photo */}
      <Section tone="blush" aria-labelledby="custom-band">
        <Container size="wide" className="grid items-center gap-12 lg:grid-cols-12 lg:gap-20">
          <Reveal className="lg:col-span-5">
            <ImageFrame {...lifestyle('custom-photo', '(min-width: 1024px) 40vw, 100vw')} aspect="portrait" frame="arch" elevated className="mx-auto max-w-[460px]" />
          </Reveal>
          <Reveal delay={0.1} className="lg:col-span-7">
            <SectionHeader
              id="custom-band"
              eyebrow={customAvailable ? 'Custom outlines' : 'Custom outlines · coming soon'}
              rule
              size="display"
              title={<>Your favourite photo, ready to <em>colour</em></>}
              description="Your first date, your wedding, your dog. Upload one photo and we draw it as clean line art. Your photo stays private, and only you can see it."
            />
            <ul className="mt-8 flex flex-wrap gap-x-8 gap-y-3 text-small text-ink-muted">
              <li className="flex items-center gap-2">
                <Brush aria-hidden strokeWidth={1.5} className="h-4 w-4 text-primary" /> Drawn in about a minute
              </li>
              <li className="flex items-center gap-2">
                <Sparkles aria-hidden strokeWidth={1.5} className="h-4 w-4 text-primary" /> Pick simple, medium or intricate
              </li>
            </ul>
            <Link to="/custom" className={cn(buttonClasses({ variant: customAvailable ? 'primary' : 'outline', size: 'lg' }), 'mt-10')}>
              {customAvailable ? 'Start with a photo' : 'See how it works'}
            </Link>
          </Reveal>
        </Container>
      </Section>
    </>
  );
}

/** Home: a few curated kits and the way to all of them (BUN-1). */
function HomeKitsRow() {
  const kits = useAsync(() => kitsApi.list(), 'home-kits');
  if (kits.status === 'error' || (kits.status === 'ready' && kits.data.length === 0)) return null;
  return (
    <Section tone="sunken" aria-labelledby="home-kits" aria-busy={kits.status === 'loading'}>
      <Container size="wide">
        <Reveal>
          <SectionHeader
            id="home-kits"
            eyebrow="Curated kits"
            rule
            title={
              <>
                Several scenes, <em>one box</em>
              </>
            }
            description="Designs chosen to go together, one shared supply set, and a saving on every design. Or just the art: prints or downloads."
            action={
              <Link to="/kits" className={buttonClasses({ variant: 'outline' })}>
                See all kits
              </Link>
            }
          />
        </Reveal>
        <div className="mt-10 md:mt-14">
          {!kits.data ? (
            <div aria-hidden className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <KitCardSkeleton key={i} />
              ))}
            </div>
          ) : (
            <Carousel label="Curated kits">
              {kits.data.slice(0, 6).map((k) => (
                <KitCard key={k.id} kit={k} />
              ))}
            </Carousel>
          )}
        </div>
        <p className="mt-8 text-small text-ink-muted">
          Just the art?{' '}
          <Link to="/kits/build" className="text-ink underline underline-offset-4">
            Build your own bundle
          </Link>{' '}
          from any designs, as prints or downloads.
        </p>
      </Container>
    </Section>
  );
}
