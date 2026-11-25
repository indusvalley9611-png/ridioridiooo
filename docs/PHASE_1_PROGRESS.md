# Phase 1 continuation checkpoint — 2026-11-25

This checkpoint resumes the interrupted Codex work, preserving [INDIA_PHASE1_AUDIT.md](INDIA_PHASE1_AUDIT.md). It is a read-only verification report for the connected databases, not a production release approval.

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

References: [backup and restore](https://supabase.com/docs/guides/platform/backups), [security advisor](https://supabase.com/docs/guides/database/database-linter).
