-- ============================================================================
-- MIGRATION: 20261115_driver_onboarding_verification.sql
-- NEXORA RIDE — Driver Onboarding, Legal Terms, Consent Proof & Verification
-- ============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------------------
-- 1. LEGAL DOCUMENTS TABLE (Country-Specific Terms & Policies)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.legal_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    country_code VARCHAR(10) NOT NULL, -- e.g. 'IN', 'US', 'GB', 'AE'
    doc_type VARCHAR(50) NOT NULL CHECK (doc_type IN ('driver_terms', 'privacy_policy', 'rider_terms')),
    version VARCHAR(20) NOT NULL, -- e.g. '1.0.0'
    language VARCHAR(10) NOT NULL DEFAULT 'en',
    title TEXT NOT NULL,
    content TEXT NOT NULL, -- Full Markdown text
    effective_date DATE NOT NULL DEFAULT CURRENT_DATE,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    CONSTRAINT uq_legal_doc_country_type_ver_lang UNIQUE (country_code, doc_type, version, language)
);

ALTER TABLE public.legal_documents ENABLE ROW LEVEL SECURITY;

-- Anyone can read active legal documents to inspect terms
CREATE POLICY "Active legal documents are readable by everyone"
    ON public.legal_documents FOR SELECT
    USING (is_active = true);

-- ----------------------------------------------------------------------------
-- 2. DRIVER CONSENTS TABLE (Insert-Only Legal Audit Trail)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.driver_consents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    driver_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    document_id UUID REFERENCES public.legal_documents(id),
    document_version VARCHAR(20) NOT NULL,
    country_code VARCHAR(10) NOT NULL,
    consent_type VARCHAR(50) NOT NULL, -- 'driver_terms', 'privacy_policy', 'declaration_truth', 'declaration_licence_insurance'
    checkbox_text_shown TEXT NOT NULL,
    ip_address TEXT,
    user_agent TEXT,
    accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.driver_consents ENABLE ROW LEVEL SECURITY;

-- INSERT ONLY: Drivers can insert their own consent records
CREATE POLICY "Drivers can insert own consent records"
    ON public.driver_consents FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = driver_id);

-- SELECT: Drivers can review their own consent history
CREATE POLICY "Drivers can view own consent records"
    ON public.driver_consents FOR SELECT
    TO authenticated
    USING (auth.uid() = driver_id);

-- NOTE: No UPDATE or DELETE policies are created.
-- By default in Postgres RLS, operations with no matching policy are REJECTED.
-- This ensures driver consent records are strictly immutable.

-- ----------------------------------------------------------------------------
-- 3. UPGRADE DRIVERS TABLE (Comprehensive Onboarding & Lifecycle)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.drivers (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    date_of_birth DATE,
    email TEXT,
    address TEXT,
    city TEXT,
    country_code VARCHAR(10) DEFAULT 'IN',
    license_number TEXT NOT NULL,
    license_expiry DATE NOT NULL,
    license_doc_url TEXT,
    national_id_type VARCHAR(30) DEFAULT 'aadhaar',
    national_id_masked TEXT,
    identity_doc_url TEXT,
    selfie_url TEXT,
    vehicle_make TEXT NOT NULL,
    vehicle_model TEXT NOT NULL,
    vehicle_year INT,
    vehicle_color TEXT DEFAULT 'White',
    vehicle_reg_number TEXT NOT NULL,
    seating_capacity INT DEFAULT 3 CHECK (seating_capacity BETWEEN 1 AND 7),
    rc_doc_url TEXT,
    insurance_doc_url TEXT,
    insurance_expiry DATE NOT NULL,
    vehicle_photo_url TEXT,
    fuel_type VARCHAR(20) DEFAULT 'petrol' CHECK (fuel_type IN ('petrol', 'diesel', 'cng', 'ev')),
    is_commercial BOOLEAN DEFAULT false,
    verification_status VARCHAR(20) DEFAULT 'draft' CHECK (verification_status IN ('draft', 'submitted', 'under_review', 'approved', 'rejected', 'suspended')),
    rejection_reason TEXT,
    trust_score INT DEFAULT 40,
    is_online BOOLEAN DEFAULT false,
    declarations_confirmed BOOLEAN DEFAULT false,
    terms_version_accepted VARCHAR(20),
    submitted_at TIMESTAMPTZ,
    reviewed_at TIMESTAMPTZ,
    reviewed_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Ensure all columns exist if table already existed previously
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS date_of_birth DATE;
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS city TEXT;
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS country_code VARCHAR(10) DEFAULT 'IN';
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS national_id_type VARCHAR(30) DEFAULT 'aadhaar';
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS identity_doc_url TEXT;
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS vehicle_year INT;
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS rc_doc_url TEXT;
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS insurance_doc_url TEXT;
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS insurance_expiry DATE;
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS vehicle_photo_url TEXT;
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS is_online BOOLEAN DEFAULT false;
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS declarations_confirmed BOOLEAN DEFAULT false;
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS terms_version_accepted VARCHAR(20);
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS reviewed_by UUID;

ALTER TABLE public.drivers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can view verified driver profiles" ON public.drivers;
DROP POLICY IF EXISTS "Drivers can manage own driver profile" ON public.drivers;
DROP POLICY IF EXISTS "Drivers can view own profile or public approved" ON public.drivers;
DROP POLICY IF EXISTS "Drivers can insert their own draft profile" ON public.drivers;
DROP POLICY IF EXISTS "Drivers can update their own profile" ON public.drivers;

CREATE POLICY "Drivers can view own profile or public approved"
    ON public.drivers FOR SELECT
    USING (auth.uid() = id OR verification_status = 'approved');

CREATE POLICY "Drivers can insert their own draft profile"
    ON public.drivers FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = id);

CREATE POLICY "Drivers can update their own profile"
    ON public.drivers FOR UPDATE
    TO authenticated
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);

-- ----------------------------------------------------------------------------
-- 4. SERVER-SIDE VERIFICATION & ONLINE STATUS ENFORCEMENT FUNCTIONS
-- ----------------------------------------------------------------------------

-- Function: Server-side validation before moving from draft to submitted
CREATE OR REPLACE FUNCTION public.fn_validate_driver_submission()
RETURNS TRIGGER AS $$
DECLARE
    terms_count INT;
    consent_count INT;
BEGIN
    -- Only run validation when driver attempts to submit application
    IF NEW.verification_status IN ('submitted', 'under_review') AND (OLD.verification_status IS NULL OR OLD.verification_status = 'draft') THEN
        -- 1. Check age 18+
        IF NEW.date_of_birth IS NULL OR NEW.date_of_birth > (CURRENT_DATE - INTERVAL '18 years') THEN
            RAISE EXCEPTION 'Driver must be at least 18 years old to apply.';
        END IF;

        -- 2. Check future licence expiry
        IF NEW.license_expiry IS NULL OR NEW.license_expiry <= CURRENT_DATE THEN
            RAISE EXCEPTION 'Driving licence is expired or has an invalid expiry date.';
        END IF;

        -- 3. Check future insurance expiry
        IF NEW.insurance_expiry IS NULL OR NEW.insurance_expiry <= CURRENT_DATE THEN
            RAISE EXCEPTION 'Vehicle insurance is expired or has an invalid expiry date.';
        END IF;

        -- 4. Check country has active approved legal terms
        SELECT COUNT(*) INTO terms_count
        FROM public.legal_documents
        WHERE country_code = NEW.country_code
          AND doc_type = 'driver_terms'
          AND is_active = true;

        IF terms_count = 0 THEN
            RAISE EXCEPTION 'We are not yet operating in your country (%). Verification blocked.', NEW.country_code;
        END IF;

        -- 5. Check all 3 legal declarations confirmed
        IF NEW.declarations_confirmed IS NOT TRUE THEN
            RAISE EXCEPTION 'All required legal declarations must be confirmed before submission.';
        END IF;

        -- 6. Check that consent records were stored in driver_consents table
        SELECT COUNT(*) INTO consent_count
        FROM public.driver_consents
        WHERE driver_id = NEW.id;

        IF consent_count < 2 THEN
            RAISE EXCEPTION 'Consent records missing. Drivers must record legal consent before submitting.';
        END IF;

        NEW.submitted_at = now();
    END IF;

    -- Enforce that unapproved drivers or drivers with expired documents CANNOT go online
    IF NEW.is_online = true THEN
        IF NEW.verification_status != 'approved' THEN
            RAISE EXCEPTION 'Driver account is not approved. Cannot go online.';
        END IF;
        IF NEW.license_expiry <= CURRENT_DATE THEN
            RAISE EXCEPTION 'Driving licence has expired. Please renew before going online.';
        END IF;
        IF NEW.insurance_expiry <= CURRENT_DATE THEN
            RAISE EXCEPTION 'Vehicle insurance has expired. Please renew before going online.';
        END IF;
    END IF;

    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_driver_submission_check ON public.drivers;
CREATE TRIGGER trg_driver_submission_check
    BEFORE INSERT OR UPDATE ON public.drivers
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_validate_driver_submission();

-- RLS Enforcement on RIDES: Only approved drivers with valid documents can publish rides
DROP POLICY IF EXISTS "Drivers can insert their own rides" ON public.rides;
DROP POLICY IF EXISTS "Only approved drivers with active documents can publish rides" ON public.rides;

CREATE POLICY "Only approved drivers with active documents can publish rides"
    ON public.rides FOR INSERT
    TO authenticated
    WITH CHECK (
        auth.uid() = driver_id AND
        EXISTS (
            SELECT 1 FROM public.drivers d
            WHERE d.id = auth.uid()
              AND d.verification_status = 'approved'
              AND d.license_expiry > CURRENT_DATE
              AND d.insurance_expiry > CURRENT_DATE
        )
    );

-- ----------------------------------------------------------------------------
-- 5. IN-APP NOTIFICATIONS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    type VARCHAR(30) NOT NULL CHECK (type IN ('kyc_approved', 'kyc_rejected', 'kyc_under_review', 'document_expiring', 'system')),
    is_read BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own notifications"
    ON public.notifications FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "Users can mark own notifications as read"
    ON public.notifications FOR UPDATE
    TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 6. PRIVACY REQUESTS TABLE (GDPR / DPDPA Data Export & Deletion)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.privacy_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    request_type VARCHAR(30) NOT NULL CHECK (request_type IN ('data_export', 'data_deletion')),
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'rejected')),
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    completed_at TIMESTAMPTZ
);

ALTER TABLE public.privacy_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own privacy requests"
    ON public.privacy_requests FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "Users can create privacy requests"
    ON public.privacy_requests FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 7. SEED INITIAL LEGAL DOCUMENTS (India 'IN' Placeholder Terms & Privacy)
-- ----------------------------------------------------------------------------
-- Driver Terms & Conditions for India (IN)
INSERT INTO public.legal_documents (
    country_code,
    doc_type,
    version,
    language,
    title,
    effective_date,
    is_active,
    content
) VALUES (
    'IN',
    'driver_terms',
    '1.0.0',
    'en',
    'NEXORA RIDE — Driver Terms & Conditions (India)',
    '2026-11-15',
    true,
    '# NEXORA RIDE — Driver Terms & Conditions (India)
**Document Version: 1.0.0**  
**Effective Date: November 15, 2026**  
**Jurisdiction: Republic of India**  

> [!WARNING]
> **DRAFT — REQUIRES FORMAL LEGAL REVIEW BY LICENSED INDIAN ADVOCATE BEFORE COMMERCIAL LAUNCH.**

Welcome to the NEXORA RIDE community platform. By submitting your driver registration and offering shared journeys on the NEXORA RIDE platform ("Platform"), you enter into a binding legal contract with NEXORA Mobility Private Limited ("NEXORA", "we", "us", or "our").

---

### 1. Eligibility Criteria
1.1 You must be at least 18 years of age at the time of registration.  
1.2 You must hold a valid, non-expired Permanent Driving Licence (Light Motor Vehicle - LMV) issued by a Regional Transport Authority (RTO) in India. Learner licences are strictly prohibited.  
1.3 You must successfully pass identity authentication through Government-recognised ID validation (Aadhaar last 4 digits / Digilocker verification) and vehicle Registration Certificate (RC) inspection.  

### 2. Driver Status & Non-Employment Relationship
2.1 **Independent Peer-to-Peer Host**: You acknowledge and agree that your participation on the NEXORA Platform is solely as an independent, autonomous carpool host sharing personal travel costs with co-passengers.  
2.2 **No Employment or Agency**: Nothing in this Agreement constitutes or creates an employment relationship, joint venture, partnership, agency, or franchise between you and NEXORA. You are not an employee, agent, or commercial transport driver of NEXORA. You retain absolute discretion over when, where, and how often you publish empty seats.  

### 3. Vehicle and Insurance Obligations
3.1 **Private Vehicle Exclusivity**: You may only publish rides using a privately registered, non-commercial vehicle with private registration ("White Plate" under Indian Motor Vehicles Act, 1988). Commercial vehicles ("Yellow Plate"), contract carriages, and commercial taxis are strictly prohibited from peer-to-peer carpool listings.  
3.2 **Mandatory Insurance**: You warrant that the registered vehicle possesses an active, valid Comprehensive or Third-Party Motor Insurance policy issued by an IRDAI-regulated insurance provider covering all occupants throughout the travel duration.  
3.3 **Roadworthiness & PUC**: Your vehicle must possess a valid Pollution Under Control (PUC) certificate, up-to-date fitness, functional safety belts for all seated occupants, working headlights, indicators, and brakes.  

### 4. Compliance with Local Transport Laws and Regulations
4.1 You agree to strictly observe the provisions of the Motor Vehicles Act, 1988, Central Motor Vehicles Rules, 1989, and relevant State Government carpooling and ride-sharing advisories.  
4.2 You shall obey all speed limits, traffic signals, lane disciplines, and highway safety guidelines prescribed by the Ministry of Road Transport and Highways (MoRTH).  
4.3 You must not carry passengers beyond the registered seating capacity declared on the vehicle RC.  

### 5. Driver Safety, Health and Conduct
5.1 **Zero-Tolerance Intoxication Policy**: Operating a vehicle under the influence of alcohol, drugs, narcotics, or prescription medication impairing cognitive or motor faculties is strictly prohibited. Violations will result in immediate permanent expulsion and report to law enforcement authorities.  
5.2 **Non-Discrimination**: You shall not discriminate against or refuse service to any passenger on grounds of religion, race, caste, sex, descent, place of birth, disability, marital status, or sexual orientation.  
5.3 **Mobile Usage**: Operating hand-held mobile devices while driving without approved hands-free vehicle cradles is prohibited.  

### 6. Platform Fees, Cost-Sharing Economics and Payouts
6.1 **Pure Cost Recovery**: Seat contributions collected via the Platform are calculated solely on a fuel and maintenance cost-recovery basis, ensuring peer-to-peer non-commercial status under Indian law.  
6.2 **Platform Maintenance Fee**: NEXORA charges a transparent 12% platform facilitation fee on each confirmed passenger booking to support continuous platform security, routing algorithms, payment gateway infrastructure, and 24x7 SOS emergency assistance.  
6.3 **Disbursements**: Driver payouts are disbursed via Indian Unified Payments Interface (UPI) or direct NEFT/IMPS bank transfer within 24 hours of successful trip completion and OTP boarding confirmation. Cash surcharges outside the platform are strictly prohibited.  

### 7. Tax Obligations
7.1 You acknowledge sole responsibility for understanding and fulfilling any personal income tax obligations or statutory filings applicable to expense-sharing reimbursements under the Indian Income Tax Act, 1961.  

### 8. Ride Cancellation and Punctuality Policy
8.1 Punctuality is essential to community trust. Drivers must arrive at the scheduled pickup spot at or before the designated departure time.  
8.2 Unjustified driver cancellations within 2 hours of departure or failure to show up at the designated departure spot damage passenger reliability and incur platform trust score penalties, temporary booking restrictions, or account deactivation.  

### 9. Privacy and Data Protection (DPDPA 2023)
9.1 **Co-Rider Privacy**: You shall maintain the strict confidentiality of all passenger personal information, pickup points, drop-off locations, and phone numbers communicated through the Platform.  
9.2 **No Harvesting**: Storing, recording, scraping, or utilizing passenger contact data for marketing, unsolicited communication, or purposes outside the specific trip is a severe violation of the Digital Personal Data Protection Act, 2023 (DPDPA).  

### 10. Account Suspension, Review and Deactivation
10.1 NEXORA reserves the right to immediately suspend or permanently blacklist your driver account upon:  
- Submission of expired, forged, or altered driving licences, RC documents, or identity proofs.  
- Safety complaints, rash driving reports, verbal altercation, or harassment allegations.  
- Permitting unauthorized third parties to drive on your account without prior verification.  

### 11. Limitation of Liability and Indemnity
11.1 NEXORA operates as an intermediary technology aggregator connecting verified drivers with prospective travel companions. NEXORA does not provide transportation services, does not own motor vehicles, and does not employ drivers.  
11.2 To the maximum extent permitted by applicable law, NEXORA shall not be liable for any indirect, incidental, punitive, or consequential damages resulting from vehicular accidents, delays, property damage, or mechanical breakdowns. You agree to defend, indemnify, and hold harmless NEXORA and its officers from all third-party claims arising from your breach of law or negligence.  

### 12. Dispute Resolution and Governing Law
12.1 This Agreement shall be governed by, construed, and interpreted in accordance with the laws of the Republic of India.  
12.2 Any dispute, controversy, or claim arising out of or relating to this Agreement shall be referred to and finally resolved by sole arbitration in Bengaluru, Karnataka, under the Arbitration and Conciliation Act, 1996. The language of arbitration shall be English. The courts in Bengaluru shall have exclusive jurisdiction.  

### 13. Modifications to Terms
13.1 NEXORA reserves the right to update these terms to reflect statutory changes or platform enhancements. Drivers will be notified via in-app alerts and must re-accept amended terms prior to publishing subsequent rides.'
) ON CONFLICT (country_code, doc_type, version, language) DO UPDATE SET
    content = EXCLUDED.content,
    updated_at = now();

-- Privacy Policy for India (IN)
INSERT INTO public.legal_documents (
    country_code,
    doc_type,
    version,
    language,
    title,
    effective_date,
    is_active,
    content
) VALUES (
    'IN',
    'privacy_policy',
    '1.0.0',
    'en',
    'NEXORA RIDE — Driver Privacy Policy (India)',
    '2026-11-15',
    true,
    '# NEXORA RIDE — Driver Privacy Policy (India)
**Document Version: 1.0.0**  
**Effective Date: November 15, 2026**  
**Governing Regulation: Digital Personal Data Protection Act, 2023 (DPDPA)**  

> [!WARNING]
> **DRAFT — REQUIRES FORMAL LEGAL REVIEW BY LICENSED INDIAN ADVOCATE BEFORE COMMERCIAL LAUNCH.**

NEXORA Mobility Private Limited ("NEXORA") is dedicated to upholding the privacy, confidentiality, and security of our verified driver community.

---

### 1. Information We Collect
1. **Personal Identity**: Legal Full Name, Date of Birth (must be 18+), residential address, verified mobile phone number, and email.  
2. **Regulatory & Verification Artifacts**: Government Driving Licence number and scanned copy, Vehicle Registration Certificate (RC), Motor Insurance policy document, and last 4 digits of National Identification (Aadhaar/PAN). We strictly do NOT store unmasked 12-digit Aadhaar numbers in compliance with UIDAI security directives.  
3. **Vehicle Attributes**: Make, model, year, exterior colour, registration number, seating capacity, and vehicle photographs.  
4. **Geolocation and Trip Telemetry**: Real-time GPS location during active trips to provide co-riders with estimated arrival times, route adherence, and 24x7 emergency SOS safety tracking.  
5. **Technical Audit Proofs**: Timestamped digital consent logs, IP address, device fingerprints, and browser user agents recorded at time of document acceptance.  

### 2. Purpose of Data Processing
- Verification of driver legality and road safety compliance under Indian transport statutes.  
- Facilitating peer-to-peer carpooling matching with authenticated passengers.  
- Fraud prevention, document validation against RTO databases, and account integrity.  
- Calculating automated platform cost-sharing disbursements and digital receipts.  

### 3. Data Storage, Encryption and Retention
- All uploaded document files (licences, insurance, RC) are encrypted at rest using AES-256 and stored in secure private buckets.  
- Files are accessed strictly via time-limited signed URLs expiring after 60 minutes.  
- Personal records are retained throughout the active lifecycle of your account and archived as required under statutory retention periods mandated by Indian law.  

### 4. Data Subject Rights (DPDPA Compliance)
You possess the right to:  
- **Access & Review**: View your verified profile data, document statuses, and trip logs at any time.  
- **Correction**: Request correction of outdated vehicle details or address records.  
- **Data Export**: Request a downloadable JSON export of your personal information.  
- **Account Deletion / Erasure**: Submit an account deactivation and data erasure request, subject to statutory tax and accident claims retention requirements.'
) ON CONFLICT (country_code, doc_type, version, language) DO UPDATE SET
    content = EXCLUDED.content,
    updated_at = now();

-- ----------------------------------------------------------------------------
-- 8. PERFORMANCE INDEXES
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_legal_docs_country_active ON public.legal_documents (country_code, is_active, doc_type);
CREATE INDEX IF NOT EXISTS idx_driver_consents_driver ON public.driver_consents (driver_id, accepted_at);
CREATE INDEX IF NOT EXISTS idx_drivers_status ON public.drivers (verification_status, country_code);
CREATE INDEX IF NOT EXISTS idx_drivers_license_expiry ON public.drivers (license_expiry);
CREATE INDEX IF NOT EXISTS idx_drivers_insurance_expiry ON public.drivers (insurance_expiry);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications (user_id, is_read);
