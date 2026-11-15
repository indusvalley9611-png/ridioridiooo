-- ============================================================================
-- NEXORA RIDE — Supabase PostgreSQL Database Schema
-- Production Multi-Tenant Ride Sharing & Intercity Carpooling Architecture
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
    is_phone_verified BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

-- Users can read all public profiles (name, avatar)
CREATE POLICY "Public profiles are viewable by all authenticated users"
    ON public.users FOR SELECT
    TO authenticated
    USING (true);

-- Users can update only their own profile
CREATE POLICY "Users can update own profile"
    ON public.users FOR UPDATE
    TO authenticated
    USING (auth.uid() = id);

-- Users can insert their own profile on signup
CREATE POLICY "Users can insert own profile"
    ON public.users FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = id);

-- ----------------------------------------------------------------------------
-- 2. DRIVERS & KYC TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.drivers (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    license_number TEXT NOT NULL,
    license_expiry DATE,
    license_doc_url TEXT,
    national_id_masked TEXT,
    selfie_url TEXT,
    vehicle_make TEXT NOT NULL,
    vehicle_model TEXT NOT NULL,
    vehicle_color TEXT DEFAULT 'White',
    vehicle_reg_number TEXT NOT NULL,
    seating_capacity INT DEFAULT 4,
    fuel_type TEXT DEFAULT 'petrol',
    is_commercial BOOLEAN DEFAULT false,
    verification_status TEXT DEFAULT 'pending' CHECK (verification_status IN ('pending', 'under_review', 'verified', 'rejected')),
    trust_score INT DEFAULT 40,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.drivers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view verified driver profiles"
    ON public.drivers FOR SELECT
    USING (verification_status = 'verified' OR auth.uid() = id);

CREATE POLICY "Drivers can manage own driver profile"
    ON public.drivers FOR ALL
    TO authenticated
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);

-- ----------------------------------------------------------------------------
-- 3. RIDES (INTERCITY CARPOOLS) TABLE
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
    amenities JSONB DEFAULT '{"ac": true, "maxTwoInBack": true, "luggage": "medium", "ladiesOnly": false}'::jsonb,
    is_instant_booking BOOLEAN DEFAULT true,
    notes TEXT,
    status TEXT DEFAULT 'active' CHECK (status IN ('active', 'in_progress', 'completed', 'cancelled')),
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.rides ENABLE ROW LEVEL SECURITY;

-- Anyone (including public searchers) can view active published rides
CREATE POLICY "Active rides are viewable by anyone"
    ON public.rides FOR SELECT
    USING (status = 'active');

-- Drivers can create and manage their own rides
CREATE POLICY "Drivers can insert their own rides"
    ON public.rides FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = driver_id);

CREATE POLICY "Drivers can update their own rides"
    ON public.rides FOR UPDATE
    TO authenticated
    USING (auth.uid() = driver_id);

-- ----------------------------------------------------------------------------
-- 4. BOOKINGS TABLE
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
    status TEXT DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'boarded', 'completed', 'cancelled')),
    qr_code_url TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.carpool_bookings ENABLE ROW LEVEL SECURITY;

-- Users can only view and manage their own bookings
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
-- 5. PAYMENTS TABLE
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

-- Enable RLS
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own payment transactions"
    ON public.payments FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own payments"
    ON public.payments FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- Indexes for performance
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_rides_cities ON public.rides (origin_city, destination_city, departure_date);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON public.carpool_bookings (user_id);
CREATE INDEX IF NOT EXISTS idx_bookings_ride ON public.carpool_bookings (ride_id);
