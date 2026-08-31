# Built from the repo root as context, not this directory: the workspace's
# `schemas` dependency has to be present and buildable for `pnpm install` and
# `pnpm --filter api deploy` to resolve it.
#   docker build -f apps/api/Dockerfile -t ratemate-api .

FROM node:24.19.0-alpine AS base
RUN corepack enable

FROM base AS build
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter schemas run build
RUN pnpm --filter api run build
# Produces a self-contained, pruned production output with the `schemas`
# workspace:* dependency resolved to real files -- pnpm's own documented
# pattern for a monorepo Docker build, instead of hand-pruning node_modules.
# --legacy: pnpm v10+'s non-legacy deploy requires inject-workspace-packages=true
# in .npmrc, which would switch every developer's local install from symlinked
# to copied workspace packages -- too broad a change for what only this one
# build step needs.
RUN pnpm --filter api deploy --prod --legacy /out

FROM base AS runtime
WORKDIR /app
COPY --from=build /out .
ENV NODE_ENV=production
EXPOSE 8080
CMD ["node", "dist/index.js"]
