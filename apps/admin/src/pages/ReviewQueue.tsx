import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { AuthUser, DesignReviewDecision, ReviewQueueItem } from '@bb/contracts';
import { Badge, Button, EmptyState, ImageCompare, Select, Skeleton, cn, useToast } from '@bb/ui';
import { ApiError, bulkApprove, bulkReject, bulkSample, decide, reviewQueue, taxonomy, type TaxonomyCollection } from '../api';
import { moveSelection, reviewAction, selectionAfterRemoval } from '../lib/keys';
import {
  REJECT_REASONS,
  RATING_KEYS,
  approvalsLabel,
  approveLock,
  bulkAvailable,
  bulkOffText,
  bulkReducer,
  bulkResultText,
  checksSummary,
  flagReasons,
  ratingLabel,
  rejectNote,
  type RejectReason,
} from '../lib/review';
import { shortDateTime } from '../lib/format';

const COLUMNS = 6;
const UNDO_MS = 10_000;
const KIDS_CHECKLIST = 'No weapons, frightening imagery or brand characters · Washable media only · Age band fits the detail';

interface Pending {
  item: ReviewQueueItem;
  decision: DesignReviewDecision;
  note?: string;
  rating?: ReviewQueueItem['rating'];
  tags?: string[];
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Catalog review queue (docs/design/admin.md §2; ADM-3, MOD-1..6, SEED-7, G-15). Grid with keyboard shortcuts, a
 * detail panel with side-by-side synced zoom, a 10-second undo window per decision, bulk approval after a sample
 * check (zero rejects), and second review for kids locked for the first approver.
 */
export function ReviewQueuePage({ user, onChanged }: { user: AuthUser; onChanged: () => void }) {
  const toast = useToast();
  const [tax, setTax] = useState<TaxonomyCollection[]>([]);
  const [filter, setFilter] = useState({ collection: '', categoryId: '', stage: 'needs_first', checks: 'passed' as 'passed' | 'all' });
  const [items, setItems] = useState<ReviewQueueItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState(0);
  const [multi, setMulti] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState(true);
  const [zoom, setZoom] = useState(false);
  const [oneAtATime, setOneAtATime] = useState(false);
  const [help, setHelp] = useState(false);
  const [singleKeys, setSingleKeys] = useState(() => localStorage.getItem('bb.admin.singleKeys') !== 'off');
  const [rejecting, setRejecting] = useState<{ ids: string[] } | null>(null);
  const [ratingDraft, setRatingDraft] = useState<string | null>(null);
  const [tagsDraft, setTagsDraft] = useState<string[] | null>(null);
  const [bulk, dispatch] = useReducer(bulkReducer, { step: 'idle' });
  const [sample, setSample] = useState<ReviewQueueItem[]>([]);
  const pending = useRef<Pending[]>([]);
  const tagsRef = useRef<HTMLInputElement>(null);

  useEffect(() => void taxonomy().then(setTax, () => undefined), []);

  const load = useCallback(() => {
    setError(null);
    setItems(null);
    reviewQueue({ collection: filter.collection || undefined, categoryId: filter.categoryId || undefined, stage: filter.stage }).then(
      (r) => {
        const list = filter.checks === 'passed' ? r.items.filter((i) => i.checksPassed) : r.items;
        setItems(list);
        setTotal(r.total);
        setSel(0);
        setMulti(new Set());
        // Second review is always one at a time with zoom on (MOD-6).
        if (filter.stage === 'needs_second') {
          setOneAtATime(true);
          setZoom(true);
        }
      },
      () => setError("The queue didn't load."),
    );
  }, [filter]);
  useEffect(load, [load]);

  const shown = bulk.step === 'sampling' ? sample.filter((s) => !(s.id in bulk.decided)) : (items ?? []);
  const current = shown[sel] ?? null;
  const lock = current ? approveLock(current, user.id) : null;
  useEffect(() => {
    setTagsDraft(null);
    setRatingDraft(null);
  }, [current?.id]);

  const commit = useCallback(
    async (p: Pending) => {
      pending.current = pending.current.filter((x) => x !== p);
      try {
        await decide(p.item.id, { decision: p.decision, note: p.note, rating: p.rating, tags: p.tags });
        onChanged();
      } catch (e) {
        if (e instanceof ApiError && e.code === 'already_decided') toast.show({ title: 'Another reviewer decided this first', description: p.item.title });
        else toast.show({ title: `Could not save the decision on "${p.item.title}"`, description: e instanceof Error ? e.message : '', tone: 'error' });
        load();
      }
    },
    [load, onChanged, toast],
  );

  const removeFromGrid = (ids: string[]) => {
    setItems((list) => {
      const next = (list ?? []).filter((i) => !ids.includes(i.id));
      setSel((s) => selectionAfterRemoval(s, next.length));
      return next;
    });
  };

  /** Decisions wait 10 s (undo) before they commit and write the audit log; sample decisions commit at once. */
  const decideCurrent = async (decision: DesignReviewDecision, note?: string, item = current) => {
    if (!item) return;
    if (decision === 'approve' && approveLock(item, user.id)) return;
    const rating = ratingDraft ? RATING_KEYS[ratingDraft].rating : undefined;
    const tags = item.id === current?.id && tagsDraft ? tagsDraft : undefined;
    setRatingDraft(null);
    setTagsDraft(null);
    if (bulk.step === 'sampling') {
      try {
        await decide(item.id, { decision, note, rating, tags });
        dispatch({ type: 'decided', id: item.id, decision });
        onChanged();
      } catch (e) {
        toast.show({ title: 'Could not save the decision', description: e instanceof Error ? e.message : '', tone: 'error' });
      }
      return;
    }
    const p: Pending = { item, decision, note, rating, tags, timer: setTimeout(() => void commit(p), UNDO_MS) };
    pending.current.push(p);
    removeFromGrid([item.id]);
    const verb = decision === 'approve' ? 'Approved' : decision === 'reject' ? 'Rejected' : 'Sent back';
    toast.show({ title: `${verb} "${item.title}". Logged in 10 s.`, action: { label: 'Undo (u)', onClick: () => undo(p) }, durationMs: UNDO_MS });
  };

  const undo = (p = pending.current[pending.current.length - 1]) => {
    if (!p) return;
    clearTimeout(p.timer);
    pending.current = pending.current.filter((x) => x !== p);
    setItems((list) => [p.item, ...(list ?? [])]);
    setSel(0);
  };

  // Commit anything still waiting when leaving the page.
  useEffect(
    () => () => {
      for (const p of pending.current) {
        clearTimeout(p.timer);
        void decide(p.item.id, { decision: p.decision, note: p.note, rating: p.rating, tags: p.tags }).catch(() => undefined);
      }
    },
    [],
  );

  const startBulk = async () => {
    try {
      const r = await bulkSample({ collection: filter.collection || undefined, categoryId: filter.categoryId || undefined });
      setSample(r.sample);
      setSel(0);
      setOneAtATime(true);
      setZoom(true);
      dispatch({ type: 'sample', token: r.token, total: r.total, sampleIds: r.sample.map((s) => s.id) });
    } catch (e) {
      toast.show({ title: e instanceof ApiError ? e.message : 'Could not take a sample', tone: 'error' });
    }
  };

  const confirmBulk = async () => {
    if (bulk.step !== 'confirm') return;
    try {
      const r = await bulkApprove(bulk.token);
      dispatch({ type: 'result', ...r });
      toast.show({ title: bulkResultText(r), tone: 'success' });
      onChanged();
      load();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'sample_expired') toast.show({ title: 'This sample is out of date. Take a new sample.', tone: 'error' });
      else toast.show({ title: e instanceof ApiError ? e.message : 'Bulk approval failed', tone: 'error' });
      dispatch({ type: 'reset' });
    }
  };

  const submitReject = async (reason: RejectReason, note: string) => {
    const r = rejectNote(reason, note);
    if (!r.ok || !rejecting) return;
    if (rejecting.ids.length > 1) {
      const res = await bulkReject(rejecting.ids, r.note);
      removeFromGrid(rejecting.ids);
      toast.show({ title: `Rejected ${res.rejected}. ${res.skipped} skipped. Logged.` });
      onChanged();
    } else {
      const item = shown.find((i) => i.id === rejecting.ids[0]);
      await decideCurrent('reject', r.note, item ?? current);
    }
    setRejecting(null);
  };

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (rejecting) return;
      const action = reviewAction({ key: e.key, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, target: e.target as HTMLElement }, { singleKeyEnabled: singleKeys, detailOpen: detail });
      if (!action) return;
      e.preventDefault();
      if (typeof action === 'object') return setRatingDraft(action.rating);
      switch (action) {
        case 'left':
        case 'right':
        case 'up':
        case 'down':
          return setSel((s) => moveSelection(s, action, oneAtATime ? 1 : COLUMNS, shown.length));
        case 'toggleDetail':
          return setDetail((d) => !d);
        case 'approve':
          return void decideCurrent('approve');
        case 'reject':
          return current && setRejecting({ ids: [current.id] });
        case 'sendBack':
          return void decideCurrent('send_back');
        case 'toggleSelect':
        case 'extendSelect':
          return (
            current &&
            setMulti((m) => {
              const next = new Set(m);
              if (next.has(current.id) && action === 'toggleSelect') next.delete(current.id);
              else next.add(current.id);
              return next;
            })
          );
        case 'rejectSelected':
          return multi.size && setRejecting({ ids: [...multi] });
        case 'zoom':
          return setZoom((z) => !z);
        case 'tags':
          return tagsRef.current?.focus();
        case 'undo':
          return undo();
        case 'view':
          return setOneAtATime((v) => !v);
        case 'help':
          return setHelp((h) => !h);
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  const collection = tax.find((c) => c.slug === filter.collection);
  const canBulk = bulkAvailable({ collection: filter.collection || undefined, categoryId: filter.categoryId || undefined, checks: filter.checks, stage: filter.stage });
  const passedCount = useMemo(() => (items ?? []).filter((i) => i.checksPassed && i.approvals.length === 0).length, [items]);

  return (
    <div className="grid grid-cols-[1fr_auto] gap-4">
      <section className="min-w-0">
        <div className="flex flex-wrap gap-2 items-end text-sm">
          <Select label="Collection" value={filter.collection} onChange={(e) => setFilter({ ...filter, collection: e.target.value, categoryId: '' })} options={[{ value: '', label: 'All' }, ...tax.map((c) => ({ value: c.slug, label: c.name }))]} />
          <Select label="Category" value={filter.categoryId} disabled={!collection} onChange={(e) => setFilter({ ...filter, categoryId: e.target.value })} options={[{ value: '', label: 'All' }, ...(collection?.categories ?? []).map((c) => ({ value: c.id, label: c.name }))]} />
          <Select label="Stage" value={filter.stage} onChange={(e) => setFilter({ ...filter, stage: e.target.value })} options={[{ value: 'needs_first', label: 'Needs first' }, { value: 'needs_second', label: 'Needs second' }, { value: 'all', label: 'All' }]} />
          <Select label="Checks" value={filter.checks} onChange={(e) => setFilter({ ...filter, checks: e.target.value as 'passed' | 'all' })} options={[{ value: 'passed', label: 'Passed' }, { value: 'all', label: 'All' }]} />
          <span className="text-ink-muted pb-2">{total} waiting</span>
          <span className="ml-auto text-xs text-ink-muted pb-2 flex gap-3 items-center">
            <button className="underline" onClick={() => setOneAtATime((v) => !v)}>
              {oneAtATime ? 'Grid' : 'One at a time'} <kbd>v</kbd>
            </button>
            <button className="underline" onClick={() => setHelp(true)}>
              Shortcuts <kbd>?</kbd>
            </button>
          </span>
        </div>

        {bulk.step === 'sampling' && (
          <div className="mt-3 rounded-xl border border-line bg-surface p-3 text-sm" role="status">
            <p className="font-medium">
              Sample check: {Object.keys(bulk.decided).length + 1} of {bulk.sampleIds.length}
            </p>
            <p className="text-xs text-ink-muted">Look at each one before approving the rest.</p>
          </div>
        )}
        {bulk.step === 'off' && (
          <div role="alert" className="mt-3 rounded-lg border-2 border-warning bg-[#FFF6E5] p-3 text-sm">
            {bulkOffText(bulk.rejected, bulk.sample)}{' '}
            <button
              className="underline"
              onClick={() => {
                dispatch({ type: 'reset' });
                setOneAtATime(false);
                load();
              }}
            >
              Review one by one
            </button>{' '}
            ·{' '}
            <button className="underline" onClick={() => void startBulk()}>
              New sample
            </button>
          </div>
        )}

        {error && <EmptyState tone="error" title={error} action={<Button size="sm" onClick={load}>Try again</Button>} />}
        {!error && !items && (
          <div className="mt-3 grid grid-cols-6 gap-3">
            {Array.from({ length: 12 }, (_, i) => (
              <Skeleton key={i} className="aspect-[4/5]" />
            ))}
          </div>
        )}
        {items && shown.length === 0 && bulk.step !== 'sampling' && (
          <EmptyState title={total === 0 && !filter.collection ? 'The queue is clear. Nice work.' : 'Nothing waiting here.'} description="Try another category, or check Needs second." />
        )}

        {shown.length > 0 && !oneAtATime && (
          <ul className="mt-3 grid grid-cols-6 gap-3" role="listbox" aria-label="Designs waiting for review" aria-multiselectable>
            {shown.map((it, i) => {
              const checks = checksSummary(it);
              const appr = approvalsLabel(it);
              const mine = it.rating === 'kids' && it.approvals.some((a) => a.reviewerId === user.id);
              return (
                <li
                  key={it.id}
                  role="option"
                  aria-selected={i === sel}
                  onClick={() => setSel(i)}
                  className={cn('relative bg-surface border border-line rounded-xl p-1.5 text-xs cursor-pointer', i === sel && 'ring-[3px] ring-focus', multi.has(it.id) && 'bg-primary-soft')}
                >
                  {multi.has(it.id) && <span className="absolute top-2 left-2 rounded bg-primary text-white px-1">✓</span>}
                  {it.previewUrl ? <img src={it.previewUrl} alt="" className="aspect-[4/5] w-full object-contain rounded bg-white" /> : <div className="aspect-[4/5] rounded bg-surface-2 flex items-center justify-center text-ink-muted">Preview unavailable</div>}
                  <p className="font-medium mt-1 truncate">{it.title}</p>
                  <p className="flex gap-1 items-center flex-wrap">
                    <Badge tone="neutral">{ratingLabel(it.rating, it.ageBand)}</Badge>
                    <span className={checks.tone === 'success' ? 'text-success' : 'text-warning'}>{checks.text}</span>
                  </p>
                  {appr && <p className="text-ink-muted">{mine ? 'You approved this. Needs a different reviewer' : appr}</p>}
                </li>
              );
            })}
          </ul>
        )}

        {current && (oneAtATime || zoom) && (
          <div className="mt-3 rounded-xl border border-line bg-surface p-3">
            <ImageCompare
              label={`Compare outline and coloured example for ${current.title}`}
              heightClass="h-[28rem]"
              left={{ src: current.masterUrl ?? current.previewUrl ?? '', alt: `Outline master of ${current.title}`, label: 'Outline master (vector render)' }}
              right={{ src: current.colouredUrl ?? current.previewUrl ?? '', alt: `Coloured example of ${current.title}`, label: 'Coloured example' }}
            />
          </div>
        )}

        {canBulk && bulk.step === 'idle' && passedCount > 0 && (
          <div className="mt-4 sticky bottom-0 bg-surface border border-line rounded-xl p-3 flex items-center gap-3 text-sm">
            <Button onClick={() => void startBulk()}>Approve all that passed checks ({passedCount})</Button>
            <span className="text-ink-muted">Starts a sample check first. Kids designs count as the first approval only.</span>
            {multi.size > 0 && (
              <span className="ml-auto">
                {multi.size} selected ·{' '}
                <button className="underline" onClick={() => setRejecting({ ids: [...multi] })}>
                  Reject selected <kbd>⇧R</kbd>
                </button>
              </span>
            )}
          </div>
        )}
      </section>

      {detail && current && (
        <aside className="w-[420px] bg-surface border border-line rounded-xl p-4 text-sm space-y-3 self-start sticky top-4" aria-label="Design details">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg">{current.title}</h2>
            <button className="underline text-xs" onClick={() => setZoom((z) => !z)}>
              Side by side <kbd>z</kbd>
            </button>
          </div>
          {!zoom && !oneAtATime && (
            <div className="grid grid-cols-2 gap-2">
              {[current.masterUrl ?? current.previewUrl, current.colouredUrl].map((src, i) => (src ? <img key={i} src={src} alt={i ? 'Coloured example' : 'Outline master'} className="h-40 w-full object-contain bg-white rounded" /> : <div key={i} className="h-40 bg-surface-2 rounded" />))}
            </div>
          )}
          <div>
            <p className="font-medium">Checks</p>
            {current.checksPassed ? (
              <p className="text-xs text-success">All automated checks passed (closed regions, line weight, stray marks, duplicates).</p>
            ) : (
              <ul className="text-xs text-warning">
                {flagReasons(current.checks).map((r) => (
                  <li key={r}>Flagged: {r.replace(/_/g, ' ')}</li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <p className="font-medium">
              Rating <span className="text-ink-muted font-normal">(proposed: {current.proposedRating ? ratingLabel(current.proposedRating, current.ageBand) : 'none'})</span>
            </p>
            <div className="flex gap-1 flex-wrap mt-1">
              {Object.entries(RATING_KEYS)
                .filter(([, r]) => (current.audience === 'kids' ? r.rating === 'kids' : r.rating === 'general'))
                .map(([k, r]) => (
                  <Button key={k} size="sm" variant={(ratingDraft ?? '') === k || (!ratingDraft && r.rating === current.rating && r.ageBand === current.ageBand) ? 'primary' : 'secondary'} onClick={() => setRatingDraft(k)}>
                    {k} {r.label}
                  </Button>
                ))}
            </div>
            {ratingDraft && <p className="text-xs text-ink-muted mt-1">Rating change will be logged. Moving between Kids and Couples is done from Catalog (needs a category).</p>}
          </div>
          <div className="text-xs">
            <p className="font-medium text-sm">Tags</p>
            <div className="flex flex-wrap gap-1">
              {(tagsDraft ?? current.tags).map((t) => (
                <button key={t} type="button" aria-label={`Remove tag ${t}`} onClick={() => setTagsDraft((tagsDraft ?? current.tags).filter((x) => x !== t))}>
                  <Badge>{t} ×</Badge>
                </button>
              ))}
            </div>
            <input
              ref={tagsRef}
              aria-label="Add tags, comma separated; saved with your decision"
              placeholder="Add tags, comma separated (t), Enter"
              className="mt-1 w-full h-8 rounded border border-line-strong px-2"
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                const add = e.currentTarget.value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
                if (add.length) setTagsDraft([...new Set([...(tagsDraft ?? current.tags), ...add])]);
                e.currentTarget.value = '';
              }}
            />
            {tagsDraft && <p className="text-ink-muted">Tag changes are saved with your decision.</p>}
            <p className="text-ink-muted">Pairing: {current.pairing.replace(/_/g, ' ')} · Detail: {current.detailLevel}</p>
          </div>
          <details className="text-xs">
            <summary className="cursor-pointer">Prompt and model (MOD-5)</summary>
            <p className="text-ink-muted whitespace-pre-wrap mt-1">{current.prompt ?? 'Not recorded'}</p>
          </details>
          <p className="text-xs text-ink-muted">
            Approvals: {current.approvals.length ? current.approvals.map((a) => `${a.stage === 'first' ? 'First' : 'Second'}: ${a.reviewerId === user.id ? 'you' : (a.reviewerEmail ?? 'reviewer')}${a.bulk ? ' (bulk)' : ''}, ${shortDateTime(a.at)}`).join(' · ') : 'none yet'}
            {current.rating === 'kids' && ' · Kids need 2 different reviewers (MOD-6)'}
          </p>
          {current.rating === 'kids' && current.approvals.length > 0 && <p className="rounded-lg bg-surface-2 p-2 text-xs">Kids checklist: {KIDS_CHECKLIST}</p>}
          <div className="flex gap-2 pt-2 border-t border-line">
            <Button className="flex-1" disabled={Boolean(lock)} aria-describedby={lock ? 'approve-lock' : undefined} onClick={() => void decideCurrent('approve')}>
              Approve <kbd>a</kbd>
            </Button>
            <Button variant="danger" onClick={() => setRejecting({ ids: [current.id] })}>
              Reject <kbd>r</kbd>
            </Button>
            <Button variant="ghost" onClick={() => void decideCurrent('send_back')}>
              Send back <kbd>s</kbd>
            </Button>
          </div>
          {lock && (
            <p id="approve-lock" className="text-xs text-ink-muted">
              {lock}
            </p>
          )}
        </aside>
      )}

      {bulk.step === 'confirm' && (
        <Dialog title={`Approve ${bulk.rest} more designs?`} onClose={() => dispatch({ type: 'reset' })}>
          <p>They all passed automated checks, and you approved all {bulk.sample} in the sample.</p>
          <p className="mt-2">
            General designs will be approved. <b>Kids designs count as the first approval only</b>; a second reviewer must still approve each one.
          </p>
          <div className="mt-4 flex gap-2 justify-end">
            <Button variant="secondary" onClick={() => dispatch({ type: 'reset' })}>
              Cancel
            </Button>
            <Button onClick={() => void confirmBulk()}>Approve {bulk.rest}</Button>
          </div>
        </Dialog>
      )}
      {rejecting && <RejectDialog count={rejecting.ids.length} onCancel={() => setRejecting(null)} onReject={(r, n) => void submitReject(r, n)} />}
      {help && (
        <Dialog title="Keyboard shortcuts" onClose={() => setHelp(false)}>
          <ul className="text-sm grid grid-cols-2 gap-x-6 gap-y-1">
            {[
              ['← → ↑ ↓ / h j k l', 'Move selection'],
              ['Enter / Space', 'Open or close details'],
              ['a', 'Approve'],
              ['r', 'Reject (reason)'],
              ['s', 'Send back'],
              ['x / Shift+→', 'Multi-select'],
              ['Shift+R', 'Reject selected'],
              ['z', 'Side-by-side zoom'],
              ['+ - 0', 'Zoom in, out, fit (in the viewer)'],
              ['1-4', 'Rating (in details)'],
              ['t', 'Tags'],
              ['u', 'Undo last decision (10 s)'],
              ['v', 'Grid or one at a time'],
            ].map(([k, d]) => (
              <li key={k}>
                <kbd>{k}</kbd> {d}
              </li>
            ))}
          </ul>
          <label className="mt-4 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={singleKeys}
              onChange={(e) => {
                setSingleKeys(e.target.checked);
                localStorage.setItem('bb.admin.singleKeys', e.target.checked ? 'on' : 'off');
              }}
            />
            Single-key shortcuts on
          </label>
        </Dialog>
      )}
    </div>
  );
}

export function Dialog({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [onClose]);
  return (
    <div className="fixed inset-0 bg-overlay/40 flex items-center justify-center z-50" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-[480px] max-w-[95vw] bg-surface rounded-2xl border border-line shadow-lg p-5 text-sm" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-display text-xl mb-2">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function RejectDialog({ count, onCancel, onReject }: { count: number; onCancel: () => void; onReject: (r: RejectReason, note: string) => void }) {
  const [reason, setReason] = useState<RejectReason>(REJECT_REASONS[0]);
  const [note, setNote] = useState('');
  const check = rejectNote(reason, note);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if ((e.target as HTMLElement).tagName === 'TEXTAREA') return;
      if (n >= 1 && n <= REJECT_REASONS.length) setReason(REJECT_REASONS[n - 1]);
      if (e.key === 'Enter' && check.ok) onReject(reason, note);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });
  return (
    <Dialog title={count > 1 ? `Reject ${count} designs` : 'Reject design'} onClose={onCancel}>
      <fieldset className="space-y-1">
        <legend className="text-ink-muted mb-1">Reason (1-{REJECT_REASONS.length})</legend>
        {REJECT_REASONS.map((r, i) => (
          <label key={r} className="flex gap-2 items-center">
            <input type="radio" name="reason" checked={reason === r} onChange={() => setReason(r)} /> <kbd>{i + 1}</kbd> {r}
          </label>
        ))}
      </fieldset>
      <textarea aria-label="Note" className="mt-2 w-full rounded border border-line-strong p-2" rows={2} placeholder={reason === 'Other' ? 'Note (required)' : 'Note (optional)'} value={note} onChange={(e) => setNote(e.target.value)} />
      {!check.ok && <p className="text-danger text-xs">{check.error}</p>}
      <div className="mt-3 flex gap-2 justify-end">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="danger" disabled={!check.ok} onClick={() => onReject(reason, note)}>
          Reject
        </Button>
      </div>
    </Dialog>
  );
}
