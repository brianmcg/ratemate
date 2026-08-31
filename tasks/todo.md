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
- [x] References exactly the seven secrets in the spec's "GitHub repository secrets" table, by the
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

## Task 4: Neon project — NEEDS REDO

**Owner:** user

**Description:** Create a Neon project and note its pooled connection string, per the spec's
"Neon (Postgres)" runbook section.

**Status:** the original project (`soft-wave-63207634`) was created in AWS `eu-west-2` (London,
UK) and its pooled connection string was already set as the `DATABASE_URL` GitHub secret — done
before the region discussion below. Once Upstash's region came up, we agreed to move both to a
true EU region (Frankfurt), but **only Upstash was actually recreated there** — the Neon project
itself was never recreated. This task is not done: either recreate the Neon project in
`eu-central-1` and update `DATABASE_URL`, or explicitly decide London is acceptable after all and
revert the "resolved" note in the spec's "Open questions" #1.

**Acceptance criteria:**

- [ ] Project exists in `eu-central-1` (Frankfurt), matching Upstash and the planned Cloud Run
      region — OR a deliberate decision to keep London is recorded in the spec
- [ ] Pooled connection string (containing `-pooler`) is in hand, not the unpooled one
- [ ] `DATABASE_URL` GitHub secret is set to the *current* project's connection string (the London
      project's value is already there and needs replacing if the project is recreated)

**Verification:**

- [ ] Manual check: `psql "<pooled connection string>" -c 'select 1'` succeeds from a local
      machine

**Dependencies:** None

**Scope:** XS (external)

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

## Task 6: GCP project, Artifact Registry, service account, WIF, Cloud Run service, domain mapping

**Owner:** user

**Description:** Everything under the spec's "Google Cloud (API compute)" runbook section: enable
APIs, create the Artifact Registry repo, the deploy service account and its IAM bindings, the
Workload Identity Federation pool/provider, an initial hand-created Cloud Run service, and the
domain mapping for `api.<domain>`.

**Acceptance criteria:**

- [ ] `gcloud run services describe ratemate-api --region europe-west3` succeeds
- [ ] `gcloud iam workload-identity-pools providers describe github --location global
      --workload-identity-pool github` succeeds
- [ ] Domain mapping for `api.<domain>` exists and its `CNAME` is noted for Task 8

**Verification:**

- [ ] Manual check: each `gcloud describe` command above returns without error

**Dependencies:** None

**Scope:** L (external) — the largest single external task; the spec's runbook gives exact
commands, but expect this to take the longest of the six.

---

## Task 7: Cloudflare Pages project

**Owner:** user

**Description:** Connect the GitHub repo, configure the monorepo build (root directory, build
command, output directory), set `VITE_API_URL`, and add the `app.<domain>` custom domain — per the
spec's "Cloudflare Pages (frontend)" runbook section.

**Acceptance criteria:**

- [ ] A push to `main` produces a successful Pages build with no manual trigger
- [ ] The custom domain is attached and its `CNAME` is noted for Task 8

**Verification:**

- [ ] Manual check: Pages dashboard shows a successful deploy from the latest `main` commit

**Dependencies:** None

**Scope:** S (external)

---

## Task 8: GoDaddy DNS records

**Owner:** user

**Description:** Add the two `CNAME` records (from Tasks 6 and 7) at GoDaddy for `app.<domain>`
and `api.<domain>`.

**Acceptance criteria:**

- [ ] `dig app.<domain> CNAME` and `dig api.<domain> CNAME` both resolve to the expected targets

**Verification:**

- [ ] Manual check: the two `dig` commands above

**Dependencies:** Task 6 (api CNAME target), Task 7 (app CNAME target)

**Scope:** XS (external)

---

## Task 9: GitHub repository secrets

**Owner:** user

**Description:** Add all seven secrets from the spec's table (`GCP_WORKLOAD_IDENTITY_PROVIDER`,
`GCP_SERVICE_ACCOUNT`, `GCP_PROJECT_ID`, `DATABASE_URL`, `REDIS_URL`, `COOKIE_SECRET`,
`CORS_ORIGINS`, `API_PUBLIC_URL`) under the repo's Settings → Secrets and variables → Actions.

**Acceptance criteria:**

- [ ] All seven secrets listed above exist under Actions secrets
- [ ] `COOKIE_SECRET` is freshly generated (`openssl rand -base64 32`), not the dev default

**Verification:**

- [ ] Manual check: GitHub Settings → Secrets and variables → Actions shows all seven names

**Dependencies:** Task 4 (`DATABASE_URL`), Task 5 (`REDIS_URL`), Task 6
(`GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_SERVICE_ACCOUNT`, `GCP_PROJECT_ID`), Task 7/8
(`CORS_ORIGINS`, `API_PUBLIC_URL` — both are the final `https://app.<domain>` /
`https://api.<domain>` values, only fixed once DNS is live)

**Scope:** XS (external)

---

## Checkpoint: Phase 2 (external setup)

- [ ] Every secret in the spec's table exists in GitHub repo settings
- [ ] `gcloud run services describe ratemate-api` succeeds
- [ ] Both DNS `CNAME`s resolve
- [ ] Review with user before starting Phase 3

---

## Task 10: Merge to `main` and confirm the deploy fires

**Owner:** agent + user

**Description:** Merge `feat/deployment` into `main` (user merges, per this project's convention),
push, and confirm `ci.yml` passes, `deploy.yml` triggers via `workflow_run`, and it completes
successfully.

**Acceptance criteria:**

- [ ] `ci.yml` passes on the merge commit
- [ ] `deploy.yml` runs and completes with a successful Cloud Run deploy
- [ ] `https://api.<domain>/health/live` and `.../health/ready` both answer 200, the latter with
      `postgres: "up"`, `redis: "up"`

**Verification:**

- [ ] `curl` both health endpoints and confirm the responses above
- [ ] Check the Actions tab for `deploy.yml`'s conclusion

**Dependencies:** Checkpoint: Phase 2 complete

**Scope:** S — likely to surface at least one mismatch between `deploy.yml`'s assumptions (Task 2)
and the real account setup (Phase 2); budget a fix-up commit or two.

---

## Task 11: Full smoke test against production

**Owner:** user (agent can assist via browser automation if asked)

**Description:** Register an account, log in, and reach `/dashboard` against the real deployed
frontend and API — proves CORS, the subdomain-scoped session cookie, Neon, and Upstash are all
correctly wired together, not just individually reachable.

**Acceptance criteria:**

- [ ] Registration succeeds against `https://api.<domain>`
- [ ] Login succeeds and the session cookie is set (host-only, on `api.<domain>`)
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
