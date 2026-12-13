# Flow: reviews and wishlists

Reviews with photos of finished pieces, moderated before display (CAT-10). A wishlist per account and a shared
read-only link so a couple can pick together (CAT-9).

Requirements: CAT-9, CAT-10, CAT-5, CAT-7, MOD-8 (photo scan), STO-2, STO-5, ACC-2, ANA-1. Edge case: EC-GRO-04.
Switches: `REVIEWS_ENABLED`, `WISHLISTS_ENABLED`. API: `CATALOG_ROUTES` in `packages/contracts/src/catalog-gate.ts`
(limits from `REVIEW_LIMITS`: 4 photos, 8 MB each, JPEG/PNG/WebP, title 120, body 4,000).
Wireframe: [../wireframes/reviews-wishlists.html](../wireframes/reviews-wishlists.html).

Neither feature appears on custom (private) designs.

---

## Part A — Reviews (CAT-10)

**Goal:** buyers see honest, moderated proof of what a finished piece looks like; reviewers can leave one in under a
minute from their phone. **Measure:** reviews per 100 delivered orders; approval rate; time in moderation.

### A1. On the design page

Position: below the configurator and "What's in the kit", above "More like this". On mobile the summary also appears
as a one-line link under the title: `★★★★☆ 4.6 · 38 reviews` (tap scrolls to the section). No reviews → no line
under the title (never "0 reviews").

Section **Reviews**:
- Summary: `StarRating` (display, value 4.6) + "4.6 out of 5 · 38 reviews" + distribution bars (5→1 stars, each row
  "5 stars, 29 reviews", bar is decoration with the count in text).
- Photo strip: finished-piece photos from approved reviews, horizontal, tap opens a gallery `Sheet` with the review
  each photo belongs to. Photos are signed URLs (expire, re-fetch on error).
- First 3 reviews (newest with photos first), each: stars + title + body (clamped at 5 lines, *Read more*), author
  ("Jamie R."), date ("November 2026"), `Badge tone="success"` **Bought this kit** when `verifiedPurchase`.
- *See all 38 reviews* → `/designs/:slug/reviews` (sort: Most recent · Highest · Lowest · With photos; paged, 10 per page).
- *Write a review* (secondary button).

Empty: "No reviews yet. Made this one? *Be the first to review it*". Loading: skeleton lines. Error: section collapses to
"Reviews didn't load. *Try again*" (never blocks the page or the buy button).

Kids designs: same section, **text only**: no photo strip, no photo field (owner rule G-39, DECISIONS 2026-12-13, because photos of finished kids pieces may show children). Couples and kids reviews are never
mixed in any list (CAT-7): a review list belongs to one design.

### A2. Writing a review

Who: signed-in customers. Guests tapping *Write a review* get the sign-in `Sheet` ("Sign in to write a review").
One review per person per design: if one exists, the button reads *Edit your review*.
Entry points: design page; order detail line *Review this kit* (delivered orders, and download orders after first
download); review-request email 10 days after delivery (`/designs/:slug?review=1` opens the sheet).

Form in a `Sheet side="bottom"` (full height on mobile, right-side panel on desktop), title "Review {design title}":

| Field | Control | Rules / copy |
|---|---|---|
| Rating | `StarRating` input (radio group of 5), required | Labels "1 star: Didn't like it" … "5 stars: Loved it" (visible label beside stars once chosen). Error "Choose a star rating." |
| Title | text, optional, 120 chars | Placeholder "Our first anniversary piece" |
| Review | textarea, optional, 4,000 chars | Placeholder "How did the evening go? How was the paper with your paints?" Counter appears at 200 left |
| Photos | `FileDrop multiple` (max 4), thumbnails with *Remove* | Hint: "Photos of your finished piece only, please. No faces." JPEG, PNG or WebP, up to 8 MB each. Errors inline per file: "{name} is over 8 MB." / "That file type won't work." / "Up to 4 photos." |

Notice above the button: "Reviews are checked by our team before they appear, usually within 2 business days."
Submit: *Post review* (`loading`).

Server outcomes:

| Result | UI |
|---|---|
| Accepted (`pending`) | Sheet closes; toast "Thanks! Your review will appear once it's checked." Section shows the customer's own review card with `Badge tone="info"` **Being checked** (visible only to them) |
| `photo_refused` (scan) | Inline under photos (`role="alert"`): "One of the photos can't be used. Please share a photo of the finished piece only." The offending thumbnail is not identified to avoid echoing; all photos stay so they can remove and retry |
| Validation / too large / type | Field-level messages above |
| Reviews switched off | Button hidden; open sheet shows "Reviews are paused right now. Please try again later." |
| Network | "That didn't send. Your review is still here — try again." (form state kept) |

### A3. Moderation states (what the author sees)

Statuses come from `ReviewStatus` (`pending` · `approved` · `rejected`).

| Status | On design page (author only) | `/account/reviews` | Email |
|---|---|---|---|
| pending | Own card with **Being checked** | Row: stars, design, "Being checked" | — |
| approved | Card shows publicly, no badge | "Live" + link to it | "Your review is live" |
| rejected | Own card hidden; banner in account | "Not published" + reason line + *Edit and resubmit* | "About your review" with the reason |

Rejection reason lines (moderator picks one; customer sees the line, never a free-text note):
"It included a photo we can't show (for example, faces or people)." · "It included personal details." ·
"It wasn't about this kit." · "It didn't meet our review guidelines." Editing a rejected review sends it back to `pending`.

Kids designs (G-39, EC-GRO-04): **reviews are text only**; the Photos field is not rendered at all, and the form
shows "Reviews of kids designs are text only, to keep children's photos off the site." Review text may not name a child.

**Photo reviews are switched off in production until the real safety vendors are connected** (DECISIONS 2026-12-13):
the Photos field renders only when the API says review photos are enabled; otherwise the form is text only with no
mention of photos.

### A4. Analytics

`review_start` (`design_id`, `source`: `design`|`order`|`email`), `review_photo_add` (`count`), `review_submit`
(`design_id`, `rating`, `photo_count`, `result`), `reviews_view_all` (`design_id`, `sort`). Never review text.

---

## Part B — Wishlists (CAT-9)

**Goal:** save designs while browsing and share a list with a partner so they can choose together.
**Measure:** wishlist adds per session; share-link opens; orders containing a wishlisted design.

### B1. Saving

Heart `IconButton` (label "Save to wishlist" / pressed "Saved to wishlist", `pressed` state) on:
- every `DesignTile` (top-right corner, 44 px target that doesn't overlap the tile link),
- the design page next to the title (and in the desktop right column).

Guest taps heart → sign-in `Sheet` "Sign in to save designs" with the design remembered; after sign-in the design is
saved and the toast confirms. (No guest wishlist in local storage: G-23 rule of thumb, server-side per account.)

Toast after save: "Saved to your wishlist." with action *View*. Unsave: toast "Removed from your wishlist." with *Undo*.
Optimistic UI; on failure the heart reverts and toast "Couldn't save that. Try again."

Header: heart icon with count (desktop header; mobile menu sheet item "Wishlist (5)").

### B2. `/wishlist` (route as built; was `/account/wishlist`)

Heading **Your wishlist** · count. Two groups, never mixed (CAT-7, `WishlistDto.couples` / `.kids`):
"For two and groups" and "For little artists", each a `DesignTile` grid (2 columns mobile, 4 desktop) with price
"from $5", heart pressed, and *Configure* (goes to the design page). Kids group only renders if it has items.
`unavailableCount > 0`: quiet line "{n} saved designs are no longer available." (no titles).

**Share panel** (`Card tone="sunken"` at the top):
- Off: "Picking together? Share a read-only link with your partner." *Create a share link* (`wishlist_share_on`).
- On: read-only input with the URL + *Copy link* (`wishlist_share_copy`; toast "Link copied") + native *Share…* on
  mobile (Web Share API, falls back to copy). Line: "Anyone with the link can see this list, not your account or orders."
  *Turn off link* → confirm sheet "Turn off this link? Anyone who has it won't be able to open it. You can make a new one
  later." (`wishlist_share_off`; rotates the token).

Empty: `EmptyState` heart icon, "Nothing saved yet" · "Tap the heart on any design to keep it here." *Browse couples*.
Loading: tile skeletons. Error: `EmptyState tone="error"` *Try again*.

### B3. Shared wishlist `/wishlist/shared/:token`

Public, read-only, `noindex`, no OG image of designs (generic store card).
Heading: "{Owner first name}'s wishlist" (or "A shared wishlist" if no name). Line: "Saved on Brush and Blush."
Same two groups as B2, tiles link to design pages. No heart buttons for the owner's list; signed-in viewers get a
small *Save to my wishlist* on each tile (their own list).
Revoked/unknown token: the 404 page variant "This wishlist link isn't active. Ask for a new link."
Event `view_shared_wishlist` (no token in analytics).

### B4. Kids designs on wishlists

Allowed (parents use it). Shown only in the kids group; the shared page keeps the groups separate and the kids group
renders no couples merchandising beside it. Kids pages carry no third-party tags; the shared page sends first-party
events only if it contains kids designs (ANA-4).

### B5. Analytics

`wishlist_add` / `wishlist_remove` (`design_id`, `source`: `tile`|`design`|`shared`), `wishlist_share_on`,
`wishlist_share_off`, `wishlist_share_copy` (`method`: `copy`|`native`), `view_shared_wishlist` (`item_count`).

## Open questions (owner)

1. Review request timing (10 days after delivery) and whether download-only buyers are asked.
2. Should a shared wishlist let the partner add designs (shared editing)? Spec: read-only, as CAT-9 says "shared link".
3. Incentives for reviews (none in spec; incentivised reviews need disclosure).
