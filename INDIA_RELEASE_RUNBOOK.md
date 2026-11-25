# India release runbook (owner-gated)

This runbook is preparation only. It must not be executed against the live Supabase project until the owner, security reviewer and operations reviewer approve it.

## 1. Staging prerequisites

1. Create or provide a separate Supabase/PostgreSQL staging project. Never point staging at `lfwxqepehebkzsnrdfkw` or copy customer rows.
2. Configure the variables in `render.staging.yaml` using staging-only Supabase URL, service-role key, JWT secret, PostgreSQL URL and Twilio test credentials. Keep `FRANCE_PAYMENTS_ENABLED=false` and `FRANCE_CONNECT_PAYOUTS_ENABLED=false`.
3. Deploy the PR branch to the free Render service and verify the deployment SHA, `GET /health`, `GET /ready`, CORS preflight and `GET /api/v1/auth/me` with a staging JWT.
4. Apply the SQL migration and Alembic migrations in staging only. Run the Linux backend suite, HTTP smoke and isolated RLS/booking smoke before any production action.

## 2. Backup before production migration

- Record the current PR/main SHA and Supabase migration list.
- Take a provider-native database snapshot/PITR marker and an encrypted logical dump of schema plus non-sensitive reference data. Do not export customer data into this repository.
- Verify the dump can be restored into an isolated database and that `alembic current` and Supabase migration versions match the recorded baseline.
- Save the backup identifier, timestamp, operator and checksum in the private operations log.

## 3. Production migration gate

- Confirm staging smoke is green and security advisors have no new ERROR findings.
- Put the release into a controlled maintenance/read-only window; disable public booking writes if the backend cannot guarantee a safe migration boundary.
- Apply the reviewed Supabase migration, then Alembic upgrade, one step at a time. Record output and migration versions.
- Run `/health`, `/ready`, authenticated passenger/driver/admin smoke, RLS negative tests, idempotency retry, overbooking, cancellation and seat-restoration checks.
- Re-enable traffic only after all checks pass. France payments remain disabled.

## 4. Rollback

- If a migration or smoke check fails, stop the rollout and keep booking writes disabled.
- Prefer provider snapshot/PITR restore to the recorded pre-migration marker. Restore into an isolated target first when possible, verify counts/schema/advisors, then perform the owner-approved production restore.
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
