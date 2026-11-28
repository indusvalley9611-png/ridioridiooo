# Phase 5 — launch readiness

Baseline: Phase 4 exact head 65b342dfd919bd401dab940210b859bdcb9cb97e. Phase 4 automated CI and staging HTTP checks passed; authenticated hosted browser journeys and full manual accessibility remain open. Owner authorized starting Phase 5; this does not waive those gates.

## Changes
- Enforce body-size limits using actual ASGI chunks as well as declared Content-Length; preserve raw bytes and reject before handlers.
- Bound in-memory rate-limit bucket count, expire idle buckets and use a monotonic clock. This is a single-process safeguard, not a distributed rate limiter; capacity exhaustion rejects new buckets until expiry.
- Log route templates rather than raw paths or IP addresses, and exception types rather than raw exception messages. Infrastructure access/error logs and other application modules require separate review.
- Extend staging isolation and automated accessibility gates to Phase 5. Disable automatic preview deployment for this branch.

## Release gates (do not mark passed without evidence)
- Required CI and isolated regression tests, staging preview configuration/HTTP checks.
- Authenticated browser and manual accessibility work carried forward from Phase 4.
- Verify representative performance and concurrent requests on staging within free-tier limits; establish measured baselines rather than invented performance targets.
- Review outstanding moderate dependency findings, log redaction, proxy trust boundaries, rate limiting across workers, restore drill and rollback runbook.
- India free platform; France live payments/payouts disabled pending approved model, compliance and Stripe review.
- Paid OTP/mobile verification and physical devices deferred to final launch; permanent brand/trademark clearance unresolved. YANA logo PR #10 is separate and is not merged here.
- Confirm support, privacy notices, incident ownership, legal/market readiness and deployment approval before production release.

No production changes, payments, paid infrastructure or secrets in commits. No launch certification is implied by this branch.
