# Flow: custom photo-to-outline

Photo guide → sign in → choose photo → consent → upload + safety check → crop → detail level →
three variants (regenerate, capped) → pick → configure → cart. PRD §6, §9.

**Goal:** a couple turns one of their own photos into a colourable outline and buys it like any catalog design.
**Success measure:** `custom_preview_ready` within 60 s of `custom_generate` for ≥ 95% of jobs (CUS-6);
pick rate (`custom_variant_pick` / `custom_preview_ready`); refusal rate by reason; drop-off per step.

**Entry points:** home "From your photo" card; nav "Custom"; `/custom` from search/ads; account
"My designs" → *Make another*; order-history *Reorder* on a custom line (CUS-10, retained outline only).

Requirements: CUS-1..9 (P0), CUS-10 (P1), CUS-11 (P1, slot only), MOD-8..14 (P0), MOD-15..17 (P1), ACC-2, ACC-4,
STO-2, STO-5, CFG-1..3, ANA-1. Edge cases: EC-CUS-01..13, EC-OPS-06.

Wireframe: [../wireframes/custom.html](../wireframes/custom.html).

---

## 0. Feature switch

`CUSTOM_OUTLINES_ENABLED` (default **off**; the API refuses to turn it on in production while the classifier or
hash matcher is a mock).

| Switch | Home card / nav | `/custom` |
|---|---|---|
| on | Live entry, no badge: **From your photo** — "Your first date or your dog, turned into an outline." | The flow below |
| off | Same card with `Badge tone="neutral"` **Coming soon** | Guide page with the upload area replaced by a waitlist form: "Custom outlines are almost ready. Leave your email and we'll tell you first." *Notify me* |

The card is always the fourth on home (STO-1). The web app reads the switch from the public settings endpoint;
it never decides from env.

---

## 1. Routes

| Route | Screen | Auth |
|---|---|---|
| `/custom` | Guide + start (step 1) | public |
| `/custom/new` | Choose photo + consent + upload (step 2) | signed in |
| `/custom/uploads/:uploadId` | Everything after upload: checking, refusal, in review, crop, detail, generating, variants. One route, state from the server, so refresh, Back and the email link all land on the right step | owner only |
| `/account/designs` | My designs: private outlines and uploads in review (ACC-2) | signed in |
| `/account/designs/:designId` | Private design page + configurator (step 9) | owner only |

Uploads belong to an account (`Upload.userId`), so sign-in happens **before** choosing a photo, never after
the customer has done the work. *Choose a photo* on `/custom` opens the sign-in `Sheet` for guests
(magic link, Google, Apple; [account-sign-in.md](account-sign-in.md)), then continues to `/custom/new`.
Sheet heading: "Sign in to keep your photo private" · body: "Your outline is saved to your account and only you can see it."

Private design URLs use the design id, never a slug from the photo, and return the normal 404 for anyone but the
customer who uploaded it and trained moderators (`canReadDesign`; owner rule G-36: the store-owner role and other staff cannot read custom photos or designs). They are `noindex`, never in sitemaps, never in OG previews.

---

## 2. Steps

A `Stepper` at the top of every step screen: **Photo · Check · Crop · Style · Pick** (5 steps; configure is the
normal design page). On mobile it shows as "Step 2 of 5 · Check" with a thin progress bar; on desktop the labelled row.

| # | Screen | User action | System response | Event |
|---|---|---|---|---|
| 1 | Guide `/custom` | Reads the guide, taps *Choose a photo* | Guest → sign-in sheet; signed in → `/custom/new` | `custom_start` |
| 2 | Choose photo | Picks a file (library or camera) | Client checks type and size (§4); shows a local thumbnail (JPEG/PNG/WebP) or a file chip (HEIC) | `custom_file_selected` (`type`, `size_band`) / `custom_file_rejected` (`reason`) |
| 3 | Consent | Ticks the ownership + consent statement (unticked by default, required) | *Upload and check* enables | — |
| 4 | Upload | Taps *Upload and check* | Upload with progress bar; server stores consent with the upload (MOD-12) | `custom_upload_complete` |
| 5 | Checking | Waits (usually < 10 s) | Nudity/sexual scan (MOD-8) + hash match (MOD-9) + quality checks; orientation fixed from metadata (CUS-1). Result: accepted → crop; refused → §6; uncertain → in review (§7) | `custom_scan_result` (`result`: `accepted`\|`refused`\|`in_review`, `reason_code`) |
| 6 | Crop | Drags/zooms the photo in a frame; picks Portrait/Landscape | Frame ratio follows orientation; sizes the crop can print are listed live (CUS-2) | `custom_crop_confirm` (`orientation`, `max_size`) |
| 7 | Detail level | Picks Simple / Medium / Intricate | — | `custom_detail_select` (`level`) |
| 8 | Generating | Waits (target < 60 s) | Conversion job, then second scan of each outline (MOD-11); progress state, retry on failure (CUS-6) | `custom_generate`, `custom_preview_ready` (`duration_ms`, `variant_count`, `withheld_count`) / `custom_preview_failed` (`attempt`) |
| 9 | Variants | Compares up to 3 watermarked previews, zooms, picks one or regenerates | Regenerate uses one try (cap = `CONVERSION_REGENERATIONS_PER_UPLOAD`, default 3) | `custom_regenerate` (`level`, `left`) |
| 10 | Pick | Taps *Use this outline* | Private design created on the account (CUS-7); go to `/account/designs/:designId` | `custom_variant_pick` (`variant`, `regenerations_used`) |
| 11 | Configure | Size, medium, kit, copies as usual (copies default 1) | Live price; sizes beyond the photo's resolution disabled with a reason | `configure`, `add_to_cart` with `is_custom: true` |

Tap budget on a phone (signed in, photo already on the phone): Choose (1) → pick photo (2) → consent (1) → upload (1)
→ crop confirm (1) → detail (1) → wait → pick (1) → add to cart (1) ≈ **9 taps + ≤ 70 s of waiting**.

---

## 3. Step 1: guide `/custom`

Heading: **Turn your photo into an outline** · Lead: "Upload one photo. We draw it as clean line art you colour in
together. Takes about a minute."

"Photos that work best" — three tiles with a line-art icon each (no real photos of people on this page):

| Tile | Title | Line |
|---|---|---|
| ✓ | Good light | Daylight or a bright room. No heavy shadows. |
| ✓ | Clear subjects | Faces and shapes easy to see. Up to about six people. |
| ✓ | Simple background | A plain wall, a beach, a park. Less clutter, cleaner lines. |

"We can't use" (plain list, `ink` text, an X icon plus words, never colour alone):
Screenshots or photos of a screen · Blurry or very dark photos · Famous people, film stills, logos or cartoon
characters · Artwork you didn't make · Nudity or anything sexual.

"Your photo stays private" panel (`Card tone="sunken"`):
- Only you can see your photo and outline. Trained moderators may check a photo if our system is unsure; every view is logged.
- We never use your photo to train models or in our marketing.
- We delete your photo 30 days after upload if you don't order, or 90 days after delivery if you do. You can delete it sooner.

Formats line under the CTA: "JPEG, PNG, HEIC or WebP, up to 25 MB."
Primary CTA (sticky bottom bar on mobile): *Choose a photo*. Secondary link: *See example outlines* (opens a sheet
with three photo → outline pairs, from staff-made samples).

Signed-in customers with uploads in progress see a banner above the guide: "You have an outline waiting. *Continue*"
→ newest open `/custom/uploads/:id`.

---

## 4. Steps 2–4: choose, consent, upload `/custom/new`

`FileDrop` (one file). Mobile: the whole drop area is a button "Choose a photo" opening the OS picker
(`accept="image/jpeg,image/png,image/heic,image/heif,image/webp"`; no `capture` attribute so the library and camera
both appear). Desktop: drag-and-drop plus the button.

Client-side checks (the server repeats them and detects type from content, NFR-7):

| Case | Inline error (`role="alert"` under the drop area) |
|---|---|
| Wrong type (e.g. GIF, PDF, video) | "That file type won't work. Choose a JPEG, PNG, HEIC or WebP photo." |
| Over 25 MB | "That photo is {n} MB. The limit is 25 MB. Try a smaller copy (most phones have a 'Large' or 'Medium' share size)." |
| More than one file dropped | "One photo at a time. We've kept the first one." (keeps the first) |
| Empty / unreadable file | "We couldn't read that file. Try choosing it again." |

After selection: thumbnail (or a file chip "IMG_2041.HEIC · 4.2 MB" for HEIC, which browsers can't preview) with
*Change photo*.

**Consent** (MOD-12), below the photo, one checkbox, unticked, required:

> ☐ This is my photo, or I have the right to use it, and everyone in it has agreed to me using it.

Help link under it: *What does this mean?* (opens a sheet: "If someone in the photo hasn't agreed, don't upload it.
Anyone can ask us to remove an image of them; see our takedown page.") Links to `/legal/takedown` (MOD-16).

*Upload and check* (primary, full width, bottom bar) stays enabled; tapping it without consent focuses the checkbox
and shows "Tick the box to confirm you can use this photo." (we don't disable buttons silently, purchase.md §5).

**Upload progress:** `ProgressBar` with percent and "Uploading… 62%"; *Cancel* (ghost). Upload failure:
"The upload stopped. Check your connection and try again." *Try again* (keeps the file and consent).

---

## 5. Step 5: checking

`/custom/uploads/:id`, status `received`/`scanning`. Thumbnail is **not** shown during the check: the screen shows a
neutral line-art illustration only. (We never echo an unscanned upload back from the server; the local thumbnail is
cleared as soon as the upload completes.)

Heading: **Checking your photo** · "This usually takes a few seconds." Three-line checklist with live ticks:
Uploaded ✓ · Checking it's a good fit… · Getting it ready. Polite live region announces each line.
Polling: every 2 s; after 30 s change the line to "Still checking. You can leave this page; we'll email you when it's
ready." with *Go to my designs*.

Accepted → the crop step appears in place (no extra tap). The server returns the **orientation-corrected** working
copy for crop (CUS-1); only now is the photo shown back.

---

## 6. Refusal states

A failed check stops the flow with a plain explanation (PRD §6 step 3). Every refusal screen uses `EmptyState`
(not `tone="error"`: these aren't system faults) with one primary action. The photo is not shown on any refusal.
Copy is keyed by `refusalCode` from the API; the client never infers a reason.

| `refusalCode` | Heading | Body | Actions |
|---|---|---|---|
| `too_small` (no size works) | This photo is too small to print | "It would come out blurry even at 5×7. Try the original photo rather than a screenshot or a copy from a chat app." | *Choose another photo* |
| `no_subject` / `blurry` / `too_dark` | We couldn't get clean lines from this one | "{blurry: It looks a little blurry. \| too_dark: It's quite dark. \| no_subject: We couldn't find a clear subject.} Photos in good light with a clear subject work best." + the three guide tiles in compact form | *Choose another photo* · *See photo tips* |
| `screenshot` | Screenshots don't convert well | "Use the original photo from your camera roll instead." | *Choose another photo* |
| `public_figure` / `logo_or_character` / `artwork` (MOD-15) | We can't make this one | "Photos of famous people, logos, cartoon characters and other people's artwork can't be turned into outlines." | *Choose another photo* |
| `policy` (MOD-8: nudity or sexual content) | We can't make this one | "This photo doesn't meet our photo rules, so we haven't converted it. We only make outlines from everyday, non-sexual photos." | *Read our photo rules* · *Choose another photo* |
| `generic` | We couldn't process this photo | "We're not able to make an outline from it. If you think that's a mistake, contact us." | *Contact us* |
| `rate_limited` (MOD-17) | Let's pause for today | "You've tried several photos that we couldn't use. You can try again tomorrow, or contact us if you need help." | *Contact us* |

Rules:
- **`generic` is the only copy the customer sees for a suspected CSAM match (MOD-10, EC-CUS-06)**, and it is also
  used for any refusal the API doesn't classify, so it never singles anything out. No retry button, no detail, no
  thumbnail, same layout and timing as the other refusals. A frozen account sees the ordinary "Something went wrong"
  page on its next action; the UI never says "frozen" or "reported".
- `policy` copy is neutral and never names what was detected.
- Analytics send `reason_code` as above, except `generic` stays `generic` (analytics must not distinguish a hash match).
- `too_small` **with** some sizes possible is not a refusal: flow continues and the crop step shows the limit (§8).
- Refusals count toward the rate limit server-side; the UI just renders `rate_limited` when told.

---

## 7. "In review" state (MOD-13)

Uncertain results go to a human. Status `in_review`.

Heading: **We're taking a closer look** · "Our system wasn't sure about this photo, so a person on our team will check
it. You'll get an email within one business day. Nothing to do until then." Below: "Only trained moderators see
photos in review, and every view is logged."
Actions: *Go to my designs* (primary) · *Try a different photo* (secondary; the first stays in review).

If the moderation queue is running long (EC-OPS-06, API flag `reviewSlow`): replace "within one business day" with
"within {n} business days. We're busier than usual."

`/account/designs` lists it as a row with `Badge tone="info"` **In review** and the upload date; no thumbnail.

Outcome email (template owned by commerce/custom lanes; copy here):
- Approved — subject "Your photo is ready to draw" · body "Good news: your photo passed our check. Pick a style and
  see your outline in about a minute." CTA *Continue* → `/custom/uploads/:id` (crop step).
- Refused — subject "About the photo you uploaded" · body uses the matching refusal copy from §6, never more detail.

---

## 8. Step 6: crop

Full-width crop canvas (pinch-zoom and drag on mobile, drag handles + zoom slider on desktop, arrow keys move,
+/− zoom for keyboard users). Frame ratio from the size family:

| Orientation toggle | Frame ratio | Notes |
|---|---|---|
| Portrait (default if photo is taller) | 4:5 (8×10, 16×20); 5×7 and 11×14 print with a thin margin | Supported sizes from the seeded `SizeOption`s; no square size (DECISIONS: no square designs) |
| Landscape | 5:4 | — |

`OptionGroup layout="row"` *Portrait · Landscape*, then under the canvas, live as the crop changes:

> **This crop prints sharply up to 11×14.** 16×20 needs a larger photo.

(sizes from the API's resolution check for the crop rectangle, CUS-2; text only, plus a small check/cross icon per
size chip: `5×7 ✓ 8×10 ✓ 11×14 ✓ 16×20 ✗`.) If zooming in drops the largest size, the line updates and announces.

Group photo (EC-CUS-03, API `faceCount ≥ 6`): `Card tone="highlight"` above the canvas: "Lots of faces! Small faces get
simplified. 11×14 or larger keeps the most detail."

Primary: *Next: choose a style*. Secondary: *Choose another photo*.

---

## 9. Step 7: detail level (CUS-5)

`OptionGroup layout="stack" variant="card"`, three `OptionCard`s each with a small line-art sample of the same
staff example at that level:

| Value | Title | Description | Meta |
|---|---|---|---|
| `simple` | Simple | Bold lines, big shapes. Relaxed, about an hour. | About 40 areas to colour |
| `medium` (default) | Medium | Balanced detail. A proper evening. | About 90 areas |
| `intricate` | Intricate | Fine lines and texture. For patient hands. | 180+ areas |

Area counts are illustrative copy (owner to confirm against the converter, D6). Primary: *Draw my outline*.

---

## 10. Step 8: generating (CUS-6)

Heading: **Drawing your outline** · `ProgressBar` (indeterminate stripes until the job reports a stage, then
stepped): "Tracing the shapes… · Cleaning up lines… · Final check…". Line under it: "Usually under a minute."
After 60 s: "Taking a little longer than usual." After 120 s: "Still working. You can leave; we'll email you when
it's ready." + *Go to my designs*. Polite live region; `aria-busy` on the variant area.

Failure after the job's automatic retries (EC-CUS-09):
- Retryable: `EmptyState tone="error"` "Our drawing tool stopped partway. That one's on us." *Try again*
  (doesn't use a regeneration).
- Service down: "Our drawing tool is down right now. We'll email you as soon as it's back and your outline is ready."
  *Go to my designs*. (Job is re-queued server-side.)

---

## 11. Step 9: variants, regenerate, pick

Up to three watermarked, low-resolution previews (CAT-5 rules apply to custom too), labelled **Version A / B / C**
(never "1st best").
- Mobile: swipeable carousel with dots + "Version B of 3" text; tap opens a full-screen zoom `Sheet` (pinch to zoom).
  Selected version gets the `primary` border and a "Selected" label.
- Desktop: three columns; hover shows a magnifier; click opens `ImageCompare` (two versions side by side, synced zoom).
- Each version shows its detail level and the line "Prints sharply up to {max size}".

Withheld versions (MOD-11 second scan): if the API returns fewer than three, show the ones that passed and a quiet
note: "We left out a version that didn't pass our final check." If none passed: show the `policy` refusal (§6) for
a policy flag, or the in-review state (§7) if uncertain.

**Regenerate** (secondary button): *Try again* with a line "{left} of {cap} tries left for this photo". Tapping opens a
small sheet: "Try again with: Simple · Medium · Intricate" (current pre-selected) + *Draw again*. New versions replace
the current set; the previous set stays reachable under "Earlier versions" (collapsed) until the customer picks, so a
regenerate never loses a version they liked.

**Cap reached** (EC-CUS-08): *Try again* is replaced by text "You've used all {cap} tries for this photo." and two
options: *Use one of these* (scrolls to versions) · *Try a different photo*. No charge until they add to cart. If the
touch-up service (CUS-11, P1) is switched on later, a third option appears: *Ask an artist to tidy it ({price})*;
not built in the MVP.

**Pick:** primary *Use this outline* (bottom bar, shows the selected version letter). Creates the private design
(server), then navigates to `/account/designs/:designId`. Loading: button `loading`; failure: toast
"Couldn't save your outline. Try again." with *Try again*.

---

## 12. Step 10: configure the private design `/account/designs/:designId`

Same layout and configurator as the design page ([purchase.md §3](purchase.md#3-design-page-and-configurator)) with these differences:

- Title: "Your outline · {date}" (editable inline: *Rename*, 60 chars, plain text). Badge `Badge tone="neutral"`
  with a lock icon: **Only you can see this**.
- Gallery: the chosen watermarked preview only; no coloured example (none exists). Line: "The printed version has
  no watermark."
- Sizes above the photo's limit are **disabled with the API reason** "Your photo is too small for 16×20" (CFG-2 pattern,
  `reasonCode: custom_resolution`), never hidden.
- Medium, kit, copies and supplies behave as catalog designs (copies default 1; custom surcharge +$15 per design and custom download $14 come from the quote, docs/pricing.md). Custom is general rating only; kids-only supply rules
  don't apply.
- Below the configurator, "Your photo" panel: "We'll delete your photo on {date}." *Delete my photo now* (danger
  ghost) → confirm sheet: "Delete your photo? Your outline stays in your account, but you won't be able to make new
  versions from this photo." *Delete photo* / *Keep it*. If an order is in production: "Your photo is part of an order
  being printed. We'll keep only the print file until it's delivered, then delete it." (EC-CUS-10).
- No reviews, no wishlist heart, no share button, no "More like this".
- Add-to-cart, added sheet, cart and checkout are the normal purchase flow. Cart line shows the preview and
  "Custom outline"; the line's thumbnail comes from a signed owner-only URL.

### `/account/designs` (ACC-2)

Grid of `DesignTile`s for picked outlines (title, date, "Order again"), plus status rows for uploads not yet picked:
*Checking*, *In review*, *Ready to pick* (CTA *Continue*), *Couldn't use this photo* (no thumbnail).
Empty: `EmptyState` "No custom outlines yet" · "Turn a favourite photo into something to colour together." *Start with a photo*.
Reorder (CUS-10): *Order again* opens the configurator; if the outline was deleted (EC-CUS-11): "This outline has been
deleted, so we'd need the photo again." *Upload a photo*.

---

## 13. States summary (STO-5)

| Screen | Loading | Empty | Error |
|---|---|---|---|
| Guide | Static, prerendered | — | Settings fetch fails → assume switch off (waitlist), never show upload on doubt |
| Choose/upload | — | Drop area | §4 table |
| Checking | §5 | — | Poll fails 3× → "We lost touch with the server. Your photo is safe. *Refresh*" |
| Crop | Canvas skeleton | — | Image load fails → "Couldn't load your photo. *Try again*" |
| Generating | §10 | — | §10 |
| Variants | 3 tile skeletons | none passed → §11 | Preview URL expired → silent re-fetch of signed URLs, then "Preview unavailable" tile |
| My designs | Tile skeletons | §12 | Page `EmptyState tone="error"` *Try again* |

---

## 14. Accessibility

- Crop is keyboard-operable (arrows move 10 px, Shift+arrows 50 px, +/− zoom) and has a *Reset crop* button.
  A non-visual alternative: *Use the whole photo* (centres the largest frame) so a screen-reader user isn't stuck.
- Variants are a radio group (`OptionGroup`) under the carousel visuals; alt text "Outline version A, medium detail".
  Never describe the people in the photo in alt text.
- Progress and status changes go through one polite live region; refusals use `role="alert"` on the heading.
- All primary actions in the bottom bar on mobile (STO-2).

---

## 15. Analytics (add to `AnalyticsEvent` in contracts)

`custom_start`, `custom_file_selected`, `custom_file_rejected`, `custom_upload_complete`, `custom_scan_result`,
`custom_crop_confirm`, `custom_detail_select`, `custom_generate`, `custom_preview_ready`, `custom_preview_failed`,
`custom_regenerate`, `custom_variant_pick`, `custom_photo_delete`. Properties as in §2. No event ever carries the
image, file name, face count or a design title for custom designs; `design_id` only.

---

## 16. API needs (requested in tasks/todo.md "Contract changes")

Upload status DTO: `status`, `refusalCode` (enum above), `reviewSlow`, `printableSizeIds` (for the whole photo), `faceCount`
bucket (`few` | `many`), `regenerationsLeft`, `regenerationCap`, `workingImageUrl` (signed, only when accepted).
Crop check: `POST /custom/uploads/:id/crop-check {rect, orientation}` → `printableSizeIds`. Job DTO: `status`,
`stage` (`tracing` | `cleaning` | `checking`), `variants[{id, level, previewUrl, maxSizeId}]`, `withheldCount`.
Pick → `{ designId }`. Public settings endpoint exposes `CUSTOM_OUTLINES_ENABLED`.

## Open questions (owner)

1. Region counts per detail level (§9) depend on the converter choice (D6).
2. Is touch-up (CUS-11) wanted at all, and at what price? Spec leaves a slot only.
3. Square crops: no square size exists; spec offers portrait/landscape only.
4. Max people per photo we promise ("up to about six") — owner/converter to confirm.
