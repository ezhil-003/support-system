# Three images from one file: `api`, `migrate` and `web` (see docker-compose.yml).
# No secret is ever copied or baked in; they arrive as runtime variables.

FROM node:24-alpine AS manifests
RUN npm install --global pnpm@12.11.2
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/support-api/package.json apps/support-api/
COPY apps/support-panel/package.json apps/support-panel/
COPY packages/contracts/package.json packages/contracts/
COPY packages/db/package.json packages/db/
COPY packages/env/package.json packages/env/
COPY packages/logger/package.json packages/logger/
COPY packages/result/package.json packages/result/

FROM manifests AS build
# The cache mount keeps downloaded packages, so a retried build resumes.
RUN --mount=type=cache,id=pnpm,target=/pnpm-store \
  pnpm install --frozen-lockfile --store-dir=/pnpm-store
COPY . .
RUN pnpm build:packages

# One-shot tasks: migrations, seed, search index. Keeps the dev tools.
FROM build AS migrate
CMD ["pnpm", "db:migrate"]

FROM build AS api-build
RUN pnpm --filter support-api build

FROM manifests AS api
ENV NODE_ENV=production
RUN --mount=type=cache,id=pnpm,target=/pnpm-store \
  pnpm install --frozen-lockfile --prod --filter "support-api..." --store-dir=/pnpm-store
COPY --from=api-build /repo/packages/contracts/dist packages/contracts/dist
COPY --from=api-build /repo/packages/db/dist packages/db/dist
COPY --from=api-build /repo/packages/env/dist packages/env/dist
COPY --from=api-build /repo/packages/logger/dist packages/logger/dist
COPY --from=api-build /repo/packages/result/dist packages/result/dist
COPY --from=api-build /repo/apps/support-api/dist apps/support-api/dist
COPY apps/support-api/knowledge apps/support-api/knowledge
WORKDIR /repo/apps/support-api
USER node
EXPOSE 4000
CMD ["node", "--enable-source-maps", "dist/server.js"]

FROM build AS web-build
# Vite writes these into the bundle, so they are build arguments.
ARG VITE_API_URL=http://localhost:4000
ARG VITE_APP_TITLE=Support Portal
ENV VITE_API_URL=$VITE_API_URL
ENV VITE_APP_TITLE=$VITE_APP_TITLE
RUN pnpm --filter support-panel build

FROM nginx:1.29-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=web-build /repo/apps/support-panel/dist /usr/share/nginx/html
EXPOSE 80
