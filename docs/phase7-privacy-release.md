# Phase 7 — privacy and operational release gate

Scope selected after successful Phase 6 isolated verification at ed9533effc330cf69e4f76e17360c27eeb8690c8. No agreed separate Phase 7 specification was recovered. No production deployment or approval implied.

## Changes
- Server-generated request identifiers, API no-store headers, SQL parameter hiding, disable raw Uvicorn access logs in container, reduce local startup exception logging.
- Read-only CI token permissions and no persisted checkout credentials; shorten synthetic browser evidence retention to seven days.
- Redacted non-shallow Git-history audit on Phase 7 PR: reachable unique text blobs up to 2 MiB, category counts only. No credential values, paths or object IDs printed. Synthetic regression proves detection after removal from current tree. Candidates require restricted manual triage; zero findings is not proof of no historical exposure. Previous public visibility warrants review/rotation even after private conversion. No automatic history rewriting or secret revocation.
- Preserve Phase 4–6 regression, staging and recovery tests; no automatic deployment for Phase 7.

## Outstanding release gate
- Verify historical candidate findings privately; revoke/rotate exposed credentials through provider consoles in controlled order and revalidate dependent services. Do not post raw results or credentials. Review external clones, cached data, CI artifacts, provider logs, and prior share links. Do not assume deleted copies vanish.
- Review actual platform log retention, error traceback redaction and forwarded-header trust. Existing rate limiting is single-process and does not establish distributed capacity or authenticated client identity. No proxy setting change without topology evidence.
- Confirm real authenticated hosted journeys, manual accessibility, physical-device and OTP tests at final launch, exact staged revision, operational monitoring and managed recovery, dependency advisories and support processes.
- Obtain legal/insurance and privacy approval for each market and brand clearance. India remains commission-free; France payments/payouts remain disabled until approved model and legal/Stripe review.
- Require private repo, protected previews and explicit release approval; no live changes or new paid services.

Record CI evidence in the draft PR. Any historic credential candidate is an open release blocker until securely triaged. No claim of complete security, GDPR/DPDP compliance, or production readiness.
