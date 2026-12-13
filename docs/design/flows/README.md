# Flows

One file per flow. Each file covers: goal and success measure, entry points, steps, per-screen
states, exact copy, the `@bb/ui` components used, analytics events and requirement IDs.

| Flow | File | Surface |
|---|---|---|
| Purchase: land → design → configure → cart → checkout → confirmation | [purchase.md](purchase.md) | main |
| Digital download delivery | [digital-download.md](digital-download.md) | main |
| Account and sign-in | [account-sign-in.md](account-sign-in.md) | main |
| Custom photo-to-outline | [custom.md](custom.md) | main |
| Group pack builder | [group-pack.md](group-pack.md) | main |
| Gifting and two addresses | [gifting-and-two-addresses.md](gifting-and-two-addresses.md) | main |
| Reviews and wishlists | [reviews-and-wishlists.md](reviews-and-wishlists.md) | main |
| Admin queues (review, uploads, customer reviews) | [../admin.md](../admin.md) | admin |

Related: [../ia.md](../ia.md) (routes, nav, event names), [../brand.md](../brand.md) (voice, discretion),
[../wireframes/](../wireframes/) (screens).

## Conventions

### State names

Every screen spec lists these states. Engineers implement all of them (STO-5).

| State | Meaning | Default treatment |
|---|---|---|
| `default` | Data loaded, normal use | — |
| `loading` | First load, no data yet | `Skeleton` shaped like the final layout; container gets `aria-busy="true"`. No spinners on whole pages. |
| `refreshing` | Data shown, update in flight (e.g. price recalc) | Keep old data visible, dim only the changing value; never blank the screen |
| `empty` | Loaded, nothing to show | `EmptyState` with a title, one line, one action |
| `error` | Request failed | `EmptyState` (page) or inline message (field) with *Try again*. Say what happened and what to do; never show codes alone |
| `edge:*` | Named PRD §13 cases | Specified per flow |

### Copy

- Copy in tables is final unless marked *(draft)*. Placeholders in `{braces}`.
- Copy uses Direction A ("Sunday Studio") voice ([brand.md](../brand.md)).
- Out of MVP scope: Intimate collection, age gate, sister site, discretion patterns (DECISIONS 2026-12-13). The earlier age-gate draft is parked in [../deferred/age-gate.md](../deferred/age-gate.md); do not build it.
- Buttons start with a verb. Error copy says what happened, then what to do.
- Prices format as `$38` when whole, `$38.50` otherwise (`formatCents` in `@bb/ui`). Sizes as `8×10` (multiplication sign, no spaces), with `in` only in long form ("8 × 10 in").
- Never assume drinking: no "wine", "sip" in our own copy.

### Analytics

Event names come from [ia.md §5](../ia.md#5-analytics-event-names-shared-across-flows). Flow files add
flow-specific events in the same `object_action` snake_case style. Every event carries
`storefront` (always `main` in the MVP) and `session_id` automatically; tables list only extra properties.
Kids pages send to first-party analytics only; no advertising pixels load there (ANA-4).
No event ever carries an address line, email or card data.

### Accessibility baseline (applies to every flow)

- Primary actions ≥ 44×44 px, in the bottom 40% of a 390×844 viewport on mobile (thumb zone).
- Live price and auto-adjust messages announce through one polite `aria-live` region per page.
- Errors are linked to fields with `aria-describedby` and focus moves to the first invalid field on submit.
- Every flow is completable by keyboard alone; `Sheet` traps focus and returns it on close.
