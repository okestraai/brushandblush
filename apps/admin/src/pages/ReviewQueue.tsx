import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { AuthUser, DesignReviewDecision, ReviewQueueItem } from '@bb/contracts';
import { AlertTriangle, Check, CheckCircle2, ChevronDown, Columns2, ImageOff, Keyboard, LayoutGrid, ListChecks, Sparkles, Square, X } from 'lucide-react';
import { Badge, Button, Dialog, EmptyState, IconButton, ImageCompare, RichSelect, SegmentedControl, Skeleton, Tooltip, cn, focusRing, useToast } from '@bb/ui';
import { Kbd, Notice, PageHeader, Switch, TextArea, fieldBase } from '../ui/kit';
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

  const ratingOptions = current
    ? Object.entries(RATING_KEYS)
        .filter(([, r]) => (current.audience === 'kids' ? r.rating === 'kids' : r.rating === 'general'))
        .map(([k, r]) => ({ value: k, label: <><Kbd>{k}</Kbd> {r.label}</> }))
    : [];
  const currentRatingKey = current ? (Object.entries(RATING_KEYS).find(([, r]) => r.rating === current.rating && r.ageBand === current.ageBand)?.[0] ?? '') : '';

  return (
    <div className="space-y-5">
      <PageHeader
        title={
          <>
            Review queue
            <Badge casing="text" tone="neutral" className="font-body tabular-nums">
              {total} waiting
            </Badge>
          </>
        }
        description="Clear new designs without lowering the bar. Kids designs need two different reviewers."
        actions={
          <>
            <SegmentedControl
              size="sm"
              label="View"
              value={oneAtATime ? 'one' : 'grid'}
              onValueChange={(v) => setOneAtATime(v === 'one')}
              options={[
                { value: 'grid', label: 'Grid', icon: <LayoutGrid /> },
                { value: 'one', label: 'One at a time', icon: <Square /> },
              ]}
            />
            <Kbd className="-ml-1">v</Kbd>
            <span aria-hidden className="mx-1 h-6 w-px bg-line" />
            <Tooltip content={<>Keyboard shortcuts <Kbd tone="onDusk">?</Kbd></>}>
              <IconButton size="sm" variant="secondary" label="Keyboard shortcuts (?)" icon={<Keyboard />} onClick={() => setHelp(true)} />
            </Tooltip>
          </>
        }
      />

      <div className="flex flex-wrap items-end gap-3 rounded-card border border-line/80 bg-surface px-4 py-3 shadow-e1">
        <RichSelect
          size="sm"
          label="Collection"
          className="w-44"
          value={filter.collection || ALL}
          onValueChange={(v) => setFilter({ ...filter, collection: v === ALL ? '' : v, categoryId: '' })}
          options={[{ value: ALL, label: 'All collections' }, ...tax.map((c) => ({ value: c.slug, label: c.name }))]}
        />
        <RichSelect
          size="sm"
          label="Category"
          className="w-48"
          disabled={!collection}
          value={filter.categoryId || ALL}
          onValueChange={(v) => setFilter({ ...filter, categoryId: v === ALL ? '' : v })}
          options={[{ value: ALL, label: 'All categories' }, ...(collection?.categories ?? []).map((c) => ({ value: c.id, label: c.name }))]}
        />
        <div className="flex flex-col gap-1.5">
          <span className="text-small font-medium text-ink" id="rq-stage">Stage</span>
          <SegmentedControl
            size="sm"
            label="Stage"
            value={filter.stage}
            onValueChange={(v) => setFilter({ ...filter, stage: v })}
            options={[
              { value: 'needs_first', label: 'Needs first' },
              { value: 'needs_second', label: 'Needs second' },
              { value: 'all', label: 'All' },
            ]}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-small font-medium text-ink">Checks</span>
          <SegmentedControl
            size="sm"
            label="Checks"
            value={filter.checks}
            onValueChange={(v) => setFilter({ ...filter, checks: v as 'passed' | 'all' })}
            options={[
              { value: 'passed', label: 'Passed' },
              { value: 'all', label: 'All' },
            ]}
          />
        </div>
        <p className="ml-auto self-center text-small text-ink-muted">
          <span className="font-medium tabular-nums text-ink">{shown.length}</span> shown
          {multi.size > 0 && (
            <>
              {' · '}
              <span className="font-medium tabular-nums text-ink">{multi.size}</span> selected
            </>
          )}
        </p>
      </div>

      {bulk.step === 'sampling' && (
        <Notice tone="info" role="status" title={`Sample check: ${Object.keys(bulk.decided).length + 1} of ${bulk.sampleIds.length}`}>
          Look at each one before approving the rest.
          <span className="mt-2 block h-1 overflow-hidden rounded-full bg-surface-2">
            <span className="block h-full rounded-full bg-primary transition-[width] duration-slow" style={{ width: `${(Object.keys(bulk.decided).length / Math.max(1, bulk.sampleIds.length)) * 100}%` }} />
          </span>
        </Notice>
      )}
      {bulk.step === 'off' && (
        <Notice
          tone="warning"
          role="alert"
          action={
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  dispatch({ type: 'reset' });
                  setOneAtATime(false);
                  load();
                }}
              >
                Review one by one
              </Button>
              <Button size="sm" variant="secondary" onClick={() => void startBulk()}>
                New sample
              </Button>
            </>
          }
        >
          <span className="text-ink">{bulkOffText(bulk.rejected, bulk.sample)}</span>
        </Notice>
      )}

      <div className={cn('grid items-start gap-5', detail && current ? 'grid-cols-[minmax(0,1fr)_400px]' : 'grid-cols-1')}>
        <section className="min-w-0 space-y-4" aria-label="Queue">
          {error && (
            <div className="rounded-card border border-line/80 bg-surface shadow-e1">
              <EmptyState tone="error" icon={<AlertTriangle />} title={error} description="Your filters are kept." action={<Button size="sm" onClick={load}>Try again</Button>} />
            </div>
          )}
          {!error && !items && (
            <div className="grid grid-cols-6 gap-3" aria-busy="true">
              <span className="sr-only">Loading the queue…</span>
              {Array.from({ length: 12 }, (_, i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="aspect-[4/5]" />
                  <Skeleton className="h-2.5 w-3/4 rounded-full" />
                </div>
              ))}
            </div>
          )}
          {items && shown.length === 0 && bulk.step !== 'sampling' && (
            <div className="rounded-card border border-line/80 bg-surface shadow-e1">
              <EmptyState
                icon={<Sparkles />}
                title={total === 0 && !filter.collection ? 'The queue is clear. Nice work.' : 'Nothing waiting here.'}
                description="Try another category, or check Needs second."
              />
            </div>
          )}

          {shown.length > 0 && !oneAtATime && (
            <ul className="grid grid-cols-6 gap-3" role="listbox" aria-label="Designs waiting for review" aria-multiselectable>
              {shown.map((it, i) => {
                const checks = checksSummary(it);
                const appr = approvalsLabel(it);
                const mine = it.rating === 'kids' && it.approvals.some((a) => a.reviewerId === user.id);
                const selected = i === sel;
                const picked = multi.has(it.id);
                return (
                  <li
                    key={it.id}
                    role="option"
                    aria-selected={selected}
                    onClick={() => setSel(i)}
                    className={cn(
                      'group relative cursor-pointer rounded-card p-1.5 transition-[background-color,box-shadow] duration-base',
                      picked ? 'bg-primary-soft' : selected ? 'bg-surface' : 'hover:bg-surface',
                      selected ? 'shadow-e2 ring-[3px] ring-focus' : 'hover:shadow-e1',
                    )}
                  >
                    <div className="relative overflow-hidden rounded-image bg-surface shadow-hairline">
                      {it.previewUrl ? (
                        <img src={it.previewUrl} alt="" className="aspect-[4/5] w-full object-contain transition-transform duration-slower ease-emphasized group-hover:scale-[1.03] motion-reduce:transform-none" />
                      ) : (
                        <div className="flex aspect-[4/5] flex-col items-center justify-center gap-1 bg-surface-2 px-2 text-center text-micro text-ink-muted">
                          <ImageOff aria-hidden className="h-4 w-4" />
                          Preview unavailable
                        </div>
                      )}
                      {picked && (
                        <span className="absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-[6px] bg-primary text-primary-ink shadow-e1">
                          <Check aria-hidden className="h-3.5 w-3.5" />
                          <span className="sr-only">Selected</span>
                        </span>
                      )}
                      <span className="absolute bottom-1.5 left-1.5">
                        <Badge tone="outline">
                          {ratingLabel(it.rating, it.ageBand)}
                        </Badge>
                      </span>
                    </div>
                    <div className="px-1 pb-1 pt-2">
                      <p className="truncate font-display text-[0.9375rem] leading-snug text-ink">{it.title}</p>
                      <p className={cn('mt-0.5 flex items-center gap-1 text-micro font-medium', checks.tone === 'success' ? 'text-success' : 'text-warning')}>
                        {checks.tone === 'success' ? <CheckCircle2 aria-hidden className="h-3 w-3" /> : <AlertTriangle aria-hidden className="h-3 w-3" />}
                        {checks.text}
                      </p>
                      {appr && <p className="mt-0.5 line-clamp-2 text-micro text-ink-muted">{mine ? 'You approved this. Needs a different reviewer' : appr}</p>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {current && (oneAtATime || zoom) && (
            <div className="rounded-card border border-line/80 bg-surface p-4 shadow-e1 sm:p-5">
              <div className="mb-3 flex items-center justify-between gap-3">
                <p className="text-eyebrow uppercase text-ink-muted">Side by side · synced zoom</p>
                <p className="flex items-center gap-1.5 text-micro text-ink-muted">
                  <Kbd>+</Kbd>
                  <Kbd>-</Kbd>
                  <Kbd>0</Kbd> zoom in, out, fit
                </p>
              </div>
              <ImageCompare
                label={`Compare outline and coloured example for ${current.title}`}
                heightClass="h-[28rem]"
                left={{ src: current.masterUrl ?? current.previewUrl ?? '', alt: `Outline master of ${current.title}`, label: 'Outline master (vector render)' }}
                right={{ src: current.colouredUrl ?? current.previewUrl ?? '', alt: `Coloured example of ${current.title}`, label: 'Coloured example' }}
              />
            </div>
          )}

          {canBulk && bulk.step === 'idle' && passedCount > 0 && (
            <div className="sticky bottom-4 z-sticky flex flex-wrap items-center gap-3 rounded-card bg-surface/95 px-4 py-3 shadow-e3 ring-1 ring-line backdrop-blur">
              <Button onClick={() => void startBulk()} leadingIcon={<ListChecks />}>
                Approve all that passed checks ({passedCount})
              </Button>
              <span className="text-small text-ink-muted">Starts a sample check first. Kids designs count as the first approval only.</span>
              {multi.size > 0 && (
                <span className="ml-auto flex items-center gap-2 text-small">
                  <span className="tabular-nums text-ink-muted">{multi.size} selected</span>
                  <Button size="sm" variant="secondary" onClick={() => setRejecting({ ids: [...multi] })}>
                    Reject selected <Kbd className="ml-1">⇧R</Kbd>
                  </Button>
                </span>
              )}
            </div>
          )}
        </section>

        {detail && current && (
          <aside className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto rounded-card border border-line/80 bg-surface shadow-e2" aria-label="Design details">
            <div className="flex items-start justify-between gap-3 border-b border-line px-5 pb-4 pt-5">
              <div className="min-w-0">
                <p className="text-eyebrow uppercase text-ink-muted">
                  {current.collection} · {current.category.replace(/-/g, ' ')}
                </p>
                <h2 className="mt-1 font-display text-h3 font-normal text-ink">{current.title}</h2>
              </div>
              <Tooltip content={<>Side-by-side zoom <Kbd tone="onDusk">z</Kbd></>}>
                <IconButton size="sm" variant={zoom ? 'primary' : 'secondary'} pressed={zoom} label="Side by side (z)" icon={<Columns2 />} onClick={() => setZoom((z) => !z)} />
              </Tooltip>
            </div>

            <div className="space-y-5 px-5 py-5 text-small">
              {!zoom && !oneAtATime && (
                <div className="grid grid-cols-2 gap-2">
                  {[current.masterUrl ?? current.previewUrl, current.colouredUrl].map((src, i) => (
                    <figure key={i}>
                      {src ? <img src={src} alt={i ? 'Coloured example' : 'Outline master'} className="h-40 w-full rounded-image bg-bg object-contain shadow-hairline" /> : <div className="h-40 rounded-image bg-surface-2" />}
                      <figcaption className="mt-1 text-micro text-ink-muted">{i ? 'Coloured example' : 'Outline master'}</figcaption>
                    </figure>
                  ))}
                </div>
              )}

              <DetailBlock title="Checks">
                {current.checksPassed ? (
                  <p className="flex gap-2 text-success">
                    <CheckCircle2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>All automated checks passed (closed regions, line weight, stray marks, duplicates).</span>
                  </p>
                ) : (
                  <ul className="space-y-1 text-warning">
                    {flagReasons(current.checks).map((r) => (
                      <li key={r} className="flex gap-2">
                        <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                        Flagged: {r.replace(/_/g, ' ')}
                      </li>
                    ))}
                  </ul>
                )}
              </DetailBlock>

              <DetailBlock title="Rating" aside={`Proposed: ${current.proposedRating ? ratingLabel(current.proposedRating, current.ageBand) : 'none'}`}>
                <SegmentedControl size="sm" label="Rating" value={ratingDraft ?? currentRatingKey} onValueChange={(k) => setRatingDraft(k)} options={ratingOptions} className="flex-wrap" />
                {ratingDraft && <p className="mt-2 text-micro text-ink-muted">Rating change will be logged. Moving between Kids and Couples is done from Catalog (needs a category).</p>}
              </DetailBlock>

              <DetailBlock title="Tags" aside={<span className="flex items-center gap-1">Focus <Kbd>t</Kbd></span>}>
                <div className="flex flex-wrap gap-1.5">
                  {(tagsDraft ?? current.tags).map((t) => (
                    <button
                      key={t}
                      type="button"
                      aria-label={`Remove tag ${t}`}
                      onClick={() => setTagsDraft((tagsDraft ?? current.tags).filter((x) => x !== t))}
                      className={cn('inline-flex items-center gap-1 rounded-tag bg-surface-2 px-2 py-1 text-micro font-medium text-ink transition-colors hover:bg-rose-50', focusRing)}
                    >
                      {t} <X aria-hidden className="h-3 w-3 text-ink-muted" />
                    </button>
                  ))}
                  {(tagsDraft ?? current.tags).length === 0 && <span className="text-micro text-ink-muted">No tags yet.</span>}
                </div>
                <input
                  ref={tagsRef}
                  aria-label="Add tags, comma separated; saved with your decision"
                  placeholder="Add tags, comma separated, then Enter"
                  className={cn(fieldBase, 'mt-2 min-h-[36px] w-full text-small')}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    const add = e.currentTarget.value.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
                    if (add.length) setTagsDraft([...new Set([...(tagsDraft ?? current.tags), ...add])]);
                    e.currentTarget.value = '';
                  }}
                />
                {tagsDraft && <p className="mt-1 text-micro text-ink-muted">Tag changes are saved with your decision.</p>}
                <p className="mt-2 text-micro text-ink-muted">
                  Pairing: {current.pairing.replace(/_/g, ' ')} · Detail: {current.detailLevel}
                </p>
              </DetailBlock>

              <details className="group rounded-field bg-surface-2 px-3 py-2">
                <summary className={cn('flex cursor-pointer list-none items-center justify-between rounded-sm text-micro font-medium text-ink', focusRing)}>
                  Prompt and model (MOD-5)
                  <ChevronDown aria-hidden className="h-4 w-4 text-ink-muted transition-transform group-open:rotate-180" />
                </summary>
                <p className="mt-2 whitespace-pre-wrap text-micro text-ink-muted">{current.prompt ?? 'Not recorded'}</p>
              </details>

              <DetailBlock title="Approvals">
                <p className="text-micro text-ink-muted">
                  {current.approvals.length
                    ? current.approvals.map((a) => `${a.stage === 'first' ? 'First' : 'Second'}: ${a.reviewerId === user.id ? 'you' : (a.reviewerEmail ?? 'reviewer')}${a.bulk ? ' (bulk)' : ''}, ${shortDateTime(a.at)}`).join(' · ')
                    : 'none yet'}
                  {current.rating === 'kids' && ' · Kids need 2 different reviewers (MOD-6)'}
                </p>
                {current.rating === 'kids' && current.approvals.length > 0 && (
                  <p className="mt-2 rounded-field border border-accent/60 bg-accent-soft px-3 py-2 text-micro text-ink">
                    <span className="font-semibold">Kids checklist:</span> {KIDS_CHECKLIST}
                  </p>
                )}
              </DetailBlock>
            </div>

            <div className="sticky bottom-0 border-t border-line bg-surface/95 px-5 py-4 backdrop-blur">
              <div className="flex gap-2">
                <Tooltip content={lock ?? <>Approve <Kbd tone="onDusk">a</Kbd></>}>
                  <span className="flex-1">
                    <Button size="sm" fullWidth disabled={Boolean(lock)} aria-describedby={lock ? 'approve-lock' : undefined} onClick={() => void decideCurrent('approve')}>
                      Approve <Kbd tone="onPrimary" className="ml-1">a</Kbd>
                    </Button>
                  </span>
                </Tooltip>
                <Tooltip content={<>Reject with a reason <Kbd tone="onDusk">r</Kbd></>}>
                  <Button size="sm" variant="danger" onClick={() => setRejecting({ ids: [current.id] })}>
                    Reject <Kbd tone="onPrimary" className="ml-1">r</Kbd>
                  </Button>
                </Tooltip>
                <Tooltip content={<>Send back to regenerate <Kbd tone="onDusk">s</Kbd></>}>
                  <Button size="sm" variant="secondary" onClick={() => void decideCurrent('send_back')}>
                    Send back <Kbd className="ml-1">s</Kbd>
                  </Button>
                </Tooltip>
              </div>
              {lock && (
                <p id="approve-lock" className="mt-2 text-micro text-ink-muted">
                  {lock}
                </p>
              )}
              <p className="mt-2 flex items-center gap-1.5 text-micro text-ink-muted">
                <Kbd>u</Kbd> undo within 10 s · <Kbd>Enter</Kbd> hide details
              </p>
            </div>
          </aside>
        )}
      </div>

      <Dialog
        open={bulk.step === 'confirm'}
        title={bulk.step === 'confirm' ? `Approve ${bulk.rest} more designs?` : 'Approve more designs?'}
        onClose={() => dispatch({ type: 'reset' })}
        footer={
          <>
            <Button variant="secondary" onClick={() => dispatch({ type: 'reset' })}>
              Cancel
            </Button>
            {bulk.step === 'confirm' && <Button onClick={() => void confirmBulk()}>Approve {bulk.rest}</Button>}
          </>
        }
      >
        {bulk.step === 'confirm' && (
          <div className="space-y-2 text-small text-ink">
            <p>They all passed automated checks, and you approved all {bulk.sample} in the sample.</p>
            <p>
              General designs will be approved. <b>Kids designs count as the first approval only</b>; a second reviewer must still approve each one.
            </p>
          </div>
        )}
      </Dialog>
      {rejecting && <RejectDialog count={rejecting.ids.length} onCancel={() => setRejecting(null)} onReject={(r, n) => void submitReject(r, n)} />}
      <Dialog open={help} title="Keyboard shortcuts" description="Shortcuts never fire while you type in a field." onClose={() => setHelp(false)} size="md">
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-2.5 text-small">
          {SHORTCUTS.map(([keys, d]) => (
            <div key={d} className="contents">
              <dt className="flex flex-wrap gap-1">
                {keys.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </dt>
              <dd className="text-ink">{d}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-5 border-t border-line pt-4 pb-2">
          <Switch
            label="Single-key shortcuts on"
            checked={singleKeys}
            onChange={(on) => {
              setSingleKeys(on);
              localStorage.setItem('bb.admin.singleKeys', on ? 'on' : 'off');
            }}
          />
        </div>
      </Dialog>
    </div>
  );
}

const ALL = '__all';

const SHORTCUTS: Array<[string[], string]> = [
  [['←', '→', '↑', '↓'], 'Move selection (or h j k l)'],
  [['Enter'], 'Open or close details (or Space)'],
  [['a'], 'Approve'],
  [['r'], 'Reject (reason)'],
  [['s'], 'Send back'],
  [['x'], 'Multi-select (Shift+→ extends)'],
  [['Shift', 'R'], 'Reject selected'],
  [['z'], 'Side-by-side zoom'],
  [['+', '-', '0'], 'Zoom in, out, fit (in the viewer)'],
  [['1', '2', '3', '4'], 'Rating (in details)'],
  [['t'], 'Tags'],
  [['u'], 'Undo last decision (10 s)'],
  [['v'], 'Grid or one at a time'],
  [['?'], 'This sheet'],
];

function DetailBlock({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-eyebrow uppercase text-ink-muted">{title}</h3>
        {aside && <span className="text-micro text-ink-muted">{aside}</span>}
      </div>
      {children}
    </section>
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
    <Dialog
      open
      title={count > 1 ? `Reject ${count} designs` : 'Reject design'}
      description={`Pick a reason (1-${REJECT_REASONS.length}), then Enter.`}
      onClose={onCancel}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="danger" disabled={!check.ok} onClick={() => onReject(reason, note)}>
            Reject
          </Button>
        </>
      }
    >
      <fieldset className="space-y-1">
        <legend className="sr-only">Reason (1-{REJECT_REASONS.length})</legend>
        {REJECT_REASONS.map((r, i) => (
          <label key={r} className={cn('flex cursor-pointer items-center gap-3 rounded-field px-3 py-2 text-small transition-colors', reason === r ? 'bg-primary-soft text-ink' : 'hover:bg-surface-2')}>
            <input type="radio" name="reason" className="accent-[rgb(var(--bb-color-primary))]" checked={reason === r} onChange={() => setReason(r)} />
            <Kbd>{i + 1}</Kbd>
            <span className="flex-1">{r}</span>
          </label>
        ))}
      </fieldset>
      <TextArea label="Note" hideLabel className="mt-3" rows={2} placeholder={reason === 'Other' ? 'Note (required)' : 'Note (optional)'} value={note} onChange={(e) => setNote(e.target.value)} />
      {!check.ok && <p className="mt-1 text-small font-medium text-danger">{check.error}</p>}
    </Dialog>
  );
}
