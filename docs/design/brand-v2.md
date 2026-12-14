# Sunday Studio v2: visual system and page patterns

Owner: ux-designer · 2026-12-13 · Replaces the visual parts of `brand.md` (voice, naming and copy rules there still apply).
Source of truth for values: `packages/ui/src/tokens.ts` (generated into `theme.css` and the Tailwind preset).
Decision log: DECISIONS.md "2026-12-13 — Sunday Studio v2" and "2026-12-13 — UI stack: Radix, motion, embla".

**The brief in one line:** the same brand (ivory, rosewood, Fraunces + DM Sans), made editorial and luxe. Deeper
aubergine ink, warm ivory, muted rosewood, antique gold used sparingly, large Fraunces headlines, generous
whitespace, depth from tonal bands and warm shadows, quiet motion.

**What was wrong (owner screenshots):** one flat cream page; white cards with thin borders everywhere; small
headings; every section the same card grid; pills everywhere; colour used only on the button.

**The cure, as rules:**
1. **Alternate the ground.** A page is a sequence of bands: ivory → parchment → ivory → dusk → ivory. Never two
   adjacent sections on the same ground unless a Divider sits between them.
2. **Headlines are big and light.** Fraunces at weight 400 (`font-normal`), tight tracking, one italic accent word in
   rosewood (`<em>`). Body stays DM Sans.
3. **Imagery carries the page.** Every section above the fold of the home, collection and design pages has an image.
   Cards without imagery are the exception (settings, checkout).
4. **Fewer boxes.** Use whitespace and hairlines before cards. A card must earn its border: it's clickable, it
   groups a form, or it floats over something.
5. **Gold is jewellery.** Thin rules, ornaments, eyebrows on dusk, a star, a selected dot. Never a button fill, never
   a large area, never body text on light grounds.

---

## 0. Setup checklist for the frontend developer (do first)

1. **Fonts.** Replace the Google Fonts `<link>` in `apps/web/index.html` with `themes.main.fontHref` (now loads
   Fraunces 300–600 with italics, DM Sans 400–700):
   `https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400..700&family=Fraunces:ital,opsz,wght,SOFT@0,9..144,300..600,50;1,9..144,300..600,50&display=swap`
   Add the same `<link>` + preconnects to `apps/admin/index.html` (it has none today).
2. **Providers.** In each app root, inside the router:
   `<MotionProvider><TooltipProvider><ToastProvider>…</ToastProvider></TooltipProvider></MotionProvider>`.
   `MotionProvider` makes every motion/react animation respect `prefers-reduced-motion`.
3. **Remove raw Tailwind palette classes** found in apps today (`text-stone-*`, `text-red-700`, `bg-white`,
   `text-white`, `text-gray-*`, `rounded-lg/xl/2xl`, `shadow-sm/lg`, `text-sm/xs/2xl/3xl`). Map them:
   `bg-white` → `bg-surface` · `text-white` → `text-primary-ink` or `text-on-dusk` · `text-stone-600` → `text-ink-muted` ·
   `text-red-700` → `text-danger` · `rounded-lg/xl` → `rounded-card` (cards) / `rounded-field` (inputs) / `rounded-image` (images) ·
   `shadow-sm` → `shadow-e1` · `shadow-lg` → `shadow-e3` · `text-sm` → `text-small` · `text-xs` → `text-micro` · `text-2xl` → `text-h2` · `text-3xl` → `text-h1`.
   `rose-*` now resolves to the brand rosewood scale (it overrides Tailwind's default rose 50–900).
4. **Kids pages** keep `data-theme="kids"` on the page wrapper; everything below re-skins automatically.
5. Do not hand-edit `packages/ui/src/theme.css` or `tailwind-preset.cjs` (generated: `npm run build:tokens -w @bb/ui`).

---

## 1. Palette v2

### 1.1 Semantic roles (use these first)

| Role class | Hex (main) | Use for | Don't |
|---|---|---|---|
| `bg-bg` | `#FAF5EE` warm ivory | Page ground, default section | — |
| `bg-surface` | `#FFFDF9` warm white | Cards, sheets, inputs, header on scroll | Full-width sections back to back (use `surface-2` for the alternate band) |
| `bg-surface-2` | `#F3EBE1` parchment | Alternate band, sunken panels, image placeholder, skeleton | Behind body copy longer than ~3 paragraphs |
| `bg-surface-3` | `#EADFD2` oat | Deeper band for a featured strip; mat behind outlines; admin sidebar | Large areas next to `surface-2` (too little contrast to read as two bands) |
| `text-ink` | `#24172A` deep aubergine | Headlines, body | — |
| `text-ink-muted` | `#5E4D5B` | Meta, captions, helper text, eyebrows | Anything a shopper must read to decide (price, reason a choice is disabled is OK: it is AA) |
| `border-line` | `#E6DACD` | Decorative hairlines, card edges (`border-line/80`), dividers | Input boundaries (not 3:1) |
| `border-line-strong` | `#857581` | Inputs, option cards, quantity stepper (3:1) | Decorative rules |
| `bg-primary` / `text-primary` | `#9B3A4F` muted rosewood | The one primary CTA per view, links, selected state, italic accent word | Large fills (a whole band in rosewood) |
| `bg-primary-hover` | `#7F2D41` | Hover/pressed of primary | — |
| `bg-primary-soft` | `#F3DCD5` blush | Selected fill, icon discs, promo wash | Text in `primary` on it for long copy (OK for a link) |
| `bg-accent` | `#C19A57` antique gold | Ornaments, rules, star, small dots, `Badge tone="accent"` | Buttons, large fills, text on light grounds |
| `bg-accent-soft` | `#F5EBD6` gold wash | Gift callouts, highlight cards (`Card tone="highlight"`), `Section tone="gold"` | More than one gold section per page |
| `bg-dusk` | `#2A1B30` | Feature bands, footer, announcement bar, promo cards | Two dusk sections in a row; dusk behind forms |
| `bg-dusk-raised` | `#3A2842` | Cards/panels inside dusk | — |
| `text-on-dusk` | `#F7EFE6` cream | Text on dusk | — |
| `text-on-dusk-muted` | `#CDBDC8` | Secondary text on dusk | — |
| `text-gold-on-dusk` | `#DCBF86` | Eyebrows, italic accent word, prices, ornaments on dusk (AA as text) | On light grounds (fails) |
| `text-success/warning/danger/info` | sage / ochre / brick / lake | Status text and icons, always with words | Decoration |
| `ring-focus` | `#2F5878` lake blue | Focus rings only (via `focusRing`) | Selected state |
| `bg-overlay` | `#1C1020` | Scrims (`bg-overlay/55`) | — |

Kids theme (`data-theme="kids"`): brighter `bg`, marigold `surface-2/3`, `primary-soft`, `accent`, `accent-soft`,
and a brighter plum `dusk`. Text and action colours are identical to main.

### 1.2 Tonal scales (for depth)

`rose` (rosewood), `plum` (aubergine neutrals), `gold` (antique), `sage`, `sand` (ivory neutrals), steps 50–900.
Classes: `bg-rose-50`, `text-plum-600`, `border-gold-300`, `from-sand-100` etc. `rose-600` = primary,
`plum-900` = ink, `gold-500` = accent, `sand-100` = bg.

Use scales for: tinted section washes (`bg-rose-50`, `bg-sage-50`), illustration and icon discs
(`bg-sage-100 text-sage-700`), collection colour-coding on the home (one wash per collection card, see §8.3), charts
in admin, hover washes (`hover:bg-rose-50`).

**Text from a scale is only allowed on these tested pairs** (`SCALE_TEXT_PAIRS` in tokens.test.ts):
rose-700 on rose-50/100 · rose-800 on rose-200 · plum-600 on plum-50 · plum-700 on plum-100 · plum-900 on plum-200 ·
plum-100 on plum-800 · gold-800 on gold-50/100 · gold-700 on sand-50 · sage-700 on sage-50/100 · sage-800 on sage-200 ·
sand-700 on sand-50/200 · sand-900 on sand-300. Anything else: use a role, or add the pair to the test first.

### 1.3 Collection colour-coding (home and nav only)

| Collection | Wash | Icon/eyebrow |
|---|---|---|
| Couples | `bg-rose-50` | `text-rose-700` |
| Groups | `bg-gold-50` | `text-gold-800` |
| Kids | `bg-sage-50` | `text-sage-700` |
| Custom | `bg-plum-50` | `text-plum-600` |

Couples stays first and largest (PRD §2, STO-1).

### 1.4 Decorative backgrounds

`bg-dusk-glow` (radial lift on dusk, applied by `Section tone="dusk"`), `bg-ivory-glow` (blush corner light for
heroes), `bg-blush-wash` (rose-50 → ivory gradient, `Section tone="blush"`), `bg-gold-rule` (gold hairline that fades
at both ends, `Divider variant="rule"`), `bg-image-scrim` (bottom dark gradient for text over photos).

---

## 2. Typography

Fraunces for display (headlines, prices, step numbers, card titles), DM Sans for everything else.
Display and heading sizes are **fluid** (`clamp`), so one class serves all breakpoints. Don't add `md:text-*` to them.

| Class | Size (390px → 1280px) | Tracking | Use |
|---|---|---|---|
| `text-display-xl` | 46 → 104px | -0.035em | Home hero headline only |
| `text-display-l` | 40 → 80px | -0.03em | Collection hero, About, Gift landing |
| `text-display` | 36 → 64px | -0.025em | FeatureBand headline, confirmation "Thank you" |
| `text-h1` | 32 → 52px | -0.02em | Page titles (design name, Cart, Checkout, Account) |
| `text-h2` | 24 → 36px | -0.015em | Section titles |
| `text-h3` | 18 → 22px | -0.005em | Card titles, sheet titles, accordion triggers |
| `text-lead` | 17 → 20px | — | Hero/section lede, intro paragraphs |
| `text-body` | 16px / 26px | — | Body |
| `text-small` | 14px / 22px | — | Meta, helper text, table cells |
| `text-micro` | 12px | — | Legal, timestamps. Never for anything actionable |
| `text-eyebrow uppercase` | 12px, 600, 0.16em | — | Overlines above headings, legends, table headers |

Recipes:
- **Headline:** `font-display font-normal text-ink text-balance` + size. Accent word: `<em>` (SectionHeader styles it
  italic, light, rosewood; on dusk gold). One `<em>` per headline, max two words.
  Example: `Paint <em>something</em> together this Sunday`.
- **Card/tile title:** `font-display text-[1.125rem] font-normal leading-snug` (DesignTile does this).
- **Price:** always `<PriceTag>` (Fraunces, lining tabular numerals).
- **Eyebrow:** `<Eyebrow>` (adds `rule` for the short gold line on editorial sections).
- Measure: body copy `max-w-reading` (640px); ledes `max-w-2xl`.
- Never bold Fraunces above 500. Never letter-space DM Sans body. No all-caps except eyebrows and Badges.

---

## 3. Spacing and layout rhythm

| Token | Value | Use |
|---|---|---|
| `py-section` | 64 → 128px | Default vertical padding of every page band (`<Section>`) |
| `py-section-sm` | 40 → 72px | Compact bands: trust strip, newsletter, between tightly related sections |
| `px-gutter` | 20 → 48px | Horizontal page padding (`<Container>` applies it) |
| `max-w-content` | 1216px | Default container |
| `max-w-wide` | 1440px | Heroes and editorial grids |
| `max-w-reading` | 640px | Prose, forms, checkout column |
| `max-w-narrow` | 448px | Sign-in, empty states |

Inside sections: SectionHeader → content gap `mt-10 md:mt-14`. Grid gaps: product grid `gap-x-4 gap-y-10 sm:gap-x-6 lg:gap-x-8 lg:gap-y-14`;
card grids `gap-4 sm:gap-6`. Stack forms with `space-y-5`. Keep 8px multiples otherwise.

---

## 4. Radius, elevation, borders

Radius: `rounded-card` 16px (kids 20) · `rounded-image` 12px · `rounded-field` 12px (inputs) · `rounded-control`
pill (buttons only) · `rounded-chip` 10px (filters; kids pill) · `rounded-tag` 6px (badges) · `rounded-sheet` 24px.
Pills are for buttons. Chips and badges are soft rectangles, which removes the "pills everywhere" look.

Elevation (warm, aubergine-tinted):

| Class | Use |
|---|---|
| `shadow-e1` | Resting cards, inputs, secondary buttons, chips when selected |
| `shadow-e2` | Hover of interactive cards, selected option cards, the sticky order summary, inverse buttons |
| `shadow-e3` | Popovers, dropdowns, tooltips, toasts on light, hover of featured cards |
| `shadow-e4` | Dialogs, side drawers, toasts |
| `shadow-frame` | Images that should feel mounted: hero image, tile hover, ImageFrame `elevated` |
| `shadow-hairline` | 1px inner line around images on tinted grounds |
| `shadow-sheet` | Bottom sheets |

Borders: hairline cards `border border-line/80`. Prefer no border + `shadow-e2` for elevated content. Never stack a
border, a shadow and a tinted background on the same element.

---

## 5. Imagery

| Context | Aspect | Frame | Notes |
|---|---|---|---|
| Home hero | `hero` (4:5 mobile, 5:4 lg) or `portrait` | `arch` or `plain`, `elevated` | `priority`, `sizes="(min-width:1024px) 50vw, 100vw"` |
| Collection cards | `portrait` 4:5 | `plain`, `zoomOnHover`, `scrim` for overlaid title | Lifestyle photo of a finished painting being made |
| Design tiles | `portrait` 4:5 | DesignTile `frame="plain"` for coloured examples, `frame="mat"` for raw outlines | Hover: 1.04 zoom over 560ms + `shadow-frame` |
| Design page gallery | `print` 3:4 for the sheet, `portrait` for lifestyle | `mat` for outline, `plain` for coloured | Carousel `variant="hero"` on phones, 2-col grid on lg |
| FeatureBand media | `portrait` or `square` | `plain`, `elevated`; optional second smaller image offset (`absolute -bottom-8 -left-8 w-2/5`) for layering | |
| Editorial strip | `cinema` 21:9 (lg), `wide` on phones | `bleed` | Full-bleed, with scrim and cream text |
| Cart / order lines | 72px square | DesignTile `layout="compact"` | |

Rules: always `<ImageFrame>` or `<DesignTile>` (never a bare `<img>` with ad-hoc rounding). Captions are
`text-small text-ink-muted`, sentence case, under the image (`caption` prop). Text over imagery only on a scrim and in
`text-on-dusk`. Alt text describes the scene plainly (NFR-3). Kids imagery never appears on Couples pages and vice
versa (CAT-7). Layering: overlap a secondary image by 15–25% with `shadow-frame` to build depth (max one per section).

---

## 6. Components (packages/ui)

All v1 props still work. New props and components are listed here; JSDoc in each file has the detail.

### 6.1 Refreshed
- **Button** `variant`: `primary` (one per view) · `secondary` (warm white, hairline, e1) · `outline` (ink border, fills
  ink on hover: editorial CTAs on ivory) · `ghost` · `link` (inline, underline strengthens on hover; ignores `size`) ·
  `danger` · `inverse` (cream fill: **the** CTA on dusk and over photos) · `outline-inverse`. `size`: `sm` 40 · `md` 44 ·
  `lg` 52 · `xl` 60 (hero). `trailingIcon` nudges right on hover. `buttonClasses()` for router links.
  On dusk never use `primary` (rosewood on dusk is 2.4:1); use `inverse`.
- **IconButton** `variant` adds `glass` (frosted cream, for buttons over imagery: wishlist heart, carousel arrows) and
  `inverse`; `size` adds `lg`.
- **Card** `tone`: `default` · `elevated` · `sunken` · `outline` · `highlight` (gold wash) · `dusk`. `padding` adds `xl`.
  `interactive` adds the hover lift for whole-card links.
- **DesignTile** adds `eyebrow` (collection/medium overline) and `frame` (`plain` | `mat`). Title is Fraunces; price
  sits on the title's baseline at the right; meta below. Hover: image zoom, frame shadow, title underline. The `action`
  slot is frosted automatically.
- **Chip** is a soft rectangle; selected = ink fill, cream text. `size="sm"` for admin.
- **Badge** is a small tracked uppercase label (`casing="text"` for sentence case). New tones: `gold`, `dusk`,
  `solid`, `outline` (use `outline` over imagery).
- **PriceTag** `size` adds `2xl`; `tone="inverse"` for dusk.
- **OptionCard/OptionGroup** (configurator) stay native radios (fieldset/legend, disabled reason, CFG-2 tests).
  Legend is an eyebrow; selected = rosewood ring + e2 + filled check; unselected shows an empty check circle.
- **Select** (native, best on phones) and **QuantityStepper**, **Stepper** (connected steps, Fraunces numerals),
  **ProgressBar** (thin, shimmering when indeterminate), **Skeleton** (warm shimmer), **EmptyState** (larger, gold
  halo ring around the icon disc), **Sheet**, **Toast**, **AddressCard**, **FileDrop**, **StarRating**, **ImageCompare**: restyled, same APIs.
- **Sheet** is now Radix Dialog: same props and behaviour (focus trap, Esc, backdrop, focus return, scroll lock), plus exit animations.

### 6.2 New layout primitives
- `Container size="content|wide|reading|narrow|full" as=…` — page width + gutters.
- `Section tone="bg|surface|sunken|blush|gold|dusk" spacing="default|compact|none" container=…` — a band.
- `SectionHeader eyebrow title description action align="start|center" as="h1|h2|h3" size="display-xl…h3" tone="default|inverse" rule`.
- `Eyebrow tone="muted|primary|gold|inverse" rule`.
- `FeatureBand eyebrow title description actions media mediaPosition` — full-width dusk band.
- `Divider variant="line|ornament|rule" tone`.
- `AnnouncementBar action` — thin dusk strip above the header.
- `ImageFrame src alt aspect frame elevated zoomOnHover scrim overlay caption priority`.
- `StatCard label value delta deltaTone icon` — admin KPIs.

### 6.3 New interactive components (Radix UI)
- `Dialog` (centred modal; `role="alertdialog"` for destructive confirmations; on phones prefer Sheet).
- `RichSelect` (styled listbox; disabled options show their reason as a second line). Prefer native `Select` in long mobile forms.
- `Tabs variant="underline|pill"` — design page details, account sections, admin views.
- `Accordion type="single|multiple" headingLevel tone` — FAQ, "What's in the kit", footer on phones.
- `Popover` — explainers (size guide, "What's the difference?"); bottom Sheet on phones for long content.
- `Tooltip` + `TooltipProvider` — admin icon buttons only; never the only home of information.
- `DropdownMenu` — account menu, admin row actions, sort.
- `SegmentedControl` — view toggles, units, admin queue filters (not for configurator choices).
- `SwatchGroup` — named colour swatches (palette choice, colour guides; every colour named, PRD §17).

### 6.4 Carousel (embla)
`<Carousel label variant="rail|hero" arrows dots loop toolbar tone>`; one child per slide. `rail` peeks the next card
(78% / 1/2 / 1/3 / 1/4). `hero` is one slide with dots. No autoplay. Use for: home "New this week" rail, "More like
this" on the design page, the design page gallery on phones, reviews rail.

---

## 7. Motion

Tokens: `duration-instant 100 · fast 150 · base 220 · slow 320 · slower 560 · reveal 800`;
`ease-out`, `ease-in-out`, `ease-emphasized` (cubic-bezier(.16,1,.3,1), the house curve), `ease-in`.
JS presets (`motionPresets`, `durations`, `easings`, `springs` from `@bb/ui`) mirror them for `motion/react`.

| What | How |
|---|---|
| Section reveal on scroll | `<Reveal>` around a SectionHeader or an image (fade-up 16px, 560ms, once). Hero: `trigger="mount"`, image `delay={0.12}` |
| Grid/row stagger | `<RevealGroup as="ul">` + `<RevealItem as="li">` (70ms stagger). First row of the product grid only; don't stagger 40 tiles |
| Tile hover | Built into DesignTile/ImageFrame (CSS: zoom 1.04, `duration-slower ease-emphasized`) |
| Card hover | `Card interactive` (2px lift, e1 → e3) |
| Sheets/dialogs/popovers | Built in (CSS keyframes on Radix `data-state`) |
| Toasts | Built in (motion, AnimatePresence) |
| Order-builder steps | `<StepTransition stepKey={step} direction={dir}>` (24px cross-slide) |
| Price change | No movement. PriceTag dims while `pending`; the number swaps |

Rules: animate opacity and transform only. Nothing loops except loading. Never animate the primary CTA's position or
the price. One reveal per section. Everything collapses under `prefers-reduced-motion` (theme.css for CSS,
`MotionProvider` for JS). Never hide content until JS runs: Reveal renders content in the DOM from the first paint.

---

## 8. Page patterns

Class names below are exact; component props refer to §6.

### 8.1 Header
```
<AnnouncementBar action={<a href="/shipping">Details</a>}>Free shipping on kits over $60</AnnouncementBar>
<header class="sticky top-0 z-header border-b border-transparent bg-bg/80 backdrop-blur-md transition-[background-color,border-color,box-shadow] duration-base
               data-[scrolled=true]:border-line data-[scrolled=true]:bg-surface/90 data-[scrolled=true]:shadow-e1">
  <Container size="wide" class="flex h-16 items-center gap-6 lg:h-20">
```
- Left: menu IconButton (phones) · wordmark `font-display text-[1.375rem] tracking-[-0.02em]` ("Brush" + gold `&` in
  italic + "Blush").
- Centre (lg): nav links `text-small font-medium text-ink hover:text-primary`, active `text-ink` with a 1px rosewood
  underline offset 8px. Order: Couples · Groups · Kids · Custom (IA, STO-1). No Intimate entry (MVP).
- Right: search, account (DropdownMenu), cart IconButton with `count`.
- Set `data-scrolled` after 8px of scroll. Mobile menu: `Sheet side="left"` with nav in `font-display text-h2`
  links, a Divider, then account links in `text-body`.

### 8.2 Editorial hero (home)
```
<Section tone="bg" spacing="none" class="bg-ivory-glow">
  <Container size="wide" class="grid items-center gap-10 pb-section pt-8 lg:grid-cols-12 lg:gap-16 lg:pt-16">
    <div class="lg:col-span-6 xl:col-span-5">   <Reveal trigger="mount">
      <Eyebrow rule>At-home colouring kits for two</Eyebrow>
      <h1 class="mt-5 font-display font-normal text-display-xl text-balance">Paint <em class="font-light italic text-primary">something</em> together</h1>
      <p class="mt-6 max-w-md text-lead text-ink-muted">…</p>
      <div class="mt-9 flex flex-col gap-3 sm:flex-row">
        <Link class={buttonClasses({size:'xl'})}>Shop couples kits</Link>
        <Link class={buttonClasses({variant:'outline', size:'xl'})}>Make a custom outline</Link>
      </div>
      trust row: mt-10 flex gap-6 text-small text-ink-muted, StarRating sm + the real average and review count from the API (hide the row until there are reviews; never placeholder numbers)
    </Reveal></div>
    <div class="relative lg:col-span-6 xl:col-span-7">  <Reveal trigger="mount" delay={0.12}>
      <ImageFrame aspect="hero" frame="arch" elevated priority … />
      secondary layered image: absolute -bottom-10 -left-6 hidden w-2/5 sm:block, ImageFrame aspect="square" frame="mat" elevated (the outline version of the hero painting)
    </Reveal></div>
```
Phones: image first is wrong for conversion; keep text first, CTA visible without scrolling, image below.

### 8.3 Collection cards (home, under the hero)
`<Section tone="surface">` + SectionHeader (eyebrow "Collections", title "Find your Sunday") then
`grid gap-4 sm:grid-cols-2 lg:grid-cols-12`: Couples `lg:col-span-6 lg:row-span-2` (tall), Groups, Kids, Custom
`lg:col-span-3`/`lg:col-span-6` (bento). Each card is a link: `group relative overflow-hidden rounded-card` with
`ImageFrame aspect="portrait" (Couples) / "landscape" zoomOnHover scrim frame="plain"` and an overlay
`absolute inset-x-0 bottom-0 p-6`: Eyebrow tone="inverse", `font-display text-h2 text-on-dusk`, and a
"Shop now →" line `text-small text-on-dusk underline-offset-4 group-hover:underline`. No Kids imagery next to
Couples copy; the Kids card links to `/kids` only.

### 8.4 Product grid (listing)
- Collection hero: `Section tone="blush" spacing="compact"`, SectionHeader `as="h1" size="display-l"`, description.
- Toolbar: sticky under the header `sticky top-16 lg:top-20 z-sticky bg-bg/90 backdrop-blur border-b border-line`;
  left: filter Chips (`Chip` with `count`), right: result count `text-small text-ink-muted` + sort DropdownMenu +
  SegmentedControl (grid density, lg only).
- Grid: `grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-3 lg:gap-x-8 lg:gap-y-14 xl:grid-cols-4`.
  `DesignTile eyebrow={medium} meta={…} price={<PriceTag prefix="From" size="sm" …/>}`; badges `tone="outline"`.
- After 8 tiles insert one editorial break spanning the grid (`col-span-full`): an ImageFrame `cinema` with a quote
  or a FeatureBand-style card (`Card tone="dusk" padding="xl"`). One per page.
- Loading: 8 `DesignTileSkeleton`. Empty/error: `EmptyState` (copy in flows/purchase.md).

### 8.5 Design detail page
- `Container size="wide" class="grid gap-10 pt-6 lg:grid-cols-12 lg:gap-16"`.
- Gallery `lg:col-span-7`: phones Carousel `variant="hero"`; lg a 2-col grid: first image `col-span-2`
  (`ImageFrame aspect="print" frame="plain"` coloured example), then outline (`frame="mat"`) and lifestyle.
- Buy panel `lg:col-span-5 lg:sticky lg:top-28 self-start`: Eyebrow (collection), `h1 text-h1 font-display font-normal`,
  StarRating + review link, `PriceTag size="lg"` (live), short lede, then the order builder entry
  (`Button size="xl" fullWidth`) and a gold-washed `Card tone="highlight" padding="sm"` for the shipping/gift line.
- Below: `Tabs variant="underline"` (Details · What's in the kit · Reviews) in `Container size="content"`, then
  "More like this" Carousel rail in `Section tone="sunken"`.

### 8.6 Stepped order builder (configurator)
(Behaviour is commerce-engineer's; visuals only.)
- Phones: Stepper on top, one OptionGroup per step inside `<StepTransition>`, sticky bottom bar
  `fixed inset-x-0 bottom-0 z-sticky border-t border-line bg-surface/95 backdrop-blur px-gutter py-3 pb-[max(.75rem,env(safe-area-inset-bottom))]`
  with `PriceTag live size="md"` left and `Button size="lg"` right.
- lg: two columns. Left `lg:col-span-7`: ImageFrame that swaps to the chosen medium's paper/canvas photo (CFG-1),
  with caption naming the paper. Right `lg:col-span-5`: all groups stacked with `space-y-10`, each with its Eyebrow
  legend; a `Card tone="elevated" padding="lg"` summary at the bottom with PriceTag `size="xl"` and the CTA.
- Delivery (DIG-1): `OptionGroup layout="row"` with three OptionCards side by side.

### 8.7 Cart and checkout
- Cart: `Container size="content" class="grid gap-10 lg:grid-cols-12"`. Lines `lg:col-span-8` as a list with
  `divide-y divide-line` (no card per line): DesignTile compact, meta, QuantityStepper `size="sm"`, PriceTag, remove
  `Button variant="link"`. Summary `lg:col-span-4 lg:sticky lg:top-28`: `Card tone="elevated" padding="lg"`, rows
  `flex justify-between text-small`, total row `border-t border-line pt-4` with `PriceTag size="lg"`, CTA
  `Button size="lg" fullWidth`, trust line with lock icon `text-micro text-ink-muted`.
- Checkout: calm and narrow. `Container size="content"`, form column `max-w-reading`, sections separated by
  `Divider` with `h2 text-h3 font-display` headings and step numbers in Fraunces. Inputs `rounded-field`
  `border-line-strong bg-surface shadow-e1 min-h-[48px]`. No dusk, no imagery, no carousel. Summary as in cart,
  collapsible on phones (Accordion).
- Confirmation: `Section tone="blush"`, centred SectionHeader `size="display"` "Thank you, Sam", Divider ornament,
  order summary Card, then a FeatureBand to custom outlines.

### 8.8 Account
`Container size="content" class="grid gap-10 lg:grid-cols-12"`: side nav `lg:col-span-3` (vertical list, active item
`bg-surface shadow-e1 rounded-[10px] text-ink`, others `text-ink-muted hover:text-ink`); phones use `Tabs
variant="pill"` scrolling horizontally. Content `lg:col-span-9`: page `h1 text-h1`, order history as a `divide-y`
list with compact DesignTiles and a Badge for status; addresses as AddressCard grid `sm:grid-cols-2`; wishlist as the
product grid.

### 8.9 Footer
`Section tone="dusk" as="footer" spacing="compact"`: newsletter row (SectionHeader inverse size="h2", email input on
`bg-dusk-raised border-on-dusk/20 text-on-dusk`, `Button variant="inverse"`), `Divider tone="inverse"`, four link
columns `text-small text-on-dusk-muted hover:text-on-dusk` with Eyebrow tone="gold" headings (Accordion
`tone="inverse"` on phones), bottom line `text-micro text-on-dusk-muted`.

### 8.10 Admin console
Same palette, denser and neutral. No dusk bands, no Reveal, no display sizes, no carousel.
- Shell: sidebar `w-64 bg-surface-3 border-r border-line` (nav items `min-h-[40px] rounded-[10px] px-3 text-small`,
  active `bg-surface text-ink shadow-e1`, icons lucide 16px `text-ink-muted`); top bar `h-14 bg-surface border-b border-line`.
- Content on `bg-bg`, `Container size="wide"` with `py-8`. Page title `font-display text-h2 font-normal` + actions right.
- KPIs: `grid gap-4 sm:grid-cols-2 xl:grid-cols-4` of `StatCard`.
- Tables: in `Card padding="none" class="overflow-hidden"`; `thead` `bg-surface-2 text-eyebrow uppercase text-ink-muted`,
  cells `px-4 py-3 text-small`, rows `border-t border-line hover:bg-rose-50/50`, numbers `tabular-nums text-right`,
  row actions in a DropdownMenu, status as Badge `casing="text"`.
- Filters: SegmentedControl `size="sm"` for queue state, Chip `size="sm"`, RichSelect `size="sm"`.
- Review queue: ImageCompare in `Card padding="lg"`, decisions as Buttons (approve `primary`, reject `danger`, skip
  `secondary`), Tooltips for keyboard shortcuts.
- Dialog `size="lg"` for detail; `role="alertdialog"` for destructive actions.

---

## 9. States (STO-5)

Every list/page keeps its empty, loading and error state (copy in `docs/design/flows/*`). v2 styling:
loading = Skeletons matching the final layout (shimmer); empty = `EmptyState` centred in the section with an action;
error = `EmptyState tone="error"` with Retry. Inline field errors stay `text-small font-medium text-danger` under the field.

## 10. Accessibility checks the frontend dev must keep

- All text/ground pairs in this doc are AA-tested (`packages/ui/src/tokens.test.ts`). New pairs: add them to the test.
- On dusk: `text-on-dusk`, `text-on-dusk-muted`, `text-gold-on-dusk` only; buttons `inverse` / `outline-inverse`;
  IconButton `inverse`; focus rings use `focusRingInverse` (components handle this).
- Tap targets ≥ 44px (chips 40px with 4px spacing; admin `sm` sizes only on desktop layouts).
- Headline `<em>` is visual emphasis only; screen readers ignore italics, so the sentence must read fine without it.
- Carousels never autoplay; Reveal never hides content from assistive tech; reduced motion respected.
