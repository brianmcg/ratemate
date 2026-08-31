# Implementation Plan: Production deployment

Implements `docs/specs/0012-deployment.md` on `feat/deployment`.

## Overview

Two kinds of work here, tracked in one plan because they're interdependent: repo changes an agent
can make directly (`Dockerfile`, `deploy.yml`, a README pointer), and external account/DNS setup
only the account owner can do (Neon, Upstash, GCP, Cloudflare Pages, GoDaddy). The repo changes can
be written before the accounts exist; they can't be *verified end-to-end* until the accounts do.
Each task below is tagged with its owner.

## Architecture decisions

See `docs/specs/0012-deployment.md`'s "Architecture decisions" table — not repeated here.

## Task list

### Phase 1: Repo foundation (Owner: agent)

- [x] Task 1: `apps/api/Dockerfile` and root `.dockerignore`
- [x] Task 2: `.github/workflows/deploy.yml`
- [x] Task 3: README "Deployment" pointer

### Checkpoint: Phase 1

- [x] `docker build -f apps/api/Dockerfile -t ratemate-api .` still succeeds
- [x] `deploy.yml` is valid YAML and its steps match the spec's secrets table exactly
- [x] Nothing in `ci.yml` changed
- [ ] Review with user before starting Phase 2

### Phase 2: External account setup (Owner: user)

- [x] Task 4: Neon project (Frankfurt, `eu-central-1`, Postgres 18) — old London project still
      exists as an undeleted fallback, non-blocking
- [x] Task 5: Upstash Redis database (Frankfurt, `eu-central-1`)
- [x] Task 6: GCP project, Artifact Registry, deploy service account, Workload Identity Federation,
      initial Cloud Run service, domain mapping — moved to `europe-west1` (Belgium) after
      discovering `europe-west3` doesn't support domain mappings; discovered `bmcgrath.net`'s DNS is
      on Cloudflare, not GoDaddy, during domain verification
- [x] Task 7: Cloudflare Pages project, custom domain, `VITE_API_URL` build variable
- [x] Task 8: Cloudflare DNS records (`app.bmcgrath.net`, `api.bmcgrath.net`) — both `CNAME`s exist,
      both auto-created by their respective platforms rather than manually added; both confirmed
      working (`app`'s is Proxied, so verified via `curl`, not `dig CNAME`)
- [x] Task 9: GitHub repository secrets (all eight from the spec's table)

### Checkpoint: Phase 2

- [x] Every secret in the spec's table exists in GitHub repo settings
- [x] `gcloud run services describe ratemate-api` succeeds against the real GCP project
- [x] Both DNS `CNAME`s confirmed working — `api.bmcgrath.net` via `dig`, `app.bmcgrath.net` via
      `curl` (its record is Proxied, so it never appears in `dig CNAME`, by Cloudflare's design)
- [ ] Review with user before starting Phase 3

### Phase 3: End-to-end verification (Owner: agent + user)

- [x] Task 10: Merge `feat/deployment` to `main`, confirm CI passes and `deploy.yml` fires and
      succeeds — two real problems hit and fixed along the way: a pre-existing `main` CI bug
      (missing `oxlint-tsgolint` in `packages/schemas`) and a malformed `REDIS_URL` secret
      (Upstash's copy button includes a `REDIS_URL="..."` wrapper, and `rediss://` vs `redis://`
      matters — TLS required). Live: `https://api.bmcgrath.net/health/ready` → `postgres: "up"`,
      `redis: "up"`
- [x] Task 11: Seed the production admin account (`pnpm run db:seed`, manual, one-off — not part of
      migrations or `deploy.yml`; discovered as a missing step when the user asked where it fit).
      Confirmed: `INFO: created the admin`. Login/`/admin` check folded into Task 12
- [ ] Task 12: Full register → login → dashboard smoke test against the production URLs

### Checkpoint: Complete

- [ ] Every numbered item in the spec's "Success criteria" section is met
- [ ] Spec's `**Status:**` line updated from "draft, awaiting review" to reflect what actually
      landed, per root `CLAUDE.md`'s rule that a stale status line is worse than none
- [ ] This plan archived to `docs/plans/0012-deployment.md`, per root `CLAUDE.md`

## Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| `deploy.yml` written against a secrets table that doesn't match what Phase 2 actually produces (e.g. a renamed GCP resource) | Medium — deploy fails on first real run | **Materialized in Task 10**, but not for a renamed resource — a malformed `REDIS_URL` secret value. Fixed by correcting the secret and re-running the failed workflow (`gh run rerun --failed`), no new commit needed |
| Phase 2 (external setup) has no automated verification an agent can run | Low | Each Phase 2 task's acceptance criteria names a concrete command/URL the user can check by hand |
| Cold-start or CORS misconfiguration only surfaces under real cross-origin traffic, not local testing | Medium | Task 12 is a real browser smoke test against the deployed subdomains, not a curl check |
| A pre-existing, unrelated bug on `main` blocks CI entirely, which blocks `deploy.yml` from ever running | Not anticipated | **Materialized in Task 10**: `packages/schemas` was missing the `oxlint-tsgolint` devDependency its own lint config requires. Fixed directly on `main`, verified all of `pnpm run {typecheck,lint,format:check,test,build}` locally before pushing |

## Open questions

Carried over from the spec, unresolved: Secret Manager vs. GitHub Actions secrets, actual domain
name. GCP region is now resolved (`europe-west1`, Frankfurt) — see `docs/specs/0012-deployment.md`'s
own "Open questions" #1 for why. See that section for the rest.
