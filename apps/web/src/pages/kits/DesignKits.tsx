import { Link } from 'react-router-dom';
import { ArrowRight, Layers } from 'lucide-react';
import type { DesignDetail } from '@bb/contracts';
import { Container, Section, SectionHeader, buttonClasses, cn, focusRing } from '@bb/ui';
import { useAsync } from '../catalog/api';
import { kitsApi } from './api';
import { KIT_GRID, KitCard } from './components';

type DesignRef = Pick<DesignDetail, 'id' | 'slug' | 'audience'>;

export const bundleHref = (d: Pick<DesignRef, 'id' | 'slug'>) => `/kits/build?d=${encodeURIComponent(d.id)}&slug=${encodeURIComponent(d.slug)}`;

/** Design page, under the builder (couples designs only; BUN-8): the way into a build-your-own art bundle. */
export function BundleNudge({ design }: { design: DesignRef }) {
  if (design.audience !== 'couples') return null;
  return (
    <Link to={bundleHref(design)} className={cn('mt-6 flex min-h-tap items-center gap-3 rounded-field border border-line bg-surface px-4 py-3 text-small text-ink transition-colors hover:border-ink/30', focusRing)}>
      <Layers aria-hidden className="h-4 w-4 shrink-0 text-primary" />
      <span className="flex-1">
        Want more than one? <span className="font-medium underline underline-offset-4">Build an art bundle</span> and save.
      </span>
      <ArrowRight aria-hidden className="h-4 w-4 text-ink-muted" />
    </Link>
  );
}

/** Design page: "Part of these kits" (BUN-1). Couples designs only; nothing renders while loading, on error or when empty. */
export function DesignKitsStrip({ design }: { design: DesignRef }) {
  const couples = design.audience === 'couples';
  const kits = useAsync(() => (couples ? kitsApi.forDesign(design.id) : Promise.resolve([])), `kits-for|${design.id}`);
  if (!couples || !kits.data || kits.data.length === 0) return null;
  return (
    <Section tone="bg" spacing="compact" aria-labelledby="design-kits">
      <Container size="content">
        <SectionHeader
          eyebrow="Curated kits"
          rule
          title={
            <span id="design-kits">
              Part of <em>these kits</em>
            </span>
          }
          description="Several scenes that go together, one shared supply set, and a saving on every design."
          action={
            <Link to="/kits" className={buttonClasses({ variant: 'outline' })}>
              See all kits
            </Link>
          }
        />
        <ul className={cn(KIT_GRID, 'mt-10')}>
          {kits.data.slice(0, 3).map((k) => (
            <li key={k.id}>
              <KitCard kit={k} />
            </li>
          ))}
        </ul>
      </Container>
    </Section>
  );
}
