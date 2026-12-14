import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CUSTOM_WEB, type MyCustomDto } from '@bb/contracts';
import { Badge, DesignTile, DesignTileSkeleton, EmptyState, Button, buttonClasses, type BadgeTone } from '@bb/ui';
import { usePageTitle } from '../../lib/commerce';
import { AccountShell } from '../../layout/PageHeader';
import { Brush } from 'lucide-react';
import { customApi } from './api';

const STATUS: Record<MyCustomDto['uploads'][number]['status'], { label: string; tone: BadgeTone; cta?: string }> = {
  checking: { label: 'Checking', tone: 'neutral' },
  in_review: { label: 'In review', tone: 'info' },
  ready: { label: 'Ready to pick', tone: 'success', cta: 'Continue' },
  refused: { label: "Couldn't use this photo", tone: 'neutral' },
  deleted: { label: 'Deleted', tone: 'neutral' },
};

/** `/account/designs` (ACC-2, flows/custom.md §12): picked outlines plus uploads not yet picked. No photo thumbnails. */
export function MyCustomDesignsPage() {
  usePageTitle('My designs');
  const [data, setData] = useState<MyCustomDto | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(() => {
    setError(false);
    customApi.mine().then(setData, () => setError(true));
  }, []);
  useEffect(load, [load]);

  if (error) {
    return (
      <AccountShell title={<>My <em>designs</em></>}>
        <EmptyState tone="error" title="Couldn't load your designs" action={<Button onClick={load}>Try again</Button>} />
      </AccountShell>
    );
  }

  return (
    <AccountShell title={<>My <em>designs</em></>} description="Outlines made from your photos. Only you can see them.">
      <div className="space-y-10">
      {!data ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 md:grid-cols-3">
          {Array.from({ length: 4 }, (_, i) => (
            <DesignTileSkeleton key={i} />
          ))}
        </div>
      ) : data.designs.length === 0 && data.uploads.length === 0 ? (
        <EmptyState
          icon={<Brush aria-hidden />}
          title="No custom outlines yet"
          description="Turn a favourite photo into something to colour together."
          action={
            <Link className={buttonClasses({})} to={CUSTOM_WEB.guide}>
              Start with a photo
            </Link>
          }
        />
      ) : (
        <>
          {data.uploads.length > 0 && (
            <ul className="divide-y divide-line rounded-card border border-line/80 bg-surface shadow-e1">
              {data.uploads.map((u) => {
                const s = STATUS[u.status];
                return (
                  <li key={u.id} className="flex items-center justify-between gap-3 px-5 py-4">
                    <span className="flex items-center gap-3">
                      <Badge tone={s.tone} casing="text">{s.label}</Badge>
                      <span className="text-small text-ink-muted">Uploaded {new Date(u.createdAt).toLocaleDateString()}</span>
                    </span>
                    {u.status !== 'deleted' && (
                      <Link className="text-small font-medium underline underline-offset-4 hover:text-primary" to={CUSTOM_WEB.upload(u.id)}>
                        {s.cta ?? 'View'}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <ul className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 md:grid-cols-3">
            {data.designs.map((d) => (
              <li key={d.id}>
                <DesignTile
                  title={d.title}
                  href={CUSTOM_WEB.design(d.id)}
                  renderLink={(p) => (
                    <Link to={p.href} className={p.className}>
                      {p.children}
                    </Link>
                  )}
                  imageSrc={d.previewUrl ?? undefined}
                  imageAlt={`Your custom outline, ${d.detailLevel} detail`}
                  aspect="portrait"
                  frame="mat"
                  eyebrow="Custom"
                  meta={`${new Date(d.createdAt).toLocaleDateString()} · Order again`}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      </div>
    </AccountShell>
  );
}
