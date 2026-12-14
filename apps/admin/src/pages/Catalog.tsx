import { useCallback, useEffect, useState } from 'react';
import type { AdminDesignRow, AgeBand, AuthUser, DesignRating } from '@bb/contracts';
import { AlertTriangle, CalendarClock, ChevronLeft, ChevronRight, ImageOff, MoreHorizontal, PauseCircle, Search, Send, Shapes, Trash2 } from 'lucide-react';
import { Badge, Button, Dialog, DropdownMenu, EmptyState, IconButton, RichSelect, Tabs, useToast, type DropdownMenuEntry } from '@bb/ui';
import { ApiError, changeRating, designAction, designs, scheduleDesign, taxonomy, type Page, type TaxonomyCollection } from '../api';
import { RATING_KEYS, ratingLabel } from '../lib/review';
import { shortDateTime } from '../lib/format';
import { PageHeader, Table, TableCard, TableFooter, TableSkeleton, Td, TextField, Th, rowClass } from '../ui/kit';
import { designTone, statusText } from '../ui/status';
import { KITS_PATH, KitsView } from './Kits';

const ANY = '__any';

/** Catalog area: designs (ADM-4, ADM-5) and curated kits (BUN-7) as tabs; kits live under #/catalog/kits. */
export function CatalogPage({ user, path, go }: { user: AuthUser; path: string; go: (p: string) => void }) {
  const route = path.split('?')[0];
  const tab = route === KITS_PATH || route.startsWith(`${KITS_PATH}/`) ? 'kits' : 'designs';
  return (
    <section className="space-y-6">
      <PageHeader
        title="Catalog"
        description={tab === 'kits' ? 'Create, order, publish or hide curated kits. Every change is logged.' : 'Search every design, change ratings (logged), schedule, publish, hold or retire.'}
      />
      <Tabs
        label="Catalog views"
        variant="pill"
        value={tab}
        onValueChange={(v) => go(v === 'kits' ? KITS_PATH : '/catalog')}
        items={[
          { value: 'designs', label: 'Designs', content: <DesignsView user={user} /> },
          { value: 'kits', label: 'Kits', content: <KitsView user={user} path={route} go={go} /> },
        ]}
      />
    </section>
  );
}

/** ADM-4 / ADM-5 catalog management: search, rating change (logged), retire, schedule, publish, hold. */
function DesignsView({ user }: { user: AuthUser }) {
  const toast = useToast();
  const canEdit = user.role === 'owner' || user.role === 'content_manager';
  const [q, setQ] = useState({ q: '', status: '', collection: '', page: 1 });
  const [data, setData] = useState<Page<AdminDesignRow> | null>(null);
  const [error, setError] = useState(false);
  const [tax, setTax] = useState<TaxonomyCollection[]>([]);
  const [rating, setRating] = useState<AdminDesignRow | null>(null);
  const [schedule, setSchedule] = useState<AdminDesignRow | null>(null);
  const [reasonFor, setReasonFor] = useState<{ row: AdminDesignRow; action: 'retire' | 'hold' } | null>(null);

  useEffect(() => void taxonomy().then(setTax, () => undefined), []);
  const load = useCallback(() => {
    setError(false);
    designs({ q: q.q || undefined, status: q.status || undefined, collection: q.collection || undefined, page: q.page }).then(setData, () => setError(true));
  }, [q]);
  useEffect(load, [load]);

  const act = async (row: AdminDesignRow, action: 'retire' | 'hold' | 'publish', reason?: string) => {
    if (action !== 'publish' && (!reason || reason.trim().length < 3)) return;
    try {
      await designAction(row.id, action, reason);
      toast.show({ title: `${action === 'retire' ? 'Retired' : action === 'hold' ? 'Held' : 'Published'} "${row.title}". Logged.`, tone: 'success' });
      load();
    } catch (e) {
      toast.show({ title: e instanceof ApiError ? e.message : 'Action failed', tone: 'error' });
    }
  };

  const rowActions = (d: AdminDesignRow): DropdownMenuEntry[] => {
    const items: DropdownMenuEntry[] = [{ label: 'Change rating', icon: <Shapes />, onSelect: () => setRating(d) }];
    if (['in_review', 'approved'].includes(d.status)) items.push({ label: 'Schedule', icon: <CalendarClock />, onSelect: () => setSchedule(d) });
    if (d.status === 'approved') items.push({ label: 'Publish now', icon: <Send />, onSelect: () => void act(d, 'publish') });
    if (d.status === 'published') items.push({ label: 'Hold', icon: <PauseCircle />, onSelect: () => setReasonFor({ row: d, action: 'hold' }) });
    if (d.status !== 'retired') items.push({ type: 'separator' }, { label: 'Retire', icon: <Trash2 />, danger: true, onSelect: () => setReasonFor({ row: d, action: 'retire' }) });
    return items;
  };

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section className="space-y-6">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          load();
        }}
      >
        <TextField label="Search" prefix={<Search />} className="w-80" value={q.q} onChange={(e) => setQ({ ...q, q: e.target.value, page: 1 })} placeholder="Title, slug or tag" />
        <RichSelect
          size="sm"
          label="Status"
          className="w-44"
          value={q.status || ANY}
          onValueChange={(v) => setQ({ ...q, status: v === ANY ? '' : v, page: 1 })}
          options={[{ value: ANY, label: 'Any status' }, ...['draft', 'in_review', 'approved', 'published', 'retired'].map((s) => ({ value: s, label: statusText(s) }))]}
        />
        <RichSelect
          size="sm"
          label="Collection"
          className="w-44"
          value={q.collection || ANY}
          onValueChange={(v) => setQ({ ...q, collection: v === ANY ? '' : v, page: 1 })}
          options={[{ value: ANY, label: 'All collections' }, ...tax.map((c) => ({ value: c.slug, label: c.name }))]}
        />
      </form>

      {error && (
        <TableCard>
          <EmptyState tone="error" icon={<AlertTriangle />} title="The catalog didn't load." action={<Button size="sm" onClick={load}>Try again</Button>} />
        </TableCard>
      )}
      {!error && !data && <TableSkeleton label="Loading designs" cols={6} />}
      {data && (
        <TableCard>
          <Table>
            <thead>
              <tr>
                <Th>Design</Th>
                <Th>Status</Th>
                <Th>Rating</Th>
                <Th>Category</Th>
                <Th numeric>Scheduled</Th>
                <Th className="w-14">
                  <span className="sr-only">Actions</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {data.items.length === 0 && (
                <tr>
                  <Td colSpan={6} className="border-t-0">
                    <EmptyState title="No designs match." description="Try a different search or clear the filters." />
                  </Td>
                </tr>
              )}
              {data.items.map((d) => (
                <tr key={d.id} className={rowClass}>
                  <Td>
                    <div className="flex items-center gap-3">
                      {d.previewUrl ? (
                        <img src={d.previewUrl} alt="" className="h-12 w-[38px] shrink-0 rounded-[6px] bg-bg object-contain shadow-hairline" />
                      ) : (
                        <span className="flex h-12 w-[38px] shrink-0 items-center justify-center rounded-[8px] bg-surface-2 text-ink-muted">
                          <ImageOff aria-hidden className="h-4 w-4" />
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-ink">{d.title}</span>
                        <span className="block truncate text-micro text-ink-muted">{d.slug}</span>
                      </span>
                    </div>
                  </Td>
                  <Td>
                    <Badge casing="text" tone={designTone(d.status)}>
                      {statusText(d.status)}
                    </Badge>
                  </Td>
                  <Td>{ratingLabel(d.rating, d.ageBand)}</Td>
                  <Td className="text-ink-muted">
                    <span className="capitalize text-ink">{d.collection}</span> / {d.category}
                  </Td>
                  <Td numeric className="whitespace-nowrap text-ink-muted">
                    {shortDateTime(d.scheduledAt)}
                  </Td>
                  <Td className="text-right">
                    {canEdit && <DropdownMenu trigger={<IconButton size="sm" label={`Actions for ${d.title}`} icon={<MoreHorizontal />} />} items={rowActions(d)} />}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <TableFooter>
            <span>
              Page <span className="tabular-nums text-ink">{data.page}</span> of <span className="tabular-nums text-ink">{pages}</span> · <span className="tabular-nums text-ink">{data.total}</span> designs
            </span>
            <span className="flex gap-2">
              <Button size="sm" variant="secondary" leadingIcon={<ChevronLeft />} disabled={q.page <= 1} onClick={() => setQ({ ...q, page: q.page - 1 })}>
                Previous
              </Button>
              <Button size="sm" variant="secondary" trailingIcon={<ChevronRight />} disabled={data.page * data.pageSize >= data.total} onClick={() => setQ({ ...q, page: q.page + 1 })}>
                Next
              </Button>
            </span>
          </TableFooter>
        </TableCard>
      )}

      {rating && <RatingDialog row={rating} tax={tax} onClose={() => setRating(null)} onDone={() => { setRating(null); load(); }} />}
      {schedule && (
        <ScheduleDialog
          row={schedule}
          onClose={() => setSchedule(null)}
          onSave={async (at) => {
            try {
              await scheduleDesign(schedule.id, at);
              toast.show({ title: `Scheduled "${schedule.title}". Logged.`, tone: 'success' });
              setSchedule(null);
              load();
            } catch (e) {
              toast.show({ title: e instanceof ApiError ? e.message : 'Could not schedule', tone: 'error' });
            }
          }}
        />
      )}
      {reasonFor && (
        <ReasonDialog
          action={reasonFor.action}
          title={reasonFor.row.title}
          onClose={() => setReasonFor(null)}
          onConfirm={(reason) => {
            const r = reasonFor;
            setReasonFor(null);
            void act(r.row, r.action, reason);
          }}
        />
      )}
    </section>
  );
}

/** Replaces window.prompt: retire / hold need a logged reason of at least 3 characters. */
function ReasonDialog({ action, title, onClose, onConfirm }: { action: 'retire' | 'hold'; title: string; onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  const ok = reason.trim().length >= 3;
  return (
    <Dialog
      open
      size="sm"
      role="alertdialog"
      title={action === 'retire' ? `Retire "${title}"?` : `Hold "${title}"?`}
      description={action === 'retire' ? 'The design leaves the store and cached previews are purged.' : 'The design is hidden from the store until it is published again.'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={action === 'retire' ? 'danger' : 'primary'} disabled={!ok} onClick={() => onConfirm(reason)}>
            {action === 'retire' ? 'Retire design' : 'Hold design'}
          </Button>
        </>
      }
    >
      <TextField label={action === 'retire' ? 'Why retire this design? (logged)' : 'Why hold this design? (logged)'} hint="At least 3 characters." autoFocus value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ok && onConfirm(reason)} />
    </Dialog>
  );
}

function RatingDialog({ row, tax, onClose, onDone }: { row: AdminDesignRow; tax: TaxonomyCollection[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [key, setKey] = useState(Object.entries(RATING_KEYS).find(([, r]) => r.rating === row.rating && r.ageBand === row.ageBand)?.[0] ?? '1');
  const [categoryId, setCategoryId] = useState('');
  const [reason, setReason] = useState('');
  const target = RATING_KEYS[key];
  const moving = (target.rating === 'kids') !== (row.collection === 'kids');
  const targetCollection = tax.find((c) => (target.rating === 'kids' ? c.audience === 'kids' : c.audience !== 'kids'));
  const save = async () => {
    try {
      await changeRating(row.id, { rating: target.rating as DesignRating, ageBand: target.ageBand as AgeBand | null, categoryId: moving ? categoryId : undefined, reason });
      toast.show({ title: `Rating changed to ${target.label}. Logged; previews refreshed.`, tone: 'success' });
      onDone();
    } catch (e) {
      toast.show({ title: e instanceof ApiError ? e.message : 'Could not change the rating', tone: 'error' });
    }
  };
  return (
    <Dialog
      open
      title={`Change rating: ${row.title}`}
      description="Rating change will be logged and cached previews refreshed at once."
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={reason.trim().length < 3 || (moving && !categoryId)} onClick={() => void save()}>
            Change rating
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-2">
        <RichSelect size="sm" label="New rating" value={key} onValueChange={setKey} options={Object.entries(RATING_KEYS).map(([k, r]) => ({ value: k, label: r.label }))} />
        {moving && (
          <RichSelect
            size="sm"
            label={`Category in ${targetCollection?.name ?? 'the new collection'}`}
            hint="Moving between Kids and Couples needs a category in the new collection."
            value={categoryId || undefined}
            placeholder="Pick a category"
            onValueChange={setCategoryId}
            options={(targetCollection?.categories ?? []).map((c) => ({ value: c.id, label: c.name }))}
          />
        )}
        <TextField label="Reason (logged)" hint="At least 3 characters." value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
    </Dialog>
  );
}

function ScheduleDialog({ row, onClose, onSave }: { row: AdminDesignRow; onClose: () => void; onSave: (iso: string) => void }) {
  const [when, setWhen] = useState('');
  return (
    <Dialog
      open
      size="sm"
      title={`Schedule: ${row.title}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!when} onClick={() => onSave(new Date(when).toISOString())}>
            Schedule
          </Button>
        </>
      }
    >
      <div className="pb-2">
        <TextField type="datetime-local" label="Publish at" hint="Designs in review publish at this time once approved." value={when} onChange={(e) => setWhen(e.target.value)} />
      </div>
    </Dialog>
  );
}
