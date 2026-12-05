# YANA France — route and shared-cost engine review

Status: engineering proposal only; not approved legal rules or an operational quote API.

## Sources (reviewed 2026-12-05)
- https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000039784386/2025-09-01 — L3132-1: driver's own journey, shared expenses, paid intermediation allowed.
- https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000041969701/2026-05-09 — R3132-1: actual eligible trip expenses.
- https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000041969704/2026-08-05 — R3132-2: allocation agreed by participants, not a universal EUR 0.20/km limit.
- https://cartes.gouv.fr/aide/fr/guides-utilisateur/utiliser-les-services-de-la-geoplateforme/calcul-itineraire/ — IGN road routing, 5 requests/second/IP, meter and second units, dataset version.

## Proposal
Require a trusted server location resolver and genuine IGN road route; no distance fallback. Expense review must attach trip-specific evidence and exclude duplicate cost categories. Conservative equal shares across offered passenger seats plus driver; unfilled seats and rounding remainder stay with driver. Gross passenger price includes the 10% gross fee; 90% residual is driver allocation, not guaranteed net proceeds. Maximum reimbursement tested against all seat groupings. No arbitrary national statutory per-km cap. Provider and cost bounds are engineering limits subject to review, not legal rules.

## Remaining gates
- Live provider contract and quota testing with public synthetic endpoints; no live provider result has been established by these mocks.
- Approved service territory boundaries and server geocoding, route geometry/expense-evidence binding to persisted quote, restricted reviewer workflow and audit records.
- Approved expense evidence and policy, anti-fraud checks, partial journeys, subsidies and round-trip rules.
- RLS and server-only quote issuance/publishing transaction, replacing legacy client-supplied distance and cap RPC/trigger safely.
- Stripe Connect eligibility, sandbox integration, reconciliation, refunds, tax review and approved legal agreements.
- No live payment or publishing switch changed by this module.

Tests: mocked provider failures and invalid response shapes, actual integer arithmetic, cost conservation and booking grouping. These do not prove live provider availability or legal compliance.
