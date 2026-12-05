# YANA France: launch review — 5 December 2026

Status: internal engineering record and legal-review brief. NOT approved terms, a tax filing, or an assertion of GDPR compliance.

## Driver and vehicle
- Official references: https://www.service-public.gouv.fr/particuliers/vosdroits/F1757 ; https://www.service-public.gouv.fr/particuliers/vosdroits/F1460 ; https://www.service-public.gouv.fr/particuliers/vosdroits/F1459 ; https://www.service-public.gouv.fr/particuliers/vosdroits/R64185.
- Route French, EEA and other licences to documented review. A licence number format cannot establish recognition in France. Review normal residence, exchange conditions, student/short-stay rules, restrictions, original licence and translation/IDP evidence if applicable. Record the recognition end date and reviewer. No blanket approval of foreign licences.
- Standard M1 cars up to 3.5 t: first inspection before fourth anniversary; favourable periodic inspection valid two years. Exemptions, foreign registrations, adverse findings and unusual categories need individual review. Source: https://www.service-public.gouv.fr/particuliers/vosdroits/F2878 and https://www.service-public.gouv.fr/particuliers/vosdroits/F2880.
- Verify authority to use vehicle, registration, capacity, insurance coverage and applicable inspection evidence. See https://www.service-public.gouv.fr/particuliers/vosdroits/F31403.
- Internal review rules are not yet persisted or connected to a complete administrative approval workflow. The legacy France approval route remains closed.

## Privacy and international transfer audit
- Production database project region verified via provider: ap-south-1 (India). French personal data hosted there would require a documented transfer analysis; region alone does not establish a lawful mechanism.
- Confirm actual hosting regions, subprocessors, access locations, retention and data routes for all services, including backend hosting, Stripe, OTP, routing and monitoring. Do not assume provider contracts cover this specific operator.
- CNIL references: https://www.cnil.fr/fr/transferts-de-donnees-hors-ue-le-cadre-general-prevu-par-le-rgpd ; https://www.cnil.fr/fr/analyse-dimpact-des-transferts-des-donnees-la-cnil-publie-la-version-finale-de-son-guide-aitd.
- Determine controller/processor roles, actual recipient countries, adequacy decisions or applicable transfer safeguards; where required, conclude SCCs and complete transfer impact assessment with supplementary measures. No approval or signed contract evidenced.
- Production `public.privacy_requests` was created by migration `20261205132139_yana_privacy_request_queue`. Live SQL verification confirmed owner-only authenticated read/submit policies, no anonymous SELECT/INSERT, no authenticated UPDATE, and service-role UPDATE. This is an intake queue only; it does not prove that export or erasure is completed.
- Production `public.legal_documents` currently contains zero records, so no India or France agreement is active or approved in the production database.
- Production `nexora_backend` schema and Alembic version table are absent; the Render backend database connection and migrations remain incomplete.
- The Supabase organisation is on the Free plan; leaked-password protection is disabled and requires Pro or above.
- Request acknowledgement is not erasure. Pending: case handling, verified identity where needed, statutory response deadlines, export completeness, retention schedule, secure deletion, processor coordination, evidence and incident response.

## French tax/accounting review
- Source: https://www.impots.gouv.fr/particulier/questions/comment-declarer-mes-revenus-issus-de-leconomie-collaborative.
- Distinguish qualifying shared-cost reimbursement from platform fee income. Do not automatically treat driver reimbursement as taxable income or assume a blanket DAC7 exemption.
- Required accountant decision: legal entity, VAT status/place of supply, fee tax treatment, reporting/DAC7 applicability, retention and filing obligations.
- Implement only versioned reviewed tax rules. Reconcile gross captured payments, fee allocation, driver transfers, refunds/reversals, chargebacks, Stripe fees and settlement currencies against immutable provider records. Legacy advance-based aggregates are not valid for the new full-charge model.
- No tax rate, VAT registration number, statutory submission or actual reconciled ledger has been verified.

## Legal activation checklist
Production query confirmed zero active documents marked legally reviewed. Do not activate draft agreements. Operator must provide legal name, registered address, applicable registration and VAT details, genuine customer support and mediation contact. Counsel must approve passenger/driver terms, fee and refund rules, privacy notice, rights procedures, cookies, insurance and eligibility rules, complaints and consumer information. The published notice must reflect actual processing, not aspirational features.

Public routes exist, but pending legal and support content is not suitable as completed Stripe policy evidence. India and France approval decisions remain separate.

## Deployment gates
No paid OTP, live payment, production data migration, or driver activation authorized by this review. Run integrated CI and verify provider status. Apply reviewed database migration only after validation; verify access controls after release.
