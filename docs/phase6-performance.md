# Phase 6 — performance, scalability, backup and rollback preparation

Baseline: Phase 5 exact commit e93914d74a774a419f9567e2e9de2834b3ab64e5, both required CI jobs successful, 117 backend tests and 87.58% coverage. Phase 4 and Phase 5 hosted authenticated release gates remain open. This phase does not imply launch approval.

## Verification
- Isolated local Uvicorn API: 16 requests per endpoint at concurrency 4, liveness, database readiness and authenticated synthetic empty ride history. Record p50, p95, maximum and requests/second. Fail on non-200 or incorrect responses. No hosted load tests.
- Static web export size: total files and bytes, JavaScript raw/gzip size. Browser welcome and guest-home readiness timings at mobile and desktop widths, with all prior smoke/accessibility tests preserved. CI timing is diagnostic, not a real-world network SLA. Set regression budgets after reviewing baseline variability.
- Disposable PostgreSQL backup/restore: custom-format dump of existing synthetic private-schema test DB, restore to a separate disposable DB, verify sentinel and cancelled booking, revision, RLS and role grants, delete backup and restored DB. Never export customer data or upload backup artifacts. Not proof of Supabase managed production backup, Storage or Auth restoration.
- Preview deploy remains disabled by default; build isolation enforced. Repository private; no public links or production changes.

## Release and rollback procedure (not executed on production)
1. Record approved immutable commit, deployment IDs, migration revisions, environment/market flags and current health. Confirm repository remains private.
2. Verify managed backup entitlement, retention, recovery point and restore process for database, Auth and private Storage. Use a restricted isolated target, not production. Never download or expose customer data outside approved storage.
3. Run verified migration and restore drills and authenticated staging journeys. Record measured recovery time, recovery point and capacity; do not invent them. Do not change schema on production without approval.
4. Release only after both required CI checks, privacy/security review, live staging evidence, legal/insurance approvals, and owner approval. India stays free; France payments/payouts stay disabled until cleared.
5. On a confirmed release regression: stop rollout, restore the last approved compatible frontend/backend revision, verify health/readiness and core flows. Do not blindly reverse a database migration or restore over live writes; coordinate a forward repair or approved recovery plan. Record incident and reconcile booking/payment state before reopening.
6. Remaining: real staged performance under approved traffic limits, multi-worker rate-limiter architecture, observability, managed restore and rollback drill, historical credential exposure review, authenticated/manual access checks and deferred OTP/device checks.

No production deployment, real payments, paid services or customer-data backups initiated by this phase.
