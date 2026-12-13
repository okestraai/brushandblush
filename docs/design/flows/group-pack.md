# Flow: group pack builder (CFG-7)

Head count → one design for everyone or a mix → size, medium, kit → shared supplies sized to the head count →
add the pack to the cart. Above the limit → events enquiry.

**Copies model (DECISIONS 2026-12-13):** formats are gone. A group pack is the **copies** control at higher numbers:
one sheet per person, volume discount on outline prints (6–11 sheets 10% off, 12–19 15%, 20–30 20%; `docs/pricing.md`),
shared supplies one set per 2 people. A single design at 6+ copies on the design page already gets the group price;
the builder adds what the design page can't do: **a mix of designs** and shared supplies sized across the mix.

**Goal:** a host (bridal shower, birthday, team night) buys kits for up to 30 people in one go, without adding
the same design eight times and guessing how many paint sets to buy.
**Success measure:** median time from `group_pack_start` to `add_to_cart` < 3 minutes; share of packs using shared
supplies; events redirects per week.

**Entry points:** `/groups` landing hero *Build a group pack*; each `/groups/:occasion` page; on any design page at
6+ copies, the line "Mixing designs? *Build a group pack*" under the copies stepper (pre-fills that design and count,
purchase.md §3.1a).

Requirements: CFG-7, CFG-1..3, CFG-5, CFG-6, STO-2, STO-5, ANA-1. Edge cases: EC-CART-06 (G-22).
Wireframe: [../wireframes/group-pack.html](../wireframes/group-pack.html). Switch: `GROUP_PACKS_ENABLED`.

---

## 1. Limits (settings, never hard-coded)

| Setting (requested) | Default | Use |
|---|---|---|
| `GROUP_PACK_MIN_HEADCOUNT` | 2 | A mix needs at least 2 sheets; volume pricing starts at 6 (from the quote, not this setting) |
| `GROUP_PACK_MAX_HEADCOUNT` | 30 | Above this → events form (G-22: matches PRD §2 "6 to 30 sheets") |
| `GROUP_PACK_MAX_DESIGNS` | 6 | Most designs in a mix |
| `CART_MAX_SHEETS` | 60 | Cart-wide cap (G-22); a pack that would cross it gets the events message |

The design-page copies stepper uses the same max (30 per line). The supply ratio (one set per 2 people) and the volume tier
come from the quote API, so the UI just renders them.

---

## 2. Route and layout

`/groups/pack` (query keeps state: `?people=8&mode=mix&d=slugA:4&d=slugB:4&size=8x10&medium=watercolour&kit=full_kit&supplies=shared`),
one page with four numbered sections, each collapsing to a one-line summary once valid (same pattern as checkout).
Sticky bottom bar on mobile: per-person price, total and *Add pack to cart*. Desktop: sections left, summary right.

A `Stepper` across the top: **People · Designs · Kit · Supplies** (desktop labelled row, mobile "2 of 4 · Designs").

### Section 1: How many people? (`group_pack_headcount`)

`QuantityStepper` (−/+ buttons 44 px, typed input `inputmode="numeric"`), min 2, max 30, default 8, plus quick
chips **6 · 8 · 12 · 20 · 30** (the tier edges). Under the stepper, from the quote: `Badge tone="success"` "10% off prints
(6–11 people)" and the next tier as a nudge: "4 more people and prints are 15% off." (only when the next tier is ≤ 4 away). Label "How many people are painting?", hint "Include yourself."

| Case | Behaviour / copy |
|---|---|
| Below 6 | Allowed; no group discount. Hint: "Group prices start at 6 people." |
| Above 30 (typed, or + at 30) | + disables at 30 with `aria-describedby` reason; typing 31+ shows `Card tone="highlight"`: "**More than 30 people?** We'll put together an events order with bulk pricing." *Tell us about your event* → `/groups/events?people={n}` (`group_pack_events_redirect`). *Add pack* stays disabled with the same reason |
| Change after a mix is set | Counts re-balance only if the mix total no longer fits (see §3); announced |

### Section 2: Which designs? (`group_pack_mode`)

`OptionGroup layout="row"`: **One design for everyone** · **A mix of designs**.

**One design:** a design picker. If the builder opened from a design page, that design is pre-filled as a compact
`DesignTile` with *Change*. Otherwise *Choose a design* opens a full-height `Sheet` with search and the Groups
listing (occasion chips), tiles with an *Add* button. One tap returns.

**A mix:** list of chosen designs, each row = compact tile + title + `QuantityStepper` for how many people get it
(min 1). Header counter, polite live: "**6 of 8 people** have a design" → when equal: "Everyone has a design ✓".
- *Add a design* opens the same picker sheet (disabled at 6 designs: "Up to 6 designs in one pack.").
- *Split evenly* link redistributes (8 people, 3 designs → 3/3/2, remainder to the top rows).
- New designs added to a full mix take 1 from the largest row, announced: "Moved 1 person from Sunset pier walk."
- Removing a design returns its people to "unassigned".
- Over-assigned (counts > head count) can't happen: + disables on rows when the total equals the head count.

**Audience (owner rule M34-F01, DECISIONS 2026-12-13):** a pack **may mix kids and couples designs** (a family party).
The picker still never shows one mixed grid (CAT-7): it has two tabs, **For two and groups** · **For little artists**, and
the pack list groups rows under the same two headings. Every kids row is forced to washable, kids-safe supplies (CFG-6):
the row shows "Washable supplies" and acrylic is disabled for it with the API reason "Not offered for kids — we use
washable supplies". Shared sets are quoted per supply type by the server (a kids washable set is never shared with a
non-washable one); the "What's in the box" list shows each set with its name, e.g. "2 washable watercolour sets".

### Section 3: Kit for everyone

The same configurator controls as the design page (purchase.md §3), applied to every sheet so supplies can be shared:
- **Delivery:** *Outline only* · *Full kit*. **Download is shown disabled** with reason "Group packs ship printed
  sheets. For files, buy a download per design." (CFG-2: visible with a reason).
- **Size:** sizes valid for **every** design in the pack; others disabled with "Not available for {design}".
- **Medium:** the paper/canvas line (CFG-1) as usual; invalid combos disabled with the API reason.
- **Copies:** fixed by the head count, shown as a static line "One sheet per person ({n} sheets)".

### Section 4: Supplies (full kit only)

`OptionGroup layout="stack"`:

| Option | Title | Description (from API) | Price |
|---|---|---|---|
| `shared` (default) | Shared at the table | "{4} watercolour sets, one per 2 people. Brushes and colour guides for everyone." | per-pack price |
| `each` | One set each | "{8} watercolour sets, one per person." | per-pack price |

Under it, "What's in the box" list (live): `8 printed sheets, 8×10` · `4 watercolour sets` ·
`8 brushes` · `8 colour guides` · `4 how-to cards`. Every number comes from the quote.

Supply set size (12 / 24) as a `Select` if the medium has both.

### Price and summary (bottom bar / right column)

`PriceTag live` total + "{$X} per person" + savings line when the API returns it: "Group price: 10% off prints, saves $X."
(from the quote). Never compute savings client-side.

*Add pack to cart* (primary). Disabled reasons, announced and shown above the button:
"Choose a design" · "Assign 2 more people" · "Choose a size that works for every design" · "More than 30 people? Tell us about your event."

---

## 3. In the cart

One parent line, expandable:

> **Group pack · 8 people** · Full kit · 8×10 · Watercolour · Shared supplies — $XXX
> ▸ Sunset pier walk × 4 · Kitchen slow dance × 4 · 2 watercolour sets · 8 brushes
> *Edit pack* · *Remove*

- Quantity of the pack line is fixed at 1 (no stepper). *Edit pack* reopens `/groups/pack` with the line's state; saving
  replaces the line (no duplicate).
- The CFG-5 de-dup prompt does not apply inside a pack (the pack already decided); it can still apply between a
  pack and a separate single kit using the same medium.
- Line states (retired design, sold-out supplies, price changed: CHK-8) show on the child row with the usual copy; a
  retired design in a pack: "Sunset pier walk is no longer available. *Edit pack* to swap it."
- Two-address shipping: a pack ships to **one** address as a whole (see gifting-and-two-addresses.md §3).

---

## 4. Events enquiry `/groups/events`

Heading: **Planning something bigger?** · "Tell us about your event and we'll reply within one business day with
options and bulk pricing."

Fields: Your name · Email · Phone (optional, "only if you'd like a call") · Event date (date input) · Number of
people (pre-filled from the builder) · Occasion (`Select`: Wedding or shower, Birthday, Team or work event, School or
club, Other) · Anything else? (textarea, 1,000 chars).
Submit: *Send enquiry* (`events_enquiry_submit`, properties: `people_band`, `occasion`; never name/email).
Success: "Thanks, {first name}. We'll be in touch by {next business day}." *Keep browsing*.
Errors: field-level; send failure: "That didn't send. Your answers are saved here — try again."

Data goes to the admin (support inbox / order notes); contract request in `tasks/todo.md`.

---

## 5. States (STO-5)

| Part | Loading | Empty | Error |
|---|---|---|---|
| Picker sheet | `DesignTileSkeleton` × 6 | "No designs match. *Clear search*" | `EmptyState tone="error"` *Try again* |
| Quote / price | `PriceTag pending` (old price dimmed) | — | "Couldn't update the price. *Try again*"; *Add pack* disabled |
| Builder with retired design in URL | Row shows "No longer available" with *Remove* | — | — |
| Switch off | `/groups/pack` redirects to `/groups`; entry links hidden | — | — |

## 6. Analytics

`group_pack_start` (`source`: `groups`\|`occasion`\|`design`\|`cart`), `group_pack_headcount` (`people`, `tier_pct`),
`group_pack_mode` (`mode`), `group_pack_add_design` (`design_id`, `count`), `group_pack_events_redirect` (`people`),
`configure` (as usual, `context: group_pack`), `add_to_cart` (`line_type: group_pack`, `people`, `design_count`,
`supplies`, `price_cents`), `events_enquiry_submit`.

## 7. Accessibility

`QuantityStepper` is a labelled `input type="number"` with −/+ buttons named "Fewer people" / "More people"
(rows: "Fewer people for Sunset pier walk"); limits announced. The assigned counter is a polite live region.
The picker sheet traps focus and returns it to *Add a design*.

## Open questions (owner)

1. Max designs in a mix (6) is a proposal; 30-sheet limit and tiers are set in docs/pricing.md.
2. Should group packs allow a download "print for N people" licence? Spec disables Download in packs.
3. One supply set per 2 people applies to every medium in pricing.md; confirm for acrylic (bigger pots).
4. Kids party packs: confirm wanted at launch (spec supports them, one audience per pack).
