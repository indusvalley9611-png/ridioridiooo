# France persistence and ledger release review

## Verified staging work
- Migration 20261205131948 created four service-only tables, with RLS and append-only service-role grants. Payment orders/journal are explicitly sandbox-only.
- Rollback SQL fixtures confirmed current driver revision binding, price matching, 10/90 cents allocation, duplicate charge rejection, duplicate provider-event rejection, immutable journal, and no authenticated-client access. No real transaction was initiated.
- Administrative evidence intake records a versioned manual assessment. Private document paths are checked for availability and ownership. The stored hash represents review snapshot and references, not the document bytes. It never activates a driver.
- Accounting module distinguishes allocation from actual transfer and reconciles refunds, reversals, processing fees and disputes. Monthly movements follow Europe/Paris reporting boundaries, not a tax return.

## Not yet operational
- Complete driver upload/review UI for authority, inspection and foreign licence supporting evidence; reviewed policy and immutable file revisions. Approval/publishing remain restricted.
- Booking reservation, Connect account mapping, durable operation-result reconciliation, signed webhook ingestion, transfer/refund scheduling and concurrency controls must be integrated in a dedicated sandbox before commercial activation. A reserved operation is not a successful provider operation. These journal primitives alone do not guarantee end-to-end exactly-once payments.
- VAT and DAC7 applicability must be determined for the actual legal entity by a qualified professional. French government guidance on collaborative economy: https://www.impots.gouv.fr/particulier/questions/comment-declarer-mes-revenus-issus-de-leconomie-collaborative ; platform reporting: https://www.impots.gouv.fr/transfert-dinformations-en-application-des-dispositifs-dpi-dac7-plateformes-deconomie-collaborative .
- Production data region India and backend region Oregon require documented actual transfers, processor agreements and appropriate safeguards. Do not move production data without an approved migration/backup/recovery plan.
- Genuine legal entity details and qualified approval are required. Do not activate draft agreements or falsely certify compliance.
- No payment, tax filing or external legal approval performed. India free model unchanged.
