# Brand

Status: **final.** Name: **Brush and Blush** (owner decision, DECISIONS 2026-12-13). Brand: **Direction A, "Sunday
Studio"**, the mature direction (owner decision, DECISIONS 2026-12-13). It is the default `main` theme in
`packages/ui/src/tokens.ts`. Kids pages use the same brand with brighter accents from the A palette (`kids` theme, see
"Kids pages" below). Direction B "Bright Linework" was rejected (it reads as a kids' craft brand) and is kept below
only as a record; its tokens were removed.

**Writing the name.** Always "Brush and Blush" in full, with "and" spelled out: page titles
(`{Page} · Brush and Blush`), email sender ("Brush and Blush"), metadata, alt text, legal pages. Never "&", never
"B&B" or "BnB" (reads as bed and breakfast). On a 390 px top bar the wordmark sets at 18 px Fraunces and fits beside
three 44 px icons; below 360 px it drops to 16 px rather than abbreviating.

## What the brand must do

- Lead with couples (PRD §2): warm, date-night, a keepsake at the end.
- Still feel safe for a parent buying a kids pack on the same site (PRD §17 "kids and adult under one brand").
  The main store carries no adult content, so the main brand must never wink at it.
- Feel easy: "no art skill needed" (PRD §2 principles).
- Alcohol-free by default. Say "date night", "a glass of something", "your drink of choice", never
  "wine night" or "paint and sip" as our own words. (The PRD's "paint-and-sip" is category
  language for SEO pages only.)
- Pass WCAG 2.1 AA. Every text/background pair below was checked; ratios are listed.
- Name colours in words wherever colour carries meaning (colour guides, swatches, status), so a
  colour-blind customer can follow (PRD §17).

---

## Direction A — "Sunday Studio" (chosen)

Warm, a little romantic, paper-and-pigment. Feels like a well-made stationery brand that
happens to sell date nights. Rose and cream with a deep aubergine ink.

### Palette

| Token | Name | Hex | Use | Contrast |
|---|---|---|---|---|
| `bg` | Cream paper | `#FBF6F1` | Page background | — |
| `surface` | White | `#FFFFFF` | Cards, sheets, inputs | — |
| `surface-2` | Oat | `#F4EAE3` | Sunken panels, skeletons, filter bar | — |
| `ink` | Aubergine | `#2A1F2D` | Body text, headings | 14.7:1 on cream |
| `ink-muted` | Dusk | `#6B5A66` | Secondary text, hints | 6.0:1 on cream, 5.4:1 on oat |
| `line` | Linen | `#E6D9D0` | Dividers (decorative only) | — |
| `line-strong` | Stone | `#8A7C85` | Input and option-card borders | 3.7:1 (UI ≥ 3:1) |
| `primary` | Rosewood | `#A8324A` | Primary buttons, links, selected state | white on it 6.5:1; on cream 6.1:1 |
| `primary-hover` | Deep rose | `#8E2A3F` | Hover/pressed | white on it 8.2:1 |
| `primary-soft` | Blush | `#F2C7B8` | Selected-card fill, highlights | ink on it 10.2:1 |
| `accent` | Marigold | `#E8A33D` | Illustration, stars, seasonal ribbons (never text) | — |
| `success` | Sage | `#3E6B55` | Success text/icons | 5.7:1 |
| `warning` | Ochre | `#9A5B00` | Warning text/icons | 5.1:1 |
| `danger` | Brick | `#B42318` | Errors | 6.1:1 |
| `info` / `focus` | Lake blue | `#2F5E8A` | Info, focus ring | 6.3:1 |

The focus ring is deliberately blue, not rose, so it never reads as "selected".

### Type

- Display: **Fraunces** (Google Fonts, OFL), weights 500/600, `opsz` auto, soft "SOFT 50" axis.
  Headlines, prices on the design page, collection names.
- Body/UI: **DM Sans** (Google Fonts, OFL), 400/500/700. Everything else, including buttons.
- Scale (mobile → desktop): display 32→48, h1 28→36, h2 22→28, h3 18→20, body 16, small 14, micro 12.
  Body never below 16 px on mobile inputs (prevents iOS zoom).

### Shape and motion

Radius 12 px on cards, 999 px on buttons and chips (pill), 20 px top corners on bottom sheets.
Soft shadow, warm-tinted. Motion 150–250 ms, ease-out; honour `prefers-reduced-motion`.
Illustration: single-weight line drawings (our own outlines) with one flat accent colour.

### Voice

Warm, plain, a wink but never a nudge. Second person, short sentences, verbs first on buttons.
We talk about the evening, not the product.

| Do | Don't |
|---|---|
| "Your date night, delivered." | "Unleash your inner artist!!!" |
| "No art skills. Just two brushes and a free evening." | "Wine not?" |
| "Pick a scene you both like. We'll send the right paper." | "Our premium curated solutions" |
| "That size crops this design, so it's off." | "Invalid selection" |

### Sample copy

- Home hero: **Your date night, delivered.** Pre-drawn scenes, the right paper and paints, at your door. No art skills needed.
  Button: *Find your scene*
- Couples card: **For two** — Sunsets, slow dances and lazy Sundays, drawn for you to colour together.
- Groups card: **For the group** — Showers, birthdays, team nights. One host, everyone paints.
- Kids card: **For little artists** — Dinosaurs, rockets and sea creatures, with washable supplies.
- Custom card: **From your photo** — Your first date or your dog, turned into an outline. *Coming soon.*
- Empty cart: **Nothing here yet.** Start with a scene you'd both hang on the fridge. *Browse couples*
- Confirmation: **It's a date.** We're printing your kit now. You'll get a tracking link when it ships.
- Error: **That didn't load.** It's us, not you. *Try again*

---

## Rejected alternative: Direction B — "Bright Linework"

> Rejected by the owner on 2026-12-13 in favour of A. Not in the tokens; do not use. Kept for the record.

Crisp, modern, playful maker-brand. Clean white, confident cobalt, coral and sunflower pops.
Reads younger and more "craft kit", closer to a design-forward DIY brand.

### Palette

| Token | Name | Hex | Use | Contrast |
|---|---|---|---|---|
| `bg` | White | `#FFFFFF` | Page | — |
| `surface` | White | `#FFFFFF` | Cards (separated by border) | — |
| `surface-2` | Mist | `#F3F5FA` | Sunken panels | — |
| `ink` | Midnight | `#14213D` | Text | 16.0:1 |
| `ink-muted` | Slate | `#4A5570` | Secondary text | 7.4:1; 6.8:1 on mist |
| `line` | Haze | `#E3E7F0` | Dividers | — |
| `line-strong` | Steel | `#7D879E` | Input borders | 3.6:1 |
| `primary` | Cobalt | `#2348D8` | Buttons, links | white on it 7.0:1 |
| `primary-hover` | Deep cobalt | `#1A37A8` | Hover | — |
| `primary-soft` | Ice | `#DCE5FF` | Selected fill | — |
| `accent` | Coral | `#FF8A7A` | Badges with midnight text (7.0:1), illustration | — |
| `accent-2` | Sunflower | `#FFC94A` | Highlights with midnight text (10.4:1) | — |
| `success` | Leaf | `#1F7A4D` | 5.3:1 | — |
| `danger` | Brick | `#B42318` | 6.6:1 | — |

### Type

- Display: **Bricolage Grotesque** (Google Fonts, OFL), 600/800, tight tracking.
- Body/UI: **Figtree** (Google Fonts, OFL), 400/500/700.

### Shape and motion

Radius 8 px cards, 10 px buttons (not pills), chunky 2 px borders on selected options,
springy 200 ms motion. Illustration: thick marker-line doodles in coral and sunflower.

### Voice

Upbeat, direct, a bit cheeky. Exclamation marks rationed to one per page.

### Sample copy

- Home hero: **Date night, but make it art.** Scenes, paper and paints in one box. Zero skills required.
  Button: *Pick a scene*
- Couples card: **Two of you** — The same scene, two brushes, one very good evening.
- Empty cart: **Your cart's a blank canvas.** Let's fix that. *Browse scenes*
- Confirmation: **Locked in!** Your kit's heading to the printer.

---

## Why A (the reasoning behind the owner's choice)

1. **Couples-first without excluding parents.** Rose and cream says "date night" and "keepsake";
   it still sits comfortably beside a dinosaur colouring pack. B reads as a kids' craft brand first,
   which pulls against the primary audience (PRD §2: trade-offs go to couples).
2. **The keepsake story.** Fraunces and paper tones make the finished piece feel worth framing,
   which supports the frame upsell (RET-1), gifting and filmable unboxing (GRO-1).
3. **Room to grow.** A is warm-light, so a future warm-dark theme (see the deferred Intimate section)
   would read as clearly different, while B's look would have to be reworked.
4. **Name fit.** "Brush and Blush" (confirmed) leans this way: soft, paper-and-pigment, two people. B would
   want a punchier, more playful name than the one the owner chose.

## Kids pages: Sunday Studio with brighter accents

Kids pages (`/kids/*`, kids design pages, kids group packs, the kids group on wishlists) set
`data-theme="kids"` on their page wrapper. Same fonts, ink, rosewood actions and copy voice; only fills and
accents brighten, all drawn from the A palette:

| Token | Main | Kids | Note |
|---|---|---|---|
| `bg` | Cream paper `#FBF6F1` | Morning paper `#FFFAF2` | lighter, sunnier page |
| `surface-2` | Oat `#F4EAE3` | Marigold wash `#FCEFD6` | panels, skeletons |
| `primary-soft` | Blush `#F2C7B8` | Marigold soft `#FCDCA8` | selected-card fill (ink on it ≥ 4.5:1) |
| `accent` | Marigold `#E8A33D` | Bright marigold `#F2A93B` | illustration, highlight borders |
| `line` | Linen `#E6D9D0` | `#F0E0C8` | decorative only |
| radius card / sheet | 12 / 20 px | 16 / 24 px | a little rounder |

Everything else (ink, ink-muted, primary, status colours, focus) is identical, and the AA contrast tests run on both
themes. Kids illustrations use the marigold, sage and lake-blue line colours; no rose-heavy romance imagery.
Copy stays warm but plain ("Little artists", "washable", "ages 6–8"); no date-night language on kids pages.

---

## Deferred: Intimate (post-MVP)

> **Not in the MVP.** The owner removed the Intimate collection from the MVP (DECISIONS.md,
> 2026-12-13). This section keeps the earlier sister-site thinking so it isn't lost. It is not
> being extended, no theme for it ships in `packages/ui`, and nothing below is built.

Earlier plan: separate domain, separate name, separate accounts and cookies, same React components
re-skinned by a third theme added to `tokens.ts` if and when Intimate returns.

**Working name:** none chosen ("[Sister brand]"). Name criteria: no sexual word in the
name or domain (it appears on card statements, email senders and browser history), nothing that
references "Brush and Blush", two syllables, works as a neutral sender name like "[Name] Studio".

### Direction: "After Hours" — warm dark, quiet, grown-up

| Token | Name | Hex | Use | Contrast |
|---|---|---|---|---|
| `bg` | Night plum | `#16121A` | Page | — |
| `surface` | Velvet | `#231C28` | Cards, sheets | — |
| `surface-2` | Shadow | `#1D1721` | Sunken | — |
| `ink` | Candle | `#F4ECE6` | Text | 15.8:1 on bg, 14.2:1 on surface |
| `ink-muted` | Smoke | `#B9AAB3` | Secondary | 8.3:1 / 7.5:1 |
| `line` | `#3A3040` | Dividers | — |
| `line-strong` | `#7E6F86` | Input borders | 3.9:1 |
| `primary` | Rose gold | `#E2A897` | Buttons (dark text on it, 9.0:1) | 9.1:1 on bg |
| `primary-hover` | `#EDBCAE` | Hover | — |
| `primary-soft` | `#3B2A30` | Selected fill | — |
| `success` | `#7FC8A0` | 9.4:1 | — |
| `danger` | `#FF8F80` | 8.4:1 | — |
| `focus` | `#9CC8FF` | Focus ring | ~10:1 |

- Type: **Cormorant Garamond** (display, 500/600) + **Jost** (body, 400/500). Both Google Fonts, OFL.
- Voice: calm, respectful, discreet. No innuendo in UI copy, no emoji, no "naughty". Consent and
  adulthood are stated plainly. Example hero: **Art for two, after hours.** Illustrated scenes for
  adults, drawn to be coloured together. Button: *Browse the collection*.
- Imagery: no imagery at all before the gate. After the gate, tiles follow the discretion rules.

### Discretion patterns (apply everywhere on the sister site)

1. **Before the gate:** no images, no design titles, no category names that describe acts. The page is
   the brand name, one line of copy, and the gate.
2. **Neutral names** everywhere outside the design page itself: cart lines, order history, emails,
   packing slips, card descriptor and download file names use a neutral title such as
   "Art print, 8×10, design 4821". The design page shows the real title.
3. **Blurred thumbnails with tap-to-reveal** in cart, order history, account and emails' web view
   (CHK-2, AGE-12). Reveal is per tile, per visit; it does not persist across page loads. The
   component is `DesignTile` with `blur="discreet"`.
4. **Locked thumbnails** for content above the session's level (level 1 seeing Artistic/Explicit): the
   server sends a pre-blurred derivative and no title. `DesignTile blur="locked"` shows a lock and
   "Verify your age to view". Never CSS-blur a real image the session is not entitled to.
5. **Neutral alt text:** "Illustrated design, adults collection" (NFR-3). Never describe the scene.
6. **History-safe URLs:** `/d/4821`, not `/d/two-lovers-in-bed`. Category slugs are neutral (see `ia.md`).
7. **Quick exit:** a "Hide" icon button in the header that jumps to a neutral page (the sister home
   with all thumbnails blurred) and turns on "hide adult content" for the session (AGE-8).
8. **Tab title and favicon** stay neutral: "[Sister brand]" plus a plain monogram.

### How the main store would have referred to the sister site (not in the MVP: no 18+ link ships)

Only via a single text-only link, no image, no colour emphasis: **"18+ collection (separate site)"** in the
home page's lower section and the footer, never on any `/kids` page (AGE-10) and never in emails
sent to kids-segment customers. It opens an interstitial (`/leaving-for-18`) that says
"You're leaving Brush and Blush for our adults-only sister site." with *Continue* and *Stay here*. The link
is behind a setting (`main.sisterLinkEnabled`) so the owner can remove it entirely.
