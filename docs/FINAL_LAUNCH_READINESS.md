# YANA final launch readiness — active verification checkpoint

Updated 29 November 2026. Commercial launch is NOT verified.

## Verified this session
- Working copy is on existing PR #19 branch codex/yana-launch-security, HEAD dd912c94ee15b392cfa37ac17f7cac3acec0cc50.
- GitHub Backend CI run 46183376688 and Frontend CI run 46183376606 completed successfully for this commit.
- Local npm test passed: 30 source checks and mocked geocoding regressions. These are not hosted end-to-end tests or live coverage evidence.
- Production was last independently identified at af2435940090d1865d6e69e897eded80161e1b40 on https://ridioridiooo.vercel.app. No production mutation performed this session.

## Newly confirmed verification gap
scripts/canonical_fresh_install.py explicitly applies forward migrations only through 20261126190621_legacy_booking_least_privilege.sql. scripts/supabase_migration_smoke.py also does not apply the four new 20261128 launch migrations. Therefore successful existing CI does not establish fresh-install compatibility or adversarial coverage for PR #19's database changes.

## Next executable work
1. Inspect actual staging and production catalogs/history read-only, using connected Supabase tools. Compare recorded SQL to the four PR #19 migrations and their prerequisites, including legal_documents and driver_consents.
2. Extend the reviewed isolated canonical sequence and fixtures to include those prerequisites and all four launch migrations. Preserve existing service-role privilege assertions currently keyed to names[-1] when extending the list.
3. Run isolated positive and negative consent/phone/KYC/booking tests before proposing any database changes.
4. Review Geoapify branch and credential rotation without printing secrets, then execute live country benchmarks. Current coverage is unverified.
5. Keep unapproved legal documents and live France payments disabled. Legal approval, OTP availability, full hosted workflows, payment architecture and rollback remain release gates.

## Evidence limits
No module scores assigned yet: insufficient current evidence for an honest comprehensive rating. No full security audit, production migration reconciliation, hosted E2E, live location benchmark or payment verification completed this session. No release approval inferred from passing existing CI.

## Implementation update — 29 November 2026
- 07cb3c4 extends canonical fresh install through all four 20261128 launch migrations and checks legacy RPC and legal-write permissions. Backend CI 46226579023 passed, including canonical fresh install. Hosted staging HTTP check was skipped; it is not evidence of hosted success.
- b836d31 adds a forward-only India booking correction for changed idempotency payloads and departed rides (Asia/Kolkata), with savepoint-based rejection tests and an identical-retry assertion. CI validation pending at this checkpoint. Not applied to staging or production.
- Read-only hosted catalog comparison confirms production is missing nexora_security.guard_driver_review_metadata, nexora_security.guard_ride_inventory_and_fare and public.cancel_india_community_booking, all present in staging. This is a release blocker regardless of advisor ERROR counts. Preserve the temporary production driver-write safeguard.
- The current India booking and passenger-contact function hashes match between staging and production. Historical baseline, cancellation and sweep functions differ. Reconcile actual bodies before applying historical migrations; do not blindly replay staging history.
- Production security advisor currently reports two intentional authenticated SECURITY DEFINER RPC warnings and disabled leaked-password protection; no ERROR-level findings. These do not establish application security.
- Next action: inspect final b836d31 CI, fix failures, validate the booking correction in staging; then review/apply missing guard and cancellation effects through the production release gates. Continue remaining master-prompt requirements. No production changes or merge performed.

## Verified batch outcome
- Backend CI 46226670040 passed on b836d3148988a0b158254445ed18d7a38f51cab0, including the full canonical sequence, changed-payload rejection, identical retry and departed-ride rejection tests. Earlier pending statuses above are superseded.
- Applied guard_india_booking_retry_payload_and_departure to staging sgbcfaeibbnrujoreapp only. Connector returned success. Read-back confirmed both guard bodies present, authenticated EXECUTE retained, anon EXECUTE denied. This is deployment/catalog verification, not hosted authenticated E2E.
- Production remains unchanged in this session. Production cancellation/inventory/driver guards remain launch blockers. No launch-completion claim.

## Final CI evidence for booking correction batch
Both workflows passed for b836d3148988a0b158254445ed18d7a38f51cab0:
- Backend CI: https://github.com/indusvalley9611-png/ridioridiooo/actions/runs/46226670040
- Frontend CI: https://github.com/indusvalley9611-png/ridioridiooo/actions/runs/46226670030
The later dba2c7a commit changes documentation only. Do not infer hosted E2E from isolated browser smoke tests.

## Release decision and owner-dependent gates
India: NO-GO pending production alignment, hosted authenticated workflow verification, approved legal documents and operational approval.
France: NO-GO pending the same gates plus the approved marketplace payment architecture, Stripe test verification, payout onboarding and qualified legal approval. Keep live payment features disabled.
Owner-dependent inputs: approved market-specific legal documents and company/operator details; a secure supported OTP configuration; provider/account authorization and rotation of the previously disclosed Geoapify credential; payment/business approval and required Connect account onboarding. Never request keys or passwords in chat.
Engineering work is still required independently of these owner inputs. In particular, production cancellation and inventory/driver guard alignment must be implemented and tested against the actual production baseline, not inferred from the broader fresh-install sequence. Do not mark this report complete or merge PR #19 until that and the remaining master-prompt gates are met.

## Production-lineage rehearsal and France pricing correction
- Commit 1343ae86513136a0b378fbc8f54070eeb751d7e4: Backend CI run 46281920873 passed. It now executes scripts/production_alignment_smoke.py after the full canonical test. The new rehearsal builds the recorded production lineage, installs supabase/release/production_guard_alignment.sql twice, checks guard presence and permissions, preserves all three temporary driver safeguards, denies cross-user cancellation, verifies repeated cancellation restores seats exactly once, and confirms rollback. Synthetic CI data only.
- Candidate alignment SQL is not deployed to production. It restores ride ownership/country/currency/fare/inventory guards, driver review metadata guards, India cancellation and owner-scoped payment SELECT privileges.
- Read-only production legal_documents query returned zero rows. Both markets therefore lack database-backed approved agreements for the required driver consent flow.
- France implementation inspection confirms it still charges a 10% advance and leaves 90% payable directly to the driver. This does not satisfy the requested full passenger charge with platform fee and Connect payout allocation. Live-payment activation remains prohibited by configuration validation.
- Corrected frontend/backend messages that incorrectly described YANA's configured per-kilometre cap as a French legal cap. TypeScript, npm source/geocoding tests passed; lint reported zero errors and 52 warnings. Backend wording change awaits its new CI run.
- Owner has been asked for existing approved legal documents/business details. This does not block remaining engineering, but prevents commercial-release approval.

## Payment fallback and OTP preparation
- d358d69 removes fabricated PaymentIntent creation when Stripe is absent; 3223391 removes fabricated payment confirmation. Added missing-provider negative tests and updated the French pricing-policy assertion. Python compilation passed. Local pytest could not run because that interpreter has no pytest; isolated GitHub CI is the validation path, not an asserted local success.
- Final candidate CI runs: Backend 46282537986 and Frontend 46282537991, pending when this checkpoint was written.
- Confirmed login OTP uses Supabase Auth rather than the backend Twilio SMS client. Added docs/PHONE_VERIFICATION_RELEASE_GATE.md describing the separate activation and verification requirements. No paid service, SMS, real charge, production migration or production deployment performed.

## Payment-safety batch verified
Final tested code commit: f75ace3bef37279fca4c70f782ba90c688495e6c.
- Backend CI 46282728316: SUCCESS; 121 tests passed in 3.73 seconds. Canonical fresh install passed 17 migrations, 13 tables, 34 policies, rollback=true. Production-lineage alignment rehearsal also passed.
- Frontend CI 46282728307: SUCCESS, including mobile/desktop browser smoke.
- Hosted staging HTTP verification was skipped. No claim of hosted authenticated E2E or launch readiness follows from these CI results.
- Both fake payment-intent creation and fake payment confirmation were removed; missing-provider rejection tests passed. Corrected both pricing-message assertions.
- Production remained unchanged. India/France commercial launch remains NO-GO pending the previously listed security deployment, legal, real OTP, hosted workflow and France marketplace-payment gates.

## Hosted production alignment — 29 November 2026
- Reviewed Codex's candidate production_guard_alignment.sql and booking retry/departure migration at commit 10dcc287d011f0e9dbcab56ec39ffd0c4f4272bf. Frontend and backend CI succeeded at that commit.
- Rehearsed both SQL changes against the actual hosted staging and production schemas in rollback-only transactions. Both passed identical booking retry, changed-payload rejection, departed-ride rejection, cross-user cancellation denial, repeat cancellation with exact seat restoration, direct inventory mutation denial and anonymous cancellation privilege denial.
- Confirmed production had zero driver profiles, rides and bookings before applying the two incremental patches. Both production migrations succeeded: 20261129162102 yana_production_guard_alignment; 20261129162106 guard_india_booking_retry_payload_and_departure.
- Read-back confirmed enabled ride inventory and driver review triggers, authenticated-only cancellation RPC, matching normalized staging/production India booking function bodies and all three restrictive temporary driver-profile write guards retained. No synthetic users, rides or bookings remained. Production legal_documents still has zero approved active documents.
- Production advisor: zero ERROR-level findings; three authenticated SECURITY DEFINER RPC warnings and one leaked-password-protection warning remain. A full credential audit, hosted authenticated browser E2E, restore from external backup, and payment verification have not been completed. Transaction rollback was verified; an independent backup restore was not verified.
- These specific database alignment blockers are resolved. Do not infer complete schema parity or commercial readiness. India and France remain NO-GO until approved legal agreements, verified OTP, registration release, live operational workflow testing and payment/marketplace gates are resolved. France payment and payout activation remain disabled. No customer charges or production frontend release performed in this batch.
