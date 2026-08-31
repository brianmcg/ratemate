# Spec: Production deployment

**Status:** implemented; landed on `main` 2026-08-31 (`feat/deployment`, plus two direct fixes to
`main` during Task 10 — see `docs/plans/0012-deployment.md`). Production is live at
`https://app.bmcgrath.net` and `https://api.bmcgrath.net`.
**Source:** confirmed intent via conversation, 2026-08-31 — see architecture decisions below.
**Conventions:** `CLAUDE.md` (root, `apps/api/`, `apps/web/`) governs. This spec adds to it and
MUST NOT contradict it.

## Objective

Today nothing in this repo deploys anywhere: `.github/workflows/ci.yml` only gates `main` with
typecheck/lint/format/test/build, and there is no `Dockerfile`, no deploy workflow, and no hosting
account of any kind. This spec stands up a real, free-tier production deployment for both apps,
auto-deploying on every push to `main` that passes CI, and documents the one-time external setup
(cloud accounts, DNS) needed to get there.

**Success looks like:** pushing a commit to `main` that passes CI results in the new API revision
live on Cloud Run and the new frontend build live on Cloudflare Pages within a few minutes, with no
manual step. `https://api.bmcgrath.net/health/live` and `.../health/ready` answer 200, `https://app.bmcgrath.net` loads
and a full register → login → dashboard flow works against the deployed API, Postgres, and Redis.

## Architecture decisions

Chosen after weighing free-tier options for each piece — see the open questions section for what's
still adjustable.

| Component      | Provider                    | Why                                                                                                                     |
| --------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Frontend static host | Cloudflare Pages       | Free, native GitHub auto-deploy, easy custom domain — no code in this repo |
| API compute     | Google Cloud Run             | Free (Always Free monthly quota), fully managed container hosting, no VM to patch, short (~1-2s) cold starts vs. Render's ~30-50s, scales to zero |
| Postgres        | Neon                          | Serverless, generous free tier, no cold-start problem (request-billed, not a persistent process) |
| Redis           | Upstash                       | Same shape as Neon — serverless, request-billed, no cold-start problem |
| Domain registrar | GoDaddy                      | The domain (`bmcgrath.net`) is registered here; nothing else about the deployment touches GoDaddy |
| DNS host        | Cloudflare                    | The domain's nameservers were already delegated to Cloudflare (discovered via `dig NS bmcgrath.net`, not a setup step this spec added) — every actual DNS record (`CNAME`s, the verification `TXT`) is added in Cloudflare's dashboard, not GoDaddy's |
| Container registry | Google Artifact Registry  | Same GCP project as Cloud Run, effectively free at this image size |

Rejected: Render (free-tier cold starts and a shared 750hr/month pool, or a keep-alive ping that
burns that pool and works against the platform's own terms), Railway and Fly.io (neither has a true
free tier anymore), a fully self-hosted Oracle Cloud VM (real VM ops and account-reclamation risk,
for a benefit — avoiding cold starts — Cloud Run already gets close to for free).

## Scope

**In:** `apps/api/Dockerfile` and the root `.dockerignore`; `.github/workflows/deploy.yml`; the external
one-time setup runbook below (GCP project, Artifact Registry, Cloud Run service, Workload Identity
Federation, Neon project, Upstash database, Cloudflare Pages project, Cloudflare DNS records); a short
"Deployment" pointer in the root `README.md`.

**Out:** any change to `apps/api`'s or `apps/web`'s application code — the existing `HOST`/`PORT`/
`CORS_ORIGINS`/`VITE_API_URL` env vars already cover what production needs, set at deploy time, not
in source; Google Secret Manager (env vars via GitHub Actions secrets are enough for a solo
project's threat model today — see open questions); staging/preview environments; the admin seed
script running automatically (`pnpm run db:seed` stays a manual one-off, not a CI/CD step — it is
the one HTTP-unreachable path to the `admin` role and MUST stay a deliberate action); wiring
`test:e2e` into CI (already an explicit, separate follow-up per `apps/web/CLAUDE.md`).

## External setup runbook (one-time, manual)

None of this is committed to the repo — it's the account/DNS setup that has to exist before the
workflow below can deploy anything. The domain is `bmcgrath.net`, registered at GoDaddy but with its
DNS already delegated to Cloudflare (confirmed via `dig NS bmcgrath.net`) — every DNS record below
is added in Cloudflare's dashboard, not GoDaddy's.

### Neon (Postgres)

1. Create a project, note its pooled connection string — this becomes `DATABASE_URL`.
2. Neon's pooled connection string is what production should use (`-pooler` in the hostname):
   Cloud Run can scale to multiple instances, and Neon's own Postgres connection limit is small
   without pooling.

### Upstash (Redis)

1. Create a Redis database (regional, not global — one region is enough and cheaper). Note the
   `rediss://` connection string — this becomes `REDIS_URL`. Use the TLS (`rediss://`) URL, not the
   plain one: Cloud Run traffic to Upstash crosses the public internet.

### Google Cloud (API compute)

1. Create a GCP project. Enable the Cloud Run, Artifact Registry, and IAM Credentials APIs.
2. Create an Artifact Registry Docker repository (e.g. `ratemate` in `europe-west1` — pick one
   region and use it consistently for the repository and the Cloud Run service).
3. Create a dedicated deploy service account (e.g. `github-deploy@ratemate-507217.iam.gserviceaccount.com`)
   with `roles/run.admin`, `roles/artifactregistry.writer`, and `roles/iam.serviceAccountUser`.
4. Set up **Workload Identity Federation** for GitHub Actions rather than a long-lived JSON key —
   `google-github-actions/auth` supports this directly, and it means no GCP credential is ever
   stored as a GitHub secret:
   ```
   gcloud iam workload-identity-pools create github --location global
   gcloud iam workload-identity-pools providers create-oidc github \
     --location global --workload-identity-pool github \
     --issuer-uri https://token.actions.githubusercontent.com \
     --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository" \
     --attribute-condition "assertion.repository=='brianmcg/ratemate'"
   gcloud iam service-accounts add-iam-policy-binding github-deploy@ratemate-507217.iam.gserviceaccount.com \
     --role roles/iam.workloadIdentityUser \
     --member "principalSet://iam.googleapis.com/projects/889540469186/locations/global/workloadIdentityPools/github/attribute.repository/brianmcg/ratemate"
   ```
5. Create the Cloud Run service once by hand (`gcloud run deploy ratemate-api --image <a placeholder
   image, e.g. gcr.io/cloudrun/hello> --region europe-west1 --allow-unauthenticated`) so the deploy
   workflow has a service to update rather than create on its first automated run.
6. Reserve `api.bmcgrath.net` for it. This first requires verifying domain ownership in
   [Google Search Console](https://search.google.com/search-console) (Add a website → Domain
   property → `bmcgrath.net` → "Any DNS provider" → add the given `TXT` record in Cloudflare → click
   Verify) — `gcloud beta run domain-mappings create` refuses to create a mapping for an unverified
   domain. Domain mappings are **not supported in every region**: `europe-west3` (the actual
   Frankfurt region) answers `UNIMPLEMENTED`, which is why this runbook uses `europe-west1`
   (Belgium) instead — see "Open questions" #1. Once verified:
   `gcloud beta run domain-mappings create --service ratemate-api --domain api.bmcgrath.net --region
   europe-west1`, then add the `CNAME` it prints (`ghs.googlehosted.com`) in Cloudflare, **with the
   proxy status set to "DNS only" (grey cloud), not proxied** — Google cannot issue the mapping's TLS
   certificate through Cloudflare's proxy.

### Cloudflare Pages (frontend)

1. `bmcgrath.net`'s nameservers are already on Cloudflare (pre-existing, unrelated to this project),
   which makes this simpler than the general case: no need to add the domain to Cloudflare or touch
   nameservers — it's already there.
2. Connect the GitHub repo. Framework preset: none/custom. Root directory: `apps/web`. Build
   command: `cd ../.. && pnpm install --frozen-lockfile && pnpm --filter schemas run build &&
   pnpm --filter web run build` (schemas MUST build first — same rule as local dev, see root
   `CLAUDE.md`'s `packages/schemas` note). Output directory: `apps/web/dist`.
3. Set the build environment variable `VITE_API_URL=https://api.bmcgrath.net` in the Pages project
   settings (baked in at build time — `apps/web/src/lib/api.ts` reads `import.meta.env.VITE_API_URL`).
4. Add the custom domain `app.bmcgrath.net` in the Pages project; add the `CNAME` it gives you in
   Cloudflare's DNS records for `bmcgrath.net`.
5. This is Cloudflare's own native Git integration, not a step in this repo's GitHub Actions — it
   deploys on every push to `main` independently of `.github/workflows/ci.yml`'s conclusion. Its own
   build command (`tsc -b && vite build`) is a real gate against shipping broken frontend code; a CI
   failure for an unrelated reason (e.g. a flaky `apps/api` test) deploying an otherwise-good
   frontend build is accepted, not a gap.

### GitHub repository secrets

Set under the repo's Settings → Secrets and variables → Actions, consumed only by
`.github/workflows/deploy.yml`:

| Secret                      | Value                                                              |
| ---------------------------- | -------------------------------------------------------------------- |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | Full resource name from the `gcloud iam ... providers create-oidc` step |
| `GCP_SERVICE_ACCOUNT`       | `github-deploy@ratemate-507217.iam.gserviceaccount.com`                  |
| `GCP_PROJECT_ID`            | The GCP project id                                                  |
| `DATABASE_URL`              | Neon's pooled connection string                                     |
| `REDIS_URL`                 | Upstash's `rediss://` connection string                             |
| `COOKIE_SECRET`             | A generated 32+ char random string (`openssl rand -base64 32`), distinct from the dev default |
| `CORS_ORIGINS`              | `https://app.bmcgrath.net`                                              |
| `API_PUBLIC_URL`            | `https://api.bmcgrath.net`                                              |

## Repo changes

### `apps/api/Dockerfile` and the root `.dockerignore`

Multi-stage, root-context build (the workspace's `schemas` dependency means the build context MUST
be the repo root, not `apps/api` alone). Uses `pnpm deploy` to produce a self-contained, pruned
production output with workspace protocol deps resolved to real files — the pattern pnpm documents
for monorepo Docker builds — rather than hand-pruning `node_modules`:

```dockerfile
FROM node:24.19.0-alpine AS base
RUN corepack enable

FROM base AS build
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter schemas run build
RUN pnpm --filter api run build
RUN pnpm --filter api deploy --prod --legacy /out

FROM base AS runtime
WORKDIR /app
COPY --from=build /out .
ENV NODE_ENV=production
EXPOSE 8080
CMD ["node", "dist/index.js"]
```

`--legacy`: pnpm v10+'s non-legacy `deploy` requires `inject-workspace-packages=true` in `.npmrc`,
which would switch every developer's local install from symlinked to copied workspace packages —
too broad a change for what only this one build step needs, so the legacy implementation (which
needs no such setting) is used instead.

Built and pushed from `.github/workflows/deploy.yml`. Also buildable and runnable locally
(`docker build -f apps/api/Dockerfile -t ratemate-api .` from the repo root) against the existing
`docker-compose.yml` Postgres/Redis, for exactly this kind of local verification before a real
deploy exists — confirmed working: `dist/`, the `schemas` workspace dependency, and
`@node-rs/argon2`'s native binding all resolve correctly inside the image, and the running
container's `/health/live` and `/health/ready` both answer 200 with `HOST=0.0.0.0`,
`DATABASE_URL`/`REDIS_URL` pointed at the compose services, and `COOKIE_SECRET` set.

`.dockerignore` (repo root, not `apps/api/` — Docker requires it at the build context root, and the
context here is the repo root): `node_modules`, `dist`, `.env`, `.git`, `.turbo`, `**/tests`.

`@node-rs/argon2` (a native-binding dependency `apps/api` already carries) does ship a prebuilt
`linux-x64-musl` binary, confirmed via `npm view @node-rs/argon2 optionalDependencies` and the local
build above — `node:24.19.0-alpine`'s musl libc needs no fallback to a glibc base image.

### `.github/workflows/deploy.yml`

Separate from `ci.yml` rather than added to it, so `ci.yml`'s existing "Read-only: nothing here
publishes, comments or pushes" / `permissions: contents: read` stays true unmodified. Triggers on
`ci.yml` finishing successfully on `main`, not on `push` directly — a push to `main` that fails CI
must not deploy:

```yaml
name: Deploy

on:
  workflow_run:
    workflows: ['CI']
    types: [completed]
    branches: [main]

permissions:
  contents: read
  id-token: write # required for Workload Identity Federation

jobs:
  deploy-api:
    if: github.event.workflow_run.conclusion == 'success'
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
        with:
          ref: ${{ github.event.workflow_run.head_sha }}

      - uses: pnpm/setup@v2
        with:
          cache: true
          require-lockfile: true

      - name: Build
        run: |
          pnpm install --frozen-lockfile
          pnpm --filter schemas run build
          pnpm --filter api run build

      - name: Run migrations
        working-directory: apps/api
        run: pnpm run db:migrate:dist
        env:
          DATABASE_URL: ${{ secrets.DATABASE_URL }}

      - id: auth
        uses: google-github-actions/auth@v2
        with:
          workload_identity_provider: ${{ secrets.GCP_WORKLOAD_IDENTITY_PROVIDER }}
          service_account: ${{ secrets.GCP_SERVICE_ACCOUNT }}

      - uses: google-github-actions/setup-gcloud@v2

      - name: Build and push image
        run: |
          gcloud auth configure-docker europe-west1-docker.pkg.dev
          docker build -f apps/api/Dockerfile -t europe-west1-docker.pkg.dev/${{ secrets.GCP_PROJECT_ID }}/ratemate/api:${{ github.event.workflow_run.head_sha }} .
          docker push europe-west1-docker.pkg.dev/${{ secrets.GCP_PROJECT_ID }}/ratemate/api:${{ github.event.workflow_run.head_sha }}

      - name: Deploy to Cloud Run
        uses: google-github-actions/deploy-cloudrun@v2
        with:
          service: ratemate-api
          region: europe-west1
          image: europe-west1-docker.pkg.dev/${{ secrets.GCP_PROJECT_ID }}/ratemate/api:${{ github.event.workflow_run.head_sha }}
          env_vars: |
            NODE_ENV=production
            HOST=0.0.0.0
            TRUST_PROXY=true
            DATABASE_URL="${{ secrets.DATABASE_URL }}"
            REDIS_URL="${{ secrets.REDIS_URL }}"
            COOKIE_SECRET="${{ secrets.COOKIE_SECRET }}"
            CORS_ORIGINS="${{ secrets.CORS_ORIGINS }}"
            API_PUBLIC_URL="${{ secrets.API_PUBLIC_URL }}"
```

Secret values are quoted: `deploy-cloudrun`'s `env_vars` treats a bare comma as a `KEY=VALUE`
separator even inside this newline-delimited block, so an unquoted secret containing one would
silently split into the wrong number of env vars.

Two production env vars that have no equivalent in `.env.example` because they only matter outside
a developer's machine:

- **`HOST=0.0.0.0`** — `apps/api`'s own default is `127.0.0.1` (correct for local dev: don't bind
  every interface on a developer's machine). Cloud Run only routes traffic to a container listening
  on all interfaces; left at the default, the container boots, fails Cloud Run's startup probe, and
  the deploy fails with no traffic ever reaching it.
- **`TRUST_PROXY=true`** — Cloud Run's own front end terminates TLS and is the only path to the
  container; a client cannot reach it directly or spoof `X-Forwarded-For` past Google's edge. This
  is exactly the "a proxy you control always sits in front of the app" case `.env.example` already
  describes as the one where `true` is safe, unlike a blanket `true` behind an arbitrary reverse
  proxy.

`workflow_run`'s `head_sha` (not `github.sha`, which would resolve to the triggering workflow's own
commit) is what's checked out and tagged — the exact commit that passed CI.

### `README.md`

One short "Deployment" section added after "Commands", pointing at this spec rather than
duplicating it:

```markdown
## Deployment

Production deploys on every push to `main` that passes CI — see
`docs/specs/0012-deployment.md` for the architecture, the one-time external
setup, and the deploy workflow.
```

## Boundaries

**Always:** run migrations (`db:migrate:dist`) before deploying the new API revision, never after —
a new revision MUST NOT serve traffic against a schema it doesn't expect; keep `ci.yml` read-only
and untouched by this spec, with deploy gated behind its success via `workflow_run`, not folded into
the same job; use the `head_sha` of the workflow run that triggered deploy, not `main`'s tip at
deploy time (they can differ if another push landed in between).

**Ask first:** moving secrets from GitHub Actions secrets to Google Secret Manager; changing the GCP
region after the runbook's one-time setup has run against `europe-west1` (Cloud Run, Artifact
Registry, and the domain mapping are all region-pinned together); adding a staging environment;
enabling `apps/api`'s `DOCS_ENABLED` in production (`.env.example`: off by default in production
because the OpenAPI document publishes every path, parameter, and error code).

**Never:** commit a real `DATABASE_URL`, `REDIS_URL`, `COOKIE_SECRET`, or GCP credential to the
repo — all eight secrets in the table above live only in GitHub Actions secrets; run
`pnpm run db:seed` from CI/CD — it stays a manual, deliberate action, per `apps/api/CLAUDE.md`'s
"there is no HTTP path to the `admin` role."

## Success criteria

1. `apps/api/Dockerfile` builds locally (`docker build -f apps/api/Dockerfile -t ratemate-api .`
   from the repo root) and the resulting image starts and answers `GET /health/live` with
   `{"status":"ok"}` when run with the dev `docker-compose.yml` Postgres/Redis reachable. Verified:
   built and ran locally against `docker-compose.yml`'s Postgres/Redis with `HOST=0.0.0.0` — both
   `/health/live` and `/health/ready` answered 200, the latter with `postgres: "up"`, `redis: "up"`.
2. A push to `main` that passes CI results, within a few minutes and with no manual step, in: a new
   Cloud Run revision serving `https://api.bmcgrath.net`, and a new Cloudflare Pages deploy serving
   `https://app.bmcgrath.net`.
3. `https://api.bmcgrath.net/health/live` and `https://api.bmcgrath.net/health/ready` both answer 200 (the
   latter shows `postgres: "up"` and `redis: "up"`).
4. A push to `main` that fails CI does not trigger `deploy.yml` at all (`workflow_run`'s
   `conclusion` is not `success`).
5. Registering an account, logging in, and reaching `/dashboard` works end to end against the
   deployed frontend and API — proves CORS, the session cookie (subdomain cookie scoping), Neon, and
   Upstash are all correctly wired.
6. `pnpm run db:migrate:dist` having already run against Neon before the new revision receives
   traffic is verifiable from the deploy workflow's own step ordering (migration step precedes the
   Cloud Run deploy step).
7. The production `admin` account exists and can log in and reach `/admin` — created by running
   `pnpm run db:seed` once, manually, against Neon's production `DATABASE_URL`, **after** the first
   successful deploy has applied migrations. Not automated: `db:seed` is a separate script from
   `db:migrate:dist` and is deliberately excluded from `deploy.yml`, per the "Never" boundary below.

## Open questions

1. ~~**GCP region**~~ — resolved: `europe-west1` (Belgium/St. Ghislain) for Cloud Run and Artifact
   Registry; Neon and Upstash are AWS `eu-central-1` (Frankfurt). Not the same city — the original
   plan was `europe-west3` (GCP's actual Frankfurt region) for exact tri-service colocation, but
   Cloud Run domain mappings are not supported there (`gcloud beta run domain-mappings create`
   fails with `Creating domain mappings is not allowed in europe-west3`, `UNIMPLEMENTED`). Domain
   mappings are supported in `asia-east1`, `asia-northeast1`, `asia-southeast1`, `europe-north1`,
   `europe-west1`, `europe-west4`, `us-central1`, `us-east1`, `us-east4`, `us-west1` — `europe-west1`
   is the closest of those to Frankfurt. The alternative (a Global External Application Load
   Balancer, which does work in `europe-west3`) was rejected as unnecessary complexity and likely
   cost for a hobby project, given `europe-west1` still keeps Cloud Run in the EU with a few
   milliseconds' extra latency to Neon/Upstash rather than a cross-continent hop. London (AWS
   `eu-west-2`) was considered even earlier, since Neon's project was initially created there, but
   rejected outright: the UK isn't EU jurisdiction post-Brexit despite AWS's region code. Pinned
   across Artifact Registry, Cloud Run, and the domain mapping; changing it later means redoing
   that setup, not editing one line.
2. **Secret Manager vs. GitHub Actions secrets** — this spec defaults to the simpler option (GitHub
   Actions secrets passed as Cloud Run env vars) given the project's current scale and threat model.
   Revisit if the secrets ever need per-environment rotation without a redeploy, or an audit trail
   independent of GitHub's own secret access logs.
3. ~~**Actual domain name**~~ — resolved: `bmcgrath.net`. Its nameservers turned out to already be
   delegated to Cloudflare (see "Architecture decisions"), discovered only once Google Search
   Console auto-detected it during domain verification — not something either the spec or the
   runbook anticipated.
