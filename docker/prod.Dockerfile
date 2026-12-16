# Production images for Brush & Blush (docker-compose.prod.yml). One build stage, two runtime targets:
#   node  - api and worker (NestJS + Prisma; also runs migrations and the seed as one-off containers)
#   nginx - serves the built storefront and admin SPAs and proxies /api to the api container
# Brush & Blush only; nothing shared with DocuIntelli or the other stacks on the host.
FROM node:24-bookworm-slim AS node
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV PRISMA_HIDE_UPDATE_MESSAGE=1
COPY . .
RUN npm ci --no-audit --no-fund && npm run build
ENV NODE_ENV=production
EXPOSE 4000
CMD ["node", "apps/api/dist/main.js"]

FROM nginx:1.27-alpine AS nginx
COPY docker/nginx/brushblush.conf /etc/nginx/conf.d/default.conf
COPY --from=node /app/apps/web/dist /srv/web
COPY --from=node /app/apps/admin/dist /srv/admin
