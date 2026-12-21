FROM node:24.22.3-bookworm-slim AS dependencies
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@11.25.0
COPY . .
RUN pnpm install --frozen-lockfile
ENV APP_ENV=production NODE_ENV=production TZ=America/Denver LIVE_PAYMENTS_ENABLED=false PUBLIC_SIGNUP_ENABLED=false REAL_MINORS_ENABLED=false REAL_ADDRESSES_ENABLED=false

FROM dependencies AS api
USER node
CMD ["node","--import","tsx","apps/api/index.ts"]

FROM dependencies AS worker
USER node
CMD ["node","--import","tsx","apps/worker/index.ts"]

FROM dependencies AS web
RUN pnpm build && chown -R node:node apps/web/.next
WORKDIR /app/apps/web
USER node
EXPOSE 3000
CMD ["node","node_modules/next/dist/bin/next","start","-H","0.0.0.0"]
