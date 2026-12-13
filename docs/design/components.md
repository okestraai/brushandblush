# @bb/ui component spec

Source: `packages/ui`. Props are documented in JSDoc in each file; this page is the summary and the rules.
Behaviour specs per screen: `flows/`. Visuals: `wireframes/`.

## Setup (apps/web)

```ts
// main.tsx
import '@bb/ui/theme.css';              // CSS variables for the themes + reduced-motion rule
// index.html: <link rel="stylesheet" href={themes.main.fontHref}> with preconnect to fonts.gstatic.com
// <html data-theme="main">; kids routes set data-theme="kids" on their page wrapper (brand.md "Kids pages")
```

Tailwind: `presets: [require('@bb/ui/tailwind-preset')]` (CJS, generated) or `import preset from '@bb/ui/tailwind-preset'`
(TS). `content` must include `../../packages/ui/src/**/*.{ts,tsx}`. Wrap the app in `<ToastProvider>`.

Changing a token: edit `src/tokens.ts`, run `npm run build:tokens -w @bb/ui`, commit the regenerated
`src/theme.css` and `tailwind-preset.cjs`. Tests fail if they drift or if any text pair drops below AA.

## Tokens (Tailwind class names)

Colours: `bg surface surface-2 ink ink-muted line line-strong primary primary-hover primary-ink primary-soft
accent accent-ink success warning danger info focus overlay`. Fonts: `font-display`, `font-body`.
Type: `text-micro small body lead h3 h2 h1 display`. Radius: `rounded-card control chip sheet`.
Sizes: `h-tap / min-h-tap / w-tap` (44 px). Z: `z-sticky header overlay sheet toast`.

Rules: text uses `ink` or `ink-muted` only (never `line-strong` or `accent` for text); text on `primary`
uses `primary-ink`; status is always words plus colour, never colour alone.

## Components

| Component | Use | Key props | A11y built in |
|---|---|---|---|
| `Button` / `buttonClasses()` | Actions; `buttonClasses` for router links | `variant` primary\|secondary\|ghost\|danger, `size` sm\|md\|lg (40/44/52 px), `fullWidth`, `loading`, `leadingIcon` | Focus ring; `loading` disables + `aria-busy` (use on Pay to stop double charges) |
| `IconButton` | Icon-only actions | `label` (required), `icon`, `count`, `pressed` | `aria-label`; 44 px |
| `Chip` | Filter toggles, applied filters | `selected` (toggle), `onRemove` (removable), `count` | `aria-pressed`; removable name "Remove filter X" |
| `Select` | Native select (sort, state, supply set) | `label`, `options[{value,label,disabled,disabledReason}]`, `hint`, `error` | Label, `aria-describedby`, `aria-invalid`; 16 px text |
| `OptionGroup` + `OptionCard` (`Radio`) | Configurator, shipping methods, de-dup prompt | Group: `legend`, `value`, `onChange`, `layout` row\|grid\|stack, `variant` card\|row, `note`, `legendAddon`. Card: `value`, `title`, `description`, `meta`, `price`, `disabled`, `disabledReason`, `onDisabledClick` | Native radios in a fieldset; name = title + price; description = meta + reason; `note` is a polite live region |
| `Card` | Panels | `as`, `padding`, `tone` default\|sunken\|highlight | — |
| `DesignTile` | Listing tiles, cart/order thumbnails | `title`, `imageAlt` (required), `href`, `renderLink`, `price`, `meta`, `badges`, `aspect`, `layout` grid\|compact, `loading`. Optional `blur="discreet"` (not used in MVP) | Image failure → "Preview unavailable" |
| `PriceTag` | Every price | `cents` (integer), `prefix`, `suffix`, `compareAtCents`, `size`, `live`, `pending` | `live` announces after 500 ms of no change |
| `Sheet` | Filters, menu, "Added to your cart", sign-in | `open`, `onClose`, `title`, `side` bottom\|left\|right, `footer`, `initialFocusRef` | Dialog, focus trap, Esc, focus restore, scroll lock |
| `ToastProvider` / `useToast` | Results of actions only ("Removed. Undo") | `show({title, description, tone, action, durationMs})` | Polite region; errors assertive; pauses on hover/focus |
| `EmptyState` | Empty and error states (STO-5) | `icon`, `title`, `description`, `action`, `tone` error | `role="alert"` for errors |
| `Skeleton` / `DesignTileSkeleton` | Loading | `shape`, `lines` | `aria-hidden`; parent sets `aria-busy` |
| `Badge` | "New", "Download", "Changed", "Sold out" | `tone`, `icon` | AA on `surface-2` for every tone |
| `formatCents()` | Money display | `alwaysCents` for checkout totals | Throws on non-integer cents |
| `QuantityStepper` | **Copies** on the design page and cart (replaces Solo/Duet/Shared), group-pack head count, two-address split | `label`, `value`, `onChange`, `min`, `max`, `decrementLabel`/`incrementLabel` ("Fewer copies"/"More copies"), `maxReason`, `minReason`, `hint`, `suffix`, `onExceedMax` (31+ → events form) | Labelled `spinbutton`; typed values clamp on blur with the reason shown; limit reason is the disabled button's description |
| `Stepper` | Multi-step progress (custom: Photo · Check · Crop · Style · Pick; group pack) | `steps`, `current` (0-based), `label` | `<nav>` + `<ol>`, `aria-current="step"`, "(done)" for finished steps; compact "Step 2 of 5" line on mobile |
| `ProgressBar` | Upload and conversion progress (CUS-6) | `label`, `value` (omit = indeterminate), `status` | `role="progressbar"` with value/text; polite status line; no animation with reduced motion |
| `FileDrop` | Custom photo (1 file, 25 MB, JPEG/PNG/HEIC/WebP); review photos (4, 8 MB) | `label`, `hint`, `accept` (MIME), `extensions`, `maxBytes`, `multiple`, `maxFiles`, `currentCount`, `onFiles`, `onReject`, `messages` | One button opens the picker (library + camera); drag-and-drop; specific errors in `role="alert"` |
| `AddressCard` | Saved-address picker, shipment headings, "Needs a new address" | `heading`, `lines`, `badge`; selectable: `name`, `value`, `selected`, `onSelect`; static: `onEdit` | Selectable = native radio card; Edit button names the address |
| `StarRating` | Review summary (display) and review form (input) | `value`, `onChange` (input mode), `legend`, `labels`, `error`, `size` | Display `role="img"` "4.6 out of 5 stars"; input = 5 radios "4 stars: Really liked it" + visible meaning |
| `ImageCompare` | Admin side-by-side zoom (ADM-3), upload moderation, custom version compare | `left`/`right` `{src, alt, label}`, `minZoom`, `maxZoom`, `overlay`, `heightClass` | Synced zoom/pan; buttons + keyboard (+ − 0, arrows); polite "Zoom 200%" |

## Configurator wiring (how the pieces fit)

```tsx
<OptionGroup legend="How you want it" layout="row" value={kit} onChange={setKit}>
  {/* prices come from the quote API (docs/pricing.md values shown: 8×10, 2 copies, watercolour) */}
  <OptionCard value="outline_only" title="Outline only" description="Printed, you bring supplies" price={<PriceTag cents={quote.byKit.outline_only} size="sm" />} />
  <OptionCard value="full_kit" title="Full kit" description="Printed + supplies" price={<PriceTag cents={quote.byKit.full_kit} size="sm" />} />
  <OptionCard value="download" title="Download" description="PDF + PNG" price={<PriceTag cents={quote.byKit.download} size="sm" />} />
</OptionGroup>

{kit !== 'download' && (
  <QuantityStepper label="Copies" value={copies} onChange={setCopies} min={1} max={30}
    decrementLabel="Fewer copies" incrementLabel="More copies"
    hint={copiesHint /* "One each, so you can paint side by side." / "One large sheet can be shared by two." */}
    maxReason="More than 30 copies? Tell us about your event."
    onExceedMax={(n) => navigate(`/groups/events?people=${n}`)} />
)}

<OptionGroup legend="Size" layout="row" value={size} onChange={setSize}
  note={blocked?.field === 'size' ? blocked.reason : adjusted?.size}
  legendAddon={adjusted?.size && <Badge tone="info">Changed</Badge>}>
  {sizes.map((s) => (
    <OptionCard key={s.id} value={s.id} title={s.label} disabled={!s.allowed} disabledReason={s.reason}
      onDisabledClick={() => { showReason('size', s.reason); track('configure_blocked', {...}) }} />
  ))}
</OptionGroup>
```

Disabled reasons come from the API (`CompatibilityRule.reason`); the client never writes its own.
