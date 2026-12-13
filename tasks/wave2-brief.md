# Wave 2 + 2b: shared rules for all agents

Six agents work in this one working tree at the same time. These rules keep you from overwriting each other.

## Read first
`CLAUDE.md`, `DECISIONS.md` (all entries; later entries override earlier ones), `tasks/todo.md` (incl. "M1 contract"),
your own `.claude/agents/<you>.md`, `docs/PRD-review.md`, the PRD sections for your lane (`docs/PRD.pdf`),
`docs/qa/edge-cases.md` rows for your lane, and `docs/design/` specs for screens you build.

## Current scope (MVP)
Main store only: Couples, Groups, Kids, Custom photo-to-outline, configurator, cart, Stripe checkout, downloads,
accounts, group packs, two-address shipping, gifting, reviews, wishlists, admin, seeding. **Intimate is out**:
build no age gate, adult payment route or sister site. Fulfilment partner is a mock. LLM = Together AI via `LlmClient`.
Prices and shipping rates are placeholders (keep them in seed data/settings, never hard-coded in components).

## Folder ownership
| Agent | Owns |
|---|---|
| catalog-gate-engineer | `apps/api/src/catalog/`, `apps/api/src/assets/`, `apps/api/src/reviews/`, `apps/api/src/wishlists/`, storefront pages in `apps/web/src/pages/catalog/`, `.../design/` (read-only view), `.../wishlist/` |
| commerce-engineer | `apps/api/src/pricing/`, `cart/`, `checkout/`, `orders/`, `downloads/`, `fulfilment/`, `apps/worker/src/` handlers for email/fulfilment/print-files, web pages `configurator/`, `cart/`, `checkout/`, `account/orders/` |
| admin-pipeline-engineer | `apps/admin/`, `apps/api/src/admin/`, `apps/api/src/llm/`, `pipeline/`, `apps/imaging/` catalog tasks |
| custom-outline-engineer | `apps/api/src/custom/`, `apps/api/src/moderation/` (upload side), `apps/imaging/` custom-outline tasks, web pages `custom/` |
| ux-designer | `docs/design/`, `packages/ui/` |
| qa-safety-reviewer | `docs/qa/`, `tasks/review-*.md`, `test/e2e/` |

## Shared files: edit carefully
- `apps/api/src/app.module.ts`, `apps/web/src/App.tsx` (routes), `apps/admin/src/App.tsx`, `packages/contracts/src/index.ts`, `prisma/schema.prisma`:
  re-read the file immediately before editing, make the smallest additive edit (append an import, a route, a model),
  never reformat or reorder others' lines.
- Contracts: add new files under `packages/contracts/src/<your-lane>.ts`; only append exports to `index.ts`.
- Database: new migrations only, additive, folder name `<timestamp>_<lane>_<what>` with a `down.sql`. Never edit an
  existing migration. If `migrate` fails because another agent's migration landed, re-run it.
- `apps/web` layout/nav belongs to commerce-engineer; others add routes only.

## Working rules
- Do **not** run `git commit`, `git push`, `git reset`, `git checkout` or `git stash`. The lead commits each lane when it is done.
- Docker stack is already running (`docker compose ps`). Don't take it down. Tests: `npm test` (or `npx vitest run <path>`).
- Requirement IDs in test names. Every P0 in your lane gets a test.
- Need something from another lane? Write it under "Contract changes" in `tasks/todo.md` and keep going with a stub.
- Before finishing: `npm run typecheck`, `npm run lint`, `npm test` all pass (if another lane's in-progress code breaks
  them, say so precisely rather than editing it). Tick your lines in `tasks/todo.md`; append decisions to `DECISIONS.md`.
- Final reply: what you built (with requirement IDs), test results with exact commands, what's stubbed or open, and
  any contract changes others must pick up.
