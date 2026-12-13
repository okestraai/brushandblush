import { useCallback, useEffect, useState } from 'react';
import type { AdminDesignRow, AgeBand, AuthUser, DesignRating } from '@bb/contracts';
import { Badge, Button, EmptyState, Select, useToast } from '@bb/ui';
import { ApiError, changeRating, designAction, designs, scheduleDesign, taxonomy, type Page, type TaxonomyCollection } from '../api';
import { RATING_KEYS, ratingLabel } from '../lib/review';
import { shortDateTime } from '../lib/format';
import { Dialog } from './ReviewQueue';

/** ADM-4 / ADM-5 catalog management: search, rating change (logged), retire, schedule, publish, hold. */
export function CatalogPage({ user }: { user: AuthUser }) {
  const toast = useToast();
  const canEdit = user.role === 'owner' || user.role === 'content_manager';
  const [q, setQ] = useState({ q: '', status: '', collection: '', page: 1 });
  const [data, setData] = useState<Page<AdminDesignRow> | null>(null);
  const [error, setError] = useState(false);
  const [tax, setTax] = useState<TaxonomyCollection[]>([]);
  const [rating, setRating] = useState<AdminDesignRow | null>(null);
  const [schedule, setSchedule] = useState<AdminDesignRow | null>(null);

  useEffect(() => void taxonomy().then(setTax, () => undefined), []);
  const load = useCallback(() => {
    setError(false);
    designs({ q: q.q || undefined, status: q.status || undefined, collection: q.collection || undefined, page: q.page }).then(setData, () => setError(true));
  }, [q]);
  useEffect(load, [load]);

  const act = async (row: AdminDesignRow, action: 'retire' | 'hold' | 'publish') => {
    const reason = action === 'publish' ? undefined : window.prompt(action === 'retire' ? 'Why retire this design? (logged)' : 'Why hold this design? (logged)') ?? '';
    if (action !== 'publish' && (!reason || reason.trim().length < 3)) return;
    try {
      await designAction(row.id, action, reason);
      toast.show({ title: `${action === 'retire' ? 'Retired' : action === 'hold' ? 'Held' : 'Published'} "${row.title}". Logged.` });
      load();
    } catch (e) {
      toast.show({ title: e instanceof ApiError ? e.message : 'Action failed', tone: 'error' });
    }
  };

  return (
    <section>
      <h1 className="font-display text-2xl mb-3">Catalog</h1>
      <form
        className="flex flex-wrap gap-2 items-end text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          load();
        }}
      >
        <label className="text-sm font-medium">
          Search
          <input className="block mt-1 h-10 rounded-lg border border-line-strong px-3" value={q.q} onChange={(e) => setQ({ ...q, q: e.target.value, page: 1 })} placeholder="Title, slug or tag" />
        </label>
        <Select label="Status" value={q.status} onChange={(e) => setQ({ ...q, status: e.target.value, page: 1 })} options={[{ value: '', label: 'Any' }, ...['draft', 'in_review', 'approved', 'published', 'retired'].map((s) => ({ value: s, label: s.replace('_', ' ') }))]} />
        <Select label="Collection" value={q.collection} onChange={(e) => setQ({ ...q, collection: e.target.value, page: 1 })} options={[{ value: '', label: 'All' }, ...tax.map((c) => ({ value: c.slug, label: c.name }))]} />
      </form>
      {error && <EmptyState tone="error" title="The catalog didn't load." action={<Button size="sm" onClick={load}>Try again</Button>} />}
      {data && (
        <table className="mt-4 w-full text-sm bg-surface rounded-xl border border-line">
          <thead className="text-left text-ink-muted sticky top-0 bg-surface">
            <tr>
              <th className="p-2">Design</th>
              <th>Status</th>
              <th>Rating</th>
              <th>Category</th>
              <th>Scheduled</th>
              <th className="text-right p-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((d) => (
              <tr key={d.id} className="border-t border-line">
                <td className="p-2 flex items-center gap-2">
                  {d.previewUrl ? <img src={d.previewUrl} alt="" className="h-12 w-10 object-contain bg-white rounded" /> : <span className="h-12 w-10 bg-surface-2 rounded" />}
                  <span>
                    <span className="font-medium">{d.title}</span>
                    <br />
                    <span className="text-xs text-ink-muted">{d.slug}</span>
                  </span>
                </td>
                <td>
                  <Badge tone={d.status === 'published' ? 'success' : d.status === 'retired' ? 'danger' : 'neutral'}>{d.status.replace('_', ' ')}</Badge>
                </td>
                <td>{ratingLabel(d.rating, d.ageBand)}</td>
                <td>
                  {d.collection}/{d.category}
                </td>
                <td>{shortDateTime(d.scheduledAt)}</td>
                <td className="text-right p-2 space-x-1 whitespace-nowrap">
                  {canEdit && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => setRating(d)}>
                        Rating
                      </Button>
                      {['in_review', 'approved'].includes(d.status) && (
                        <Button size="sm" variant="ghost" onClick={() => setSchedule(d)}>
                          Schedule
                        </Button>
                      )}
                      {d.status === 'approved' && (
                        <Button size="sm" variant="ghost" onClick={() => void act(d, 'publish')}>
                          Publish
                        </Button>
                      )}
                      {d.status === 'published' && (
                        <Button size="sm" variant="ghost" onClick={() => void act(d, 'hold')}>
                          Hold
                        </Button>
                      )}
                      {d.status !== 'retired' && (
                        <Button size="sm" variant="danger" onClick={() => void act(d, 'retire')}>
                          Retire
                        </Button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data && (
        <div className="mt-2 flex gap-2 items-center text-sm">
          <Button size="sm" variant="secondary" disabled={q.page <= 1} onClick={() => setQ({ ...q, page: q.page - 1 })}>
            Previous
          </Button>
          <span>
            Page {data.page} of {Math.max(1, Math.ceil(data.total / data.pageSize))} · {data.total} designs
          </span>
          <Button size="sm" variant="secondary" disabled={data.page * data.pageSize >= data.total} onClick={() => setQ({ ...q, page: q.page + 1 })}>
            Next
          </Button>
        </div>
      )}
      {rating && <RatingDialog row={rating} tax={tax} onClose={() => setRating(null)} onDone={() => { setRating(null); load(); }} />}
      {schedule && (
        <ScheduleDialog
          row={schedule}
          onClose={() => setSchedule(null)}
          onSave={async (at) => {
            try {
              await scheduleDesign(schedule.id, at);
              toast.show({ title: `Scheduled "${schedule.title}". Logged.` });
              setSchedule(null);
              load();
            } catch (e) {
              toast.show({ title: e instanceof ApiError ? e.message : 'Could not schedule', tone: 'error' });
            }
          }}
        />
      )}
    </section>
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
      toast.show({ title: `Rating changed to ${target.label}. Logged; previews refreshed.` });
      onDone();
    } catch (e) {
      toast.show({ title: e instanceof ApiError ? e.message : 'Could not change the rating', tone: 'error' });
    }
  };
  return (
    <Dialog title={`Change rating: ${row.title}`} onClose={onClose}>
      <Select label="New rating" value={key} onChange={(e) => setKey(e.target.value)} options={Object.entries(RATING_KEYS).map(([k, r]) => ({ value: k, label: r.label }))} />
      {moving && (
        <div className="mt-2">
          <Select label={`Category in ${targetCollection?.name ?? 'the new collection'}`} value={categoryId} onChange={(e) => setCategoryId(e.target.value)} options={[{ value: '', label: 'Pick a category' }, ...(targetCollection?.categories ?? []).map((c) => ({ value: c.id, label: c.name }))]} />
        </div>
      )}
      <label className="block mt-2 text-sm font-medium">
        Reason (logged)
        <input className="block w-full mt-1 h-10 rounded-lg border border-line-strong px-3" value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <p className="text-xs text-ink-muted mt-1">Rating change will be logged and cached previews refreshed at once.</p>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={reason.trim().length < 3 || (moving && !categoryId)} onClick={() => void save()}>
          Change rating
        </Button>
      </div>
    </Dialog>
  );
}

function ScheduleDialog({ row, onClose, onSave }: { row: AdminDesignRow; onClose: () => void; onSave: (iso: string) => void }) {
  const [when, setWhen] = useState('');
  return (
    <Dialog title={`Schedule: ${row.title}`} onClose={onClose}>
      <label className="block text-sm font-medium">
        Publish at
        <input type="datetime-local" className="block w-full mt-1 h-10 rounded-lg border border-line-strong px-3" value={when} onChange={(e) => setWhen(e.target.value)} />
      </label>
      <p className="text-xs text-ink-muted mt-1">Designs in review publish at this time once approved.</p>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={!when} onClick={() => onSave(new Date(when).toISOString())}>
          Schedule
        </Button>
      </div>
    </Dialog>
  );
}
