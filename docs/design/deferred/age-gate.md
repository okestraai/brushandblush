> **DEFERRED: not in the MVP.** The owner removed the Intimate collection from the MVP (DECISIONS.md, 2026-12-13). This draft is kept only so the work is not lost if Intimate returns. Do not build from it, and do not extend it.

# Flow: age gate

**Scope:** the sister site (Intimate collection, `storefront = intimate`). The main store never shows
adult content at any level; its only nod is a text link (section 1).

**Goal:** an adult who wants the Intimate collection reaches the right level in as few steps as the
law in their region allows, and nobody else sees a single adult image, title or description
(PRD §1 goal 4; gate integrity = 0).
**Success measure:** gate integrity 0 (server-side test suite, NFR-10); `gate_view` → `gate_passed`
conversion; verifier abandonment rate.

Requirements: AGE-1..12, CHK-9, ACC-2, NFR-3, ANA-3, ANA-4, PRD §8, §13 (browsing and age gate).

## Enforcement (non-negotiable, for engineers)

- The gate is enforced on the server: every catalog and asset read takes the session's gate level
  (AGE-1). Ungated or under-level requests for adult designs return **404**, never 403 (403 confirms existence).
- Images above the session's level are never sent. Level 1 sees **server-pre-blurred derivatives**
  of Artistic/Explicit designs (no title, neutral alt) — `DesignTile blur="locked"`. CSS blur is only
  for discretion of images the session is entitled to (`blur="discreet"`).
- Adult images only via short-lived signed URLs (AGE-2); every sister-site response sends
  `Cache-Control: private, no-store` and `X-Robots-Tag: noindex`; OG card is generic (AGE-4).
- The client never decides access from local state; gate status comes from the session endpoint.
- No identity documents stored; account stores level, method, timestamp, provider reference (AGE-6).
- DOB is stored on the account (`date_of_birth`) and is immutable after first submission.

---

## 1. Main store: the 18+ link

| Where | Copy | Notes |
|---|---|---|
| Home, lower section (below Custom) and footer, non-kids pages only | **18+ collection (separate site)** | Plain text link, body colour, no icon, no image. Hidden on `/kids/*` and kids design pages (AGE-10). Behind `main.sisterLinkEnabled`. |
| `/leaving-for-18` interstitial | Title **"You're leaving Brush and Blush"** · "Our adults-only collection lives on a separate site, {Sister brand}, with its own account. You'll need to be 18 or over." · *Continue* (primary) · *Stay here* (secondary, back to previous page) | `rel="nofollow noopener"`; no referrer to sister (`Referrer-Policy: no-referrer`). No analytics event carries anything but `leaving_for_sister`. |

The main store passes no session, cart or account to the sister site.

---

## 2. Levels and region rules

| Region rule | Level 0 (none) | Level 1 (signed in + DOB 18+) | Level 2 (third-party verified) |
|---|---|---|---|
| `level_1` | Gate page only | Tender (Sensual) unblurred; Figure/After dark as locked tiles | Everything, unblurred |
| `level_2` | Gate page only | "Verification is required where you are" + verify CTA; no tiles | Everything, unblurred |
| `block` | "Not available in your area" | same | same |

Region comes from the server (IP geolocation) on every request; at checkout the stricter of browsing
region and shipping address applies.

---

## 3. Steps

| # | Screen | User action | System response |
|---|---|---|---|
| 1 | Sister `/` (ungated) | Reads one line, taps *Enter (18+)* | `/enter`; `gate_view` { `step: start` } |
| 2 | `/enter` | Region checked first. If `block` → `/enter/unavailable`. Otherwise taps *Continue with an account* | Not signed in → sign-in/sign-up `Sheet` ([account-sign-in.md](account-sign-in.md)); returns to `/enter/birthday` |
| 3 | `/enter/birthday` | Enters DOB (three `Select`s: month, day, year), ticks "I'm 18 or over and want to see adult content", taps *Continue* | Server computes age. ≥ 18: level 1 granted (AGE-6) → if region `level_1`: home; if `level_2`: step 4. < 18: `/enter/locked`. `gate_dob_submit` (no DOB logged) |
| 4 | `/enter/verify` | Taps *Verify my age* | Redirect / embedded flow of the AgeVerifier provider |
| 5 | Provider | Completes verification | Returns to `/enter/verify/return?ref=…`; server confirms with provider (never trusts the query) |
| 6 | `/enter/verify/return` | — | Success: level 2 → home, `Toast` "You're verified." Fail/cancel/down: see states |
| 7 | Home (gated) | Browses | Tiles per level table |

Level 2 can also be started later from a locked tile or category: *Verify your age to view* → `/enter/verify`.

---

## 4. Screens, states and copy (After Hours voice)

### 4.1 Sister home, ungated `/`

No images, no category names. Monogram, brand name, then:
**"Art for two, after hours."** "Illustrated scenes for adults, drawn to be coloured together. You'll need to be 18 or over and signed in."
*Enter (18+)* (primary) · *Leave* (secondary → neutral external page, e.g. a search engine home).

### 4.2 `/enter`

| State | Copy |
|---|---|
| `default` (signed out) | **"Before you come in"** "This collection is for adults only. We'll ask you to sign in and confirm your date of birth. In some states we also need a quick age check through a trusted provider. We never see or keep your ID." *Continue with an account* · *Leave* |
| `default` (signed in, level 0) | Same title, button *Confirm your age* → `/enter/birthday` |
| `loading` | Skeleton of title + button (region lookup) |
| `error` | "We couldn't load this page. Try again in a moment." *Try again* |

### 4.3 `/enter/birthday` (level 1)

| Element | Copy / behaviour |
|---|---|
| Title | **"Your date of birth"** |
| Help | "We use this once to confirm you're 18 or over. You can't change it later." |
| Fields | Month / Day / Year `Select`s with visible labels; no default values |
| Checkbox | "I'm 18 or over and I want to see adult content." (required) |
| Button | *Continue* |
| Field error | "Enter your full date of birth." / "That date doesn't exist." |
| `submitting` | Button spinner "Checking…" |
| `error` | "Something went wrong. Your details weren't saved. Try again." |

### 4.4 `/enter/locked` (under 18)

Shown when DOB < 18. Server flags the account `under_18`; the gate can't be retried (DOB immutable, a
new DOB on the same account is refused, and the flag follows the email). Kind, no shame, no hint of content.

**"This site is for adults only"** "Based on the date of birth you entered, you can't use this site.
This can't be changed. If you made a mistake, contact support and we'll help."
*Close my account* (secondary — deletes account, keeps the under-18 flag hash on the email) · *Contact support* (link)

`gate_failed` { `reason: under_18` }.

### 4.5 `/enter/unavailable` (region blocked)

**"Not available in your area"** "Because of local law, this collection isn't available where you are right now." *Leave*. (No link to the main store: the two sites stay unconnected.)
Account and past orders stay accessible at `/account` (orders unaffected, PRD §13); thumbnails there are `locked`. `gate_failed` { `reason: region_blocked` }.

### 4.6 `/enter/verify` (level 2)

| State | Copy |
|---|---|
| `default` | **"A quick age check"** "Where you are, the law requires an age check through a trusted provider before you can view this collection. It takes about a minute. The provider confirms your age to us — we never see or store your ID." *Verify my age* · *Not now* (back to home at level 1, or `/enter` explainer in `level_2` regions) |
| `redirecting` | "Taking you to {Provider}…" |
| `edge:verifier-unavailable` | **"Age checks are down right now"** "Our verification provider isn't responding. Please try again later — we'll keep your place." *Try again* · *Back*. Level 2 content stays locked. **No fallback to date-of-birth or self-declaration.** `gate_failed` { `reason: verifier_unavailable` } |
| `edge:verifier-failed` | **"We couldn't verify your age"** "The check didn't go through. You can try again, or contact support if you think this is wrong." *Try again* · *Contact support*. `gate_failed` { `reason: verifier_failed` } |
| `edge:cancelled` | "Verification wasn't finished. You can try again any time." *Try again* · *Back*. `gate_failed` { `reason: verifier_cancelled` } |
| `edge:verifier-under-18` | Provider says under 18 → same as `/enter/locked`, method `verifier`. |
| `loading` (return) | "Confirming with {Provider}…" (poll up to 20 s, then "This is taking longer than usual. We'll email you when it's done." ) |

### 4.7 Locked tiles and categories (level 1, `level_1` region)

- `DesignTile blur="locked"`: server-blurred image, lock icon, label **"Verify your age to view"**, no title, alt "Illustrated design, adults collection". Tap → `/enter/verify`.
- Category page for a locked category shows a header card: **"Verification needed"** "These designs need a quick age check." *Verify my age* + locked tiles.

### 4.8 Discretion after the gate

- Cart, order history, account: `DesignTile blur="discreet"` with "Tap to show" (CHK-2, AGE-12). Reveal per tile, not persisted.
- Header **Hide** `IconButton` (label "Hide adult content"): instant; blurs every tile, sets the session to level-0 browsing (AGE-8), shows `Toast` "Hidden. Turn it back on in Account." Account switch "Hide adult content" does the same persistently.
- Hide on with Intimate items in cart: items stay, blurred and neutrally named, note: "Items are hidden because 'Hide adult content' is on." (PRD §13).

### 4.9 Other edge cases

| Situation | Behaviour / copy |
|---|---|
| Ungated direct link to `/d/:id` or `/c/*` | Generic 404: **"Page not found"** "This page doesn't exist or isn't available." *Enter (18+)* · *Home*. No title, image or hint (PRD §13). Same response for nonexistent ids. |
| Location changes to a blocked region mid-session | Next request returns the blocked state; open pages swap to `/enter/unavailable` on next navigation; cart kept but uncheckoutable; orders unaffected. |
| Region requires level 2, user is level 1 | Home shows only the verify card; no tiles. |
| Sign-in on a new device (gated account) | Content stays hidden until a fresh sign-in check (re-enter password / magic link within the session) or PIN (P1, AGE-11): **"Welcome back"** "For your privacy, confirm it's you on this device." |
| Shared link previewed on social | Generic OG card: brand name + plain image (AGE-4). |
| Sign-out | Server invalidates session; signed URLs expire within minutes; pages had `no-store`. |
| Search for an explicit term while ungated | Not possible on sister (search requires gate). On main: general results only, no "did you mean" hints. |

---

## 5. Components

`Button`, `IconButton` (Hide), `Select` (DOB), `Card`, `DesignTile` (`blur="discreet" | "locked"`),
`EmptyState` (404, blocked, locked, verifier down), `Skeleton`, `Toast`, `Sheet` (sign-in).

## 6. Analytics (first-party only, ANA-3)

| Event | Properties |
|---|---|
| `gate_view` | `step` (`start`\|`birthday`\|`verify`\|`locked`\|`unavailable`), `region_rule` |
| `gate_dob_submit` | `result` (`passed`\|`under_18`) — never the date |
| `gate_passed` | `level` (1\|2), `method` (`self_declared`\|`verifier`) |
| `gate_failed` | `reason` (`under_18`\|`verifier_failed`\|`verifier_unavailable`\|`verifier_cancelled`\|`region_blocked`) |
| `gate_verify_start` | `provider` |
| `gate_hide_adult_toggled` | `on` (bool), `source` (`header`\|`account`) |
| `leaving_for_sister` (main store) | — |

## Open questions

1. Legal: fill the region table before Milestone 5 (blocking).
2. Should `level_2` regions show Tender (Sensual) at level 1? Spec says no (safer).
3. Under-18 flag after account deletion: keep a hashed email to stop re-registration? Spec assumes yes; needs privacy review.
4. Fresh sign-in check on new device: password/magic link re-confirm vs PIN only once AGE-11 ships.
