# Phase 4 — integrated staging end-to-end verification

Baseline: Phase 3 841d0b0896f896b121b8c543ca0132265b436183 (both CI workflows and mobile/desktop browser checks passed). Phase 2 hosted backend work from 36d795fd78a6978698798fbc1aeaa55607dd86ce is integrated on this branch, with no overlapping backend code changes. Phase 2 hosted API tests used genuine Supabase sessions and disposable fixtures; hosted browser CI was blocked by Vercel preview authentication. Do not treat isolated browser tests or HTTP 200 as proof of authenticated hosted interactions.

Acceptance gates:
- Exact integrated commit: frontend/backend CI including existing tests, dependency scans, browser regression and staging isolation.
- Verify staging-only configuration and hosted readiness/auth rejection; no production writes, no paid SMS or France payments.
- Verify passenger/driver/admin workflows with temporary genuine staging sessions, authorization and cross-market boundaries, duplicate booking prevention, cancellation/seat restoration and fixture cleanup.
- Verify interactive hosted frontend with authorized preview access; maintain deployment protection.
- Review accessibility; OTP delivery and physical-device testing deferred by owner to final launch.
- Permanent branding remains pending trademark clearance; no forced name change.

No production merge, deployment, migrations or secret exposure authorized by this phase. Record test evidence and remaining blockers before sign-off.
