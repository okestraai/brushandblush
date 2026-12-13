# One image for the Node services (api, worker, web, admin). Dev-oriented: builds everything once,
# each compose service runs a different command. Brush & Blush only; nothing shared with DocuIntelli.
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV PRISMA_HIDE_UPDATE_MESSAGE=1 \
    NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN npm ci --no-audit --no-fund && npm run build
EXPOSE 4000 5180 5181
CMD ["node", "apps/api/dist/main.js"]
