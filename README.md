# Brush & Blush

At-home colouring kits store. MVP scope: Couples, Groups (merchandising view) and Kids, digital
downloads, admin console and catalog seeding. Intimate is out of the MVP (see `DECISIONS.md`).
Source of truth: `docs/PRD.pdf`; plan: `docs/PRD-review.md`; work board: `tasks/todo.md`.

## Layout

```
apps/
  api/        NestJS API (auth, settings, audit, queue, provider mocks; catalog/commerce/admin modules land here)
  web/        Vite + React 18 storefront skeleton
  admin/      Vite + React 18 admin console skeleton (separate bundle)
  worker/     Node BullMQ consumer (email, fulfilment, print-files)
  imaging/    Python BullMQ consumer for the `imaging` queue (Docker only)
packages/
  contracts/  zod schemas + types: THE API contract (@bb/contracts)
  config/     one zod-validated env module (@bb/config)
  ui/         design system (@bb/ui), owned by ux-designer
prisma/       schema.prisma, migrations (each with down.sql), seed.ts, seed-data.ts
scripts/bin.cjs  runs package CLIs via node (see "Windows note")
docker/       node.Dockerfile, postgres init (creates brushblush_test)
```

## Run it

Prerequisites: Node 22.12+ (24 tested), Docker. Host Python is not needed.

```bash
cp .env.example .env          # dev defaults only, no real secrets
npm install                   # also builds @bb/config + @bb/contracts and generates the Prisma client
npm run db:up                 # postgres :5544, redis :6390, azurite :10010
npm run db:migrate            # prisma migrate dev
npm run db:seed               # sizes, mediums, supplies, rules, taxonomy, owner admin, 60 designs
npm test                      # vitest: needs db:up; uses database brushblush_test and redis db 15
npm run dev                   # api :4000, web :5180, admin :5181, worker (local processes)
```

Full stack in containers instead:

```bash
docker compose up -d --build  # postgres, redis, azurite, api :4100, web :5180, admin :5181, worker, imaging
docker compose exec api node scripts/bin.cjs tsx prisma/seed.ts   # seed (writes art to Azurite)
curl localhost:4100/api/health
docker compose run --rm imaging python -m unittest bb_imaging.test_tasks
```

The api container runs `prisma migrate deploy` on start. Host ports are offset so they never clash
with other local stacks (DocuIntelli uses 6380/5001/5101).

Seeded owner admin: `SEED_OWNER_EMAIL` / `SEED_OWNER_PASSWORD` from `.env`. First sign-in returns
`mfa_enrollment_required`; enrol TOTP via `/api/auth/mfa/setup` + `/api/auth/mfa/enable`.

Other scripts: `npm run typecheck`, `npm run lint`, `npm run build`, `npm run db:deploy`,
`npm run db:down-migration` (runs the latest migration's `down.sql`).

## Windows note: npm bin shims and `&` in paths

npm's `node_modules/.bin/*.cmd` shims break when the checkout path contains `&` (this repo started out
in "Brush & Blush"). Every npm script therefore runs tools through `node scripts/bin.cjs <tool>`, which works
from any path, on Windows and in Docker. In a path without `&`, `npx prisma ...` works too.

## Auth in one paragraph

Access JWT (15 min) in `bb_at` (path `/`) and an opaque rotating refresh token in `bb_rt`
(path `/api/auth`), both HTTP-only, Secure, SameSite=Lax. Refresh rotation detects replay and revokes the
session family. Sign-in by password (bcrypt), magic link, Google or Apple (flags; stub verifier in dev).
Failed sign-ins are rate-limited on Redis per address, account and pair. Staff roles (owner,
content_manager, reviewer, moderator, support) never get cookies from the first factor: they finish with
TOTP (otplib), and every `@Roles()` route requires a TOTP-verified session.
