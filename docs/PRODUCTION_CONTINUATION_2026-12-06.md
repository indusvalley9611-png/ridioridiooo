# Nexora Ride — production continuation evidence
**Review date:** 6 December 2026  
**Repository main commit reviewed:** `0ee02f49efd721828880856a2889ecc0150cc1b5`

This is an engineering evidence record. It is not legal, tax, insurance, payment-provider or commercial-launch approval.

## Verified release state

- Main includes PR #36 (manual-only India Google Places benchmark), PR #38 (France legacy 10% advance booking and confirmation routes fail closed), PR #39 (production evidence record) and PR #41 (India booking RPC security regression checks).
- PR #38 backend CI: 261 tests passed; measured coverage 90.93%. Frontend CI passed.
- Vercel production deployment `dpl_22sY8VHQjD13eqFxbSHFnehdoyjw` is READY for commit `0ee02f49efd721828880856a2889ecc0150cc1b5`, with the primary `ridioridiooo.vercel.app` alias. The site fetch returned HTTP 200. Current main has since advanced to `c06960cae2de8d2a622171650d626653aa83b26e` through documentation and CI-only Supabase smoke-test changes; no frontend runtime source changed after the deployed commit. The exact commit SHA is therefore not yet aligned. PR preview Vercel checks currently report a build-rate-limit failure, not an application build error.
- Render production service `ridioridiooo` remains in Oregon on the Free plan. Its configured health-check path is empty.
- The last Render deploy for main commit `0ee02f49` built successfully but failed at runtime because the service did not provide `ENVIRONMENT=production`. The application must not be changed to fall back to development mode.
- On 6 December, the following non-secret Render settings were saved with deployment explicitly disabled: `ENVIRONMENT=production`, `DEBUG=false`, `ALLOWED_HOSTS=["ridioridiooo.onrender.com"]`, the three verified Vercel production origins in `CORS_ORIGINS`, and both France payment/payout flags set to false. These values take effect on the next deployment; no deployment was triggered by this save.
- The Render direct environment-key listing still does not include `DATABASE_URL` or `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`. The key-list API omits inherited environment-group values, so linked groups still require dashboard verification.
- Production Supabase project is healthy in Mumbai (`ap-south-1`). The private `nexora_backend` schema and Alembic version table are still absent. Do not set Render health check to `/ready` until the backend database URL and migrations are complete.
- Production `public.privacy_requests` exists. Authenticated users can read/submit their own requests; anonymous users cannot read or insert; authenticated users cannot update; service role is reserved for processing. This queue does not prove export/deletion fulfilment.
- Production `public.legal_documents` has zero active records. No India or France agreement is approved in the production database.
- The Supabase organisation is on Free. Leaked-password protection remains disabled and requires Pro or above.
- The three India SECURITY DEFINER booking/contact RPCs were reviewed in production: each has an empty search path and EXECUTE is restricted to authenticated clients (no anon/PUBLIC execution). PR #41 extends the isolated CI smoke test to apply the latest RPC migrations and assert these grants, empty search paths and idempotency-payload mismatch rejection; backend and frontend CI both passed.
- France payment and Connect payout flags remain false. The old advance route is hard-disabled. The full-charge/10% commission/90% driver allocation Connect implementation is not yet wired into a production booking, ledger, webhook, refund and payout lifecycle.

## Supabase security-advisor triage

### RLS-enabled tables without client policies

The advisor reports four RLS-enabled tables with no policies:
- `public.france_driver_evidence_reviews`
- `public.france_payment_journal`
- `public.france_payment_operations`
- `public.france_payment_orders`

Live privilege inspection confirmed that RLS is enabled and `anon` and `authenticated` have no SELECT or INSERT privileges on these tables. The `service_role` has SELECT and INSERT, but no UPDATE or DELETE. All four tables currently contain zero rows. This is a deny-by-default client posture with append-only privileged writes, not a reason to add broad client policies. Keep these tables inaccessible until a reviewed server-side workflow needs specific permissions.

### SECURITY DEFINER RPC warnings

The advisor reports authenticated execution on three RPCs. Live inspection confirmed:
- All three functions use `SET search_path TO ''`.
- Their ACLs grant EXECUTE to `authenticated` and `service_role`, not `PUBLIC` or `anon`.
- `book_india_community_seats` checks `auth.uid()`, India market and verified-account conditions, validates the idempotency payload, locks the ride row, checks driver eligibility and atomically updates inventory.
- `cancel_india_community_booking` requires `auth.uid()`, selects only the caller's booking, restricts the operation to India and rejects completed bookings.
- `get_confirmed_ride_passenger_contacts` restricts results to the authenticated, verified driver of the specified active India ride and confirmed/boarded India bookings.

These are intentionally exposed authenticated RPCs because the client must invoke narrowly scoped transactional operations while direct table access is restricted. PR #41 now runs the aligned booking/contact RPC migrations in isolated PostgreSQL CI and verifies authenticated execution, no anonymous/PUBLIC execution, empty search_path and idempotency-payload mismatch rejection. The production advisor warning remains documented because SECURITY DEFINER functions still require ongoing review; do not revoke these grants blindly, as doing so would break the corresponding application flows.

## Vercel post-deployment observability

- Production deployment state: READY.
- Production alias: `https://ridioridiooo.vercel.app/`.
- Site fetch: HTTP 200.
- Runtime error clusters: none found in the selected 24-hour window.
- Individual runtime logs: none found for the deployment in the last 30 minutes. The Vercel Hobby plan retains only one hour of runtime logs; a wider historical log query was rejected by the plan retention limit.
- Vercel drains: none configured. External log/trace forwarding and longer retention remain monitoring gaps.

## Render production settings saved

The following non-secret values have been saved directly to the live service without triggering a deployment:
- `ENVIRONMENT=production`
- `DEBUG=false`
- `ALLOWED_HOSTS=["ridioridiooo.onrender.com"]`
- `CORS_ORIGINS` restricted to the verified Vercel production aliases
- `FRANCE_PAYMENTS_ENABLED=false`
- `FRANCE_CONNECT_PAYOUTS_ENABLED=false`

The service still needs a valid production PostgreSQL session URL with TLS and the three Twilio credentials. Do not use SQLite or staging credentials. Enter secret values only in Render's dashboard, never in source control or chat.

## Remaining execution gates

1. Operator enters production `DATABASE_URL` and Twilio credentials directly in Render and confirms any linked environment groups.
2. Run the backend Alembic migrations against the production database; verify the exact private schema and expected revision `b91f18cc8de2`.
3. Only then set the live Render service health-check path to `/ready` and verify repeated HTTP 200 responses. The available connected Render service tools do not expose a direct health-check-path update action; use the live service settings or an approved Render Blueprint after confirming it targets this existing service, not a duplicate.
4. Consider moving the India backend closer to Mumbai and create a separate EEA backend/database for France only after the region, budget and legal transfer plan are approved. Render service regions and Supabase project regions are not safely changed in place.
5. Upgrade Supabase to Pro or above and enable leaked-password protection.
6. Add the restricted `GOOGLE_MAPS_SERVER_KEY` repository Actions secret and manually run the India benchmark after confirming the maximum 240 Places API requests and current billing/quota.
7. Implement and verify Stripe Connect in test mode, including connected-account capability checks, full customer charge, 10% platform fee, deferred 90% transfer, immutable ledger, webhook verification, refunds, reversals, disputes and reconciliation.
8. Obtain India and France legal approvals, French GDPR transfer assessment and business/tax/insurance details.

## Release decision

Nexora is not yet commercially launch-ready. Frontend deployment, production backend readiness, French data residency, legal approval, leaked-password protection, live location accuracy and Connect payout verification remain separate release gates. No OTP, live payment, driver payout, French identity-document upload, legal approval or new paid infrastructure was activated by this continuation.

## December 6 engineering continuation — optional SMS capability

- Added TWILIO_SMS_ENABLED, defaulting to false. The Twilio client does not initialize unless this flag is explicitly enabled.
- Production configuration requires Twilio credentials only when TWILIO_SMS_ENABLED=true; partial or missing SMS credentials no longer have to block unrelated backend startup.
- When disabled or unconfigured, SOS dispatch remains fail-closed with HTTP 503 and an audit record; booking-pass SMS reports failure. This does not make SMS safety delivery operational and is not launch approval.
- The PostgreSQL DATABASE_URL requirement is unchanged. Render still cannot start until a valid production PostgreSQL session URL is entered and the private Alembic revision is applied. No database password or Twilio credential was created or changed.
- This change does not enable France payments, Connect onboarding, payouts, or OTP.
