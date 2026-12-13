import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { CUSTOM_WEB, type CustomDesignDto, type DesignDetail } from '@bb/contracts';
import { Badge, Button, Card, EmptyState, Sheet, Skeleton, buttonClasses, useToast } from '@bb/ui';
import { HttpError } from '../../lib/http';
import { usePageTitle } from '../../lib/commerce';
import { getConfigurator, onConfiguratorRegistered } from '../design/slots';
import { customApi } from './api';

/**
 * `/account/designs/:designId` (flows/custom.md §12): the private design page. The configurator is the commerce lane's,
 * reached through the design-page slot with a DesignDetail from `/api/custom/designs/:id/detail`.
 */
export function CustomDesignPage() {
  const { designId = '' } = useParams();
  const toast = useToast();
  const [design, setDesign] = useState<CustomDesignDto | null>(null);
  const [detail, setDetail] = useState<DesignDetail | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading');
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const Configurator = useSyncExternalStore(onConfiguratorRegistered, getConfigurator);
  usePageTitle(design?.title ?? 'Your outline');

  const load = useCallback(async () => {
    try {
      const [d, x] = await Promise.all([customApi.design(designId), customApi.detail(designId)]);
      setDesign(d);
      setDetail(x);
      setTitle(d.title);
      setState('ok');
    } catch (e) {
      setState(e instanceof HttpError && e.status === 404 ? 'missing' : 'error');
    }
  }, [designId]);
  useEffect(() => {
    void load();
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, [load]);

  if (state === 'missing') {
    return (
      <main className="mx-auto max-w-xl px-4 py-10">
        <EmptyState
          title="This outline has been deleted"
          description="We'd need the photo again to make a new one."
          action={
            <Link className={buttonClasses({})} to={CUSTOM_WEB.guide}>
              Upload a photo
            </Link>
          }
        />
      </main>
    );
  }
  if (state === 'error') {
    return (
      <main className="mx-auto max-w-xl px-4 py-10">
        <EmptyState tone="error" title="Couldn't load your outline" action={<Button onClick={() => void load()}>Try again</Button>} />
      </main>
    );
  }
  if (!design || !detail) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <Skeleton className="h-96 w-full" />
      </main>
    );
  }

  const saveTitle = async () => {
    try {
      setDesign(await customApi.rename(designId, title.trim()));
      setRenaming(false);
    } catch {
      toast.show({ title: "Couldn't rename it. Use plain text, up to 60 characters.", tone: 'error' });
    }
  };

  const deletePhoto = async () => {
    if (!design.uploadId) return;
    setBusy(true);
    try {
      await customApi.deletePhoto(design.uploadId);
      setConfirm(false);
      await load();
      toast.show({ title: 'Your photo has been deleted.' });
    } catch {
      toast.show({ title: "Couldn't delete the photo. Try again.", tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto grid max-w-5xl gap-8 px-4 py-8 md:grid-cols-2">
      <section className="space-y-3">
        {design.previewUrl && <img src={design.previewUrl} alt={`Your custom outline, ${design.detailLevel} detail`} className="w-full rounded-xl border border-line bg-white" />}
        <p className="text-sm text-ink-muted">The printed version has no watermark.</p>
      </section>
      <section className="space-y-4">
        <Badge tone="neutral" icon={<Lock aria-hidden className="h-3 w-3" />}>
          Only you can see this
        </Badge>
        {renaming ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void saveTitle();
            }}
          >
            <label className="sr-only" htmlFor="title">
              Outline name
            </label>
            <input id="title" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} className="flex-1 rounded-lg border border-line-strong px-3 py-2" />
            <Button type="submit" size="sm">
              Save
            </Button>
          </form>
        ) : (
          <div className="flex items-baseline gap-3">
            <h1 className="font-display text-3xl">{design.title}</h1>
            <button type="button" className="text-sm underline" onClick={() => setRenaming(true)}>
              Rename
            </button>
          </div>
        )}
        {Configurator ? <Configurator design={detail} /> : <Skeleton className="h-64 w-full" />}

        <Card tone="sunken" className="space-y-2">
          <h2 className="font-semibold">Your photo</h2>
          {design.photoDeleted ? (
            <p className="text-sm">Your photo has been deleted. Your outline stays here.</p>
          ) : (
            <>
              {design.inProduction && <p className="text-sm">Your photo is part of an order being printed. We'll keep only the print file until it's delivered, then delete it.</p>}
              {design.photoDeleteAfter && <p className="text-sm">We'll delete your photo on {new Date(design.photoDeleteAfter).toLocaleDateString()}.</p>}
              <Button variant="ghost" size="sm" className="text-danger" onClick={() => setConfirm(true)}>
                Delete my photo now
              </Button>
            </>
          )}
        </Card>
      </section>
      <Sheet
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Delete your photo?"
        side="bottom"
        footer={
          <div className="flex gap-2">
            <Button variant="danger" loading={busy} onClick={() => void deletePhoto()}>
              Delete photo
            </Button>
            <Button variant="secondary" onClick={() => setConfirm(false)}>
              Keep it
            </Button>
          </div>
        }
      >
        <p>Your outline stays in your account, but you won't be able to make new versions from this photo.</p>
      </Sheet>
    </main>
  );
}
