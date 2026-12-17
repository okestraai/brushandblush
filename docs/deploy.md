# Production deployment

Brush & Blush runs on the Okestra host (the same Windows machine as the AffinityEcho, DocuIntelli and Hoops & Wheels
stacks) as its own compose project, `brushblush-prod`, reached only through its own Cloudflare tunnel, `brushblush`.

```
visitor -> Cloudflare edge (TLS) -> tunnel "brushblush" -> cloudflared (172.29.77.11) -> nginx (172.29.77.10) -> api:4000
                                                                                           |-> /srv/web   (getbrushblush.com)
                                                                                           |-> /srv/admin (admin.getbrushblush.com)
```

- No published ports. nginx takes the visitor address from `CF-Connecting-IP` only from cloudflared; the API trusts
  only nginx (`TRUST_PROXY`, DECISIONS M1-F06).
- Page navigations go to `/api/seo/render`, so every page gets its own title, meta and status (D2).
- Own Postgres and Redis volumes; storage is the Brush & Blush Azure account `brushblush` (private containers, SAS
  links). Nothing is shared with DocuIntelli except the Okestra Mailjet and Together AI accounts.

## Files

| File | In git | What |
|---|---|---|
| `docker-compose.prod.yml` | yes | the stack |
| `docker/prod.Dockerfile` | yes | `node` (api, worker, migrate, seed) and `nginx` targets |
| `docker/nginx/brushblush.conf` | yes | hosts, proxy, real IP |
| `docker/cloudflared/config.yml` | yes | tunnel id and hostnames (the id is not a secret) |
| `.env.production` | **no** | every secret and production URL |
| `~/.cloudflared/<tunnel id>.json` | **no** | tunnel credentials (`CLOUDFLARED_CREDENTIALS`) |

## Deploy or update

```bash
C="docker compose -f docker-compose.prod.yml --env-file .env.production"
git pull
$C build                 # node, nginx, imaging images
$C up -d                 # migrate runs first, then api, worker, imaging, nginx, cloudflared
$C ps                    # api and nginx healthy
curl -fsS https://getbrushblush.com/api/health
```

First install only, after the first `up` of postgres: seed reference data, the catalogue, kits and the owner account.
The seed reads the environment like the API, so while Stripe keys are missing run it with `-e NODE_ENV=development`
(it never touches payments):

```bash
$C run --rm --no-deps migrate node scripts/bin.cjs tsx prisma/seed.ts
```

## DNS (zone `getbrushblush.com` on Cloudflare)

| Name | Type | Value | Proxy |
|---|---|---|---|
| `@`, `www`, `admin` | CNAME | `<tunnel id>.cfargotunnel.com` | on |
| `@` | TXT | `v=spf1 include:spf.mailjet.com ?all` | - |
| `mailjet._domainkey` | TXT | DKIM key from Mailjet (`GET /v3/REST/dns/getbrushblush.com`) | - |
| `mailjet._aaf5a961` | TXT | Mailjet ownership token (same call) | - |

`cloudflared tunnel route dns` cannot create these: the host's tunnel login is scoped to docuintelli.com, so it would
write `getbrushblush.com.docuintelli.com`. Use a token scoped to this zone (`CLOUDFLARE_API_TOKEN`) or the dashboard.

## Payments

**Now:** `PAYMENT_DRIVER=none`: the store is live with checkout closed (owner, 2026-12-16). To open checkout, put a
Brush & Blush Stripe key in `STRIPE_SECRET_KEY`, create the webhook below, set `STRIPE_WEBHOOK_SECRET`, set
`PAYMENT_DRIVER=stripe`, then `$C up -d api worker`. Test mode (`sk_test_`) first. Webhook endpoint:
`https://getbrushblush.com/api/webhooks/payments/stripe` (events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`,
`checkout.session.expired`, `charge.refunded`); its signing secret is `STRIPE_WEBHOOK_SECRET`.
`STRIPE_TAX_ENABLED=false` until Stripe Tax is set up on the account.

## Rollback

```bash
$C stop cloudflared      # takes the site offline at once; other stacks are untouched
```
Images are tagged `:latest`; to roll back code, check out the previous commit and `$C build && $C up -d`.
Migrations have `down.sql` files (prisma/migrations/*/down.sql), applied by hand in reverse order.

## Backups

`docker exec brushblush-prod-postgres-1 pg_dump -U bb -Fc brushblush > backup-$(date +%F).dump`. Not yet scheduled.
