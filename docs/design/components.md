# @bb/ui component spec

Source: `packages/ui`. Props are documented in JSDoc in each file; this page is the summary and the rules.
Behaviour specs per screen: `flows/`. Visuals: `wireframes/`.

## Setup (apps/web)

```ts
// main.tsx
import '@bb/ui/theme.css';              // CSS variables for the themes + reduced-motion rule
// index.html: <link rel="stylesheet" href={themes.main.fontHref}> with preconnect to fonts.gstatic.com
// <html data-theme="main">  ("bright" = Direction B, for owner comparison only)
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

## Configurator wiring (how the pieces fit)

```tsx
<OptionGroup legend="How you want it" layout="row" value={kit} onChange={setKit}>
  <OptionCard value="outline" title="Outline only" description="Printed, you bring supplies" price={<PriceTag cents={2400} size="sm" />} />
  <OptionCard value="full" title="Full kit" description="Printed + supplies" price={<PriceTag cents={4800} size="sm" />} />
  <OptionCard value="download" title="Download" description="PDF + PNG" price={<PriceTag cents={900} size="sm" />} />
</OptionGroup>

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
