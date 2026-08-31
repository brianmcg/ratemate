# Plan: production deployment

Spec: `docs/specs/0012-deployment.md`. Branch: `feat/deployment` (Phase 1 tasks) plus two direct
fixes on `main` (Task 10). Full architecture, runbook commands, and the incidents summarized below
are documented in the spec itself — this file is the task-by-task record of what happened.

## Phase 1: repo foundation (agent)

### Task 1: `apps/api/Dockerfile` and root `.dockerignore`

Multi-stage build using `pnpm --filter api deploy --prod --legacy /out` to produce a pruned
production output with the `schemas` workspace dependency resolved to real files. **Acceptance:**
built and ran locally against `docker-compose.yml`'s Postgres/Redis; `/health/live` and
`/health/ready` both answered 200.

### Task 2: `.github/workflows/deploy.yml`

Triggers on `ci.yml` completing successfully on `main` via `workflow_run` (not `push` directly), so
a failing push never deploys. Migrates before deploying; auths to GCP via Workload Identity
Federation. **Acceptance:** valid YAML, matched the spec's secrets table.

### Task 3: README "Deployment" pointer

One short section linking to the spec. **Acceptance:** `npx prettier --check README.md` passes.

## Phase 2: external account setup (user, agent assisted via `gcloud`/browser)

### Task 4: Neon project

Recreated in `eu-central-1` (Frankfurt) after the original was created in `eu-west-2` (London) —
the UK isn't EU jurisdiction post-Brexit despite the AWS region code. Postgres 18, Neon Auth left
off (this app has its own session-based auth). **Acceptance:** pooled connection string set as
`DATABASE_URL`.

### Task 5: Upstash Redis database

Created directly in `eu-central-1` (Frankfurt), matching Neon. **Acceptance:** TLS (`rediss://`)
connection string set as `REDIS_URL`.

### Task 6: GCP project, Artifact Registry, service account, WIF, Cloud Run service, domain mapping

The largest task. Project `ratemate-507217`, no organisation. First attempted in `europe-west3`
(GCP's actual Frankfurt region, to match Neon/Upstash) but **Cloud Run domain mappings aren't
supported there** (`UNIMPLEMENTED`) — moved to `europe-west1` (Belgium), the closest supported
region. Domain mapping required verifying `bmcgrath.net` in Google Search Console first, which is
where it surfaced that the domain's DNS is already on Cloudflare, not GoDaddy (GoDaddy is
registrar-only). **Acceptance:** `gcloud run services describe`/WIF provider `describe` both
succeed; `api.bmcgrath.net`'s CNAME resolves; TLS certificate provisioned, confirmed via
`curl https://api.bmcgrath.net/health/live` → 200 (placeholder image at this point).

### Task 7: Cloudflare Pages project

Connected via GitHub integration (already authorized). Root directory `apps/web`, build command
builds `schemas` first, output `dist`, `VITE_API_URL` set. **Acceptance:** first deploy of `main`
succeeded; custom domain `app.bmcgrath.net` added, its CNAME auto-created by Cloudflare (zone
already there) as **Proxied** — confirmed via `curl https://app.bmcgrath.net/` → 200, not `dig`
(a proxied record never exposes its target to DNS resolvers, by design).

### Task 8: Cloudflare DNS records

Both records exist, both auto-created by their respective platforms rather than manually added:
`api` (DNS-only, for Cloud Run's cert) and `app` (Proxied, for Pages). **Acceptance:** both
confirmed reachable over HTTPS.

### Task 9: GitHub repository secrets

All eight from the spec's table, added as **Repository secrets** (correct — `deploy.yml` declares
no `environment:`). `COOKIE_SECRET` freshly generated; `CORS_ORIGINS`/`API_PUBLIC_URL` set from the
already-decided `bmcgrath.net` subdomains.

## Phase 3: end-to-end verification (agent + user)

### Task 10: merge to `main`, confirm the deploy fires

Two real, unanticipated problems, both fixed:

1. **Pre-existing, unrelated `main` CI failure** (confirmed present hours before this branch
   existed): `packages/schemas/.oxlintrc.json` sets `typeAware: true` like `apps/api`/`apps/web`,
   but never declared the `oxlint-tsgolint` devDependency those two have. Fixed directly on `main`
   (`d1f6bfa`), verified full local `pnpm run {typecheck,lint,format:check,test,build}` first.
2. **Malformed `REDIS_URL` secret**: held Upstash's whole `REDIS_URL="rediss://..."` copy-button
   line rather than the bare value, then a retry used `redis://` instead of the TLS-required
   `rediss://`. The container crashed on boot (`invalid configuration: /REDIS_URL must match format
   "uri"`) before ever taking traffic — migrations had already applied successfully, so no
   data-loss risk. Fixed by correcting the secret and re-running the failed workflow
   (`gh run rerun --failed`), no new commit needed.

**Acceptance:** `https://api.bmcgrath.net/health/ready` → `{"status":"ok","postgres":"up","redis":"up"}`.

### Task 11: seed the production admin account

Run once, locally, by the user via `pnpm run db:seed` against production — deliberately outside
`deploy.yml`, since it's the one path to the `admin` role. **Acceptance:** script logged
`INFO: created the admin`.

### Task 12: full smoke test against production

User confirmed directly: admin login/logout worked, a freshly registered test user's
login/logout worked. Proves CORS, the subdomain-scoped session cookie, Neon, and Upstash are all
correctly wired together in production, not just individually reachable.

## Outcome

All of the spec's "Success criteria" are met. Production is live at `https://app.bmcgrath.net`
(frontend) and `https://api.bmcgrath.net` (API), auto-deploying on every push to `main` that passes
CI.
