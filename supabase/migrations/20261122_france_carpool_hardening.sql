-- ============================================================================
-- SUPABASE MIGRATION: 20261122_france_carpool_hardening.sql
-- NEXORA RIDE - France-Only Legal & Security Hardening
-- (Code des transports L3132-1, 10% Advance Service Fee, Strict Seat Holds)
-- ============================================================================

-- 1. ADD COLUMNS TO RIDES TABLE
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

-- 2. ADD COLUMNS TO CARPOOL_BOOKINGS TABLE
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

-- 3. UPDATE CARPOOL_BOOKINGS STATUS CHECK CONSTRAINT (Add 'pending_payment')
ALTER TABLE public.carpool_bookings DROP CONSTRAINT IF EXISTS carpool_bookings_status_check;
ALTER TABLE public.carpool_bookings ADD CONSTRAINT carpool_bookings_status_check
    CHECK (status IN ('pending_payment', 'confirmed', 'boarded', 'completed', 'cancelled'));

-- 4. TRIGGER: ENFORCE FRANCE COST-SHARING CAP ON RIDES (Code des transports L3132-1)
CREATE OR REPLACE FUNCTION public.trg_enforce_france_ride_cost_cap()
RETURNS TRIGGER AS $$
DECLARE
    v_driver_country VARCHAR(10);
    v_max_allowed NUMERIC(10, 2);
    v_rate_limit NUMERIC(6, 2) := 0.20; -- Default 0.20 EUR / km
BEGIN
    -- Determine driver verified country
    SELECT country_code INTO v_driver_country
    FROM public.drivers
    WHERE id = NEW.driver_id;

    -- Infer country if not explicitly set
    IF v_driver_country IS NOT NULL AND v_driver_country <> '' THEN
        NEW.country_code := v_driver_country;
    END IF;

    IF NEW.country_code = 'FR' THEN
        NEW.currency := 'EUR';

        -- Require distance to be computed
        IF NEW.distance_km IS NULL OR NEW.distance_km <= 0 THEN
            RAISE EXCEPTION 'Une distance valide en kilomètres est requise pour publier un trajet en France.';
        END IF;

        -- Maximum price allowed under Code des transports L3132-1
        v_max_allowed := ROUND(NEW.distance_km * v_rate_limit, 2);

        IF NEW.price_per_seat > v_max_allowed THEN
            RAISE EXCEPTION 'Le prix par place (%.2f EUR) dépasse le plafond légal de partage de frais (Code des transports L3132-1). Le maximum autorisé pour % km est de %.2f EUR.',
                NEW.price_per_seat, NEW.distance_km, v_max_allowed;
        END IF;
    ELSE
        -- India default
        NEW.country_code := 'IN';
        NEW.currency := 'INR';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_rides_france_cost_cap ON public.rides;
CREATE TRIGGER trg_rides_france_cost_cap
    BEFORE INSERT OR UPDATE OF price_per_seat, distance_km, country_code ON public.rides
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_enforce_france_ride_cost_cap();

-- 5. TRIGGER: ATOMIC CARPOOL BOOKING TRIGGER WITH FRANCE 10% ADVANCE AND HOLD EXPIRY
CREATE OR REPLACE FUNCTION public.trg_atomic_carpool_booking_insert()
RETURNS TRIGGER AS $$
DECLARE
    v_ride public.rides%ROWTYPE;
    v_total_amount NUMERIC(10, 2);
    v_advance_amount NUMERIC(10, 2);
    v_remaining_due NUMERIC(10, 2);
    v_platform_fee NUMERIC(10, 2);
    v_user_phone TEXT;
BEGIN
    -- Release expired holds for this ride before checking available seats
    UPDATE public.carpool_bookings
    SET status = 'cancelled', updated_at = now()
    WHERE ride_id = NEW.ride_id
      AND status = 'pending_payment'
      AND expires_at IS NOT NULL
      AND expires_at < now();

    -- Lock the ride row exclusively to prevent race conditions and overbooking
    SELECT * INTO v_ride
    FROM public.rides
    WHERE id = NEW.ride_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Ride % not found', NEW.ride_id;
    END IF;

    IF v_ride.status <> 'active' THEN
        RAISE EXCEPTION 'Ride is no longer active (status: %)', v_ride.status;
    END IF;

    IF v_ride.departure_date < CURRENT_DATE THEN
        RAISE EXCEPTION 'Cannot book rides departing in the past';
    END IF;

    IF NEW.seats_booked <= 0 THEN
        RAISE EXCEPTION 'Must book at least 1 seat';
    END IF;

    IF v_ride.available_seats < NEW.seats_booked THEN
        RAISE EXCEPTION 'Not enough seats available. Requested: %, Available: %',
            NEW.seats_booked, v_ride.available_seats;
    END IF;

    IF NEW.user_id = v_ride.driver_id THEN
        RAISE EXCEPTION 'Drivers cannot book seats on their own ride';
    END IF;

    -- Compute server-authoritative financials
    v_total_amount := ROUND(v_ride.price_per_seat * NEW.seats_booked, 2);
    NEW.country_code := v_ride.country_code;

    IF v_ride.country_code = 'FR' THEN
        -- France: 10% advance online fee, 90% balance directly to driver
        v_advance_amount := ROUND(v_total_amount * 0.10, 2);
        v_platform_fee := v_advance_amount;
        v_remaining_due := v_total_amount - v_advance_amount;

        NEW.advance_amount := v_advance_amount;
        NEW.platform_fee := v_platform_fee;
        NEW.remaining_due := v_remaining_due;
        NEW.total_amount := v_total_amount;

        -- If Stripe payment intent is already confirmed by service role, confirm booking
        IF NEW.payment_status = 'paid' THEN
            NEW.status := 'confirmed';
            NEW.expires_at := NULL;
        ELSE
            -- Hold seats with 15 minute expiration
            NEW.status := 'pending_payment';
            NEW.payment_status := 'unpaid';
            NEW.expires_at := now() + interval '15 minutes';
        END IF;
    ELSE
        -- India: 100% free community cost-sharing (0% fee, no advance payment)
        NEW.advance_amount := 0;
        NEW.platform_fee := 0;
        NEW.remaining_due := v_total_amount;
        NEW.total_amount := v_total_amount;
        NEW.payment_status := 'free_community';
        NEW.status := 'confirmed';
        NEW.expires_at := NULL;
    END IF;

    -- Generate secure cryptographic booking code & 4-digit boarding PIN
    IF NEW.booking_code IS NULL OR NEW.booking_code = '' THEN
        NEW.booking_code := 'NX-' || UPPER(SUBSTRING(encode(gen_random_bytes(4), 'hex') FROM 1 FOR 6));
    END IF;

    IF NEW.boarding_pin IS NULL OR NEW.boarding_pin = '' THEN
        NEW.boarding_pin := LPAD(FLOOR(random() * 9000 + 1000)::TEXT, 4, '0');
    END IF;

    -- Atomically decrement available seats on ride
    UPDATE public.rides
    SET available_seats = available_seats - NEW.seats_booked,
        updated_at = now()
    WHERE id = NEW.ride_id;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_carpool_booking_before_insert ON public.carpool_bookings;
CREATE TRIGGER trg_carpool_booking_before_insert
    BEFORE INSERT ON public.carpool_bookings
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_atomic_carpool_booking_insert();

-- 6. TRIGGER: SEAT RESTORATION ON CANCELLATION OR EXPIRY
CREATE OR REPLACE FUNCTION public.trg_restore_seats_on_cancellation()
RETURNS TRIGGER AS $$
BEGIN
    -- Only restore seats if transitioned from an active reservation state to cancelled
    IF OLD.status IN ('confirmed', 'pending_payment') AND NEW.status = 'cancelled' THEN
        UPDATE public.rides
        SET available_seats = LEAST(total_seats, available_seats + OLD.seats_booked),
            updated_at = now()
        WHERE id = OLD.ride_id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_carpool_booking_restore_seats ON public.carpool_bookings;
CREATE TRIGGER trg_carpool_booking_restore_seats
    AFTER UPDATE OF status ON public.carpool_bookings
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_restore_seats_on_cancellation();

-- 7. FUNCTION: SWEEP EXPIRED 15-MINUTE PAYMENT HOLDS
CREATE OR REPLACE FUNCTION public.sweep_expired_payment_holds()
RETURNS INTEGER AS $$
DECLARE
    v_count INTEGER;
BEGIN
    WITH expired AS (
        UPDATE public.carpool_bookings
        SET status = 'cancelled', updated_at = now()
        WHERE status = 'pending_payment'
          AND expires_at IS NOT NULL
          AND expires_at < now()
        RETURNING id
    )
    SELECT count(*) INTO v_count FROM expired;

    RETURN v_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 8. INDEXES FOR PERFORMANCE
CREATE INDEX IF NOT EXISTS idx_rides_country_date ON public.rides(country_code, departure_date, status);
CREATE INDEX IF NOT EXISTS idx_carpool_bookings_country_user ON public.carpool_bookings(country_code, user_id);
CREATE INDEX IF NOT EXISTS idx_carpool_bookings_payment_intent ON public.carpool_bookings(stripe_payment_intent_id);
CREATE INDEX IF NOT EXISTS idx_carpool_bookings_expiry ON public.carpool_bookings(status, expires_at);
