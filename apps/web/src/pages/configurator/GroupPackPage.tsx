import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import type { DesignSummary, QuoteResponse } from '@bb/contracts';
import { Badge, Button, Card, Chip, OptionCard, OptionGroup, QuantityStepper } from '@bb/ui';
import { commerceApi, useCart, usePageTitle } from '../../lib/commerce';
import { HttpError } from '../../lib/http';

interface PackDesign {
  id: string;
  slug: string;
  title: string;
  audience: string;
  copies: number;
}

const MAX_PEOPLE = 30;
const MAX_DESIGNS = 6;

/**
 * Group pack builder (CFG-7, flows/group-pack.md): head count, one design or a mix (copies add up to the head
 * count), size / medium / kit, shared supplies sized to the head count (one set per 2 people). Options, reasons and
 * tiers come from the quote API on the first design; the pack total is priced by the cart (server).
 * CFG-6: a mix with a kids design only offers kids-safe media (the quote of the kids design decides).
 */
export function GroupPackPage() {
  usePageTitle('Build a group pack');
  const navigate = useNavigate();
  const setCart = useCart((s) => s.set);
  const [params] = useSearchParams();
  const [people, setPeople] = useState(Math.min(MAX_PEOPLE, Math.max(2, Number(params.get('people')) || 8)));
  const [designs, setDesigns] = useState<PackDesign[]>([]);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<DesignSummary[]>([]);
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [sizeId, setSizeId] = useState<string | null>(null);
  const [mediumId, setMediumId] = useState<string | null>(null);
  const [kitType, setKitType] = useState<'outline_only' | 'full_kit'>('full_kit');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Pre-fill from ?d=slug (design page "Build a group pack" link).
  useEffect(() => {
    const slug = params.get('d')?.split(':')[0];
    if (!slug) return;
    fetch(`/api/catalog/designs/${encodeURIComponent(slug)}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: DesignSummary | null) => d && setDesigns([{ id: d.id, slug: d.slug, title: d.title, audience: d.audience, copies: people }]))
      .catch(() => undefined);
  }, []);

  // Options from the strictest design (kids first, CFG-6).
  const anchor = useMemo(() => designs.find((d) => d.audience === 'kids') ?? designs[0], [designs]);
  useEffect(() => {
    if (!anchor) return setQuote(null);
    commerceApi.quote(anchor.id, { sizeId: sizeId ?? undefined, mediumId: mediumId ?? undefined, kitType, copies: Math.min(people, MAX_PEOPLE), touched: mediumId ? 'medium' : undefined }).then((q) => {
      setQuote(q);
      setSizeId(q.selection.sizeId);
      setMediumId(q.selection.mediumId);
    }, (e: Error) => setError(e.message));
  }, [anchor?.id, sizeId, mediumId, kitType, people]);

  const search = async () => {
    const r = await fetch(`/api/catalog/designs?q=${encodeURIComponent(query)}&pageSize=12`, { credentials: 'include' });
    if (r.ok) setResults(((await r.json()) as { items: DesignSummary[] }).items);
  };

  const total = designs.reduce((n, d) => n + d.copies, 0);
  const balanced = total === people;
  const setPeopleBalanced = (n: number) => {
    setPeople(n);
    if (designs.length === 1) setDesigns([{ ...designs[0], copies: n }]);
  };
  const addDesign = (d: DesignSummary) => {
    if (designs.some((x) => x.id === d.id) || designs.length >= MAX_DESIGNS) return;
    const next = [...designs, { id: d.id, slug: d.slug, title: d.title, audience: d.audience, copies: 1 }];
    // Spread the head count evenly; the first designs take the remainder.
    const each = Math.floor(people / next.length);
    const extra = people % next.length;
    setDesigns(next.map((x, i) => ({ ...x, copies: Math.max(1, each + (i < extra ? 1 : 0)) })));
    setResults([]);
    setQuery('');
  };

  const addToCart = async () => {
    if (!sizeId || !mediumId) return;
    setBusy(true);
    setError(null);
    try {
      setCart(await commerceApi.groupPack({ headCount: people, sizeId, mediumId, kitType, supplySet: kitType === 'full_kit' ? (quote?.selection.supplySet ?? 12) : null, designs: designs.map((d) => ({ designId: d.id, copies: d.copies })), destination: 0 }));
      navigate('/cart');
    } catch (e) {
      if (e instanceof HttpError && e.code === 'events_form_required') navigate(`/groups/events?people=${people}`);
      else setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 pb-28">
      <h1 className="font-display text-h1">Build a group pack</h1>

      <Card padding="lg" as="section" className="space-y-3">
        <h2 className="font-display text-h3">1. How many people are painting?</h2>
        <QuantityStepper label="People" value={people} min={2} max={MAX_PEOPLE} onChange={setPeopleBalanced} hint="Include yourself." onExceedMax={(n) => navigate(`/groups/events?people=${n}`)} maxReason={<>More than {MAX_PEOPLE}? <Link to={`/groups/events?people=${people}`}>Tell us about your event</Link>.</>} />
        <div className="flex flex-wrap gap-2">
          {[6, 8, 12, 20, 30].map((n) => (
            <Chip key={n} selected={people === n} onClick={() => setPeopleBalanced(n)}>
              {String(n)}
            </Chip>
          ))}
        </div>
        {quote?.volumeTier && <Badge tone="success">{quote.volumeTier.pct}% off prints ({quote.volumeTier.from}–{quote.volumeTier.to ?? MAX_PEOPLE} people)</Badge>}
        {quote?.nextTier && quote.nextTier.from - people <= 4 && <p className="text-small text-ink-muted">{quote.nextTier.from - people} more people and prints are {quote.nextTier.pct}% off.</p>}
        {!quote?.volumeTier && <p className="text-small text-ink-muted">Group prices start at 6 people.</p>}
      </Card>

      <Card padding="lg" as="section" className="space-y-3">
        <h2 className="font-display text-h3">2. Which designs?</h2>
        <ul className="space-y-2">
          {designs.map((d, i) => (
            <li key={d.id} className="flex items-center justify-between gap-3">
              <span>
                {d.title} {d.audience === 'kids' && <Badge tone="info">Kids</Badge>}
              </span>
              <span className="flex items-center gap-2">
                <QuantityStepper label={`Sheets of ${d.title}`} hideLabel size="sm" value={d.copies} min={1} max={people} onChange={(n) => setDesigns(designs.map((x, j) => (j === i ? { ...x, copies: n } : x)))} />
                <Button size="sm" variant="ghost" aria-label={`Remove ${d.title}`} onClick={() => setDesigns(designs.filter((_, j) => j !== i))}>
                  <Trash2 aria-hidden className="h-4 w-4" />
                </Button>
              </span>
            </li>
          ))}
        </ul>
        {designs.length > 0 && !balanced && <p role="status" className="text-small text-warning">Sheets add up to {total}; make them {people}, one per person.</p>}
        {designs.length < MAX_DESIGNS && (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void search();
            }}
          >
            <label htmlFor="pack-search" className="sr-only">Find a design</label>
            <input id="pack-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a design" className="min-h-tap flex-1 rounded-control border border-line-strong bg-surface px-4" />
            <Button type="submit" variant="secondary">Search</Button>
          </form>
        )}
        {results.length > 0 && (
          <ul className="grid gap-2 md:grid-cols-2">
            {results.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => addDesign(r)} className="w-full rounded-card border border-line p-3 text-left hover:bg-surface-2">
                  {r.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {quote && (
        <Card padding="lg" as="section" className="space-y-4">
          <h2 className="font-display text-h3">3. Kit</h2>
          <OptionGroup legend="Size" value={sizeId} onChange={setSizeId} layout="grid" columns={4} note={quote.sizeHint ?? undefined}>
            {quote.options.size.map((o) => <OptionCard key={o.value} value={o.value} title={o.label} disabled={!o.allowed} disabledReason={o.reason ?? undefined} />)}
          </OptionGroup>
          <OptionGroup legend="Medium" value={mediumId} onChange={setMediumId} layout="stack" variant="row" note={designs.some((d) => d.audience === 'kids') ? 'Kids designs in the pack mean washable, kids-safe supplies for everyone.' : undefined}>
            {quote.options.medium.map((o) => <OptionCard key={o.value} value={o.value} title={o.label} meta={o.meta ?? undefined} disabled={!o.allowed} disabledReason={o.reason ?? undefined} />)}
          </OptionGroup>
          <OptionGroup legend="4. Supplies" value={kitType} onChange={(v) => setKitType(v as 'outline_only' | 'full_kit')} layout="row">
            <OptionCard value="full_kit" title="Shared supplies" description={`${Math.ceil(people / 2)} sets, one per 2 people`} />
            <OptionCard value="outline_only" title="Outlines only" description="Bring your own supplies" />
          </OptionGroup>
        </Card>
      )}

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg p-3 md:static md:border-0 md:p-0">
        <Button size="lg" fullWidth disabled={!balanced || designs.length === 0 || !quote || busy} loading={busy} onClick={() => void addToCart()}>
          Add pack to cart
        </Button>
      </div>
      {error && <p role="alert" className="text-small text-danger">{error}</p>}
    </div>
  );
}
