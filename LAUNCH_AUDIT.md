# Launch-readiness audit

Status: **not launch-ready**. This file is the persistent execution record for the India/France carpool launch hardening work.

## Scope and safeguards

- Repository audited: Expo 58 mobile/web client, FastAPI service, Supabase migrations, Vercel static-export configuration, and connected GitHub/Supabase/Stripe accounts.
- No production database schema or data was changed in this session. The migration below is source controlled and must be trialled on a Supabase branch before production.
- France payment collection, connected-account onboarding, transfers, and automated refunds are disabled by default. No live Stripe operation was performed.
- A local Supabase CLI migration-generation attempt was blocked because its sandbox could not create its required user-profile cache directory. The migration was therefore created manually and should be checked with the Supabase CLI in CI/a branch before deployment.
- Local audit commits are backed up in `outputs/ridioridiooo-audit-backup-20261125-v15.bundle`.
- The complete local audit branch was pushed to the existing PR branch after network access was authorized; the remote PR branch contains the latest pushed India-phase commit.

## Day 1 findings (2026-11-24)

| Area | Evidence | Severity | Action in source |
| --- | --- | --- | --- |
| Booking concurrency | France booking inserted a hold and then decremented seats in a separate request; expired-hold sweeping and a cancellation trigger each restored seats. | Critical | Added a locked France hold RPC and corrected sweep implementation in `20261124183000_critical_security_booking_integrity.sql`. Backend uses the RPC. |
| Payments | One customer action could create both a PaymentIntent and a Checkout Session; webhook idempotency was only an in-memory set; client confirmation also wrote ledger data. | Critical | Removed Checkout duplication, added durable webhook receipt table/unique indexes, and made the client confirmation endpoint read-only. France payments are feature-gated off. |
| Privilege/RLS | Live advisor reported publicly executable SECURITY DEFINER functions, mutable function search paths, a security-definer view, broad profile/vehicle reads, and duplicate permissive ride policies. | Critical | Migration fixes function search paths/revokes, makes the view `security_invoker`, narrows policies, and adds ownership/verified-driver policies. Not deployed yet. |
| Client authenticity | The app embedded a live Supabase project fallback, permitted device-local OTP authentication in release paths, fabricated rides/tickets after failed writes, and sent boarding credentials to a third-party QR service. | Critical | Client now requires configured services, limits local OTP to development/test, fails closed for writes, and keeps boarding credentials in-app. |
| France commercial model | Existing code/docs said a 10% fee with the balance paid in person, while the launch request describes full platform collection, 90% payout, provisional holds and reusable credit. | Critical decision | No commercial/payment configuration was activated. Requires legal, payment-provider, consumer-protection and product approval. |
| Country isolation | Frontend uses a device-local country preference. Ride results can still be public across both markets; profiles lack a server-enforced operating-country attribute. | High | France hold RPC rejects non-FR rides and India RPC rejects non-IN rides. Server-side result isolation remains open. |
| Dependencies | `npm audit --omit=dev --json` reported 41 production dependency findings (37 moderate, 4 high); the full install reported 52 total (45 moderate, 7 high). | High | No unsafe bulk `npm audit fix` was performed; Expo-compatible upgrade plan remains open. |
| Deployment | Vercel team listing returned an authorization requirement. | High | A one-time team-access request was issued; no preview or production deployment occurred. |

## Implemented source changes

1. Added `supabase/migrations/20261124183000_critical_security_booking_integrity.sql`.
   - Durable Stripe event receipt ledger and idempotency keys/indexes.
   - Atomic, locked France payment-hold RPC; atomic India community-booking RPC.
   - Seat-expiry correction: one state change, one trigger restoration.
   - Security-definer permission/search-path remediation, view invoker security, privacy/RLS policy remediation and foreign-key indexes.
2. Added fail-closed France configuration flags in the FastAPI service; live/staging values are rejected at startup.
3. Removed legacy connected-account onboarding implementation and blocked all payout onboarding.
4. Removed duplicate France checkout creation and client-side payment state writes.
5. Removed in-memory webhook idempotency in favor of the durable ledger (once migration is applied).
6. Removed application fallbacks that could create synthetic users, rides, bookings or payment confirmation after failed server writes.
7. Removed hard-coded client fallback credentials and the external QR credential leak.
8. Changed rate-limit bucketing to avoid trusting unverified JWT claims; CORS no longer enables credentials when only bearer authentication is used.
9. Added persistent client idempotency keys for India and France booking retries, server-side idempotency rechecks after ride locks, and an India RPC idempotency parameter.
10. Added mandatory frontend CI for lint, typecheck, source validation, and web export.
11. Added persisted operating-country columns and prevented driver self-approval or cross-country ride publishing through authored RLS policies.

## Verification record

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | Passed after repairing an existing Expo Router tuple indexing error. |
| Targeted ESLint over changed client files | Passed. |
| `py -3.12 -m compileall -q backend/app` | Passed (syntax compilation only). |
| `npm test` | Passed: 22/22 JavaScript validation checks, including source assertions for booking idempotency and KYC/notification RLS boundaries. These are source-level validation checks, not integration or end-to-end tests. |
| `npm run build` | Passed: Expo web static export completed. |
| `npm run lint` | Passed: 0 errors, 53 non-blocking warnings (unused values, hook dependency advice and array-style suggestions). |
| `git diff --check` | Passed at the recorded checkpoint. |
| Supabase schema/function/policy inspection | Completed read-only against project `lfwxqepehebkzsnrdfkw`; no duplicate payment transaction IDs or duplicate booking PaymentIntent IDs were found. |
| Python backend tests | Previously passed: 86 tests. A later local rerun reproducibly hung in Starlette `TestClient` before the first `/health` response on Windows (AnyIO portal blocked in `socket._fallback_socketpair`); `tests/test_config.py` still passes 11/11. This is an environment/dependency test blocker, not a claimed backend pass. |
| Full Expo lint/build | Passed: web static export completed; lint has 0 errors and 53 warnings. |
| Database migration on branch | Not yet run. Branch creation incurs cost and requires explicit confirmation. |
| Stripe sandbox payment flow | Not run; payment feature intentionally disabled. |
| Vercel preview | Blocked on Vercel team authorization. |

## Quality scores (evidence-based, 0–10)

These are current deployed scores unless stated otherwise. “Source target” means the score only after the un-applied migration and tested deployment are complete.

| Category | Before | Current deployed | Source target | Basis |
| --- | ---: | ---: | ---: | --- |
| Security | 2.0 | 3.0 | 6.0 | Multiple live RLS/definer findings remain until migration deployment. |
| Functionality | 3.0 | 3.0 | 4.0 | Booking has been made safer but no end-to-end environment test has run. |
| UI/UX | 4.0 | 4.0 | 4.5 | Removed misleading verified/payment claims; full UI review remains. |
| Performance/scalability | 3.0 | 3.0 | 4.5 | Indexes are authored but not deployed; no load test. |
| Database reliability | 2.0 | 2.0 | 6.0 | Atomic RPCs and idempotency are pending branch validation/deploy. |
| Payment security | 1.0 | 2.0 | 5.0 | Live payment disabled; provider/business design unresolved. |
| Booking reliability | 2.0 | 2.0 | 6.0 | Atomic code authored, not migrated or integration-tested. |
| Location accuracy | 3.0 | 3.0 | 3.0 | Provider coverage/accuracy testing has not yet occurred. |
| Passenger/driver safety | 3.0 | 3.0 | 3.5 | Verification claims corrected; moderation/SOS verification incomplete. |
| Privacy/accessibility/testing/deployment | 2.5 | 2.5 | 4.0 | Core RLS remediation exists in source; tests and deployment remain blocked. |
| Commercial launch readiness | 12% | 15% | n/a | Major critical paths are staged safely, but migrations, legal/payment decisions, end-to-end tests and deployment verification remain. |

## Required next gates

1. Approve the pending Vercel team access request, then inspect project/env configuration and deploy a preview only.
2. Authorize a billable Supabase development branch (or provide an existing staging project), apply this migration there, and run policy/booking-concurrency tests.
3. Resolve France commercial rules in writing: full-fare collection versus 10% advance, legal basis for provisional/bumped seats/credit expiry, cancellation/refund terms, and whether/when Stripe Connect is approved.
4. Configure Stripe test-mode webhook, safe return URLs and a reviewed Connect architecture; test idempotency, refunds and payout reconciliation. Keep live mode disabled.
5. Add server-enforced operating-country claims/profile data before releasing cross-market search.
6. Fix Expo-compatible dependency advisories; run full frontend/backend test, accessibility, mobile, load and deployment checks.
7. Obtain qualified legal/privacy/financial review. This repository audit does not establish compliance with GDPR, Indian privacy law, transport rules, payment rules or consumer-protection requirements.

## Backup and remote verification (2026-11-25)

- `backup/main-20261125` points to `bf14066`.
- Bundle verification passed for `ridioridiooo-audit-backup-20261125-v15.bundle`; it contains `main`, the local audit branch through the latest recorded audit snapshot, and a named backup ref for the pre-existing PR branch tip (`de3a952`). A prior v4 bundle was restored into a clean clone successfully.
- GitHub API and `git ls-remote` verification confirm PR #4 branch `codex/launch-hardening-day1` contains the latest pushed India-phase commit; `main` remains `bf14066`. No merge or force-push was performed.

## India blocker phase (2026-11-25)

- Linux GitHub Actions backend verification is green: Ruff, Alembic PostgreSQL upgrade/downgrade/upgrade, **86 tests**, and **86.79% coverage** (run 25).
- A free isolated PostgreSQL smoke database now applies the security migration and verifies RLS, India idempotency, overbooking rejection, cancellation/seat restoration, pending-KYC enforcement, service/admin notification writes and cross-country publishing. Result: **PASS**.
- Expo SDK 58 was patch-updated from `58.0.19` to `58.0.26`; production audit now has **0 high/critical** findings and 3 moderate `minimatch` findings that require a breaking Expo downgrade to remove. Full frontend CI is green.
- Windows `TestClient` remains unsupported in this environment, but the production CI path is Linux and now executes the complete backend suite successfully.
- Supabase hosted project remains read-only; no paid branch or production migration was created.

## Final India verification (2026-11-25)

- GitHub main protection is active in the repository UI as ruleset `Protect main`: pull requests are required, `Backend CI` and `Frontend CI` are required checks, force-pushes are blocked, and branch deletion is restricted. No merge was performed.
- Vercel authorization is now approved. Deployment `dpl_G1U5NVYMhactejZVgjwhix8krVU4` reached `READY` from PR branch `codex/launch-hardening-day1` at exact commit `40ab48f07dffde184a74e24f6da44601a075096c`; the root, `/health` and `/admin` URLs returned HTTP 200 static-export HTML.
- Exact-head preview guest checks passed: India default, invalid location (`zzzzzz`) no-results state, Bengaluru to Mumbai search, unauthenticated driver verification gate, and guest My Rides isolation. `/health` and `/admin` are static Expo fallback pages; this Vercel project does not expose a backend API or an `/admin` web route. Administrator access is through protected backend `/api/v1/admin/*` endpoints.
- The isolated PostgreSQL smoke run found and fixed one real issue: `service_role` lacked table privileges on `france_driver_stripe_accounts`. The migration now grants those privileges explicitly. Backend CI run 30 passed after the fix: 86 tests, 86.79% coverage, and migration/RLS smoke PASS. Frontend CI run 15 passed.
- No hosted Supabase staging project exists under the current free-plan project cap. The production project remains unchanged; the migration has not been applied. Live advisor findings and leaked-password-protection configuration therefore remain launch blockers.
- Authenticated passenger, driver, booking, cancellation and admin E2E against a real backend were not claimed: no staging backend URL/test accounts are connected, and the Vercel deployment is frontend-only. The CI suite and isolated database smoke cover server invariants but do not replace authenticated production-like E2E.

## India release gate re-check (2026-11-25)

- PR #4 head is `c6cc4a5ddaac8961f7ef78db8e3b53d16914b13e`. GitHub Actions run #45 (`Backend CI`) and run #30 (`Frontend CI`) both completed successfully; their names exactly match the active `Protect main` ruleset required checks. Main remains unchanged at `bf14066`.
- Backend CI now includes an actual Linux Uvicorn HTTP smoke using test JWTs: readiness/health, unauthenticated rejection, passenger booking and retry idempotency, ownership isolation, cancellation/duplicate cancellation, India geofence, and admin authorization all passed. The isolated PostgreSQL smoke also passed migration upgrade/downgrade/upgrade, RLS, KYC, overbooking and seat restoration checks. This is isolated CI, not hosted staging.
- Vercel deployment `dpl_A7MNoBq4Mb4kfZY1JHbY3Won1h6W` is `READY` at `https://ridioridiooo-muhq3foyn-indusvalley9611-png.vercel.app/` and reports the exact PR SHA above. Root, `/health` and `/admin` fetches returned HTTP 200 Expo static-export HTML. The project is frontend-only; those paths are static fallback pages, not backend/admin APIs.
- The server now rejects India rides when either pickup or destination is outside India. Regression tests cover a Bengaluru-to-Paris destination and a non-India pickup. Client service fallbacks to the dead `onrender.com` backend were removed; missing backend configuration now fails closed.
- Supabase project `lfwxqepehebkzsnrdfkw` still has no hosted branches; project cost is $0/month but the free plan provides no isolated branch here. The hardening migration remains unapplied to production. Security advisors still report the security-definer view, mutable search paths, executable security-definer functions, no policy on the France Stripe table, and leaked-password protection disabled. No production data or schema was changed.
- No persistent backend preview is available through the connected Vercel project; `https://ridioridiooo.onrender.com/health` does not resolve and no Render authorization is connected. Hosted authenticated passenger/driver/admin E2E therefore remains an explicit blocker.
- India legal/privacy/safety/operating questions are recorded in `INDIA_LEGAL_REVIEW.md` for qualified counsel. They are not claimed as resolved.

**Decision:** India remains **NO-GO** for public commercial launch until a hosted staging Supabase/backend is authorized, the migration is applied and verified there, authenticated hosted E2E and backup/rollback/monitoring drills pass, and legal/privacy/operations owners sign off. PR #4 is **not yet technically safe to merge** despite green CI because these environment and operational gates remain open. France payments remain disabled.




## Backend staging blueprint (2026-11-25)

- The original Render blueprint was not deployable in a safe staging/production environment: it supplied SQLite while the backend rejects SQLite outside development, omitted required Twilio settings, allowed wildcard hosts by default, and did not explicitly disable France payment flags.
- render.yaml now requires a PostgreSQL DATABASE_URL and required secrets via sync: false, sets an exact Render host allow-list, and explicitly keeps France payments and Connect payouts disabled.
- Added render.staging.yaml for the PR branch on Render's free plan. It requires a dedicated staging Supabase URL, service-role key, JWT secret, PostgreSQL URL and Twilio credentials; it accepts the exact current Vercel preview origin and contains no production/customer-data fallback.
- Both YAML files parse successfully locally. No Render deployment was claimed: no Render connector/authorization is available and the existing onrender.com health URL does not resolve. The Linux GitHub Actions Uvicorn/PostgreSQL smoke remains the strongest free isolated verification and is not equivalent to hosted staging.


- `INDIA_RELEASE_RUNBOOK.md` now records owner-gated staging prerequisites, backup/PITR and logical-dump verification, migration sequencing, rollback criteria, health/RLS smoke checks and monitoring/incident requirements. It is preparation only; no production migration or restore was executed.

- Backend CI run #52 also built the root `Dockerfile` on Linux without publishing it; the container build passed before the 88-test, HTTP smoke and isolated migration/RLS checks.
