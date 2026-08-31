# Tasks: Production deployment

Implements `docs/specs/0012-deployment.md`. See `tasks/plan.md` for phases and checkpoints.

## Task 1: `apps/api/Dockerfile` and `.dockerignore` — DONE

**Owner:** agent

**Description:** Multi-stage, repo-root-context `Dockerfile` for `apps/api`, using `pnpm --filter
api deploy --prod --legacy /out` to produce a pruned production output with the `schemas` workspace
dependency resolved to real files.

**Acceptance criteria:**

- [x] `docker build -f apps/api/Dockerfile -t ratemate-api .` succeeds from the repo root
- [x] The running container's `/health/live` and `/health/ready` both answer 200 against the dev
      `docker-compose.yml` Postgres/Redis, with `HOST=0.0.0.0`

**Verification:**

- [x] Manual check: built and ran the image locally, confirmed above — see commit `9e05000`

**Dependencies:** None

**Files touched:** `apps/api/Dockerfile`, `.dockerignore`

**Scope:** S

---

## Task 2: `.github/workflows/deploy.yml` — DONE

**Owner:** agent

**Description:** Separate workflow, triggered by `ci.yml` completing successfully on `main`
(`workflow_run`), that builds the API image, runs `db:migrate:dist` against Neon, pushes to
Artifact Registry, and deploys to Cloud Run — per the spec's "`.github/workflows/deploy.yml`"
section.

**Acceptance criteria:**

- [x] Triggers only on `workflow_run` of `CI` completing with `conclusion == 'success'` on `main`
- [x] Checks out `github.event.workflow_run.head_sha`, not `github.sha`
- [x] Migration step runs before the Cloud Run deploy step, never after
- [x] Auths to GCP via `google-github-actions/auth` with Workload Identity Federation — no JSON key
      secret
- [x] `env_vars` passed to `deploy-cloudrun` include `HOST=0.0.0.0` and `TRUST_PROXY=true`, per the
      spec's rationale for both
- [x] References exactly the eight secrets in the spec's "GitHub repository secrets" table, by the
      same names

**Verification:**

- [x] A YAML validator accepts the file (`python3 -c "import yaml; yaml.safe_load(...)"`)
- [x] Manual check: read the file against the spec's `deploy.yml` section line by line — found and
      fixed one drift, the `docker build` command was missing `-f apps/api/Dockerfile` (the
      Dockerfile isn't at the build context root); corrected in both the workflow and the spec

**Not yet verifiable:** whether the workflow actually succeeds against real accounts — that's
Task 10, after Phase 2.

**Dependencies:** None to *write* — Task 4-9 (the real accounts and secrets) are needed before this
workflow can actually succeed when it runs (Task 10).

**Files likely touched:** `.github/workflows/deploy.yml`

**Scope:** S

---

## Task 3: README "Deployment" pointer — DONE

**Owner:** agent

**Description:** Short section in root `README.md` pointing at the spec, per its "`README.md`"
section — not a duplicate of the spec's content.

**Acceptance criteria:**

- [x] A "## Deployment" section exists after "## Commands"
- [x] It's three lines or fewer and links to `docs/specs/0012-deployment.md`

**Verification:**

- [x] Manual check: read the rendered section
- [x] `npx prettier --check README.md` passes

**Dependencies:** None

**Files likely touched:** `README.md`

**Scope:** XS

---

## Checkpoint: Phase 1 (repo foundation)

- [ ] `docker build -f apps/api/Dockerfile -t ratemate-api .` still succeeds
- [ ] `pnpm run format:check` passes (README/YAML formatting)
- [ ] Nothing in `ci.yml` changed
- [ ] Review with user before starting Phase 2

---

## Task 4: Neon project — DONE

**Owner:** user

**Description:** Create a Neon project and note its pooled connection string, per the spec's
"Neon (Postgres)" runbook section.

**Status:** recreated in `eu-central-1` (Frankfurt), Postgres 18 (matching `docker-compose.yml`
and CI's pinned major), Neon Auth left off (this app has its own session-based auth — see
`apps/api/CLAUDE.md`). The original `soft-wave-63207634` project (London) is still around as a
fallback, not yet deleted — a cleanup follow-up, not a blocker.

**Acceptance criteria:**

- [x] Project exists in `eu-central-1` (Frankfurt), matching Upstash and the planned Cloud Run
      region
- [x] Pooled connection string (containing `-pooler`) is in hand — confirmed Connection pooling
      toggle was on
- [x] `DATABASE_URL` GitHub secret updated to the new project's connection string

**Verification:**

- [x] User confirmed the pooling toggle was on when copying the connection string

**Dependencies:** None

**Scope:** XS (external)

**Follow-up (not blocking):** delete the old London project once comfortable there's no need to
fall back to it.

---

## Task 5: Upstash Redis database — DONE

**Owner:** user (agent drove the browser, user confirmed each step)

**Description:** Create a regional Upstash Redis database and note its `rediss://` (TLS)
connection string, per the spec's "Upstash (Redis)" runbook section.

**Acceptance criteria:**

- [x] Database exists (`ratemate`); `rediss://` URL is in hand, not the plain `redis://` one
- [x] Region is `eu-central-1` (Frankfurt), matching Neon's intended region and the planned Cloud
      Run region
- [x] `REDIS_URL` GitHub secret set (bare `rediss://...` value, not the `REDIS_URL="..."`
      shell-assignment form Upstash's copy button includes)

**Verification:**

- [x] Manual check: Upstash console shows the database as AWS / `EU-CENTRAL-1` / Free Tier

**Dependencies:** None

**Scope:** XS (external)

---

## Task 6: GCP project, Artifact Registry, service account, WIF, Cloud Run service, domain mapping — DONE

**Owner:** agent (ran `gcloud` directly once installed and authenticated) + user (console project
creation, domain verification TXT record, CNAME record — see spec's runbook)

**Description:** Everything under the spec's "Google Cloud (API compute)" runbook section: enable
APIs, create the Artifact Registry repo, the deploy service account and its IAM bindings, the
Workload Identity Federation pool/provider, an initial hand-created Cloud Run service, and the
domain mapping for `api.bmcgrath.net`.

**Status:** project `ratemate-507217` created (no organisation). Artifact Registry + Cloud Run
first attempted in `europe-west3` (Frankfurt, to match Neon/Upstash) but domain mappings aren't
supported there (`UNIMPLEMENTED`) — recreated both in `europe-west1` (Belgium) instead; see the
spec's "Open questions" #1. Domain mapping required verifying `bmcgrath.net` in Google Search
Console first, which is where we discovered its DNS is already on Cloudflare, not GoDaddy — the
verification `TXT` and the mapping's `CNAME` (`ghs.googlehosted.com`, proxy status "DNS only") are
both in Cloudflare now. Certificate confirmed provisioned on recheck: `status.conditions` shows
`Ready: True` and `CertificateProvisioned: True`, and `https://api.bmcgrath.net/health/live`
answers 200 over valid HTTPS (still the placeholder `gcr.io/cloudrun/hello` image — expected, the
real API deploys in Task 10).

**Acceptance criteria:**

- [x] `gcloud run services describe ratemate-api --region europe-west1` succeeds
- [x] `gcloud iam workload-identity-pools providers describe github --location global
      --workload-identity-pool github` succeeds
- [x] Domain mapping for `api.bmcgrath.net` exists; its `CNAME` (`ghs.googlehosted.com`) is added in
      Cloudflare and confirmed resolving via `dig`
- [x] TLS certificate provisioned and `https://api.bmcgrath.net/health/live` answers 200

**Verification:**

- [x] Each `gcloud describe`/`create` command above returned success
- [x] `dig CNAME api.bmcgrath.net +short` → `ghs.googlehosted.com.`
- [x] `curl -s -o /dev/null -w "%{http_code}" https://api.bmcgrath.net/health/live` → 200

**Dependencies:** None

**Scope:** L (external) — the largest single external task; the spec's runbook gives exact
commands, but expect this to take the longest of the six. Took longer than estimated: the region
gap (domain mappings unsupported in `europe-west3`) and the domain-verification detour (which
surfaced the GoDaddy/Cloudflare DNS split) were both unanticipated.

---

## Task 7: Cloudflare Pages project — DONE

**Owner:** user (agent drove the browser for the setup form and custom domain; user did the manual
field entry after an agent mis-typed a `/` as the literal word "slash")

**Description:** Connect the GitHub repo, configure the monorepo build (root directory, build
command, output directory), set `VITE_API_URL`, and add the `app.bmcgrath.net` custom domain — per the
spec's "Cloudflare Pages (frontend)" runbook section.

**Status:** project `ratemate` created via GitHub integration (already authorized, no OAuth grant
needed), Framework preset `None`, root directory `apps/web`, build output `dist`. First deploy of
`main`'s current tip succeeded — confirmed both in the Cloudflare dashboard (green check) and via
`curl https://ratemate-7y7.pages.dev/` returning 200 with the built `index.html`. Custom domain
`app.bmcgrath.net` added; Cloudflare auto-created its own `CNAME` record (zone already on
Cloudflare, so no manual DNS step was needed, unlike the generic runbook instructions), set to
**Proxied** (orange cloud) — correct for a Pages custom domain, unlike `api.bmcgrath.net`'s "DNS
only" requirement. A `dig CNAME` check against it returns nothing by design: a proxied record
never exposes its real target to DNS resolvers, only Cloudflare's own anycast IPs — confirmed
working the right way instead, via `curl https://app.bmcgrath.net/` → 200.

**Acceptance criteria:**

- [x] A push to `main` produces a successful Pages build with no manual trigger
- [x] The custom domain is attached; its `CNAME` (`app` → `ratemate-7y7.pages.dev`, Proxied) was
      auto-created by Cloudflare, not manually added
- [x] `https://app.bmcgrath.net/` answers 200 and serves the built frontend

**Verification:**

- [x] Cloudflare dashboard shows a successful deploy from the latest `main` commit (green check)
- [x] `curl -s -o /dev/null -w "%{http_code}" https://ratemate-7y7.pages.dev/` → 200
- [x] `curl -s -o /dev/null -w "%{http_code}" https://app.bmcgrath.net/` → 200

**Dependencies:** None

**Scope:** S (external)

---

## Task 8: Cloudflare DNS records — DONE

**Owner:** user

**Description:** Add the two `CNAME` records (from Tasks 6 and 7) in Cloudflare for `app.bmcgrath.net`
and `api.bmcgrath.net`. Originally written as "GoDaddy DNS records" — corrected once Task 6
discovered `bmcgrath.net`'s nameservers are delegated to Cloudflare, not GoDaddy; GoDaddy is
registrar-only.

**Status:** both `CNAME`s exist, both auto-created by their respective platforms rather than
manually added: `api.bmcgrath.net` → `ghs.googlehosted.com` ("DNS only", from Task 6's domain
mapping), `app.bmcgrath.net` → `ratemate-7y7.pages.dev` (Proxied, from Task 7's custom domain).
`app`'s proxied record never shows up in `dig CNAME` — that's Cloudflare's proxy hiding the real
target by design, not a propagation failure. Verified both the correct way instead, over HTTPS.

**Verification:**

- [x] `dig CNAME api.bmcgrath.net +short` → `ghs.googlehosted.com.`
- [x] `curl -s -o /dev/null -w "%{http_code}" https://app.bmcgrath.net/` → 200

**Dependencies:** Task 6 (api CNAME target), Task 7 (app CNAME target)

**Scope:** XS (external)

---

## Task 9: GitHub repository secrets — DONE

**Owner:** user, values sourced with agent help (Neon/Upstash connection strings by the user;
`GCP_*` identifiers and a generated `COOKIE_SECRET` from the agent)

**Description:** Add all eight secrets from the spec's table (`GCP_WORKLOAD_IDENTITY_PROVIDER`,
`GCP_SERVICE_ACCOUNT`, `GCP_PROJECT_ID`, `DATABASE_URL`, `REDIS_URL`, `COOKIE_SECRET`,
`CORS_ORIGINS`, `API_PUBLIC_URL`) under the repo's Settings → Secrets and variables → Actions.

**Status:** all eight confirmed added by the user, as **Repository secrets** (correct — `deploy.yml`'s
`deploy-api` job declares no `environment:`, so it can only read repository-level secrets, not
environment-scoped ones). `CORS_ORIGINS`/`API_PUBLIC_URL` were set from the known `bmcgrath.net`
subdomains rather than waiting on Task 7, since the domain naming was already fixed by the spec.

**Acceptance criteria:**

- [x] All eight secrets listed above exist under Actions secrets
- [x] `COOKIE_SECRET` is freshly generated (`openssl rand -base64 32`), not the dev default

**Verification:**

- [x] User confirmed all eight added, as repository (not environment) secrets

**Dependencies:** Task 4 (`DATABASE_URL`), Task 5 (`REDIS_URL`), Task 6
(`GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_SERVICE_ACCOUNT`, `GCP_PROJECT_ID`)

**Scope:** XS (external)

---

## Checkpoint: Phase 2 (external setup)

- [x] Every secret in the spec's table exists in GitHub repo settings
- [x] `gcloud run services describe ratemate-api` succeeds
- [x] Both DNS `CNAME`s confirmed working (`api` via `dig`, `app` via `curl` — proxied records don't
      show up in `dig CNAME` by design)
- [ ] Review with user before starting Phase 3

---

## Task 10: Merge to `main` and confirm the deploy fires — DONE

**Owner:** agent + user

**Description:** Merge `feat/deployment` into `main` (user merges, per this project's convention),
push, and confirm `ci.yml` passes, `deploy.yml` triggers via `workflow_run`, and it completes
successfully.

**Status:** hit two real, unanticipated problems, both fixed:

1. The first merge's CI run failed on `packages/schemas`'s lint step — a **pre-existing bug on
   `main`, unrelated to `feat/deployment`**, confirmed present in CI runs from hours before this
   branch existed. `packages/schemas/.oxlintrc.json` sets `typeAware: true` like `apps/api` and
   `apps/web`, but unlike those two never declared `oxlint-tsgolint` as a devDependency. Fixed
   directly on `main` (commit `d1f6bfa`) since it blocked the deploy pipeline entirely regardless
   of this spec's scope. Verified `pnpm run {typecheck,lint,format:check,test,build}` all pass
   locally before pushing.
2. Once CI passed and `deploy.yml` ran for real, the "Deploy to Cloud Run" step failed: the
   container crashed on boot with `Error: invalid configuration: /REDIS_URL must match format
   "uri"`. Root cause: the `REDIS_URL` GitHub secret held the whole
   `REDIS_URL="rediss://...@...:6379"` line copied from Upstash's TCP tab (including the
   `REDIS_URL="`/quote wrapper), not just the bare URL — then a second attempt used `redis://`
   instead of `rediss://` (TLS required). Migrations had already run successfully against
   production before this step failed each time — no data-loss risk, just the old placeholder
   image kept serving traffic until the secret was corrected. Fixed by re-copying the secret from
   Upstash's TCP tab correctly; the workflow was then re-run (`gh run rerun --failed`) with no new
   commit needed, and succeeded.

**Acceptance criteria:**

- [x] `ci.yml` passes on the merge commit (after the `oxlint-tsgolint` fix)
- [x] `deploy.yml` runs and completes with a successful Cloud Run deploy (after the `REDIS_URL`
      secret fix and a re-run)
- [x] `https://api.bmcgrath.net/health/live` and `.../health/ready` both answer 200, the latter with
      `postgres: "up"`, `redis: "up"`

**Verification:**

- [x] `curl https://api.bmcgrath.net/health/live` → `{"status":"ok"}`
- [x] `curl https://api.bmcgrath.net/health/ready` → `{"status":"ok","postgres":"up","redis":"up"}`
- [x] Confirmed via `gh run view`/`gh run watch` that both the CI run and the deploy run concluded
      `success`

**Dependencies:** Checkpoint: Phase 2 complete

**Scope:** S — likely to surface at least one mismatch between `deploy.yml`'s assumptions (Task 2)
and the real account setup (Phase 2); budget a fix-up commit or two.

---

## Task 11: Seed the production admin account — DONE

**Owner:** user

**Description:** Run `pnpm run db:seed` once, manually, against production — the one path to the
`admin` role, deliberately excluded from `deploy.yml` per the spec's "Never" boundary and
`apps/api/CLAUDE.md`'s "there is no HTTP path to the `admin` role." Not part of migrations: `db:seed`
is a separate script from `db:migrate:dist`, which only applies schema, not data.

**Status:** ran locally against production; output logged `INFO: created the admin`. Values never
shared with the agent — command run directly by the user via the `!` prefix.

**Acceptance criteria:**

- [x] `DATABASE_URL="<production Neon connection string>" ADMIN_EMAIL="..." ADMIN_PASSWORD="..."
      pnpm --filter api run db:seed` run once, locally, against production — not as a GitHub
      secret, not in any workflow
- [ ] The admin account can log in and reach `/admin` — not yet verified; folded into Task 12

**Verification:**

- [x] Script output confirmed: `[20:12:11.100] INFO: created the admin`
- [ ] Login/`/admin` check — Task 12

**Dependencies:** Task 10 (schema must exist in production first)

**Scope:** XS

---

## Task 12: Full smoke test against production

**Owner:** user (agent can assist via browser automation if asked)

**Description:** Register an account, log in, and reach `/dashboard` against the real deployed
frontend and API — proves CORS, the subdomain-scoped session cookie, Neon, and Upstash are all
correctly wired together, not just individually reachable. Can double up with Task 11's admin login
check.

**Acceptance criteria:**

- [ ] Registration succeeds against `https://api.bmcgrath.net`
- [ ] Login succeeds and the session cookie is set (host-only, on `api.bmcgrath.net`)
- [ ] `/dashboard` renders the logged-in user's name in the header

**Verification:**

- [ ] Manual check: the flow above, in a real browser against the production URLs

**Dependencies:** Task 10

**Scope:** XS

---

## Checkpoint: Complete

- [ ] Every numbered item in the spec's "Success criteria" section is met
- [ ] Spec's `**Status:**` line updated to reflect what actually landed
- [ ] `tasks/plan.md` and this file archived to `docs/plans/0012-deployment.md`
