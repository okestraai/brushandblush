# Flow: account and sign-in

**Goal:** signing in never blocks a purchase on the main store (guest checkout allowed), and when it
is needed (order tracking, downloads) it takes one tap or one email.
**Success measure:** sign-in completion rate; magic-link click-through; guest-claim rate (ACC-3).

Requirements: ACC-1..5, ORD-1, ORD-3, ORD-4, ORD-6 (P1), CHK-1, CHK-9, AGE-8, AGE-11 (P1), AGE-12 (P1), NFR-6.


---

## 1. Sign-in

Surfaces: `/sign-in` page, and the same form inside a `Sheet side="bottom"` from checkout and the header.
One form handles sign-in and sign-up.

| Element | Copy |
|---|---|
| Title | **"Sign in or create an account"** |
| Social | *Continue with Apple* · *Continue with Google* (full-width secondary buttons, provider icons) |
| Divider | "or" |
| Email field | Label "Email" |
| Primary | *Email me a sign-in link* |
| Secondary link | "Use a password instead" → reveals password field and *Sign in*; "Forgot password?" sends a link |
| Footnote | "New here? We'll create your account when you sign in." + Terms/Privacy links |

### Steps

| # | Screen | Action | Response |
|---|---|---|---|
| 1 | Sign-in | Enters email, *Email me a sign-in link* | `/sign-in/check-email` (or sheet state) — same response whether or not the account exists |
| 2 | Check email | Opens link on same device | `/auth/callback` verifies, sets HTTP-only session cookie, returns to `returnTo` (cart merges, CHK-1) |
| 2b | Social | Apple/Google | OAuth → `/auth/callback` → `returnTo` |
| 3 | Return | — | `Toast` "You're signed in." |

### States

| State | Copy |
|---|---|
| `check-email` | **"Check your email"** "We sent a sign-in link to {email}. It works for 15 minutes." *Open email app* (mobile, `mailto:` fallback hidden on desktop) · "Didn't get it? *Send again*" (enabled after 30 s) · *Use a different email* |
| `submitting` | Button spinner |
| `edge:link-expired` | `/auth/callback` → **"That link has expired."** "Sign-in links last 15 minutes. We can send a new one." *Send a new link* |
| `edge:link-used` | **"That link has already been used."** *Send a new link* |
| `edge:other-device` | Link opened on another browser: signs in on that browser; original tab shows "Signed in on another device? Refresh here once you're done." *(draft)* |
| `edge:wrong-password` | "That email and password don't match. Try again or use a sign-in link." |
| `edge:rate-limited` (NFR-6) | "Too many attempts. Wait {n} minutes and try again." |
| `edge:oauth-cancelled` | `Toast` "Sign-in was cancelled." |
| `error` | "We couldn't sign you in. Try again in a moment." |

### In checkout (main store)

Contact step shows "Have an account? *Sign in*" (link). Opens the sign-in `Sheet`; on success the sheet
closes, contact and saved addresses fill in, focus returns to the next empty field. Guests never see a
forced sign-in on the main store.

### Guest claim (ACC-3)

Confirmation page card: **"Track this order and save your details"** "Create an account with {email}." *Create account* → magic link to that email (or password). On first sign-in with that email, all guest orders with it attach: `Toast` "We added {n} past orders to your account."

---

## 2. Account area (main) `/account`

Mobile: overview list of sections (cards with chevrons). Desktop: left nav + content.

| Page | Content | Empty / error |
|---|---|---|
| Overview | Greeting "Hi {first name}", latest order card (status `Badge`, arrival date), links: Orders, Downloads, Addresses, Preferences, Privacy, *Sign out* | — |
| Orders `/account/orders` | List: date, number, item thumbs (max 3 + "+2"), total, status `Badge` | **"No orders yet."** "When you order a kit, you'll track it here." *Browse couples* |
| Order detail | Status timeline, tracking link, items, totals, addresses, actions | Order not found → 404 |
| Downloads | See [digital-download.md](digital-download.md) | |
| Addresses | List with *Edit*, *Remove*, "Default" `Badge`, *Add address* | **"No saved addresses."** "We'll save one when you check out." |
| Preferences (ACC-5) | Toggles: "Date-night ideas and new designs", "Kids designs and offers". | |
| Privacy (ACC-4) | *Download my data*, *Delete my account* | |

All pages: `loading` = skeletons in layout; `error` = "This didn't load. Try again." *Try again*.

### Order status timeline (ORD-1)

Status → `Badge` tone and customer copy:

| Status | Badge | Line |
|---|---|---|
| paid | info "Order placed" | "We've got your order." |
| in production | info "Being made" | "We're printing and packing your kit." |
| shipped | primary "Shipped" | "On its way. *Track parcel*" |
| delivered | success "Delivered" | "Delivered {date}. Enjoy your night." |
| on hold | warning "On hold" | "We've paused your order to fix something. We'll email you." |
| cancelled | neutral "Cancelled" | "Cancelled. Your refund is on its way." |
| refunded | neutral "Refunded" | "Refunded {amount} on {date}." |

Timeline shows the four happy-path steps (placed → being made → shipped → delivered) with the current one marked (text + icon, not colour alone).

### Order actions

| Action | Rule | Copy |
|---|---|---|
| Cancel (ORD-3) | Only while `paid` (before production) | *Cancel order* → confirm `Sheet` "Cancel this order?" "You'll get a full refund of {amount}." *Cancel order* (danger) · *Keep it*. After production: button hidden, text "This order is being made, so it can't be cancelled. *Get help*" |
| Report a problem (ORD-4) | After `shipped` within claim window | `Sheet`: choose "Damaged", "Misprinted", "Something's missing", "File is faulty" (downloads) → add photos (required for physical) → "Reprint or refund?" → *Send report*. Done: **"Thanks — we're on it."** "We'll reply within one business day." |
| Reorder (ORD-6, P1) | Any order | *Order again* → cart with same configurations (unavailable items flagged) |
| Upgrade download (14 days) | Download items | See [digital-download.md](digital-download.md) |

### Export and delete (ACC-4)

| Step | Copy |
|---|---|
| Export | *Download my data* → "We're preparing your data. We'll email a link to {email} within 24 hours." |
| Delete | *Delete my account* → `Sheet` **"Delete your account?"** "This removes your details, addresses and saved designs. Order records we must keep for tax are anonymised." Type-to-confirm not required; *Delete account* (danger) · *Keep account* |
| Delete with open order | "You have an order on its way. We'll delete your account after it's delivered and the claim window ends ({date}). Marketing emails stop now." *Schedule deletion* |
| Done | Signed out; page: **"Your account is scheduled for deletion."** |

---

## 4. Components

`Sheet`, `Button`, `IconButton`, `Card`, `Badge`, `Toast`, `EmptyState`, `Skeleton`, `DesignTile`, `Select` (address state), `OptionGroup` (problem reasons).

## 5. Analytics

| Event | Properties |
|---|---|
| `sign_in_start` | `surface` (`page`\|`checkout`\|`header`) |
| `sign_in` | `method` (`magic_link`\|`password`\|`google`\|`apple`), `new_account` (bool) |
| `sign_up` | `method` |
| `magic_link_resend` | — |
| `guest_order_claimed` | `order_count` |
| `order_cancel` | `order_number` |
| `problem_report` | `order_number`, `reason`, `outcome_requested` |
| `data_export_request` / `account_delete_request` | `scheduled` (bool) |

## Open questions

1. Magic-link lifetime: spec assumes 15 minutes.
2. Claim window length for damaged/missing items (PRD open question) — drives *Report a problem* visibility and deletion scheduling.
