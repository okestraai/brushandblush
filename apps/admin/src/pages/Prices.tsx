import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, MoreHorizontal, Plus, TicketPercent } from 'lucide-react';
import { Badge, Button, DropdownMenu, EmptyState, IconButton, RichSelect, cn, formatCents, useToast } from '@bb/ui';
import { ApiError, createPromo, patchPrice, priceList, promos, setPromoActive, type PriceList, type Promo } from '../api';
import { centsToInput, inputToCents } from '../lib/format';
import { PageHeader, PageSkeleton, SectionTitle, Table, TableCard, Td, TextField, Th, checkboxClass, fieldBase, rowClass } from '../ui/kit';

/** ADM-6 prices (commerce's /api/pricing/admin) and promo codes. All money is integer cents; inputs are dollars. */
export function PricesPage() {
  const toast = useToast();
  const [list, setList] = useState<PriceList | null>(null);
  const [codes, setCodes] = useState<Promo[]>([]);
  const [error, setError] = useState(false);
  const load = useCallback(() => {
    setError(false);
    priceList().then(setList, () => setError(true));
    promos().then(setCodes, () => undefined);
  }, []);
  useEffect(load, [load]);

  const save = async (kind: 'sizes' | 'mediums' | 'supplies', id: string, field: string, text: string) => {
    const cents = inputToCents(text);
    if (cents === null) return toast.show({ title: 'Enter an amount like 12.50', tone: 'error' });
    try {
      await patchPrice(kind, id, { [field]: cents });
      toast.show({ title: `Saved ${formatCents(cents)}. Logged.`, tone: 'success' });
      load();
    } catch (e) {
      toast.show({ title: e instanceof ApiError ? e.message : 'Could not save', tone: 'error' });
    }
  };

  if (error)
    return (
      <TableCard>
        <EmptyState tone="error" icon={<AlertTriangle />} title="Prices didn't load." action={<Button size="sm" onClick={load}>Try again</Button>} />
      </TableCard>
    );
  if (!list) return <PageSkeleton label="Loading prices" />;
  return (
    <section className="space-y-10">
      <PageHeader title="Prices and promo codes" description="Prices save when you leave a field. Every change is logged and shows in the store at once." />
      <div className="grid gap-10 2xl:grid-cols-2">
        <PriceTable
          title="Sizes"
          description="Base price per sheet, each extra copy, and the digital download."
          rows={list.sizes.map((s) => ({ id: s.id, name: s.label, sub: s.code, fields: { basePriceCents: s.basePriceCents, additionalCopyCents: s.additionalCopyCents, downloadPriceCents: s.downloadPriceCents } }))}
          labels={{ basePriceCents: 'Base price', additionalCopyCents: 'Each extra copy', downloadPriceCents: 'Download' }}
          onSave={(id, f, v) => void save('sizes', id, f, v)}
        />
        <div className="space-y-10">
          <PriceTable title="Mediums" description="Added to the size price." rows={list.mediums.map((m) => ({ id: m.id, name: m.name, fields: { surchargeCents: m.surchargeCents } }))} labels={{ surchargeCents: 'Surcharge' }} onSave={(id, f, v) => void save('mediums', id, f, v)} />
          <PriceTable
            title="Supplies"
            description="Paint and pencil sets sold with kits."
            rows={list.supplies.map((x) => ({ id: x.id, name: x.name, sub: x.sku, inactive: !x.active, fields: { priceCents: x.priceCents } }))}
            labels={{ priceCents: 'Price' }}
            onSave={(id, f, v) => void save('supplies', id, f, v)}
          />
        </div>
      </div>
      <PromoSection codes={codes} reload={load} />
    </section>
  );
}

function PriceTable({ title, description, rows, labels, onSave }: { title: string; description: string; rows: Array<{ id: string; name: string; sub?: string; inactive?: boolean; fields: Record<string, number> }>; labels: Record<string, string>; onSave: (id: string, field: string, value: string) => void }) {
  return (
    <section>
      <SectionTitle title={title} description={description} />
      <TableCard className="mt-4">
        <Table>
          <thead>
            <tr>
              <Th stick={false}>Item</Th>
              {Object.values(labels).map((l) => (
                <Th key={l} numeric stick={false}>
                  {l}
                </Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={rowClass}>
                <Td>
                  <span className="flex items-center gap-2">
                    <span className="font-medium">{r.name}</span>
                    {r.inactive && (
                      <Badge casing="text" tone="neutral">
                        Inactive
                      </Badge>
                    )}
                  </span>
                  {r.sub && <span className="block font-mono text-micro text-ink-muted">{r.sub}</span>}
                </Td>
                {Object.keys(labels).map((f) => (
                  <Td key={f} numeric className="py-2">
                    <label className="sr-only" htmlFor={`${r.id}-${f}`}>{`${labels[f]} for ${r.name}${r.sub ? ` (${r.sub})` : ''}`}</label>
                    <span className="relative ml-auto inline-block">
                      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-small text-ink-muted">
                        $
                      </span>
                      <input
                        id={`${r.id}-${f}`}
                        defaultValue={centsToInput(r.fields[f])}
                        inputMode="decimal"
                        className={cn(fieldBase, 'min-h-[36px] w-28 pl-6 text-right text-small tabular-nums')}
                        onBlur={(e) => {
                          if (inputToCents(e.target.value) !== r.fields[f]) onSave(r.id, f, e.target.value);
                        }}
                      />
                    </span>
                  </Td>
                ))}
              </tr>
            ))}
          </tbody>
        </Table>
      </TableCard>
    </section>
  );
}

function PromoSection({ codes, reload }: { codes: Promo[]; reload: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ code: '', type: 'percent', value: '', minimum: '0', maxUses: '', expiresAt: '', singleUsePerCustomer: false });
  const submit = async () => {
    const value = form.type === 'fixed_amount' ? inputToCents(form.value) : form.type === 'free_shipping' ? 0 : Number(form.value);
    const minimumCents = inputToCents(form.minimum);
    if (value === null || !Number.isInteger(value) || minimumCents === null) return toast.show({ title: 'Check the value and minimum', tone: 'error' });
    try {
      await createPromo({
        code: form.code.toUpperCase(),
        type: form.type as 'percent',
        value,
        minimumCents,
        maxUses: form.maxUses ? Number(form.maxUses) : null,
        expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
        singleUsePerCustomer: form.singleUsePerCustomer,
      });
      toast.show({ title: `Created ${form.code.toUpperCase()}. Logged.`, tone: 'success' });
      setForm({ ...form, code: '', value: '' });
      reload();
    } catch (e) {
      toast.show({ title: e instanceof ApiError ? e.message : 'Could not create the code', tone: 'error' });
    }
  };
  const toggle = (p: Promo) =>
    void setPromoActive(p.id, !p.active).then(
      () => reload(),
      (e: unknown) => toast.show({ title: e instanceof ApiError ? e.message : 'Failed', tone: 'error' }),
    );
  const valueText = (p: Promo) => (p.type === 'percent' ? `${p.value}% off` : p.type === 'fixed_amount' ? `${formatCents(p.value)} off` : 'Free shipping');
  return (
    <section className="space-y-4">
      <SectionTitle title="Promo codes" description="Codes are case-insensitive; shoppers enter them at checkout." />
      <div className="rounded-card border border-line/80 bg-surface shadow-e1">
        <div className="flex items-center gap-2 border-b border-line px-5 py-3">
          <TicketPercent aria-hidden className="h-4 w-4 text-primary" />
          <h3 className="text-small font-semibold">New code</h3>
        </div>
        <div className="grid gap-4 px-5 py-5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          <TextField label="Code" inputClassName="uppercase tracking-wide" hint="At least 3 characters." value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
          <RichSelect size="sm" label="Type" value={form.type} onValueChange={(v) => setForm({ ...form, type: v })} options={[{ value: 'percent', label: 'Percent' }, { value: 'fixed_amount', label: 'Fixed amount' }, { value: 'free_shipping', label: 'Free shipping' }]} />
          {form.type !== 'free_shipping' ? (
            <TextField label={form.type === 'percent' ? 'Percent (1-100)' : 'Amount ($)'} prefix={form.type === 'percent' ? '%' : '$'} inputClassName="tabular-nums" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
          ) : (
            <div aria-hidden />
          )}
          <TextField label="Minimum ($)" prefix="$" inputClassName="tabular-nums" hint="0 for no minimum." value={form.minimum} onChange={(e) => setForm({ ...form, minimum: e.target.value })} />
          <TextField label="Max uses" inputClassName="tabular-nums" hint="Empty for unlimited." value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value.replace(/\D/g, '') })} />
          <TextField type="datetime-local" label="Expires" hint="Empty for never." value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} />
          <div className="flex flex-col justify-between gap-3">
            <label className="mt-7 flex items-center gap-2 text-small text-ink">
              <input type="checkbox" className={checkboxClass} checked={form.singleUsePerCustomer} onChange={(e) => setForm({ ...form, singleUsePerCustomer: e.target.checked })} /> Once per customer
            </label>
          </div>
        </div>
        <div className="flex justify-end border-t border-line px-5 py-3">
          <Button size="sm" leadingIcon={<Plus />} disabled={form.code.length < 3} onClick={() => void submit()}>
            Create
          </Button>
        </div>
      </div>

      <TableCard>
        <Table>
          <thead>
            <tr>
              <Th>Code</Th>
              <Th>Value</Th>
              <Th numeric>Minimum</Th>
              <Th numeric>Uses</Th>
              <Th numeric>Expires</Th>
              <Th>Status</Th>
              <Th className="w-14">
                <span className="sr-only">Actions</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {codes.length === 0 && (
              <tr>
                <Td colSpan={7} className="border-t-0 py-10 text-center text-ink-muted">
                  No promo codes yet.
                </Td>
              </tr>
            )}
            {codes.map((p) => (
              <tr key={p.id} className={rowClass}>
                <Td className="font-mono font-medium tracking-wide">{p.code}</Td>
                <Td>{valueText(p)}</Td>
                <Td numeric>{formatCents(p.minimumCents ?? 0)}</Td>
                <Td numeric>
                  {p.usesCount}
                  {p.maxUses ? <span className="text-ink-muted"> / {p.maxUses}</span> : ''}
                </Td>
                <Td numeric className="text-ink-muted">
                  {p.expiresAt ? new Date(p.expiresAt).toLocaleDateString() : 'Never'}
                </Td>
                <Td>
                  {p.active ? (
                    <Badge casing="text" tone="success">
                      Active
                    </Badge>
                  ) : (
                    <Badge casing="text">Off</Badge>
                  )}
                </Td>
                <Td className="text-right">
                  <DropdownMenu trigger={<IconButton size="sm" label={`Actions for ${p.code}`} icon={<MoreHorizontal />} />} items={[{ label: p.active ? 'Switch off' : 'Switch on', onSelect: () => toggle(p) }]} />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableCard>
    </section>
  );
}
