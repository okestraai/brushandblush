import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AdminDesignRow, AdminKit, AuthUser, BundleKind, BundleStatus } from '@bb/contracts';
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, Check, Eye, EyeOff, ImageOff, MoreHorizontal, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { Badge, Button, Dialog, DropdownMenu, EmptyState, IconButton, RichSelect, SegmentedControl, Tooltip, cn, useToast, type DropdownMenuEntry } from '@bb/ui';
import { ApiError, createKit, deleteKit, designs as fetchDesigns, kit as fetchKit, kits as fetchKits, updateKit } from '../api';
import {
  PAIRING_LABELS,
  addDesigns,
  designFromRow,
  draftFromKit,
  draftToInput,
  emptyDraft,
  fieldErrors,
  groupKits,
  kitErrorText,
  kitHints,
  kitSizeText,
  kitStatusTone,
  moveItem,
  pairingLabel,
  publishBlocker,
  slugify,
  type KitDesign,
  type KitDraft,
  type KitPairing,
} from '../lib/kits';
import { Notice, PageSkeleton, SectionTitle, Table, TableCard, TableSkeleton, Td, TextArea, TextField, Th, rowClass } from '../ui/kit';
import { designTone, statusText } from '../ui/status';

export const KITS_PATH = '/catalog/kits';
const MIXED = 'mixed';

const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? kitErrorText(e.code, e.message) : fallback);

/** BUN-7 curated kits inside the Catalog area: list (grouped by kind), editor, read-only for reviewers. */
export function KitsView({ user, path, go }: { user: AuthUser; path: string; go: (p: string) => void }) {
  const canEdit = user.role === 'owner' || user.role === 'content_manager';
  const sub = decodeURIComponent(path.split('?')[0].slice(KITS_PATH.length).replace(/^\//, '').split('/')[0] ?? '');
  if (sub) return <KitEditor key={sub} id={sub === 'new' ? null : sub} canEdit={canEdit} go={go} />;
  return <KitList canEdit={canEdit} go={go} />;
}

/* ---------------------------------------------------------------- List */

function KitList({ canEdit, go }: { canEdit: boolean; go: (p: string) => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<AdminKit[] | null>(null);
  const [error, setError] = useState(false);
  const [confirm, setConfirm] = useState<AdminKit | null>(null);
  const load = useCallback(() => {
    setError(false);
    fetchKits().then(setRows, () => setError(true));
  }, []);
  useEffect(load, [load]);

  const setStatus = async (k: AdminKit, status: BundleStatus) => {
    try {
      const saved = await updateKit(k.id, { status });
      toast.show({ title: `${status === 'published' ? 'Published' : 'Hid'} "${k.name}". Logged.`, tone: 'success' });
      setRows((r) => r?.map((x) => (x.id === saved.id ? saved : x)) ?? r);
    } catch (e) {
      toast.show({ title: errText(e, 'Could not change the status'), tone: 'error' });
    }
  };
  const remove = async (k: AdminKit) => {
    try {
      await deleteKit(k.id);
      toast.show({ title: `Deleted "${k.name}". Logged.`, tone: 'success' });
      setRows((r) => r?.filter((x) => x.id !== k.id) ?? r);
    } catch (e) {
      toast.show({ title: errText(e, 'Could not delete the kit'), tone: 'error' });
    }
  };

  const actions = (k: AdminKit): DropdownMenuEntry[] => [
    { label: 'Edit', icon: <Pencil />, onSelect: () => go(`${KITS_PATH}/${k.id}`) },
    k.status === 'published'
      ? { label: 'Hide', icon: <EyeOff />, onSelect: () => void setStatus(k, 'hidden') }
      : { label: 'Publish', icon: <Eye />, onSelect: () => void setStatus(k, 'published') },
    { type: 'separator' },
    { label: 'Delete', icon: <Trash2 />, danger: true, onSelect: () => setConfirm(k) },
  ];

  if (error)
    return (
      <TableCard>
        <EmptyState tone="error" icon={<AlertTriangle />} title="Kits didn't load." action={<Button size="sm" onClick={load}>Try again</Button>} />
      </TableCard>
    );
  if (!rows) return <TableSkeleton label="Loading kits" cols={6} />;
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-small text-ink-muted">
          Curated bundles of couples designs. Couples kits are sold in even sizes (2, 4, 6...) taking the first designs in order; group kits ask for the number of people. Kit savings tiers are in Settings, group "Kits".
        </p>
        {canEdit && (
          <Button size="sm" leadingIcon={<Plus />} onClick={() => go(`${KITS_PATH}/new`)}>
            New kit
          </Button>
        )}
      </div>
      {!canEdit && <Notice tone="info" title="Read only">You can view kits. Content managers and the owner edit them.</Notice>}
      {groupKits(rows).map((g) => (
        <section key={g.kind} className="space-y-4" aria-labelledby={`kits-${g.kind}`}>
          <SectionTitle id={`kits-${g.kind}`} title={g.label} description={`${g.kits.length} ${g.kits.length === 1 ? 'kit' : 'kits'}`} />
          <TableCard>
            <Table>
              <thead>
                <tr>
                  <Th stick={false}>Kit</Th>
                  <Th stick={false}>Status</Th>
                  {g.kind === 'couples' && <Th stick={false}>Pairing</Th>}
                  <Th stick={false} numeric>
                    Designs
                  </Th>
                  <Th stick={false}>Preview</Th>
                  <Th stick={false}>Warnings</Th>
                  <Th stick={false} className="w-14">
                    <span className="sr-only">Actions</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {g.kits.length === 0 && (
                  <tr>
                    <Td colSpan={7} className="border-t-0">
                      <EmptyState title={`No ${g.kind} kits yet.`} />
                    </Td>
                  </tr>
                )}
                {g.kits.map((k) => (
                  <tr key={k.id} className={rowClass}>
                    <Td>
                      <a href={`#${KITS_PATH}/${k.id}`} className="block truncate font-medium text-ink hover:text-primary">
                        {k.name}
                      </a>
                      <span className="block truncate font-mono text-micro text-ink-muted">{k.slug}</span>
                    </Td>
                    <Td>
                      <Badge casing="text" tone={kitStatusTone(k.status)}>
                        {statusText(k.status)}
                      </Badge>
                    </Td>
                    {g.kind === 'couples' && <Td className="whitespace-nowrap">{pairingLabel(k.pairing)}</Td>}
                    <Td numeric>{k.designs.length}</Td>
                    <Td>
                      <ThumbStrip designs={k.designs} />
                    </Td>
                    <Td>
                      {k.warnings.length > 0 ? (
                        <Tooltip content={<ul className="max-w-xs space-y-1">{k.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}>
                          <span tabIndex={0} className="inline-flex">
                            <Badge casing="text" tone="warning" icon={<AlertTriangle />}>
                              {k.warnings.length} {k.warnings.length === 1 ? 'warning' : 'warnings'}
                            </Badge>
                          </span>
                        </Tooltip>
                      ) : (
                        <span className="text-ink-muted">None</span>
                      )}
                    </Td>
                    <Td className="text-right">
                      {canEdit ? (
                        <DropdownMenu trigger={<IconButton size="sm" label={`Actions for ${k.name}`} icon={<MoreHorizontal />} />} items={actions(k)} />
                      ) : (
                        <IconButton size="sm" label={`View ${k.name}`} icon={<Eye />} onClick={() => go(`${KITS_PATH}/${k.id}`)} />
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableCard>
        </section>
      ))}
      {confirm && (
        <Dialog
          open
          size="sm"
          role="alertdialog"
          title={`Delete "${confirm.name}"?`}
          description="The kit leaves the store at once. Past orders keep their copy of it; carts keep their kit lines. Logged."
          onClose={() => setConfirm(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setConfirm(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  const k = confirm;
                  setConfirm(null);
                  void remove(k);
                }}
              >
                Delete kit
              </Button>
            </>
          }
        />
      )}
    </div>
  );
}

function Thumb({ d, className }: { d: Pick<KitDesign, 'previewUrl' | 'title'>; className?: string }) {
  return d.previewUrl ? (
    <img src={d.previewUrl} alt="" title={d.title} className={cn('h-10 w-8 shrink-0 rounded-[5px] bg-bg object-contain shadow-hairline', className)} />
  ) : (
    <span title={d.title} className={cn('flex h-10 w-8 shrink-0 items-center justify-center rounded-[6px] bg-surface-2 text-ink-muted', className)}>
      <ImageOff aria-hidden className="h-3.5 w-3.5" />
    </span>
  );
}

function ThumbStrip({ designs }: { designs: KitDesign[] }) {
  const shown = designs.slice(0, 6);
  return (
    <span className="flex items-center gap-1" aria-label={`${designs.length} designs`}>
      {shown.map((d) => (
        <Thumb key={d.id} d={d} />
      ))}
      {designs.length > shown.length && <span className="pl-1 text-micro text-ink-muted">+{designs.length - shown.length}</span>}
    </span>
  );
}

/* ---------------------------------------------------------------- Editor */

function KitEditor({ id, canEdit, go }: { id: string | null; canEdit: boolean; go: (p: string) => void }) {
  const toast = useToast();
  const [saved, setSaved] = useState<AdminKit | null>(null);
  const [draft, setDraft] = useState<KitDraft | null>(id ? null : emptyDraft());
  const [slugTouched, setSlugTouched] = useState(Boolean(id));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [picker, setPicker] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const readOnly = !canEdit;

  const load = useCallback(() => {
    if (!id) return;
    setLoadError(null);
    fetchKit(id).then(
      (k) => {
        setSaved(k);
        setDraft(draftFromKit(k));
      },
      (e: unknown) => setLoadError(e instanceof ApiError && e.status === 404 ? 'This kit no longer exists.' : "The kit didn't load."),
    );
  }, [id]);
  useEffect(load, [load]);

  const errors = useMemo(() => (draft ? fieldErrors(draft) : {}), [draft]);
  const hints = useMemo(() => (draft ? kitHints(draft) : []), [draft]);
  const blocker = draft ? publishBlocker(draft) : null;
  const dirty = useMemo(() => !saved || !draft || JSON.stringify(draftToInput(draft)) !== JSON.stringify(draftToInput(draftFromKit(saved))), [saved, draft]);

  if (loadError)
    return (
      <TableCard>
        <EmptyState
          tone="error"
          icon={<AlertTriangle />}
          title={loadError}
          action={
            <span className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => go(KITS_PATH)}>
                Back to kits
              </Button>
              <Button size="sm" onClick={load}>
                Try again
              </Button>
            </span>
          }
        />
      </TableCard>
    );
  if (!draft) return <PageSkeleton label="Loading kit" />;

  const set = (patch: Partial<KitDraft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const setDesigns = (f: (list: KitDesign[]) => KitDesign[]) => setDraft((d) => (d ? { ...d, designs: f(d.designs) } : d));

  const save = async () => {
    setShowErrors(true);
    setSaveError(null);
    if (Object.keys(errors).length) return;
    if (draft.status === 'published' && blocker) {
      setSaveError(`${blocker} Save it as a draft or hidden until then.`);
      return;
    }
    setSaving(true);
    try {
      const body = draftToInput(draft);
      const k = id ? await updateKit(id, body) : await createKit(body);
      toast.show({ title: `${id ? 'Saved' : 'Created'} "${k.name}". Logged.`, tone: 'success' });
      setSaved(k);
      setDraft(draftFromKit(k));
      setShowErrors(false);
      if (!id) go(`${KITS_PATH}/${k.id}`);
    } catch (e) {
      const text = errText(e, 'Could not save the kit.');
      setSaveError(text);
      toast.show({ title: text, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const shownErrors = showErrors ? errors : {};
  const statusOptions: Array<{ value: BundleStatus; label: string }> = [
    { value: 'draft', label: 'Draft' },
    { value: 'published', label: 'Published' },
    { value: 'hidden', label: 'Hidden' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <IconButton size="sm" variant="secondary" label="Back to kits" icon={<ArrowLeft />} onClick={() => go(KITS_PATH)} />
          <h2 className="truncate font-display text-h3 font-normal text-ink">{id ? saved?.name ?? draft.name : 'New kit'}</h2>
          {saved && (
            <Badge casing="text" tone={kitStatusTone(saved.status)}>
              {statusText(saved.status)}
            </Badge>
          )}
        </div>
        {!readOnly && (
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => go(KITS_PATH)}>
              {dirty ? 'Cancel' : 'Done'}
            </Button>
            <Button size="sm" leadingIcon={<Check />} disabled={saving || (!dirty && Boolean(id))} onClick={() => void save()}>
              {saving ? 'Saving…' : id ? 'Save kit' : 'Create kit'}
            </Button>
          </div>
        )}
      </div>

      {readOnly && <Notice tone="info" title="Read only">You can view this kit. Content managers and the owner edit kits.</Notice>}
      {saveError && (
        <Notice tone="danger" role="alert" title="Not saved">
          {saveError}
        </Notice>
      )}
      {saved && saved.warnings.length > 0 && !dirty && (
        <Notice tone="warning" role="status" title="Saved with warnings">
          <ul className="list-disc space-y-0.5 pl-4">
            {saved.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Notice>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <div className="space-y-4 rounded-card border border-line/80 bg-surface p-5 shadow-e1">
          <TextField
            label="Name"
            value={draft.name}
            disabled={readOnly}
            error={shownErrors.name}
            onChange={(e) => set({ name: e.target.value, ...(slugTouched ? {} : { slug: slugify(e.target.value) }) })}
          />
          <TextField
            label="Web address (slug)"
            inputClassName="font-mono"
            hint={id ? 'Changing it breaks links already shared.' : 'Made from the name until you edit it.'}
            value={draft.slug}
            disabled={readOnly}
            error={shownErrors.slug}
            onChange={(e) => {
              setSlugTouched(true);
              set({ slug: e.target.value.toLowerCase() });
            }}
          />
          <TextArea label="Description" rows={3} hint={`${draft.description.length} / 600`} value={draft.description} disabled={readOnly} onChange={(e) => set({ description: e.target.value })} />
          <div className="space-y-1.5">
            <p className="text-small font-medium text-ink">Kind</p>
            {readOnly ? (
              <p className="text-small text-ink">{draft.kind === 'couples' ? 'Couples' : 'Group'}</p>
            ) : (
              <SegmentedControl
                label="Kind"
                size="sm"
                value={draft.kind}
                onValueChange={(v) => set({ kind: v as BundleKind })}
                options={[
                  { value: 'couples', label: 'Couples' },
                  { value: 'group', label: 'Group' },
                ]}
              />
            )}
          </div>
          {draft.kind === 'couples' && (
            <RichSelect
              size="sm"
              label="Pairing"
              hint="Mixed: designs with different pairings."
              disabled={readOnly}
              value={draft.pairing ?? MIXED}
              onValueChange={(v) => set({ pairing: v === MIXED ? null : (v as KitPairing) })}
              options={(Object.keys(PAIRING_LABELS) as Array<keyof typeof PAIRING_LABELS>).map((k) => ({ value: k, label: PAIRING_LABELS[k] }))}
            />
          )}
          <div className="grid grid-cols-2 gap-4">
            <TextField label="Sort order" inputMode="numeric" inputClassName="tabular-nums" hint="Lower shows first." value={draft.sortOrder} disabled={readOnly} error={shownErrors.sortOrder} onChange={(e) => set({ sortOrder: e.target.value.replace(/\D/g, '') })} />
            <TextField
              label="Saving override (%)"
              inputMode="numeric"
              inputClassName="tabular-nums"
              hint="Blank: use the kit tiers."
              value={draft.discountPct}
              disabled={readOnly}
              error={shownErrors.discountPct}
              onChange={(e) => set({ discountPct: e.target.value.replace(/\D/g, '') })}
            />
          </div>
          <RichSelect
            size="sm"
            label="Status"
            disabled={readOnly}
            value={draft.status}
            hint={draft.status === 'published' && blocker ? blocker : 'Published kits show in the store; hidden and draft kits do not.'}
            error={showErrors && draft.status === 'published' && blocker ? blocker : undefined}
            onValueChange={(v) => set({ status: v as BundleStatus })}
            options={statusOptions}
          />
        </div>

        <div className="space-y-4">
          <SectionTitle
            title="Designs"
            description={`${draft.designs.length} in curator order. ${kitSizeText(draft.kind, draft.designs)}`}
            action={
              !readOnly && (
                <Button size="sm" variant="secondary" leadingIcon={<Plus />} onClick={() => setPicker(true)}>
                  Add designs
                </Button>
              )
            }
          />
          {hints.length > 0 && (dirty || !saved || saved.warnings.length === 0) && (
            <Notice tone="warning" title="Check before publishing">
              <ul className="list-disc space-y-0.5 pl-4">
                {hints.map((h) => (
                  <li key={h.text}>{h.text}</li>
                ))}
              </ul>
            </Notice>
          )}
          {shownErrors.designs && <p className="text-small font-medium text-danger">{shownErrors.designs}</p>}
          <TableCard>
            {draft.designs.length === 0 ? (
              <EmptyState title="No designs yet." description="Add published couples designs. Kids designs and custom outlines can't go in kits." />
            ) : (
              <ol className="divide-y divide-line">
                {draft.designs.map((d, i) => {
                  const cutOff = draft.kind === 'couples' && draft.designs.length % 2 === 1 && i === draft.designs.length - 1;
                  return (
                    <li key={d.id} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="w-6 text-right text-micro tabular-nums text-ink-muted">{i + 1}</span>
                      <Thumb d={d} className="h-12 w-[38px]" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-small font-medium text-ink">{d.title}</span>
                        <span className="block truncate text-micro text-ink-muted">
                          {d.categorySlug || 'No category'} · {pairingLabel(d.pairing)}
                        </span>
                      </span>
                      {cutOff && (
                        <Badge casing="text" tone="warning">
                          Odd one out
                        </Badge>
                      )}
                      {draft.kind === 'couples' && draft.pairing && d.pairing !== draft.pairing && (
                        <Badge casing="text" tone="warning">
                          Pairing differs
                        </Badge>
                      )}
                      {d.status !== 'published' && (
                        <Badge casing="text" tone={designTone(d.status)}>
                          {statusText(d.status)}
                        </Badge>
                      )}
                      {!readOnly && (
                        <span className="flex shrink-0 items-center">
                          <IconButton size="sm" label={`Move ${d.title} up`} icon={<ArrowUp />} disabled={i === 0} onClick={() => setDesigns((l) => moveItem(l, i, -1))} />
                          <IconButton size="sm" label={`Move ${d.title} down`} icon={<ArrowDown />} disabled={i === draft.designs.length - 1} onClick={() => setDesigns((l) => moveItem(l, i, 1))} />
                          <IconButton size="sm" label={`Remove ${d.title}`} icon={<X />} onClick={() => setDesigns((l) => l.filter((x) => x.id !== d.id))} />
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </TableCard>
        </div>
      </div>

      {picker && <DesignPicker added={draft.designs} kitPairing={draft.kind === 'couples' ? draft.pairing : null} onAdd={(d) => setDesigns((l) => addDesigns(l, [d]))} onClose={() => setPicker(false)} />}
    </div>
  );
}

/* ---------------------------------------------------------------- Design picker */

/** Published couples designs only (BUN-8: never kids designs; the list endpoint already excludes custom outlines). */
function DesignPicker({ added, kitPairing, onAdd, onClose }: { added: KitDesign[]; kitPairing: KitPairing | null; onAdd: (d: KitDesign) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<{ items: AdminDesignRow[]; total: number; pageSize: number } | null>(null);
  const [error, setError] = useState(false);
  const addedIds = useMemo(() => new Set(added.map((d) => d.id)), [added]);

  useEffect(() => {
    const t = setTimeout(() => {
      setTerm(q.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    let live = true;
    setError(false);
    fetchDesigns({ collection: 'couples', status: 'published', q: term || undefined, page, pageSize: 24 }).then(
      (r) => live && setRows(r),
      () => live && setError(true),
    );
    return () => {
      live = false;
    };
  }, [term, page]);

  const pages = rows ? Math.max(1, Math.ceil(rows.total / rows.pageSize)) : 1;
  return (
    <Dialog
      open
      size="lg"
      title="Add designs"
      description="Published couples designs. Added designs go to the end of the list."
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="space-y-3 pb-2">
        <TextField label="Search designs" hideLabel prefix={<Search />} placeholder="Title, slug or tag" autoFocus value={q} onChange={(e) => setQ(e.target.value)} />
        {error && <Notice tone="danger" title="Designs didn't load." />}
        {!error && !rows && <p className="py-6 text-center text-small text-ink-muted">Loading designs…</p>}
        {rows && rows.items.length === 0 && <EmptyState title="No published couples designs match." />}
        {rows && rows.items.length > 0 && (
          <ul className="max-h-[50vh] divide-y divide-line overflow-y-auto rounded-card border border-line">
            {rows.items.map((r) => {
              const isAdded = addedIds.has(r.id);
              const mismatch = kitPairing !== null && r.pairing !== kitPairing;
              return (
                <li key={r.id} className="flex items-center gap-3 px-3 py-2">
                  <Thumb d={r} className="h-12 w-[38px]" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-small font-medium text-ink">{r.title}</span>
                    <span className="block truncate text-micro text-ink-muted">
                      {r.category ?? 'No category'} · {pairingLabel(r.pairing)}
                    </span>
                  </span>
                  {mismatch && (
                    <Badge casing="text" tone="warning">
                      Pairing differs
                    </Badge>
                  )}
                  <Button size="sm" variant={isAdded ? 'ghost' : 'secondary'} leadingIcon={isAdded ? <Check /> : <Plus />} disabled={isAdded} onClick={() => onAdd(designFromRow(r))}>
                    {isAdded ? 'Added' : 'Add'}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        {rows && pages > 1 && (
          <div className="flex items-center justify-between text-small text-ink-muted">
            <span>
              Page <span className="tabular-nums text-ink">{page}</span> of <span className="tabular-nums text-ink">{pages}</span> · <span className="tabular-nums text-ink">{rows.total}</span> designs
            </span>
            <span className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </span>
          </div>
        )}
      </div>
    </Dialog>
  );
}
