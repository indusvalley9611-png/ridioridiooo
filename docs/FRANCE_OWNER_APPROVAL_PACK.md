# YANA France — Owner, counsel and accountant approval pack
Status: INTERNAL DRAFT — not effective terms, a tax opinion, a signed contract or launch approval.
Reviewed 2026-12-05. No credentials or identity documents belong in Git.

## A. Stripe verification — live account, read-only check
Account country FR; charges and payouts disabled; card payments/transfers inactive; details not submitted. 15 outstanding fields:
- business type; genuine support phone; eligible settlement bank account
- representative legal first/last name, email, phone, date of birth (day/month/year), address line/city/postcode
- representative must personally accept Stripe terms (date/IP captured by Stripe).
Use https://dashboard.stripe.com/settings/business and the account's verification banner. If a French account is not appropriate for the actual entity, consult Stripe rather than using borrowed identity or address. Account name Nexora is not proof of registered entity.
Dedicated test sandbox not connected. Create/select an appropriate sandbox in Stripe, connect it separately and configure test secrets in the isolated staging environment; never commit keys. Test charge, SCA, reservation, webhook replay, transfer, reversal, refunds, disputes and provider reconciliation. Proposed separate charges/transfers require approval and reconciliation. Production activation remains disabled.

## B. French legal documents — proposed review clauses, not publishable

### Conditions passagers — projet
YANA propose un service de mise en relation entre conducteurs et passagers pour des déplacements effectués pour le propre compte du conducteur, avec partage des frais. YANA facture le service de mise en relation; le conducteur ne doit pas réaliser de bénéfice sur le trajet. Le prix total et les frais seront présentés avant confirmation. Le projet commercial prévoit une commission brute de 10 % du prix payé et une allocation de 90 % au conducteur, sous réserve de validation du traitement fiscal, des remboursements et du prestataire de paiement. La réservation n'est confirmée qu'après vérification du paiement et de la disponibilité. Les modalités de modification, d'annulation, de remboursement et de réclamation doivent être validées et affichées avant la commande. Les droits impératifs du consommateur restent applicables.
[À COMPLÉTER : opérateur, informations précontractuelles, droit de rétractation ou exception applicable, modalités et délais précis, assistance réelle, médiateur désigné et coordonnées.]

### Conditions conducteurs — projet
Le conducteur effectue un trajet pour son propre compte. Il fournit des informations exactes, un permis reconnu en France, un justificatif d'identité accepté, les documents du véhicule, l'autorisation d'utilisation, une assurance adaptée et le contrôle technique lorsqu'il est requis. Il doit maintenir les justificatifs valides et signaler tout changement. Le partage des dépenses doit respecter les frais admissibles et inclure la part du conducteur. Les règles de calcul, de remboursement, de transfert, de litige et de suspension doivent être transparentes et validées. Une vérification documentaire n'est pas une certification de l'autorité publique.
[À COMPLÉTER : critères validés, preuve des frais, gestion des incidents, droits de recours, calendrier de versement, fiscalité et reporting.]

### Confidentialité — projet de notice RGPD
Responsable du traitement : [identité légale et coordonnées à confirmer]. Finalités envisagées : gestion des comptes, mise en relation, réservation, examen des justificatifs, sécurité, paiements, assistance et obligations légales applicables. Les catégories de données comprennent les coordonnées, informations de trajet, justificatifs du conducteur et références de paiement. Les bases légales doivent être déterminées par finalité, et les durées de conservation approuvées. Les destinataires et transferts doivent refléter les traitements réels; la base de données est actuellement hébergée en Inde et l'API aux États-Unis. Les mécanismes de transfert restent à valider. Les personnes peuvent exercer les droits applicables d'accès, rectification, effacement, limitation, opposition et portabilité et introduire une réclamation auprès d'une autorité compétente telle que la CNIL. Une demande enregistrée n'est pas une suppression effectuée.
[À COMPLÉTER : contact RGPD, bases légales précises, destinataires, durées, transferts, garanties, droits, données obligatoires, décisions automatisées, cookies/traceurs et modalités d'exercice.]

### Required legal publication sign-off
Counsel must verify operator identity, registered address and registrations applicable to the actual entity; consumer mediation appointment; professional/nonprofessional status and ranking information; precontractual price/fee disclosures; refund and cancellation terms; confirmation with payment obligation; liability and dispute provisions; legal notices; privacy and cookie policy; accessibility and applicable marketplace duties. Actual support channel must be staffed. No document is marked active or legally reviewed by this pack. Production had zero reviewed active agreements at inspection.

## C. Tax review
- Confirm entity domicile, establishment(s), VAT registration/status, place of supply, whether 10% is VAT-inclusive and invoice issuer.
- Reconcile gross charge, gross fee, driver allocation, refunds, reversals, disputes and processor fees. Do not equate cash movement with accounting profit.
- Qualifying personal carpool cost sharing can be exempt for drivers. French tax guidance also describes an excluded-platform route for co-consumption only if the operator demonstrates in advance and annually that providers cannot earn profit. Do not claim exemption without that evidence and accountant determination; assess reporting/registration, including non-EU operator obligations where applicable.
- Determine reporting period, tax treatment by transaction, rounding, retention and invoice corrections. No rates, VAT identifiers or DAC7 status assumed.

## D. GDPR transfer assessment (AITD/TIA) — incomplete working record
| Flow | Actual evidence / open item | Proposed safeguards and decision |
|---|---|---|
| Supabase database | production region ap-south-1, India; user/account/booking and potential driver records | Confirm contracting entity, role, processor agreement, access locations and onward transfers; assess appropriate transfer mechanism and India legal environment; minimize data and restrict access. |
| Render API | Oregon US; server processes booking, authentication and administrative requests | Verify contracting entity, DPA, actual access/log locations, eligible DPF certification/scope or applicable alternative mechanism; redact logs and enforce least privilege. |
| Vercel | deployment provider verified; request/log/access locations unverified | Inventory actual personal data handled, regions, recipients and processor terms; do not assume EU region. |
| Stripe | live FR account; provider data processing locations/roles not confirmed | Verify actual controller/processor allocation, DPA, transfers and payment-specific retention; never store card data. |
| Routing/geocoding, OTP, support and monitoring | inventory incomplete | Send only necessary information; confirm recipient and lawful basis/transfer before real French personal data is sent. |

Complete record of processing activities and assess need for DPIA. Identify exporter/importer and roles for each flow, data types, subjects, purpose, frequency, storage/access, onward transfers, local legal/practical risks, applicable transfer tool and effectiveness. Where SCCs are appropriate, use the unmodified Commission clauses with correct module and accurate annexes (parties, transfers, technical/organizational measures, subprocessors); obtain actual acceptance. Document supplementary safeguards, residual risk, owner decision, review triggers and re-evaluation date. No signed DPA/SCC, certification scope or completed TIA verified. Keep real French identity evidence intake and commercial activation restricted until approved. EU hosting may reduce transfers but does not eliminate remote access/onward transfer risks. No migration without validated backup/restore and separate reviewed plan.

## Official references
- https://www.cnil.fr/en/node/166593
- https://www.cnil.fr/fr/conformite-rgpd-information-des-personnes-et-transparence
- https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/standard-contractual-clauses-scc_en
- https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/eu-us-data-transfers_en
- https://www.economie.gouv.fr/dgccrf/les-fiches-pratiques/la-mediation-de-la-consommation-ce-que-vous-devez-savoir
- https://www.economie.gouv.fr/dgccrf/laction-de-la-dgccrf/les-enquetes-et-les-controles/les-obligations-dinformation-des-plateformes-numeriques
- https://www.impots.gouv.fr/revenus-de-plateformes-collaboratives-0
- https://www.impots.gouv.fr/transfert-dinformations-en-application-des-dispositifs-dpi-dac7-plateformes-deconomie-collaborative
- https://bofip.impots.gouv.fr/bofip/13729-PGP.html/identifiant%3DBOI-INT-AEA-30-10-20230111
- https://docs.stripe.com/connect
