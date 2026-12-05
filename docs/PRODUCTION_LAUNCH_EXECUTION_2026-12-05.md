# Nexora Ride production launch execution — 5 December 2026

This is an engineering status record, not legal, tax, insurance or payment-provider approval. Production remains fail-closed for France payments and driver activation.

## Verified current state

- Production Supabase project: Mumbai, `ap-south-1`; project status healthy.
- Supabase organisation plan: Free. The Auth security advisor reports leaked-password protection disabled. Supabase documents this feature as Pro plan and above.
- Production Render web service: Oregon. Its live service configuration currently has an empty HTTP health-check path. The repository `render.yaml` currently describes a differently named Frankfurt service, so it is not evidence that the live service is configured.
- The FastAPI backend implements `/health` and `/ready`. `/ready` checks PostgreSQL and the expected private `nexora_backend` Alembic revision.
- The directly attached Render environment-variable key list does not show `ENVIRONMENT`, `DATABASE_URL` or Twilio credentials; Render's key-list endpoint does not include values or keys inherited from linked environment groups. Verify both direct variables and any linked groups.
- Render's latest production deploy failed at container startup with the explicit Dockerfile guard: `ENVIRONMENT=staging or production` is required. The backend is currently not healthy. Do not remove this guard or roll back to a development/SQLite configuration to make the service appear online.
- The repository `render.yaml` describes a differently named Frankfurt service and is not attached to a Render Blueprint. It has not configured the live Oregon service's health check. The live service's `healthCheckPath` remains empty.
- Production Supabase security grants were hardened and verified. The current security advisor still reports intentional private tables with RLS and no client policies, and authenticated SECURITY DEFINER booking RPCs that need ongoing code review.
- India location fixture: 120 representative queries, 36 states/UTs, with 95% acceptance target (114/120). Offline contract validation exists. Live Google Places calls have not been run.
- France payment helper primitives model a full gross charge, 10% platform commission and 90% driver allocation after completion. They are sandbox-only and are not connected to a production booking, webhook or payout workflow.
- The old France 10% advance booking and confirmation routes are now hard-disabled even if their feature flag is accidentally set true. Existing historical cancellation/refund and webhook paths remain for reconciliation.

## Execution decisions

### 1. India and France legal approvals
Keep market-specific agreements inactive until counsel and the operator approve them. Required inputs include the actual legal entity, registered address, support and mediation contact, tax/VAT position, driver eligibility and insurance rules, cancellations/refunds, complaints, retention and rights handling. Store signed approval evidence and effective versions separately for India and France. Engineering must not mark legal documents approved.

### 2. French identity-document transfers
Do not upload or process French identity evidence in the Mumbai project until the controller/processor roles, vendor/subprocessor locations, transfer recipients and safeguards are documented and approved. The European Commission's current adequacy list does not include India. Counsel must decide whether SCCs and a transfer impact assessment with supplementary measures are appropriate, or whether the France data path should be kept in the EEA.

Preferred technical design for a stronger residency boundary:
- India: Supabase Mumbai and a regional backend in Singapore.
- France: a separate Supabase project in an EU region (prefer Paris if available) and a backend in Render Frankfurt.
- Select the market before authentication and use separate regional clients, sessions, keys, storage buckets and backend routes. Enforce the market on the server; never trust a client country flag alone.
- No French KYC document migration or upload until the EU project, access controls, retention, backup, deletion and processor contracts are approved and tested.

Supabase project regions are immutable; a regional move requires a new project and a controlled migration. Render service regions are also immutable; a new service and cutover are required. This architecture requires a paid-plan/cost decision and new secrets, so no new paid resources are created by this change.

### 3. Leaked-password protection
Upgrade the Supabase organisation to Pro or above, then enable **Authentication → Settings → Password Security → Leaked password protection** for the production project. Verify the Supabase security advisor no longer reports `auth_leaked_password_protection`. This cannot be enabled by SQL and is not available on the current Free plan.

### 4. Stripe Connect and 10% France commission
The intended model is a full customer charge in EUR, 10% platform commission and 90% driver allocation. The preferred sandbox design uses platform charges and separate transfers because the driver transfer is deferred until the trip is completed and refund/dispute checks pass. Before any live enablement, implement and test:
- Connected-account onboarding, identity/KYC, France country and active transfer capability checks.
- Server-owned booking/order and immutable ledger snapshots; do not trust client amounts or account IDs.
- PaymentIntent creation for the full gross amount, idempotency, signed webhooks and event deduplication.
- 90% transfer only after verified trip completion, no open dispute and reviewed refund state; tie transfers to the source charge.
- Refund allocation, transfer reversal, insufficient balance, disputes, chargebacks and reconciliation.
- Platform account country and Stripe cross-border transfer support. The current connected Stripe account is shown in live mode; use a confirmed test-mode account/context for all integration testing. Never use a live charge to test.

### 5. Render readiness
Do not set the live service's health check to `/ready` until the production PostgreSQL connection is configured and the expected Alembic migration has been applied and verified. Then configure `healthCheckPath: /ready` on the actual live service (or adopt it through a reviewed Render Blueprint), deploy, and confirm repeated HTTP 200 responses. Do not substitute `/health` to hide a database readiness failure.

The production backend also requires `ENVIRONMENT=production`, `DEBUG=false`, PostgreSQL `DATABASE_URL` with TLS, the correct `ALLOWED_HOSTS`, production Supabase credentials, and Twilio credentials. The exact database password and Twilio secrets must be entered by the operator in Render; they must not be copied into source control or chat.

### 6. Cross-region latency
Current topology is Render Oregon → Supabase Mumbai. Do not assume latency from geography alone. After the database-backed service is ready, measure database query RTT and API p50/p95 from each market. The regional design above avoids a single Oregon service for both markets, but requires two backends and two Supabase projects.

### 7. India 120-location benchmark
The existing live benchmark checks top-five Places Autocomplete name matches and Place Details country/state resolution, with a 114/120 target. It can make up to 240 billable requests. The new GitHub Actions workflow is manual-only, requires explicit billable-request confirmation, and reads `GOOGLE_MAPS_SERVER_KEY` from repository Actions secrets. Live verification still requires the operator to add that secret and approve the run. A 95% result is representative coverage evidence, not proof of every village or exact pickup entrance.

## Required operator actions

1. Upgrade the Supabase organisation to Pro or above if leaked-password protection is required.
2. Decide whether to fund a second EU Supabase project and a second Render service for France data residency.
3. Add the production PostgreSQL connection string and Twilio credentials directly in the Render dashboard; check linked environment groups as well.
4. Add the restricted Google Places key as the GitHub Actions secret `GOOGLE_MAPS_SERVER_KEY`, then approve the billable benchmark run.
5. Confirm the Nexora Stripe platform account and test-mode context before account-specific Connect verification.
6. Obtain counsel's written approvals and the operator's legal-entity, tax, insurance, support and mediation details.

## Release gate

No live France payment, payout, KYC upload, OTP activation, legal-document approval, production data migration or new paid infrastructure is enabled by this engineering work.
