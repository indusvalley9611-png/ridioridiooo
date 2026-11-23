-- ============================================================================
-- NEXORA RIDE — Supabase All-in-One Database Setup
-- Creates rides, carpool_bookings, payments, triggers, and RLS policies
-- Safe to run on brand-new or existing Supabase instances
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. RIDES TABLE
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

-- Ensure columns exist in case table was created earlier
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'rides' AND column_name = 'country_code') THEN
        ALTER TABLE public.rides ADD COLUMN country_code VARCHAR(2) NOT NULL DEFAULT 'IN';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'rides' AND column_name = 'currency') THEN
        ALTER TABLE public.rides ADD COLUMN currency VARCHAR(3) NOT NULL DEFAULT 'INR';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'rides' AND column_name = 'distance_km') THEN
        ALTER TABLE public.rides ADD COLUMN distance_km NUMERIC(8, 2) NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'rides' AND column_name = 'duration_min') THEN
        ALTER TABLE public.rides ADD COLUMN duration_min INTEGER NOT NULL DEFAULT 0;
    END IF;
END $$;

ALTER TABLE public.rides ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'rides' AND policyname = 'Active rides are viewable by anyone') THEN
        CREATE POLICY "Active rides are viewable by anyone" ON public.rides FOR SELECT USING (status = 'active');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'rides' AND policyname = 'Authenticated users can insert rides') THEN
        CREATE POLICY "Authenticated users can insert rides" ON public.rides FOR INSERT TO authenticated WITH CHECK (auth.uid() = driver_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'rides' AND policyname = 'Drivers can update their own rides') THEN
        CREATE POLICY "Drivers can update their own rides" ON public.rides FOR UPDATE TO authenticated USING (auth.uid() = driver_id);
    END IF;
END $$;

-- 2. CARPOOL_BOOKINGS TABLE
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

-- Ensure columns exist in case table was created earlier
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'carpool_bookings' AND column_name = 'country_code') THEN
        ALTER TABLE public.carpool_bookings ADD COLUMN country_code VARCHAR(2) NOT NULL DEFAULT 'IN';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'carpool_bookings' AND column_name = 'advance_amount') THEN
        ALTER TABLE public.carpool_bookings ADD COLUMN advance_amount NUMERIC(10, 2) NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'carpool_bookings' AND column_name = 'remaining_due') THEN
        ALTER TABLE public.carpool_bookings ADD COLUMN remaining_due NUMERIC(10, 2) NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'carpool_bookings' AND column_name = 'platform_fee') THEN
        ALTER TABLE public.carpool_bookings ADD COLUMN platform_fee NUMERIC(10, 2) NOT NULL DEFAULT 0;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'carpool_bookings' AND column_name = 'payment_status') THEN
        ALTER TABLE public.carpool_bookings ADD COLUMN payment_status VARCHAR(32) NOT NULL DEFAULT 'unpaid';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'carpool_bookings' AND column_name = 'stripe_payment_intent_id') THEN
        ALTER TABLE public.carpool_bookings ADD COLUMN stripe_payment_intent_id VARCHAR(128);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'carpool_bookings' AND column_name = 'expires_at') THEN
        ALTER TABLE public.carpool_bookings ADD COLUMN expires_at TIMESTAMPTZ;
    END IF;
END $$;

ALTER TABLE public.carpool_bookings ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'carpool_bookings' AND policyname = 'Users can view own bookings') THEN
        CREATE POLICY "Users can view own bookings" ON public.carpool_bookings FOR SELECT TO authenticated USING (auth.uid() = user_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'carpool_bookings' AND policyname = 'Users can create own bookings') THEN
        CREATE POLICY "Users can create own bookings" ON public.carpool_bookings FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'carpool_bookings' AND policyname = 'Users can update own bookings') THEN
        CREATE POLICY "Users can update own bookings" ON public.carpool_bookings FOR UPDATE TO authenticated USING (auth.uid() = user_id);
    END IF;
END $$;

-- 3. PAYMENTS AUDIT LEDGER TABLE
CREATE TABLE IF NOT EXISTS public.payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id TEXT,
    user_id TEXT,
    amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
    currency VARCHAR(3) NOT NULL DEFAULT 'EUR',
    payment_method VARCHAR(64),
    status VARCHAR(32) NOT NULL DEFAULT 'pending',
    transaction_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'payments' AND policyname = 'Users can view own payments') THEN
        CREATE POLICY "Users can view own payments" ON public.payments FOR SELECT TO authenticated USING (auth.uid()::text = user_id);
    END IF;
END $$;

-- 4. TRIGGER: ENFORCE FRANCE COST-SHARING CAP (Code des transports L3132-1)
CREATE OR REPLACE FUNCTION public.trg_enforce_france_ride_cost_cap()
RETURNS TRIGGER AS $$
DECLARE
    v_max_allowed NUMERIC(10, 2);
BEGIN
    IF NEW.country_code = 'FR' THEN
        v_max_allowed := COALESCE(NEW.distance_km, 0) * 0.20;
        IF NEW.price_per_seat > v_max_allowed AND v_max_allowed > 0 THEN
            RAISE EXCEPTION 'Le prix par place (% EUR) dépasse le plafond légal (Code des transports L3132-1). Maximum autorisé pour % km : % EUR.',
                NEW.price_per_seat, NEW.distance_km, v_max_allowed;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_enforce_france_ride_cost_cap ON public.rides;
CREATE TRIGGER trg_enforce_france_ride_cost_cap
    BEFORE INSERT OR UPDATE ON public.rides
    FOR EACH ROW EXECUTE FUNCTION public.trg_enforce_france_ride_cost_cap();

-- 5. FUNCTION: SWEEP EXPIRED PAYMENT HOLDS (15 mins)
CREATE OR REPLACE FUNCTION public.sweep_expired_payment_holds()
RETURNS INTEGER AS $$
DECLARE
    v_count INTEGER;
BEGIN
    WITH expired AS (
        UPDATE public.carpool_bookings
        SET status = 'cancelled', payment_status = 'expired', updated_at = NOW()
        WHERE status = 'pending_payment'
          AND expires_at IS NOT NULL
          AND expires_at < NOW()
        RETURNING ride_id, seats_booked
    )
    UPDATE public.rides r
    SET available_seats = r.available_seats + e.seats_booked
    FROM expired e
    WHERE r.id = e.ride_id;

    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$ LANGUAGE plpgsql;

-- 6. TRIGGER: RESTORE SEATS ON CANCELLATION
CREATE OR REPLACE FUNCTION public.trg_restore_seats_on_cancellation()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status = 'cancelled' AND OLD.status != 'cancelled' THEN
        UPDATE public.rides
        SET available_seats = available_seats + OLD.seats_booked
        WHERE id = OLD.ride_id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_restore_seats_on_cancellation ON public.carpool_bookings;
CREATE TRIGGER trg_restore_seats_on_cancellation
    BEFORE UPDATE ON public.carpool_bookings
    FOR EACH ROW EXECUTE FUNCTION public.trg_restore_seats_on_cancellation();
