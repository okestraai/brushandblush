import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, EmptyState, Select, formatCents, useToast } from '@bb/ui';
import { ApiError, createPromo, patchPrice, priceList, promos, setPromoActive, type PriceList, type Promo } from '../api';
import { centsToInput, inputToCents } from '../lib/format';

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
      toast.show({ title: `Saved ${formatCents(cents)}. Logged.` });
      load();
    } catch (e) {
      toast.show({ title: e instanceof ApiError ? e.message : 'Could not save', tone: 'error' });
    }
  };

  if (error) return <EmptyState tone="error" title="Prices didn't load." action={<Button size="sm" onClick={load}>Try again</Button>} />;
  if (!list) return <p className="text-ink-muted">Loading…</p>;
  return (
    <section className="space-y-6">
      <h1 className="font-display text-2xl">Prices and promo codes</h1>
      <PriceTable
        title="Sizes"
        rows={list.sizes.map((s) => ({ id: s.id, name: `${s.label} (${s.code})`, fields: { basePriceCents: s.basePriceCents, additionalCopyCents: s.additionalCopyCents, downloadPriceCents: s.downloadPriceCents } }))}
        labels={{ basePriceCents: 'Base price', additionalCopyCents: 'Each extra copy', downloadPriceCents: 'Download' }}
        onSave={(id, f, v) => void save('sizes', id, f, v)}
      />
      <PriceTable title="Mediums" rows={list.mediums.map((m) => ({ id: m.id, name: m.name, fields: { surchargeCents: m.surchargeCents } }))} labels={{ surchargeCents: 'Surcharge' }} onSave={(id, f, v) => void save('mediums', id, f, v)} />
      <PriceTable title="Supplies" rows={list.supplies.map((x) => ({ id: x.id, name: `${x.name} (${x.sku})${x.active ? '' : ' · inactive'}`, fields: { priceCents: x.priceCents } }))} labels={{ priceCents: 'Price' }} onSave={(id, f, v) => void save('supplies', id, f, v)} />
      <PromoSection codes={codes} reload={load} />
    </section>
  );
}

function PriceTable({ title, rows, labels, onSave }: { title: string; rows: Array<{ id: string; name: string; fields: Record<string, number> }>; labels: Record<string, string>; onSave: (id: string, field: string, value: string) => void }) {
  return (
    <div>
      <h2 className="font-display text-lg mb-2">{title}</h2>
      <table className="w-full text-sm bg-surface rounded-xl border border-line">
        <thead className="text-left text-ink-muted">
          <tr>
            <th className="p-2">Item</th>
            {Object.values(labels).map((l) => (
              <th key={l}>{l}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-line">
              <td className="p-2">{r.name}</td>
              {Object.keys(labels).map((f) => (
                <td key={f}>
                  <label className="sr-only" htmlFor={`${r.id}-${f}`}>{`${labels[f]} for ${r.name}`}</label>
                  <span className="text-ink-muted">$</span>
                  <input
                    id={`${r.id}-${f}`}
                    defaultValue={centsToInput(r.fields[f])}
                    inputMode="decimal"
                    className="w-24 h-8 rounded border border-line-strong px-2 ml-1"
                    onBlur={(e) => {
                      if (inputToCents(e.target.value) !== r.fields[f]) onSave(r.id, f, e.target.value);
                    }}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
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
      toast.show({ title: `Created ${form.code.toUpperCase()}. Logged.` });
      setForm({ ...form, code: '', value: '' });
      reload();
    } catch (e) {
      toast.show({ title: e instanceof ApiError ? e.message : 'Could not create the code', tone: 'error' });
    }
  };
  const valueText = (p: Promo) => (p.type === 'percent' ? `${p.value}% off` : p.type === 'fixed_amount' ? `${formatCents(p.value)} off` : 'Free shipping');
  return (
    <div>
      <h2 className="font-display text-lg mb-2">Promo codes</h2>
      <div className="flex flex-wrap gap-2 items-end text-sm bg-surface border border-line rounded-xl p-3">
        <label className="font-medium">
          Code
          <input className="block mt-1 h-10 w-36 rounded-lg border border-line-strong px-3 uppercase" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
        </label>
        <Select label="Type" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} options={[{ value: 'percent', label: 'Percent' }, { value: 'fixed_amount', label: 'Fixed amount' }, { value: 'free_shipping', label: 'Free shipping' }]} />
        {form.type !== 'free_shipping' && (
          <label className="font-medium">
            {form.type === 'percent' ? 'Percent (1-100)' : 'Amount ($)'}
            <input className="block mt-1 h-10 w-24 rounded-lg border border-line-strong px-3" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
          </label>
        )}
        <label className="font-medium">
          Minimum ($)
          <input className="block mt-1 h-10 w-24 rounded-lg border border-line-strong px-3" value={form.minimum} onChange={(e) => setForm({ ...form, minimum: e.target.value })} />
        </label>
        <label className="font-medium">
          Max uses
          <input className="block mt-1 h-10 w-20 rounded-lg border border-line-strong px-3" value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value.replace(/\D/g, '') })} />
        </label>
        <label className="font-medium">
          Expires
          <input type="datetime-local" className="block mt-1 h-10 rounded-lg border border-line-strong px-3" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} />
        </label>
        <label className="flex items-center gap-1 pb-2">
          <input type="checkbox" checked={form.singleUsePerCustomer} onChange={(e) => setForm({ ...form, singleUsePerCustomer: e.target.checked })} /> Once per customer
        </label>
        <Button disabled={form.code.length < 3} onClick={() => void submit()}>
          Create
        </Button>
      </div>
      <table className="mt-2 w-full text-sm bg-surface rounded-xl border border-line">
        <thead className="text-left text-ink-muted">
          <tr>
            <th className="p-2">Code</th>
            <th>Value</th>
            <th>Minimum</th>
            <th>Uses</th>
            <th>Expires</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {codes.map((p) => (
            <tr key={p.id} className="border-t border-line">
              <td className="p-2 font-mono">{p.code}</td>
              <td>{valueText(p)}</td>
              <td>{formatCents(p.minimumCents ?? 0)}</td>
              <td>
                {p.usesCount}
                {p.maxUses ? ` / ${p.maxUses}` : ''}
              </td>
              <td>{p.expiresAt ? new Date(p.expiresAt).toLocaleDateString() : 'Never'}</td>
              <td>{p.active ? <Badge tone="success">Active</Badge> : <Badge>Off</Badge>}</td>
              <td className="text-right p-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    void setPromoActive(p.id, !p.active).then(
                      () => reload(),
                      (e: unknown) => toast.show({ title: e instanceof ApiError ? e.message : 'Failed', tone: 'error' }),
                    )
                  }
                >
                  {p.active ? 'Switch off' : 'Switch on'}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
