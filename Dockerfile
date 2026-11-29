# BoloCart web app (Next.js standalone). Production-compatible, non-root.
# No credentials or NEXT_PUBLIC_* values are baked into the image: configuration is
# read at runtime, so the same image runs demo mode and live mode.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN groupadd --system --gid 1001 bolocart && useradd --system --uid 1001 --gid bolocart bolocart
COPY --from=build --chown=bolocart:bolocart /app/.next/standalone ./
COPY --from=build --chown=bolocart:bolocart /app/.next/static ./.next/static
COPY --from=build --chown=bolocart:bolocart /app/public ./public
USER bolocart
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=12 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
