# Phase 1 continuation checkpoint — 2026-11-25

This checkpoint resumes the interrupted Codex work, preserving [INDIA_PHASE1_AUDIT.md](INDIA_PHASE1_AUDIT.md). It is a read-only verification report for the connected databases, not a production release approval.

## Recovery migration rehearsal — 26 November 2026

- Repaired the local WSL installation using the Microsoft-signed 3.0.5 installer after Windows Installer error 1719. WSL Service and Virtual Machine Compute are now running; Ubuntu is registered as WSL2 and Docker Desktop's WSL distribution is running. No distribution, volume, source file or production system was deleted.
- Preserved the original RAPIDRI checkout on `main` with its pre-existing editor/Supabase changes. Created a separate clean worktree on `codex/india-phase1-security` at `2e429fc3977071b6534d536837a9064783211702` for this checkpoint.
- Added `scripts/rehearse-recovery-migrations.ps1`. It refuses any run unless the recovery container has its exact name, is running, has no attached Docker networks, has no reachable host TCP listener, PostgreSQL has TCP listening disabled, the Unix socket works, the protected backup checksum manifest verifies, and required candidate files exist.
- The container's Docker health status is `unhealthy` because its inherited health check probes `127.0.0.1:5432`; PostgreSQL is deliberately socket-only and accepts internal socket checks. The host probe to published port 55432 failed, PostgreSQL `listen_addresses` is empty, and no Docker networks are attached. The published mapping should still be removed when the recovery environment is rebuilt so the topology itself matches the socket-only policy.
- The guarded rehearsal applied the five reviewed candidate migration files only inside one outer transaction, ran catalog-level security/compatibility assertions, and rolled back. It passed with the recovered baseline unchanged: 11 public tables, 25 public policies and 2 migration-history rows. Assertions covered country/idempotency schema, booking RPC and metadata trigger creation, RLS on rides/driver profiles, public/anonymous execute denial, authenticated booking execute, private helper execution/search path, invoker trigger function and preserved non-null `rides.driver_id`.
- The first script invocation exposed a PowerShell parsing error in boolean assertion handling. It did not commit any change; socket-only baseline counts remained 11/25/2. The parser was corrected and the strengthened rehearsal passed.
- Backup checksum verification passed for roles, schema, data, history, Auth, Storage and full-schema-review exports. File hashes and database rows were not printed to the report.

### Remaining Phase 1 gates

1. Reconcile canonical hosted migration history and validate this exact sequence in Supabase staging; do not substitute the reconstructed local history.
2. Adversarially test the three intentionally authenticated `SECURITY DEFINER` RPCs in staging and resolve or formally accept their Security Advisor warnings. Enable leaked-password protection only after the Auth owner approves the configuration change.
3. Rebuild the recovery container without a published host port, complete catalog/data parity and encrypted second-copy verification, then repeat the rehearsal.
4. Complete real-device OTP/account-recovery tests, hosted backend/frontend E2E, legal document review and formal release approval. No production migration, deployment or merge is authorized by this checkpoint.

## Staging catalog re-check — 26 November 2026

- The connected `nexora-ride-staging` project is active and isolated from production. It is PostgreSQL 17.12; production remains PostgreSQL 17.11.
- Read-only catalog checks confirm staging has the core hardening tables and the restrictive verified-driver policies. The India booking, cancellation and passenger-contact functions have explicit `authenticated` execution grants; `PUBLIC`/`anon` execution is absent. Their definitions set an explicit search path. The private verified-phone helper is in `nexora_security` with a locked search path.
- Staging migration history is not canonical: it records `20261125104216` and `20261125131202`, but not the repository versions for critical security, passenger contact, verified-driver authorization or trust-metadata protection. Controls can exist while history is inconsistent, so this result is not authorization to apply repository migrations or create history rows.
- Security Advisor still reports the three authenticated `SECURITY DEFINER` RPCs and leaked-password protection. Performance Advisor reports legacy duplicate indexes and overlapping permissive policies. No staging DDL was applied while the migration-history reconciliation remains open.

## Direct-write and inventory hardening — 26 November 2026

- Catalog evidence in both staging and production showed broad `anon`/`authenticated` table privileges on rides, carpool bookings and payments. RLS policies reduced exposure but did not remove unneeded direct-write capability.
- Added forward-only migration `20261125191634_harden_direct_writes_and_ride_inventory.sql`. It makes passenger booking writes RPC-only, makes payment writes server-only, retains authenticated booking reads and public/authorized ride search, and adds a security-invoker trigger that blocks authenticated fare, total-seat and available-seat changes after ride creation. Server-side booking/cancellation and service-role workflows remain able to change inventory.
- The migration removes only the three confirmed duplicate non-unique indexes and three overlapping legacy ride policies, preserving primary keys, unique indexes, retained canonical policies and country/France controls.
- The rollback-only recovered-production rehearsal passed with the new migration included. It asserted direct booking/payment write denial, public ride SELECT, inventory trigger presence and duplicate-index removal, then confirmed the baseline rollback. This is not yet a staging deployment because staging history remains non-canonical.

## Staging history reconciliation evidence — 26 November 2026

The isolated reconstructed staging history supplies the following body/effect mapping. Timestamp wrappers are not canonical migration versions and must not be copied into production history.

| Canonical source | Reconstructed staging source | Status |
| --- | --- | --- |
| `20261124183000_critical_security_booking_integrity` | `20261125085108_20261124183000_critical_security_booking_integrity` | Equivalent source body/effects; wrapper timestamp superseded. |
| `20261125104216_persist_driver_kyc_review_details` | `20261125104216_persist_driver_kyc_review_details` | Identical version/body. |
| `20261125114500_passenger_contact_privacy_and_india_booking` | `20261125112518_passenger_contact_privacy_and_india_booking` | Equivalent source body/effects; earlier reconstruction timestamp superseded. |
| `20261125140000_verified_driver_authorization` | `20261125131202_verified_driver_authorization` | Equivalent except formatting-only blank lines; staging catalog confirms helper, restrictive policies and booking function. |
| `20261125150000_guard_driver_review_metadata` | none | Missing from staging; do not create a fake history row. |
| `20261125191634_harden_direct_writes_and_ride_inventory` | none | New forward-only migration; reviewed/rehearsed but not yet applied to staging. |

Direct manual edits to `supabase_migrations.schema_migrations` remain prohibited. Apply only genuinely missing forward migrations after staging workflow authorization tests pass, then record the resulting deployed versions normally.

## Staging forward migration deployment — 26 November 2026

- Applied and recorded `guard_driver_review_metadata` and `harden_direct_writes_and_ride_inventory` to the isolated staging project through the Supabase migration API. No production project was modified.
- Post-apply catalog checks pass: authenticated direct booking INSERT is denied; authenticated payment SELECT/UPDATE are denied; both review and inventory guards exist; and the duplicate booking index is absent.
- Staging history now records versions `20261125193410` and `20261125193514` for these forward migrations. The prior equivalent reconstruction entries remain historical evidence; no migration ledger rows were edited manually.
- Security Advisor now has only the intentionally exposed, authorization-checked booking/contact RPC warnings and leaked-password protection. The latter requires the Auth owner’s configuration decision; it was not changed automatically.

## Repository state before this checkpoint

- Main baseline: `f8711dbaf852e64eb170b227ffe5008f4a4058ef`.
- `codex/india-phase1-security` was one commit ahead of main and changed five files: backend/app/auth.py, backend/tests/test_auth.py, docs/INDIA_PHASE1_AUDIT.md, scripts/supabase_migration_smoke.py, and supabase/migrations/20261125140000_verified_driver_authorization.sql.
- Older branch `codex/launch-hardening-day1` diverges from main (63 ahead, 1 behind); do not blindly merge or reset it.
- Local Windows working tree and unsaved Codex session are not accessible through the remote connector.

## Independently verified through Supabase, read-only

| Check | Staging | Production |
| --- | --- | --- |
| Project status | ACTIVE_HEALTHY | ACTIVE_HEALTHY |
| Recorded migrations | 16 | 2 |
| Public base tables | 16 | 11 |
| Public tables without RLS enabled | 0 | 0 |
| Verified-driver restrictive policy names present | 6/6 | 0/6 |
| Private verified-phone helper present | Yes | No |
| India atomic booking RPC present | Yes | No |
| Security advisor ERROR findings | 0 | 1 |
| Security advisor WARN findings | 4 | 13 |

Staging records verified_driver_authorization under version 20261125131202; repository migration uses 20261125140000. Confirm semantic equivalence and plan history reconciliation; do not blindly replay staging migration versions or the cancelled India email-only auth experiment and rollback. Catalog checks confirm presence, not behavioral enforcement. RLS enabled does not establish policy safety.

Production advisor: driver_public_profiles security-definer view; six mutable search-path functions; three anon and three authenticated executable definer functions (same three legacy functions); leaked-password protection disabled. One INFO finding for service-only France Stripe mapping table. Staging advisor: three intentionally exposed authenticated definer RPCs still need authorization review and adversarial tests; leaked-password protection disabled.

## Outstanding release gates — do not bypass

1. Recoverable encrypted backup of production database, applicable Auth data and separate Storage objects; isolated restore test, recovery plan and owner/reviewer approval. No backup or restore verified here. No paid add-on authorized.
2. Reconcile production/staging schema and migration history; test source migration order on an isolated database, without replaying cancelled experiments.
3. Run full CI and adversarial tests: unauthenticated calls, unverified drivers, approved KYC updates, evidence overwrite/delete, cross-user and cross-country access, India booking idempotency and concurrency. No runtime tests were executed in this continuation.
4. Verify SMTP/OTP, SMS, auth-to-profile persistence, legal reference records, hosted backend connectivity, security/secret-history checks and rollback plan. Preserve India zero platform fee and France monetization.
5. Local WSL/Docker last known failed. WSL version reported 2.7.11.0; Docker WSL command timeout; WslService and LxssManager not detected. Local repair and any unsaved Codex changes must be checked on the PC. No local terminal access in this session.

## Status

Phase 1 incomplete. No production database writes, migrations, merges, deployments or local OS changes performed in this continuation. Next safe work: validate existing branch CI, prepare and verify isolated backup/restore and migration reconciliation, and recover local Codex status. Do not release to production until gates pass.

## Owner-scoped payment receipt correction — 26 November 2026

- Staging catalog review found that `payments` still has the intended `authenticated` owner-only SELECT policy (`auth.uid()::text = user_id`), but the table-level SELECT grant had been removed incidentally by the direct-write hardening migration. France payments remain feature-gated; this correction restores receipt/history visibility only for a legitimate owner.
- Added forward migration `20261126103000_restore_owner_scoped_payment_receipts.sql`: it grants authenticated SELECT and explicitly revokes INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES and TRIGGER. It was applied to isolated staging only; production is unchanged.
- A rollback-only staged synthetic probe confirmed the authenticated owner saw one of its own receipts, saw zero receipts owned by a second identity, and had no payment INSERT/UPDATE/DELETE privilege. The test transaction rolled back.
- The recovery rehearsal was rerun because this forward migration was added. It passed with the isolated recovered production baseline unchanged: 11 public tables, 25 public policies and 2 migration-history rows.
- Legacy `public.bookings` was also rechecked in staging: authenticated has SELECT only, with the `Participants can read legacy bookings` policy restricting rows to the passenger or the ride driver. No authenticated INSERT, UPDATE or DELETE table privilege is present. Runtime adversarial participant tests remain a required staging gate.

## CI security fixture and market guard checkpoint — 26 November 2026

- Commit `7add4bffacf033d95e346566e9b0add59f7a0ee8` passed both Backend CI and Frontend CI on PR #6. It added the forward inventory/receipt migrations and savepoint handling to the isolated loopback-only smoke test; the existing independent-session final-seat race was retained.
- Commit `a0b3a58` added owner/other-user receipt assertions, direct payment/booking write denial, and protected ride mutation assertions. At this checkpoint Frontend CI passed and Backend CI was still running, so these new assertions are not yet verified by CI.
- Source comparison found the earlier staging `fn_rides_guard_update` protects ownership, country and currency, but the reviewed forward-only production migration did not. Added `20261126110000_guard_ride_market_ownership.sql` to install those checks in the canonical forward sequence. The isolated rollback-only recovered-production rehearsal passed after adding this file and the receipt migration; baseline remained 11 public tables, 25 policies and 2 history rows. Production remains unchanged.
- Next: wait for the exact Backend CI result for `a0b3a58`, inspect logs and correct failures; push the new market guard and smoke assertions; verify both checks on the new commit. Hosted staging RPC tests, canonical fresh-install, authenticated application E2E, legal and operational release gates remain outstanding.

### Verified follow-up on PR #6

- Backend CI at `a0b3a58` failed because its reduced `rides` fixture omitted `total_seats`; the production trigger correctly referenced that column. Commit `b099aa9` added the fixture column. Its Backend CI then found a real ride visibility regression: an owner could not update a ride to `in_progress` because the prior hardening migration removed the owner SELECT policy required for UPDATE.
- Commit `70adb64` restored a narrowly scoped driver-or-booked-passenger SELECT policy. Both Backend CI and Frontend CI completed successfully on that exact commit. The isolated Backend CI includes the existing two-session final-seat race, booking/cancellation RLS, new payment receipt ownership/write-denial checks and protected ride mutation checks. This is an isolated fixture result, not hosted end-to-end verification.
- The rollback-only recovery rehearsal passed with both new forward migrations and the receipt correction; recovered baseline remained 11 public tables, 25 public policies and 2 migration-history rows.
- Applied `guard_ride_market_ownership` and `restore_participant_ride_visibility` to staging only. The migration API recorded versions `20261125203716` and `20261125203723`. Catalog verification confirmed the guard body includes country change denial, the participant policy exists, authenticated receipt SELECT is present and authenticated payment UPDATE remains denied. Production remains unchanged.
- Next executable work: persistent hosted staging transaction tests with dedicated synthetic accounts, authenticated frontend/backend E2E, canonical fresh-install verification beyond the reduced CI fixture, advisor/performance follow-up and release gates. Do not infer these from green CI or catalog presence.

### Hosted release-gate recheck — 26 November 2026

- Exact PR head `4e0417f9b95790d8ec0b4aa237a66a69b2648cda` has successful Backend CI and Frontend CI check runs. No branch merge or production migration followed.
- Render connection lists one `ridioridiooo` web service on `main`, free plan, with pull-request previews disabled. It is not a dedicated Phase 1 staging backend. Do not connect that service to synthetic staging credentials or treat its production-style URL as a staging endpoint.
- The correct Vercel `ridioridiooo` project lists four READY deployments on `codex/india-phase1-security`; the newest listed SHA is `2d1abbf`, older than the current PR head. The separate `nexora-ride` Vercel project tracks a different repository. No current-head frontend URL was verified.
- Staging Security Advisor reports three WARN findings for the intentionally callable authenticated booking/cancellation/contact `SECURITY DEFINER` RPCs and one WARN for disabled leaked-password protection; no new ERROR was returned. These RPCs still need hosted adversarial authorization tests. Performance Advisor reports 2 unindexed foreign keys, 13 RLS initplan warnings, 4 multiple-permissive-policy warnings, and 2 duplicate-index warnings; each needs object-level review before migration.
- Phase 1 cannot be marked complete from current evidence: no dedicated hosted staging backend/frontend pair, no authenticated hosted E2E, no canonical full fresh-install test, no encrypted secondary backup verification, and no qualified legal/operational approval. Next autonomous action is to determine why current PR commits are not producing Vercel previews and whether a free dedicated Render service can be provisioned without any production secret or data.

### Narrow Phase 1 engineering gate — 26 November 2026

- Scope is now limited to auth/authorization, RLS, driver verification, booking integrity, payment privacy, migration compatibility, canonical fresh-install, isolated security regression and final CI. Hosted preview/E2E, UI, locations, France monetization, performance expansion, legal/operations and deployment are deferred release gates.
- Added `scripts/canonical_fresh_install.py` and a Backend CI step. It uses a dedicated loopback PostgreSQL database, creates only Supabase platform Auth/Storage stubs, then applies `supabase/schema.sql` and every canonical migration in order inside a transaction. Commit `bc854bd` fixed a CI fixture collision with cluster-wide roles; Frontend CI passed, but Backend CI failed on the first historical migration (`20261115_driver_onboarding_verification.sql`, SQLSTATE 42710): `schema.sql` already creates the `Active legal documents are readable by everyone` policy. This is a real baseline/history conflict, not a connection or runtime issue.
- Do not skip this migration blindly: it also contains driver submission validation and legal-document seed records. The next action is to define a reviewed canonical bootstrap that preserves those effects exactly once, then rerun the full isolated migration gate and the final security suite. Current PR is not safe to merge while Backend CI is red. No production changes.

References: [backup and restore](https://supabase.com/docs/guides/platform/backups), [security advisor](https://supabase.com/docs/guides/database/database-linter).

## Continuation: authorization test hardening and schema reconciliation

- Committed smoke test improvements in `f922f01958f31b8b13337a3746accb3fddb7ffcf` and re-fetched the exact updated blob. The test now restricts DSNs to the dedicated loopback fixture, checks expected SQLSTATE and applicable rejection messages instead of accepting arbitrary exceptions, asserts anonymous RPC execution is denied, and tests cross-user booking visibility/cancellation. These are source changes; tests have not been executed.
- Read-only staging catalog verifies anonymous EXECUTE is denied for all six tested protected functions; legacy booking/cancellation and new-user trigger execution is also denied to authenticated clients. The three intended authenticated India booking/cancellation/contact RPCs remain callable; the private phone helper is restricted to authenticated callers and uses empty search_path. Staging KYC and ride publishing INSERT restrictions and own-booking read policy are present. Both new function bodies (verified phone helper and India booking) match repository source after whitespace normalization. This does not establish full migration equivalence or runtime correctness.
- Schema inventory: staging-only tables are drivers, users (legacy, not for blind replay), notifications, payment_webhook_events, privacy_requests. No production-only public base tables. Missing production columns on shared tables: bookings.created_at, carpool_bookings.idempotency_key, driver_profiles.country_code, driver_profiles.kyc_details, profiles.contact_phone, profiles.country_code. Shared column nullability differs for driver_profiles.verification_status and rides.created_at, rides.driver_id, rides.updated_at. Preserve production non-null ride constraints unless a reviewed migration demonstrates otherwise; do not copy staging schema wholesale.
- Review pending: broad authenticated ride UPDATE grants and owner-only UPDATE policies in staging, and driver KYC client-editable fields. Check triggers, backend paths and allowed update fields before proposing changes; catalog evidence alone is not proof of exploitation.
- Backend and frontend workflows currently run on main pushes or PRs targeting main. No matching PR or PR-triggered workflow run found at the inspected checkpoint. No new PR or deployment intentionally initiated; preview settings not independently verified. Run isolated CI on the branch before release, without production credentials. Runtime testing remains outstanding.
- No hosted database changes made; backup/restore gate and local WSL/Docker status remain unresolved. Do not merge/deploy or apply production migrations yet.

## Verified cloud CI and dependency triage

- Draft PR #6 tests commit f6f5203f236309127bbbda9da3a98e475808614d. Frontend run 45666036411 and backend run 45666036346 both succeeded. Frontend: 28/28 source validations, TypeScript, lint (0 errors, 54 warnings), web export, source secret scan. Backend: 90 tests, 86.71% coverage (85% threshold), Ruff, container build, Alembic upgrade/downgrade/upgrade, isolated HTTP smoke, isolated PostgreSQL migration/RLS smoke including concurrent final-seat booking, cross-user denial, verified-phone KYC and immutable evidence. Hosted E2E and full production restore were not tested.
- Production-only audit reported three moderate findings in one dependency chain: expo -> @expo/fingerprint 0.21.10 -> minimatch 10.2.6 (GHSA-g3hv-75wg-m249 / CVE-2026-118764). Full install reported 11 findings (10 moderate, 1 high). Production-only audit exits successfully at high threshold; it does not certify zero vulnerabilities.
- Current upstream Expo SDK 58 fingerprint documentation lists ~0.21.10; its locked dependency requires minimatch ^10.2.6, whereas advisory fix begins at 11.0.1. See https://docs.expo.dev/versions/v58.0.0/sdk/fingerprint/ and https://github.com/expo/expo/issues/52735 and https://github.com/advisories/GHSA-g3hv-75wg-m249. No supported in-range fix verified. Do not use npm audit fix --force (audit proposes Expo 52 downgrade); do not force a major transitive override without regenerated lockfile and compatibility/native build testing. Review upstream SDK patch or test a scoped override in isolation.
- Next: add explicit full-tree high-severity audit to CI after existing functional checks; identify the high advisory and dependency path from its report before selecting a fix. Keep existing production audit and application SDK unchanged. CI failure at this new gate is expected if the previously reported high finding persists; no weakening or suppression.
- Backup/restore, production migration reconciliation, hosted real-device auth, and local WSL recovery remain release blockers. No production changes made.

## Verified local startup and dependency patch — 25 November 2026

- Owner's Windows console confirms Ubuntu WSL works, Docker Desktop runs, and Supabase starts successfully after applying the 14 recorded staging-history steps generated by scripts/prepare-local-supabase.cjs (75b1d0a). Original RAPIDRI checkout was preserved on main with local changes; new RAPIDRI-local-db is a separate, unlinked workspace. No production changes. Missing seed.sql and Windows analytics warnings are nonfatal; do not enable insecure Docker TCP port. Local health checks pass; local functional/security smoke and canonical fresh-clone migration reconciliation still pending. The reconstructed sequence is local-only, not a production migration plan.
- Full dependency audit found Zod as the single high-severity finding. Candidate run 45667584199 on da4b452 passed install, lint, typecheck, 28/28 source validation, web export and full high-threshold audit with Zod 4.6.7. Ten moderate findings remain. Exact candidate package metadata committed in e8bedd8; fresh CI on committed lockfile pending. Expo unchanged. Candidate workflow is temporary and should be removed after normal CI confirms the fix.
- Owner screenshot confirms production Free plan has no scheduled backups. Manual encrypted export and isolated restore remain mandatory; do not push the local migration history to production or share credentials. Owner approval and live authentication tests still required.
