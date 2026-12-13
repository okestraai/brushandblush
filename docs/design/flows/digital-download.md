# Flow: digital download

**Goal:** a customer who picks *Download* gets a print-ready file within seconds of paying, knows how
to print it correctly, and can get it again later.
**Success measure:** % of download orders with a `download_file` within 10 min of `pay`; support
contacts per 100 download orders; "wrong scale" complaints.

Requirements: CFG-10, DIG-1..11, DIG-13/14 (P1 hooks), ORD-2, ACC-2, ANA-1.

---

## 1. Buying

| # | Screen | Action | Response |
|---|---|---|---|
| 1 | Design page | Taps *Download* card (side by side with Outline only / Full kit, DIG-1) | Copies and supply fields hide; medium becomes "I'll colour with" (drives print guide); size stays: "Print size" |
| 2 | Design page | Picks print size | Price updates; info line: "PDF at exact size, 300 DPI, plus a PNG. Includes colour guide and print guide." (DIG-2, DIG-3) |
| 3 | Design page | *Add to cart* | Line in cart with `Badge` "Download" |
| 4 | Checkout | Download-only cart: address and shipping steps skipped: "Nothing to ship — your files are ready after payment." (DIG-6) | Digital tax rules apply (server) |
| 5 | Checkout, above *Pay* | Reads licence + refund line (DIG-8, DIG-9) | Required checkbox **only for downloads**: "I understand downloads can't be refunded once opened, unless the file is faulty." |
| 6 | Confirmation | Downloads block | Files ready immediately (DIG-4) |

Licence text (short, shown before pay with link to `/legal/licence`):
"Personal use: print as many copies as you like for yourself or your own event. No reselling or
sharing the file." Embedded in the PDF footer and metadata.

## 2. Delivery points (DIG-4)

Same `DownloadList` pattern in three places: confirmation page, email, `/account/downloads`.

Per file row: thumbnail (`DesignTile` small) · title · size · "PDF · PNG" ·
*Download PDF* (primary) · *PNG* (secondary) · meta "{n} of {limit} downloads left · link valid until {time}".
Extras row per order: *Colour guide (PDF)* · *Print guide (PDF)*.

### Confirmation states

| State | Copy |
|---|---|
| `preparing` (files rendering after webhook) | Row skeleton + "Preparing your files… usually under a minute." Polls every 3 s. |
| `default` | **"Your files are ready."** "We've emailed the links too. Print at 'actual size' — the file has a 1-inch check mark so you can be sure." |
| `error` (render failed) | "Your file is taking longer than usual. We'll email it to {email} as soon as it's ready." Support alerted. |

### Email (ORD-2)

Subject main: **"Your Brush and Blush files are ready"**.
Body: one button per file *Download*, "Links work for 24 hours. Need a new one? Go to your downloads" (account link or guest order link), print tips summary.

### `/account/downloads`

| State | Copy |
|---|---|
| `loading` | 3 row skeletons |
| `empty` | `EmptyState` **"No downloads yet."** "Any design can be a print-at-home file. Look for Download on a design page." *Browse designs* |
| `error` | "Your downloads didn't load. Try again." *Try again* |
| `edge:link-expired` | Row button becomes *Get a new link*; on tap: new signed link (24 h), `Toast` "New link ready." (DIG-5) |
| `edge:limit-reached` | Row: `Badge` warning "Download limit reached". "You've used all {limit} downloads for this file. Contact support and we'll reset it after a quick check." *Contact support* |

## 3. Edge cases

| Situation | Behaviour / copy |
|---|---|
| Email link expired (24 h) | Link page `/download/expired`: **"This link has expired."** "For your security, download links last 24 hours." *Get a new link* (signed-in → reissues; guest → sends a fresh link to the order email) |
| Guest lost the email | `/orders/lookup`: email + order number → resends links to that email only. If they lack the number: "Contact support — we'll verify your payment details and resend." |
| Printed at the wrong scale | Print guide headline: "Print at **actual size**, no scaling." 1-inch check mark on the sheet. |
| Watercolour on home inkjet | Print guide warning: "Home inkjet ink can run under watercolour. Use a laser printer or a print shop, or choose the shipped kit." (DIG-3) |
| Upgrade to a shipped kit within 14 days | Order detail: `Card` "Want the full kit? Your ${x} download counts toward it until {date}." *Upgrade* → design page with config prefilled and credit applied in cart as a line discount. |
| Faulty file | Order detail *Report a problem* → "The file is faulty" → refund or reissue (DIG-9 exception). |
| Chargeback after download | Download log (time, device) kept; no UI. |

## 5. Components

`OptionCard` (Download card), `PriceTag`, `Badge`, `Button`, `DesignTile`, `EmptyState`, `Skeleton`, `Toast`, `Card`.

## 6. Analytics

| Event | Properties |
|---|---|
| `download_file` | `order_number`, `design_id`, `file` (`pdf`\|`png`\|`colour_guide`\|`print_guide`), `source` (`confirmation`\|`email`\|`account`) |
| `download_link_reissue` | `order_number`, `source` |
| `download_limit_reached` | `order_number`, `design_id` |
| `download_upgrade_start` | `order_number`, `design_id` |

## Open questions

1. Default download limit per file (spec placeholder: 5).
2. What counts as "opened" for DIG-9: first successful file request (spec assumes yes).
3. Does an explicit checkbox for the non-refundable rule add too much friction? Spec keeps it for downloads only.
