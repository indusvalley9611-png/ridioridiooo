# India launch legal and operational review

This checklist is prepared for qualified Indian privacy, transport, insurance,
consumer-protection and safety counsel. It is not a legal conclusion. Items
marked **OPEN** must be resolved and recorded by the operator before launch.

## Privacy and data protection

- **OPEN — Data role and notice:** confirm whether the operator is a Data
  Fiduciary under the Digital Personal Data Protection Act, 2023; publish a
  plain-language notice covering phone OTP, identity/KYC, vehicle documents,
  precise pickup/drop coordinates, emergency contacts, device data and support
  communications.
- **OPEN — Consent and purpose:** document separate consent/legal bases for
  account operation, driver verification, safety alerts, fraud prevention and
  optional communications. Do not make optional analytics consent a condition
  of booking.
- **OPEN — Retention and deletion:** approve retention schedules for KYC,
  bookings, incident/SOS records, audit logs and tax records; implement a
  deletion/export workflow with statutory retention exceptions.
- **OPEN — Vendors and transfers:** review Supabase, hosting, SMS, mapping,
  error monitoring and support processors, contracts, sub-processors and any
  cross-border transfer safeguards.
- **OPEN — Rights and grievance process:** name the responsible contact,
  grievance channel, response timelines and escalation process; verify account
  deletion, correction and access requests end to end.
- **OPEN — Security incident response:** approve breach triage, notification,
  credential rotation, session revocation, evidence preservation and customer
  communications.

## Passenger and driver safety

- **OPEN — Driver eligibility:** counsel must approve the required driving
  licence, private white-plate RC, insurance, identity/selfie and re-verification
  evidence, including document storage and access controls.
- **OPEN — Insurance and liability:** confirm whether platform, driver and
  passenger insurance is adequate for every operating state and whether the
  terms clearly allocate liability for incidents, cancellations and misconduct.
- **OPEN — Emergency claims:** verify the 112/SOS wording, actual emergency
  routing, Twilio/vendor responsibilities, false-alert handling and fallback
  when the backend or mobile network is unavailable.
- **OPEN — Trust and abuse controls:** define reporting, blocking, harassment,
  assault, lost-child/minor, intoxication and unsafe-driving procedures;
  provide human moderation and an auditable response path.
- **OPEN — Accessibility:** review mobile/web accessibility, language coverage,
  readable safety instructions and alternatives for users unable to receive OTP
  or use location services.

## India operating model

- **OPEN — Carpool classification:** confirm the service remains peer-to-peer
  cost sharing rather than taxi/on-demand transport in every launch state;
  review state-specific permits, signage and driver restrictions.
- **OPEN — Zero platform commission:** document that India rides are free of
  platform commission and that displayed fare/cost-sharing values are not
  misleading or treated as a commercial fare.
- **OPEN — Terms and cancellations:** approve passenger/driver terms,
  cancellation rules, no-show handling, disputes, refunds (if any), contact
  channels and prohibited conduct.
- **OPEN — Tax and accounting:** confirm GST, invoicing, withholding, driver
  reporting and treatment of any reimbursements or fees.
- **OPEN — Launch geography:** approve the initial states/cities, location
  coverage and country/geofence policy. The server now rejects non-India
  coordinates, but border/disputed-area behavior needs legal/product sign-off.

## Technical evidence and deployment gates

- On 5 December 2026, the production least-privilege migrations were applied.
  Post-deployment checks verified that anonymous users cannot read or write
  profiles, bookings, driver profiles, consent records, vehicles, payments or
  reviews; anonymous ride discovery remains read-only; required authenticated
  booking RPCs remain executable.
- The production `privacy_requests` queue now exists. Verified policies allow
  authenticated owners to read and submit their own requests, deny anonymous
  access and client updates, and reserve processing updates for
  `service_role`. This is a request queue, not proof that export/deletion
  fulfilment is complete.
- The isolated staging Supabase project exists and was used for migration
  testing; no customer data was copied. The organisation remains on the Free
  plan, so additional regional project capacity and paid security features
  require an operator billing decision.
- The production `nexora_backend` schema and Alembic version table are still
  absent. The production FastAPI database connection and migrations are not
  complete; do not configure Render readiness until the database connection
  and migration are verified.
- India payments remain disabled. No real financial transaction was executed.
- **OPEN — Legal and operational approval:** counsel, security owner and
  operations owner must approve the market-specific agreements, backup/rollback,
  monitoring and incident runbook before public launch.

