# Canonical production migration reconciliation

This is a schema-only CI reconstruction, not a production migration or a data
export. It was generated from the production **public catalog** on 26 November
2026 (10 pre-recorded public tables, 46 constraints, 25 policies, six functions,
two triggers and one view). No application rows or legal-document content were
read. `supabase/canonical_production_baseline.sql` represents the implicit
baseline before the two recorded migrations. The CI script runs it in a
dedicated loopback database and rolls the transaction back.

| Historical source | Reconciliation |
| --- | --- |
| `supabase/schema.sql` | Superseded development lineage. Its `users`/`drivers` tables and several policies overlap `20261115`; these tables do not exist in the production public catalog. It is not a production baseline. |
| `20261115_driver_onboarding_verification.sql` | The current `legal_documents` and `driver_consents` structures are retained in the catalog baseline. Its `drivers` lifecycle, notifications, privacy requests and draft legal-document seed are not part of the production baseline. Modern driver authorization uses `driver_profiles` and later forward migrations. The unapproved legal seed is deliberately not activated. |
| `20261122_france_carpool_hardening.sql` | Existing rides, bookings, payments, France cost-cap and seat-restoration functions/triggers are retained from the production catalog. Applying its table/policy creation again would overlap the baseline. France payments remain disabled. |
| `20261122_security_hardening.sql` | Legacy `users`/`drivers` guards target the superseded lineage. Current `profiles`/`driver_profiles`, booking, ride and payment controls are supplied by the reviewed forward security migrations. |
| `20261124162234_restrict_anonymous_driver_profile_access.sql` | Recorded in production as one statement, MD5 `be684cc89ed6b38b5a6227703c65376f`; replayed from the unchanged repository file. |
| `20261124163403_france_driver_stripe_accounts.sql` | Recorded in production as one statement, MD5 `bc33b0eb338daa8e849a4941be678c3c`; replayed from the unchanged repository file. |
| `20261124183000` through `20261126113000` | Reviewed incremental forward sequence. Includes KYC review persistence, atomic India booking, verified driver guards, private receipts, ride country/currency/ownership guards and participant ride visibility. |

Historical migration files and production migration-history rows are preserved.
The forward files must be applied to production only through the separate
reviewed release procedure after all release gates and owner approval. This CI
reconstruction cannot prove Supabase Auth, Storage or hosted integration
behavior; the platform stubs exist only to resolve schema dependencies.

## Legacy booking least-privilege follow-up

The reviewed candidate passed isolated CI on `1ad29dd` (Backend run 45876850977). Supabase CLI 2.122.1 generated `20261126190621_legacy_booking_least_privilege.sql` in a disposable GitHub runner (run 45881082182). The forward migration is included in the canonical sequence and recovery rehearsal. It preserves participant reads and server grants while removing direct legacy booking writes and unnecessary client maintenance grants. The promoted sequence requires fresh CI and recovery rehearsal verification; no hosted migration is authorized by this documentation.
