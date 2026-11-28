# India release runbook (owner-gated)

This runbook is preparation only. It must not be executed against the live Supabase project until the owner, security reviewer and operations reviewer approve it.

## 1. Staging prerequisites

1. Create or provide a separate Supabase/PostgreSQL staging project. Never point staging at `lfwxqepehebkzsnrdfkw` or copy customer rows.
2. Configure the variables in `render.staging.yaml` using staging-only Supabase URL, service-role key, JWT secret, PostgreSQL URL and Twilio test credentials. Keep `FRANCE_PAYMENTS_ENABLED=false` and `FRANCE_CONNECT_PAYOUTS_ENABLED=false`.
3. Deploy the PR branch to the free Render service and verify the deployment SHA, `GET /health`, `GET /ready`, CORS preflight and `GET /api/v1/auth/me` with a staging JWT.
4. Apply the SQL migration and Alembic migrations in staging only. Run the Linux backend suite, HTTP smoke and isolated RLS/booking smoke before any production action.

## 2. Backup before production migration

**STOP:** a schema/reference-data-only export cannot recover the complete production service. Require owner and reviewer approval before any production migration or restore.

- Record the source project, PostgreSQL version, exact PR/main and deployed frontend/backend SHAs, Supabase migration list, Alembic revision, enabled extensions and custom Auth/Storage policies and triggers.
- Inspect provider backup availability in Database > Backups. Use a verified provider snapshot where available; on free tier use the official logical backup procedure. Do not purchase PITR, upgrade the plan, or create paid infrastructure without owner approval.
- In an owner-controlled secure environment, follow [Supabase CLI backup and restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore) to export roles, schema and data, including recoverable application and Auth records, and separately preserve migration history and custom Auth/Storage changes. Capture any exclusions and prove they are safe. The CLI dump uses Docker; the last-known local WSL/Docker issue must be resolved or an owner-approved private compatible machine used.
- [Database backups](https://supabase.com/docs/guides/platform/backups) contain Storage metadata, not the object bytes. Inventory buckets and object counts, export objects separately through authorized Storage tooling, verify checksums and retain the object manifest. Preserve private-bucket policies. Inventory Edge Functions, webhooks and Auth/provider configuration separately; retain configuration references and secret-recovery procedures, not plaintext secrets.
- Store encrypted backups and manifests outside Git, public CI logs/artifacts, chat and shared folders. Restrict access, test decryption, and retain a second protected copy. Never paste database passwords, connection URLs containing credentials, session tokens or service-role keys into chat. Do not reset existing database credentials simply to obtain a dump.
- Restore only into a dedicated isolated, compatible recovery environment, never the current production or ordinary staging project. Prevent outbound SMS/email, payment webhooks and other integrations; protect restored personal data and destroy the recovery copy according to the approved retention policy.
- Verify counts at the backup cutoff, schema/constraints/indexes, roles/grants/RLS, Auth persistence, object checksums/access controls, migration history, Alembic revision, and application smoke tests. Record elapsed recovery time and a tested rollback decision. Use synthetic test accounts for flow tests; never send messages to restored customers.
- Save backup/restore evidence, timestamp, operator, checksum, source and target identifiers and reviewer sign-off in a private operations log. Recheck that the recovery point is current immediately before the maintenance window.

Gate status: **BLOCKED until a recoverable backup and isolated restoration are demonstrated.** Database health and successful CI alone do not satisfy this gate.

## 3. Production migration gate

- Confirm staging smoke is green and security advisors have no new ERROR findings.
- Put the release into a controlled maintenance/read-only window; disable public booking writes if the backend cannot guarantee a safe migration boundary.
- Apply the reviewed Supabase migration, then Alembic upgrade, one step at a time. Record output and migration versions.
- Run `/health`, `/ready`, authenticated passenger/driver/admin smoke, RLS negative tests, idempotency retry, overbooking, cancellation and seat-restoration checks.
- Re-enable traffic only after all checks pass. France payments remain disabled.

## 4. Rollback

- If a migration or smoke check fails, stop the rollout and keep booking writes disabled.
- Prefer the previously verified recovery path: provider snapshot/PITR if available, otherwise the tested encrypted logical backup and separate object recovery. Validate in an isolated target first; require explicit owner approval, reconcile post-backup writes, and only then consider production restoration.
- Use a down migration only when it is explicitly reviewed as lossless; never improvise destructive SQL.
- Roll back the backend to the last verified Git/Vercel/Render SHA and confirm health/readiness plus the negative authorization tests.
- Reconcile any in-flight booking/idempotency records before reopening writes.

## 5. Monitoring and recovery

- Monitor `/health` and `/ready` from at least two regions; alert on failures, latency and database disconnects.
- Alert on 5xx rate, authentication failures, RLS violations, duplicate-idempotency conflicts, booking cancellations and seat-restoration errors.
- Review Supabase security/performance advisors after every migration and daily during launch week.
- Keep an incident owner, escalation contacts, credential-rotation steps and a tested customer communication template.
- Record the deployment SHA, migration versions, backup marker, smoke results and rollback decision for every release.

Current state: this runbook is prepared, but hosted staging, backup restore, rollback drill and monitoring verification remain open blockers.
