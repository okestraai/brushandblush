# Brush & Blush

At-home colouring kits store. Source of truth: `docs/PRD.pdf`. Review, open decisions and stack: `docs/PRD-review.md`.

## Stack (mirrors DocuIntelli, business tier)
NestJS + Prisma 6 + Azure PostgreSQL · Vite + React 18 + TS + Tailwind 3 + lucide-react + zustand · BullMQ on Redis · Python imaging worker · Azure Blob (private containers, SAS URLs) · Stripe · nodemailer · vitest + Playwright · docker-compose behind nginx + Cloudflare.

## Team (see .claude/agents)
ux-designer · platform-engineer · catalog-gate-engineer · commerce-engineer · admin-pipeline-engineer · custom-outline-engineer · qa-safety-reviewer. Parallel-work rules: `tasks/wave2-brief.md`.

## Rules every agent follows
- Read `tasks/todo.md` at start; update your lane's checkboxes as you go.
- Requirement IDs (CAT-1, AGE-2...) go in commit messages and test names.
- `packages/contracts` is the API contract. Change it only with a note in `tasks/todo.md` under "Contract changes".
- MVP scope: main store incl. PRD Phase 2; Intimate is out (see DECISIONS.md). Adult ratings are rejected on write.
- Money is integer cents. Kids/Couples separation per CAT-7. LLM calls go through `LlmClient` (Together AI).
- Stay in your lane's folders; ask through `tasks/todo.md` for changes elsewhere.
- Non-obvious choices go in `DECISIONS.md` with a date and the reason.
