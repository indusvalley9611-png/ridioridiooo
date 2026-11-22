-- ============================================================================
-- NEXORA RIDE — Supabase PostgreSQL Database Schema
-- Production Multi-Tenant Ride Sharing & Intercity Carpooling Architecture
-- Includes Driver Onboarding, Country-Specific Legal Terms & Consent Audit Trail
-- ============================================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------------------
-- 1. USERS & PROFILES TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.users (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    phone TEXT NOT NULL UNIQUE,
    full_name TEXT,
    email TEXT,
    avatar_url TEXT,
    country TEXT DEFAULT 'IN',
    is_phone_verified BOOLEAN DEFAULT false,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own profile only"
    ON public.users FOR SELECT
    TO authenticated
    USING (auth.uid() = id);

CREATE POLICY "Users can update own profile"
    ON public.users FOR UPDATE
    TO authenticated
    USING (auth.uid() = id);

CREATE POLICY "Users can insert own profile"
    ON public.users FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = id);

-- ----------------------------------------------------------------------------
-- 2. LEGAL DOCUMENTS TABLE (Country-Specific Terms & Policies)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.legal_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    country_code VARCHAR(10) NOT NULL, -- e.g. 'IN', 'US', 'GB', 'AE'
    doc_type VARCHAR(50) NOT NULL CHECK (doc_type IN ('driver_terms', 'privacy_policy', 'rider_terms')),
    version VARCHAR(20) NOT NULL, -- e.g. '1.0.0'
    language VARCHAR(10) NOT NULL DEFAULT 'en',
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    effective_date DATE NOT NULL DEFAULT CURRENT_DATE,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now(),
    CONSTRAINT uq_legal_doc_country_type_ver_lang UNIQUE (country_code, doc_type, version, language)
);

ALTER TABLE public.legal_documents ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Active legal documents are readable by everyone"
    ON public.legal_documents FOR SELECT
    USING (is_active = true);

-- ----------------------------------------------------------------------------
-- 3. DRIVER CONSENTS TABLE (Insert-Only Legal Audit Proofs)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.driver_consents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    driver_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    document_id UUID REFERENCES public.legal_documents(id),
    document_version VARCHAR(20) NOT NULL,
    country_code VARCHAR(10) NOT NULL,
    consent_type VARCHAR(50) NOT NULL,
    checkbox_text_shown TEXT NOT NULL,
    ip_address TEXT,
    user_agent TEXT,
    accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.driver_consents ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Drivers can insert own consent records"
    ON public.driver_consents FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = driver_id);

CREATE POLICY "Drivers can view own consent records"
    ON public.driver_consents FOR SELECT
    TO authenticated
    USING (auth.uid() = driver_id);

-- ----------------------------------------------------------------------------
-- 4. DRIVERS & KYC TABLE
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

ALTER TABLE public.drivers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Drivers can view own profile"
    ON public.drivers FOR SELECT
    TO authenticated
    USING (auth.uid() = id);

-- Minimal public view for approved drivers (hides license docs, national IDs, DOB, address)
CREATE OR REPLACE VIEW public.drivers_public AS
SELECT
    id,
    split_part(full_name, ' ', 1) AS first_name,
    vehicle_make,
    vehicle_model,
    vehicle_color,
    (verification_status = 'approved') AS is_id_verified
FROM public.drivers
WHERE verification_status = 'approved';

GRANT SELECT ON public.drivers_public TO authenticated, anon;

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
-- 5. RIDES (INTERCITY CARPOOLS) TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rides (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    driver_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    origin_city TEXT NOT NULL,
    origin_spot TEXT NOT NULL,
    destination_city TEXT NOT NULL,
    destination_spot TEXT NOT NULL,
    stopovers JSONB DEFAULT '[]'::jsonb,
    departure_date DATE NOT NULL,
    departure_time TEXT NOT NULL,
    price_per_seat NUMERIC NOT NULL CHECK (price_per_seat >= 0),
    total_seats INT NOT NULL DEFAULT 3,
    available_seats INT NOT NULL DEFAULT 3,
    country_code VARCHAR(2) NOT NULL DEFAULT 'IN',
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',
    distance_km NUMERIC(8, 2) NOT NULL DEFAULT 0,
    duration_min INTEGER NOT NULL DEFAULT 0,
    amenities JSONB DEFAULT '{"ac": true, "maxTwoInBack": true, "luggage": "medium", "ladiesOnly": false}'::jsonb,
    is_instant_booking BOOLEAN DEFAULT true,
    notes TEXT,
    status TEXT DEFAULT 'active' CHECK (status IN ('active', 'in_progress', 'completed', 'cancelled')),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.rides ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Active rides are viewable by anyone"
    ON public.rides FOR SELECT
    USING (status = 'active');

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

CREATE POLICY "Drivers can update their own rides"
    ON public.rides FOR UPDATE
    TO authenticated
    USING (auth.uid() = driver_id);

-- ----------------------------------------------------------------------------
-- 6. BOOKINGS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.carpool_bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ride_id UUID REFERENCES public.rides(id) ON DELETE CASCADE,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    booking_code TEXT NOT NULL UNIQUE,
    boarding_pin TEXT NOT NULL,
    passenger_name TEXT NOT NULL,
    passenger_phone TEXT NOT NULL,
    seats_booked INT NOT NULL DEFAULT 1 CHECK (seats_booked > 0),
    total_amount NUMERIC NOT NULL CHECK (total_amount >= 0),
    advance_amount NUMERIC NOT NULL DEFAULT 0 CHECK (advance_amount >= 0),
    remaining_due NUMERIC NOT NULL DEFAULT 0 CHECK (remaining_due >= 0),
    platform_fee NUMERIC NOT NULL DEFAULT 0 CHECK (platform_fee >= 0),
    country_code VARCHAR(2) NOT NULL DEFAULT 'IN',
    payment_status VARCHAR(32) NOT NULL DEFAULT 'unpaid',
    stripe_payment_intent_id VARCHAR(128),
    expires_at TIMESTAMPTZ,
    status TEXT DEFAULT 'confirmed' CHECK (status IN ('pending_payment', 'confirmed', 'boarded', 'completed', 'cancelled')),
    qr_code_url TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.carpool_bookings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own bookings"
    ON public.carpool_bookings FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "Users can create own bookings"
    ON public.carpool_bookings FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can cancel own bookings"
    ON public.carpool_bookings FOR UPDATE
    TO authenticated
    USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 7. PAYMENTS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID REFERENCES public.carpool_bookings(id) ON DELETE CASCADE,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    amount NUMERIC NOT NULL CHECK (amount >= 0),
    currency TEXT DEFAULT 'INR',
    payment_method TEXT DEFAULT 'UPI',
    status TEXT DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'failed', 'refunded')),
    transaction_ref TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own payment transactions"
    ON public.payments FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "Service role only insert payments"
    ON public.payments FOR INSERT
    TO service_role
    WITH CHECK (true);

-- ----------------------------------------------------------------------------
-- 8. NOTIFICATIONS TABLE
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
-- 9. PRIVACY REQUESTS TABLE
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
-- 10. DRIVER SUBMISSION & ONLINE ENFORCEMENT TRIGGER
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_validate_driver_submission()
RETURNS TRIGGER AS $$
DECLARE
    terms_count INT;
    consent_count INT;
BEGIN
    IF NEW.verification_status IN ('submitted', 'under_review') AND (OLD.verification_status IS NULL OR OLD.verification_status = 'draft') THEN
        IF NEW.date_of_birth IS NULL OR NEW.date_of_birth > (CURRENT_DATE - INTERVAL '18 years') THEN
            RAISE EXCEPTION 'Driver must be at least 18 years old to apply.';
        END IF;

        IF NEW.license_expiry IS NULL OR NEW.license_expiry <= CURRENT_DATE THEN
            RAISE EXCEPTION 'Driving licence is expired or has an invalid expiry date.';
        END IF;

        IF NEW.insurance_expiry IS NULL OR NEW.insurance_expiry <= CURRENT_DATE THEN
            RAISE EXCEPTION 'Vehicle insurance is expired or has an invalid expiry date.';
        END IF;

        SELECT COUNT(*) INTO terms_count
        FROM public.legal_documents
        WHERE country_code = NEW.country_code
          AND doc_type = 'driver_terms'
          AND is_active = true;

        IF terms_count = 0 THEN
            RAISE EXCEPTION 'We are not yet operating in your country (%). Verification blocked.', NEW.country_code;
        END IF;

        IF NEW.declarations_confirmed IS NOT TRUE THEN
            RAISE EXCEPTION 'All required legal declarations must be confirmed before submission.';
        END IF;

        SELECT COUNT(*) INTO consent_count
        FROM public.driver_consents
        WHERE driver_id = NEW.id;

        IF consent_count < 2 THEN
            RAISE EXCEPTION 'Consent records missing. Drivers must record legal consent before submitting.';
        END IF;

        NEW.submitted_at = now();
    END IF;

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

-- ----------------------------------------------------------------------------
-- 11. Indexes for performance
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_rides_cities ON public.rides (origin_city, destination_city, departure_date);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON public.carpool_bookings (user_id);
CREATE INDEX IF NOT EXISTS idx_bookings_ride ON public.carpool_bookings (ride_id);
CREATE INDEX IF NOT EXISTS idx_legal_docs_country ON public.legal_documents (country_code, is_active, doc_type);
CREATE INDEX IF NOT EXISTS idx_driver_consents_driver ON public.driver_consents (driver_id, accepted_at);
CREATE INDEX IF NOT EXISTS idx_drivers_status ON public.drivers (verification_status, country_code);
