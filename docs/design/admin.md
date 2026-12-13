# Admin console: review queue and moderation queues

Spec for `apps/admin`: the catalog **review queue** (ADM-3, MOD-1..6, SEED-7, SEED-8), the **upload moderation
queue** (ADM-8, MOD-8..14) and the **review (customer reviews) moderation queue** (CAT-10). Contract:
`packages/contracts/src/admin.ts` (`ReviewQueueItem`, `ReviewDecisionBody`, `BulkSampleBody` / `BulkApproveBody`,
`ADMIN_AREAS`) and `catalog-gate.ts` (`ReviewModerationItem`). Wireframe:
[wireframes/admin-review-queue.html](wireframes/admin-review-queue.html).

The admin console is **desktop-first** (≥ 1280 px, keyboard-heavy work), usable on a 1024 px laptop, and readable
but not optimised on tablets. It uses `@bb/ui` with the `main` theme in a denser layout (`Button size="sm"`, 14 px
body in tables). It never ships to shoppers (separate bundle, 2FA, ADM-11).

---

## 1. Shell

- Left nav (220 px): areas from `areasForRole(role)` only (ADM-1); hidden areas are absent, not disabled. Badge counts
  for open items: "Review queue 412", "Upload moderation 3" (warning tone when the oldest item is > 20 business hours, MOD-13).
- Top bar: environment chip (`Staging` in warning tone / `Production` in danger tone, always visible), signed-in user
  + role, *Sign out*. Session expiry warning 2 min before the 12 h staff session ends.
- Every destructive or publishing action writes the audit log (ADM-10); the UI shows "Logged" in the confirmation
  toast so staff know.
- Keyboard: `?` opens the shortcut sheet on every page; `g r` review queue, `g u` uploads, `g o` orders.

---

## 2. Catalog review queue `/review` (ADM-3, SEED-7)

**Goal:** a reviewer clears general and kids candidates fast without lowering the bar. Target ≈ 4 s per design in
bulk mode, ≈ 15 s per design individually. **Measure:** decisions/hour, reject rate, second-review backlog.

### 2.1 Layout

```
┌ Filters ───────────────────────────────────────────────────────────────┐
│ Collection [Couples ▾]  Category [All ▾]  Stage [Needs first ▾]  Checks [Passed ▾]  412 waiting │
├ Grid (default) ──────────────────────────────────────┬ Detail panel ───┤
│ [ ] ▢ ▢ ▢ ▢ ▢ ▢   6 columns of 4:5 tiles at 1440 px   │ selected design │
│ ...                                                  │ (see 2.3)       │
├ Bulk bar (appears when the filter allows bulk) ──────┴─────────────────┤
│ "Approve all that passed checks (188)"  →  starts sample check (2.4)   │
└────────────────────────────────────────────────────────────────────────┘
```

**Tile** (grid): preview (watermark-free admin preview, signed URL), title (1 line), category, rating chip
(`Kids 6–8` / `General`), checks result as icon **plus word** ("Passed" / "2 flags"), and for kids designs a
second-review chip: "1 of 2 approvals" (info) or "Needs a different reviewer" when the current user gave the first.
Selected tile: 3 px focus-blue ring (focus colour, not rose, so "selected for action" never reads as "approved").
Checked (multi-select) tile: checkbox top-left, `primary-soft` fill.
Decided tiles animate out (150 ms, none with reduced motion) and the selection moves to the next tile.

Views: **Grid** (default, `v` toggles) and **One at a time** (large preview + detail, for kids second review).

### 2.2 Keyboard shortcuts (shown in a `?` sheet and as hints on buttons)

| Key | Action |
|---|---|
| `←` `→` `↑` `↓` / `h` `j` `k` `l` | Move selection in the grid |
| `Enter` / `Space` | Open / close the detail panel for the selected design |
| `a` | Approve selected (with current/confirmed rating) |
| `r` | Reject selected → reason picker opens (1–6 picks a reason, `Enter` confirms) |
| `s` | Send back (to regenerate) → optional note |
| `x` | Toggle multi-select on the selected tile; `Shift+→` extends |
| `Shift+R` | Reject all multi-selected (reason picker, one reason for all) |
| `z` | Toggle side-by-side zoom (2.3) |
| `+` / `-` / `0` | Zoom in / out / fit (synced across both panes) |
| `1`–`4` (in detail) | Rating: `1` General, `2` Kids 3–5, `3` Kids 6–8, `4` Kids 9–12 (changing rating needs `Enter` to confirm) |
| `t` | Focus tags field |
| `u` | Undo last decision (10 s window, before it is committed) |
| `v` | Grid ↔ one at a time |
| `?` | Shortcut sheet |

Shortcuts never fire while focus is in a text field. Every shortcut has a visible button equivalent (WCAG 2.1.1);
single-key shortcuts can be turned off in the user menu (WCAG 2.1.4).

**Undo:** decisions are queued for 10 s with a toast "Approved 'Kite day'. *Undo* (u)"; after 10 s they commit and
write the audit log. Bulk approvals commit immediately after the confirm step (no undo; the confirm is the guard).

### 2.3 Detail panel and side-by-side zoom (ADM-3)

Right panel (420 px) for the selected design:
- **Side by side** (`z`, or opens full width): left = outline master at print resolution, right = coloured example
  (or the generation candidate it came from). Zoom and pan are **synced** across panes (`ImageCompare`), wheel/pinch
  zoom, drag to pan, `0` fit. A *100%* button shows the master at 1:1 to check line weight and closed regions.
  Toggle overlay: "Show check flags" draws boxes where automated checks flagged (open regions, stray marks,
  anatomy flag for hands and faces, MOD-2).
- **Checks** list: each check with result in words ("Closed regions: passed", "Hands: flagged, review fingers").
- **Rating** (MOD-3): proposed rating from the classifier, a `Select` to confirm or change; changing shows "Rating
  change will be logged" and, for kids ↔ general, requires picking a category in the new collection.
- **Tags** (editable chips), pairing, detail level, age band (kids).
- **Prompt and model** (collapsed, read-only; MOD-5 audit).
- **Approvals** history: "First approval: Dana (bulk), 10:42" etc.
- Actions: *Approve (a)* primary, *Reject (r)* danger-ghost, *Send back (s)* ghost. Reject reasons (MOD-4, catalog
  rules): Likeness of a real person · Copyrighted character, logo or artwork · Anatomy errors · Lines not printable
  (gaps, too thin, specks) · Not suitable for kids · Off-brief / duplicate · Other (note required).

### 2.4 Bulk approve after a sample check (SEED-7, G-15)

Available only when the filter is a single collection/category **and** "Checks: Passed". The button states the
count: **Approve all that passed checks (188)**.

1. Click → `POST bulk-sample` → a sample of `REVIEW_BULK_SAMPLE_SIZE` (default 10) designs opens in
   **one-at-a-time** view with a progress header: "Sample check: 3 of 10 · Look at each one before approving the rest."
2. The reviewer decides each sample design individually (approve / reject / send back).
3. **If any sample design is rejected or sent back**, bulk stops: "You rejected 1 of 10 in the sample, so bulk
   approval is off for this batch. Review the rest one by one, or take a new sample." Buttons: *Review one by one* ·
   *New sample*. (Owner may later tune this to a threshold; MVP is zero tolerance.)
4. All sample designs approved → confirm dialog:
   > **Approve 178 more designs?** They all passed automated checks, and you approved all 10 in the sample.
   > General designs will be approved. **Kids designs (64) count as the first approval only**; a second reviewer
   > must still approve each one.
   > *Approve 178* · *Cancel*
5. Result toast: "Approved 114. 64 kids designs now need a second reviewer. 0 skipped. Logged."
   (`BulkApproveResponse.approved`, `.firstApprovals`, `.skipped`; skipped = changed since the sample.)

The sample token expires (server); an expired token shows "This sample is out of date. *Take a new sample*".
Bulk is never offered for anything flagged by checks, and (if Intimate ever returns) never for adult ratings (SEED-8).

### 2.5 Second reviewer for kids (MOD-6)

- Stage filter **Needs second** shows kids designs with one approval. Designs where the current user gave the first
  approval are listed but **locked**: tile chip "You approved this. Needs a different reviewer", approve button
  disabled with that reason (CFG-2 pattern; the API also enforces it).
- Second review is **always one at a time** (no bulk): one-at-a-time view opens by default for this stage, with
  side-by-side zoom on and the kids checklist pinned above the actions:
  "No weapons, frightening imagery or brand characters · Washable media only · Age band fits the detail".
- Second approval publishes per the content manager's schedule; reject sends it out of the queue with the reason
  and notifies the first reviewer in their activity feed.

### 2.6 Queue states

| State | Copy |
|---|---|
| Loading | Grid of tile skeletons; filters usable |
| Empty (filter) | "Nothing waiting here. Try another category, or check *Needs second*." |
| Empty (all) | "The queue is clear. Nice work." |
| Error | "The queue didn't load. *Try again*" (keeps filters) |
| Conflict | Another reviewer decided it first: tile shows "Decided by Dana just now" and is skipped; toast once |
| Image fails | Tile "Preview unavailable" + *Reload*; approve disabled with reason "Can't approve without seeing it" |

---

## 3. Upload moderation queue `/uploads` (ADM-8, MOD-13, MOD-14)

Separate area, **trained moderators only** (`ADMIN_AREAS.uploads`), separate from catalog review. **Owner rule G-36
(DECISIONS 2026-12-13): the store-owner role and every other staff role cannot read custom photos or designs**, so this
area is hidden from the owner too, even though `canUseArea` otherwise lets the owner see everything (contract request
in tasks/todo.md). The owner sees only queue counts and age on the dashboard. Holds customer uploads
whose automated scan was uncertain (and, later, takedown reports, MOD-16).

### 3.1 List

Table, oldest first: case age ("19 h · due in 5 h", warning tone after 20 business hours; danger after 24),
reason ("Classifier unsure: skin exposure" / "Possible public figure"), signals summary (scores as words: "nudity:
low-medium"), uploader account age and prior refusals count (MOD-17), status (`open` / `in_review` with
assignee). **No thumbnails in the list.** Clicking *Open* assigns the case to the current moderator.

### 3.2 Case view

- The photo is **hidden by default** behind a panel: "Viewing this photo is logged (MOD-14)." *Show photo*.
  Each reveal logs a view (who, when) and the photo is shown at review size, blurred until a second click
  ("Reveal fully"), with a *Hide* button. No download, no right-click save (CSS/`draggable=false`; the audit log is
  the real control). The signed URL lives ≤ 5 min.
- Generated outline(s) if conversion already ran (MOD-11 re-scan cases), side by side with the photo (`ImageCompare`).
- Context: consent accepted at (MOD-12), upload date, account history (refused count), scan signals.
- Decisions: *Approve* (upload continues; customer email "Your photo is ready to draw") · *Refuse* with a reason
  that maps to the customer refusal codes in [flows/custom.md](flows/custom.md) §6 (`policy`, `public_figure`,
  `logo_or_character`, `artwork`, `no_subject`, `too_small`) · *Escalate* (to owner).
- **Suspected CSAM (MOD-10):** there is **no "view" path** for hash-matched uploads: they never enter this queue.
  The system freezes the account and preserves evidence automatically. If a moderator suspects CSAM in an
  uncertain case, the only action is **Report suspected child abuse** (danger button, confirm dialog): the photo is
  hidden immediately and permanently from all staff, the account is frozen, the case moves to the legal procedure
  (owner + counsel), and nothing can be deleted. The confirm copy: "This hides the photo from everyone, freezes the
  account and starts the reporting procedure. You won't be able to view it again." Staff never delete a frozen upload.
- After deciding, the next case opens (*Next case* shortcut `n`). Shortcuts: `a` approve, `r` refuse (reason picker),
  `e` escalate, `n` next. No bulk actions in this queue.

States: empty "No uploads waiting. Uncertain uploads land here." · loading table skeleton · error *Try again* ·
case already taken: "Sam is reviewing this case." (read-only).

---

## 4. Customer review moderation `/reviews` (CAT-10)

Lives under the **Upload moderation** area for moderators (photos are customer images) and is readable by support.
Contract: `CATALOG_ROUTES.reviewModeration`, `ReviewModerationItem`, `ReviewDecisionRequest`.

- List: pending reviews, oldest first; each row shows stars, title, body (3 lines), design title + collection chip
  (`Kids` in its own tone), verified-purchase chip, photo count, photo scan signals in words.
- Photos hidden behind *Show photos* (logged, same as uploads). Kids-design reviews are text only (G-39), so they never
  carry photos; if one ever arrives with photos (old client, API bug) the row shows a danger banner "Kids review with
  photos: reject and report to the owner" and approve is disabled.
- Decisions: *Approve* (`a`) · *Reject* (`r`) with the customer-facing reasons from
  [flows/reviews-and-wishlists.md](flows/reviews-and-wishlists.md) A3 plus an internal note. Bulk approve allowed
  only for text-only reviews with no flags (checkbox select, *Approve selected*); any review with photos is decided
  one by one.

---

## 5. Shared admin components

`DataTable` (sortable, sticky header; not in `@bb/ui` yet, admin-local), `ImageCompare` (`@bb/ui`), `Badge`,
`Button size="sm"`, `Sheet side="right"` for detail on 1024 px screens, `Toast` with action (undo), `EmptyState`,
`Skeleton`. Keyboard shortcut handling is an admin-local hook (`useShortcuts`) that ignores events from inputs.

## 6. Analytics / audit

Admin actions are audit-logged (ADM-10), not sent to analytics. Dashboard metrics (ADM-12) read from the audit log:
decisions per reviewer per hour, sample rejection rate, time in second review, upload queue age.

## Open questions (owner)

1. Bulk sample tolerance: zero rejections (spec) or a threshold (e.g. ≤ 1 in 10)?
2. Upload queue SLA wording: "one business day" — define business hours/timezone for the due clock.
3. Who handles escalations out of hours, and the legal reporting contact (MOD-10, with counsel).
