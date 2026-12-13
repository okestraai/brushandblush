import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CUSTOM_WEB, type MyCustomDto } from '@bb/contracts';
import { Badge, DesignTile, DesignTileSkeleton, EmptyState, Button, buttonClasses, type BadgeTone } from '@bb/ui';
import { usePageTitle } from '../../lib/commerce';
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
      <main className="mx-auto max-w-5xl px-4 py-8">
        <EmptyState tone="error" title="Couldn't load your designs" action={<Button onClick={load}>Try again</Button>} />
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <h1 className="font-display text-3xl">My designs</h1>
      {!data ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <DesignTileSkeleton key={i} />
          ))}
        </div>
      ) : data.designs.length === 0 && data.uploads.length === 0 ? (
        <EmptyState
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
            <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
              {data.uploads.map((u) => {
                const s = STATUS[u.status];
                return (
                  <li key={u.id} className="flex items-center justify-between gap-3 p-4">
                    <span className="flex items-center gap-3">
                      <Badge tone={s.tone}>{s.label}</Badge>
                      <span className="text-sm text-ink-muted">Uploaded {new Date(u.createdAt).toLocaleDateString()}</span>
                    </span>
                    {u.status !== 'deleted' && (
                      <Link className="text-sm underline" to={CUSTOM_WEB.upload(u.id)}>
                        {s.cta ?? 'View'}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <ul className="grid grid-cols-2 gap-4 md:grid-cols-4">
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
                  aspect={d.orientation}
                  meta={`${new Date(d.createdAt).toLocaleDateString()} · Order again`}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
