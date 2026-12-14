import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Download, FileArchive, FileImage, FileText, Palette, ReceiptText, RefreshCw } from 'lucide-react';
import { Badge, Button, cn, useToast, type BadgeTone } from '@bb/ui';
import { ApiError, downloadFile, printPackage, renderItemFiles, type AdminPrintPackage } from '../api';

type Item = AdminPrintPackage['items'][number];
type FileKind = Item['files'][number]['kind'];

const STATUS: Record<Item['fileStatus'], { label: string; tone: BadgeTone }> = {
  ready: { label: 'Files ready', tone: 'success' },
  rendering: { label: 'Rendering', tone: 'info' },
  pending: { label: 'Not rendered', tone: 'warning' },
  failed: { label: 'Render failed', tone: 'danger' },
  purged: { label: 'Files deleted', tone: 'neutral' },
};
const FILE_ICON: Record<FileKind, typeof FileText> = { 'print-pdf': FileText, 'print-png': FileImage, 'colour-guide': Palette };
const FILE_SHORT: Record<FileKind, string> = { 'print-pdf': 'Print PDF', 'print-png': 'Print PNG', 'colour-guide': 'Colour guide' };

/**
 * ADM-7 print package on the order page: what the production bench needs, per item (print file at the ordered
 * canvas size as PDF and 300 DPI PNG, colour guide) and per order (packing slip, everything as one ZIP).
 * Downloads are staff-only API routes and each one is audit-logged.
 */
export function PrintPackagePanel({ number }: { number: string }) {
  const toast = useToast();
  const [pkg, setPkg] = useState<AdminPrintPackage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    printPackage(number).then(
      (p) => {
        setPkg(p);
        setError(null);
      },
      (e) => setError(e instanceof ApiError ? e.message : 'The print package did not load.'),
    );
  }, [number]);
  useEffect(load, [load]);

  // While files render, check back every 5 s so the buttons appear without a reload.
  const waiting = pkg?.items.some((i) => i.fileStatus === 'rendering' || i.fileStatus === 'pending') ?? false;
  useEffect(() => {
    if (!waiting) return;
    const id = window.setInterval(load, 5000);
    return () => window.clearInterval(id);
  }, [waiting, load]);

  const download = async (key: string, href: string) => {
    setBusy(key);
    try {
      const name = await downloadFile(href);
      toast.show({ title: `Downloaded ${name}. Logged.`, tone: 'success' });
    } catch (e) {
      toast.show({ title: e instanceof ApiError ? e.message : 'Download failed', tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const render = async (item: Item) => {
    setBusy(`render:${item.itemId}`);
    try {
      await renderItemFiles(number, item.itemId);
      toast.show({ title: `Rendering ${item.title}. Logged.`, tone: 'success' });
      load();
    } catch (e) {
      toast.show({ title: e instanceof ApiError ? e.message : 'Could not start rendering', tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const readyCount = pkg?.items.filter((i) => i.fileStatus === 'ready').length ?? 0;

  return (
    <section aria-labelledby="print-package-title" className="rounded-card border border-line/80 bg-surface shadow-e1">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 id="print-package-title" className="font-display text-h3 font-normal">
            Print package
          </h2>
          <p className="mt-0.5 text-micro text-ink-muted">
            {pkg
              ? pkg.ready
                ? 'Everything is ready to print and pack. Print at 100% (actual size).'
                : `${readyCount} of ${pkg.items.length} items rendered. Downloads include whatever is ready.`
              : 'Print files at the ordered canvas size, colour guides and the packing slip.'}
          </p>
        </div>
        {pkg && (
          <div className="flex flex-wrap gap-2">
            {pkg.packingSlipHref && (
              <Button size="sm" variant="secondary" leadingIcon={<ReceiptText />} loading={busy === 'slip'} loadingLabel="Preparing the packing slip" onClick={() => void download('slip', pkg.packingSlipHref!)}>
                Packing slip
              </Button>
            )}
            <Button size="sm" leadingIcon={<FileArchive />} loading={busy === 'zip'} loadingLabel="Preparing the ZIP" onClick={() => void download('zip', pkg.zipHref)}>
              Download all (ZIP)
            </Button>
          </div>
        )}
      </div>

      {error && (
        <div className="flex items-center gap-3 px-5 py-4 text-small text-danger">
          <AlertTriangle aria-hidden className="h-4 w-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <Button size="sm" variant="ghost" onClick={load}>
            Try again
          </Button>
        </div>
      )}
      {!pkg && !error && (
        <div className="space-y-3 px-5 py-5" aria-busy="true" aria-label="Loading the print package">
          {[0, 1].map((k) => (
            <div key={k} className="h-14 animate-pulse rounded-field bg-surface-2" />
          ))}
        </div>
      )}

      {pkg && (
        <ul className="divide-y divide-line">
          {pkg.items.map((item, idx) => {
            const st = STATUS[item.fileStatus] ?? STATUS.pending;
            const canRender = item.fileStatus === 'failed' || item.fileStatus === 'pending' || item.fileStatus === 'purged';
            return (
              <li key={item.itemId} className="px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="text-micro tabular-nums text-ink-muted">{String(idx + 1).padStart(2, '0')}</span>
                      <span className="font-medium text-ink">{item.title}</span>
                      <Badge casing="text" tone={st.tone}>
                        {item.fileStatus === 'rendering' && <RefreshCw aria-hidden className="mr-1 inline h-3 w-3 animate-spin" />}
                        {st.label}
                      </Badge>
                    </p>
                    <p className="mt-0.5 text-small text-ink-muted">
                      {[item.sizeLabel, item.mediumName, item.kitType.replace('_', ' '), `${item.copies} ${item.copies === 1 ? 'copy' : 'copies'}`].filter(Boolean).join(' · ')}
                    </p>
                    {item.extras.length > 0 && <p className="mt-0.5 text-micro text-ink-muted">Extras: {item.extras.join(', ')}</p>}
                  </div>
                  {canRender && (
                    <Button size="sm" variant="ghost" leadingIcon={<RefreshCw />} loading={busy === `render:${item.itemId}`} onClick={() => void render(item)}>
                      Render files
                    </Button>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {item.files.map((f) => {
                    const Icon = FILE_ICON[f.kind];
                    const key = `${item.itemId}:${f.kind}`;
                    return (
                      <button
                        key={f.kind}
                        type="button"
                        title={f.label}
                        aria-label={`Download ${f.label} for ${item.title}`}
                        disabled={busy === key}
                        onClick={() => void download(key, f.href)}
                        className={cn(
                          'inline-flex items-center gap-2 rounded-field border border-line bg-surface-2/60 px-3 py-2 text-small text-ink transition-colors',
                          'hover:border-primary/40 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-60',
                        )}
                      >
                        <Icon aria-hidden className="h-4 w-4 text-primary" />
                        {FILE_SHORT[f.kind]}
                        <Download aria-hidden className="h-3.5 w-3.5 text-ink-muted" />
                      </button>
                    );
                  })}
                  {item.files.every((f) => f.kind === 'colour-guide') && item.fileStatus !== 'ready' && (
                    <span className="self-center text-micro text-ink-muted">The print file appears here once it is rendered.</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
