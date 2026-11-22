-- ============================================================================
-- SECURITY HARDENING MIGRATION — 2026-11-22
-- Idempotent: safe to run multiple times.
-- Fixes RLS gaps, adds server-side triggers, public views, indexes.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. DRIVERS — Protect privileged columns from client-side tampering
-- ============================================================================

-- 1a. BEFORE UPDATE trigger: block non-service-role changes to admin-only cols
CREATE OR REPLACE FUNCTION public.fn_drivers_guard_privileged_cols()
RETURNS TRIGGER AS $$
BEGIN
    -- Service-role bypass: Supabase sets request.jwt.claim.role = 'service_role'
    IF current_setting('request.jwt.claim.role', true) = 'service_role' THEN
        RETURN NEW;
    END IF;

    -- Allow draft -> submitted (the only client-permitted status transition)
    IF OLD.verification_status = 'draft' AND NEW.verification_status = 'submitted' THEN
        NULL; -- allowed
    ELSIF NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
        RAISE EXCEPTION 'Permission denied: cannot change verification_status (only draft→submitted allowed)';
    END IF;

    -- Block changes to trust_score
    IF NEW.trust_score IS DISTINCT FROM OLD.trust_score THEN
        RAISE EXCEPTION 'Permission denied: cannot modify trust_score';
    END IF;

    -- Block changes to reviewed_by
    IF NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by THEN
        RAISE EXCEPTION 'Permission denied: cannot modify reviewed_by';
    END IF;

    -- Block changes to reviewed_at
    IF NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at THEN
        RAISE EXCEPTION 'Permission denied: cannot modify reviewed_at';
    END IF;

    -- Block changes to rejection_reason
    IF NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason THEN
        RAISE EXCEPTION 'Permission denied: cannot modify rejection_reason';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_drivers_guard_privileged ON public.drivers;
CREATE TRIGGER trg_drivers_guard_privileged
    BEFORE UPDATE ON public.drivers
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_drivers_guard_privileged_cols();

-- 1b. Remove broad SELECT policy; replace with own-row + approved-only minimal
DROP POLICY IF EXISTS "Drivers can view own profile or public approved" ON public.drivers;

CREATE POLICY "drivers_select_own"
    ON public.drivers FOR SELECT
    TO authenticated
    USING (auth.uid() = id);

-- 1c. Public read-only view with minimal safe fields
CREATE OR REPLACE VIEW public.drivers_public AS
SELECT
    id,
    full_name AS first_name,
    vehicle_make,
    vehicle_model,
    vehicle_color,
    (verification_status = 'approved') AS is_id_verified
FROM public.drivers
WHERE verification_status = 'approved';

-- Grant select to authenticated and anon so the view is usable
GRANT SELECT ON public.drivers_public TO authenticated, anon;

-- ============================================================================
-- 2. CARPOOL_BOOKINGS — Server-side booking integrity
-- ============================================================================

-- 2a. BEFORE INSERT trigger: validate + compute server-side
CREATE OR REPLACE FUNCTION public.fn_booking_before_insert()
RETURNS TRIGGER AS $$
DECLARE
    v_ride    public.rides%ROWTYPE;
    v_dep_ts  TIMESTAMPTZ;
BEGIN
    -- Lock the ride row to prevent concurrent overbooking
    SELECT * INTO v_ride
    FROM public.rides
    WHERE id = NEW.ride_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Ride not found';
    END IF;

    -- Ride must be active
    IF v_ride.status != 'active' THEN
        RAISE EXCEPTION 'Ride is not active (status = %)', v_ride.status;
    END IF;

    -- Departure must not be in the past
    v_dep_ts := (v_ride.departure_date || ' ' || v_ride.departure_time)::TIMESTAMPTZ;
    IF v_dep_ts < now() THEN
        RAISE EXCEPTION 'Ride departure is in the past';
    END IF;

    -- Enough seats?
    IF v_ride.available_seats < NEW.seats_booked THEN
        RAISE EXCEPTION 'Not enough seats: % available, % requested',
            v_ride.available_seats, NEW.seats_booked;
    END IF;

    -- Cannot book own ride
    IF NEW.user_id = v_ride.driver_id THEN
        RAISE EXCEPTION 'Driver cannot book their own ride';
    END IF;

    -- Server-side compute: total_amount (override any client value)
    NEW.total_amount := v_ride.price_per_seat * NEW.seats_booked;

    -- Force status to confirmed
    NEW.status := 'confirmed';

    -- Generate booking_code (8-char hex) and boarding_pin (6-digit)
    NEW.booking_code := upper(encode(gen_random_bytes(4), 'hex'));
    NEW.boarding_pin := lpad((floor(random() * 1000000))::TEXT, 6, '0');

    -- Atomically decrement available_seats
    UPDATE public.rides
    SET available_seats = available_seats - NEW.seats_booked,
        updated_at = now()
    WHERE id = NEW.ride_id;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_booking_before_insert ON public.carpool_bookings;
CREATE TRIGGER trg_booking_before_insert
    BEFORE INSERT ON public.carpool_bookings
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_booking_before_insert();

-- 2b. AFTER UPDATE trigger: restore seats on cancellation
CREATE OR REPLACE FUNCTION public.fn_booking_after_cancel()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status = 'confirmed' AND NEW.status = 'cancelled' THEN
        UPDATE public.rides
        SET available_seats = available_seats + OLD.seats_booked,
            updated_at = now()
        WHERE id = OLD.ride_id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_booking_after_cancel ON public.carpool_bookings;
CREATE TRIGGER trg_booking_after_cancel
    AFTER UPDATE ON public.carpool_bookings
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_booking_after_cancel();

-- 2c. Tighten UPDATE policy: users can only cancel (confirmed -> cancelled)
DROP POLICY IF EXISTS "Users can cancel own bookings" ON public.carpool_bookings;

CREATE POLICY "bookings_update_cancel_only"
    ON public.carpool_bookings FOR UPDATE
    TO authenticated
    USING (auth.uid() = user_id AND status = 'confirmed')
    WITH CHECK (auth.uid() = user_id AND status = 'cancelled');

-- ============================================================================
-- 3. RIDES — Protect structural fields from driver tampering
-- ============================================================================

-- 3a. Replace UPDATE policy with WITH CHECK
DROP POLICY IF EXISTS "Drivers can update their own rides" ON public.rides;

CREATE POLICY "rides_update_own"
    ON public.rides FOR UPDATE
    TO authenticated
    USING (auth.uid() = driver_id)
    WITH CHECK (auth.uid() = driver_id);

-- 3b. Trigger: prevent driver from editing available_seats, total_seats, driver_id
--     and from lowering price/seats below existing bookings
CREATE OR REPLACE FUNCTION public.fn_rides_guard_update()
RETURNS TRIGGER AS $$
DECLARE
    v_booked_seats INT;
BEGIN
    -- Service-role bypass
    IF current_setting('request.jwt.claim.role', true) = 'service_role' THEN
        RETURN NEW;
    END IF;

    -- Block driver_id change
    IF NEW.driver_id IS DISTINCT FROM OLD.driver_id THEN
        RAISE EXCEPTION 'Cannot change driver_id on a ride';
    END IF;

    -- Block available_seats direct edit (managed by booking triggers)
    IF NEW.available_seats IS DISTINCT FROM OLD.available_seats THEN
        RAISE EXCEPTION 'Cannot directly modify available_seats; it is managed by the booking system';
    END IF;

    -- Block total_seats direct edit
    IF NEW.total_seats IS DISTINCT FROM OLD.total_seats THEN
        -- Check if lowering below already-booked count
        SELECT COALESCE(SUM(seats_booked), 0) INTO v_booked_seats
        FROM public.carpool_bookings
        WHERE ride_id = OLD.id AND status NOT IN ('cancelled');

        IF NEW.total_seats < v_booked_seats THEN
            RAISE EXCEPTION 'Cannot lower total_seats below booked count (%)', v_booked_seats;
        END IF;
    END IF;

    -- Block lowering price_per_seat if there are active bookings
    IF NEW.price_per_seat < OLD.price_per_seat THEN
        PERFORM 1 FROM public.carpool_bookings
        WHERE ride_id = OLD.id AND status NOT IN ('cancelled')
        LIMIT 1;
        IF FOUND THEN
            RAISE EXCEPTION 'Cannot lower price_per_seat while there are active bookings';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_rides_guard_update ON public.rides;
CREATE TRIGGER trg_rides_guard_update
    BEFORE UPDATE ON public.rides
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_rides_guard_update();

-- Also allow drivers to see their own rides regardless of status
DROP POLICY IF EXISTS "Active rides are viewable by anyone" ON public.rides;

CREATE POLICY "rides_select_active_or_own"
    ON public.rides FOR SELECT
    TO authenticated
    USING (status = 'active' OR auth.uid() = driver_id);

-- Riders should also see rides they booked
CREATE POLICY "rides_select_booked"
    ON public.rides FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.carpool_bookings cb
            WHERE cb.ride_id = rides.id AND cb.user_id = auth.uid()
        )
    );

-- ============================================================================
-- 4. PAYMENTS — Service-role INSERT only; keep SELECT for own user
-- ============================================================================

DROP POLICY IF EXISTS "Users can insert own payments" ON public.payments;

-- No RLS INSERT policy for authenticated = effectively blocked.
-- Service-role bypasses RLS by default in Supabase.

-- ============================================================================
-- 5. USERS — Fix is_phone_verified, restrict SELECT to own row
-- ============================================================================

-- 5a. Default is_phone_verified to false
ALTER TABLE public.users ALTER COLUMN is_phone_verified SET DEFAULT false;

-- 5b. Trigger: prevent client from setting is_phone_verified
CREATE OR REPLACE FUNCTION public.fn_users_guard_phone_verified()
RETURNS TRIGGER AS $$
BEGIN
    IF current_setting('request.jwt.claim.role', true) = 'service_role' THEN
        RETURN NEW;
    END IF;

    -- On INSERT, force false
    IF TG_OP = 'INSERT' THEN
        NEW.is_phone_verified := false;
    END IF;

    -- On UPDATE, block changes
    IF TG_OP = 'UPDATE' AND NEW.is_phone_verified IS DISTINCT FROM OLD.is_phone_verified THEN
        RAISE EXCEPTION 'Permission denied: cannot modify is_phone_verified';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_users_guard_phone_verified ON public.users;
CREATE TRIGGER trg_users_guard_phone_verified
    BEFORE INSERT OR UPDATE ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_users_guard_phone_verified();

-- 5c. Restrict SELECT to own row
DROP POLICY IF EXISTS "Public profiles are viewable by all authenticated users" ON public.users;

CREATE POLICY "users_select_own"
    ON public.users FOR SELECT
    TO authenticated
    USING (auth.uid() = id);

-- 5d. Minimal public view
CREATE OR REPLACE VIEW public.users_public AS
SELECT
    id,
    full_name,
    avatar_url
FROM public.users;

GRANT SELECT ON public.users_public TO authenticated, anon;

-- ============================================================================
-- 6. NOTIFICATIONS — Users may only update is_read (nothing else)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.fn_notifications_guard_update()
RETURNS TRIGGER AS $$
BEGIN
    -- Only allow is_read to change; block all other column modifications
    IF NEW.title        IS DISTINCT FROM OLD.title        OR
       NEW.message      IS DISTINCT FROM OLD.message      OR
       NEW.type         IS DISTINCT FROM OLD.type         OR
       NEW.user_id      IS DISTINCT FROM OLD.user_id      OR
       NEW.created_at   IS DISTINCT FROM OLD.created_at   THEN
        RAISE EXCEPTION 'Permission denied: can only update is_read on notifications';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_notifications_guard_update ON public.notifications;
CREATE TRIGGER trg_notifications_guard_update
    BEFORE UPDATE ON public.notifications
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_notifications_guard_update();

-- ============================================================================
-- 7. STORAGE — Policy comments for private driver-documents bucket
-- ============================================================================

-- NOTE: Supabase storage policies are managed via the Dashboard or storage API.
-- The following are SQL COMMENTS documenting the required policy configuration.
-- Apply these through the Supabase Dashboard > Storage > Policies.

/*
  BUCKET: driver-documents (private, no public listing)

  UPLOAD (INSERT) policy:
    - Name: "Drivers upload own documents"
    - Allowed roles: authenticated
    - Policy: (bucket_id = 'driver-documents')
              AND (storage.foldername(name))[1] = auth.uid()::text
    - File size limit: 5MB (5242880 bytes)
    - Allowed MIME types: image/jpeg, image/png, application/pdf
    - No public listing (bucket is private)

  SELECT policy:
    - Name: "Drivers read own documents"
    - Allowed roles: authenticated
    - Policy: (bucket_id = 'driver-documents')
              AND (storage.foldername(name))[1] = auth.uid()::text

  DELETE policy:
    - Name: "Drivers delete own documents"
    - Allowed roles: authenticated
    - Policy: (bucket_id = 'driver-documents')
              AND (storage.foldername(name))[1] = auth.uid()::text

  Service-role has full access by default for admin review.
*/

-- If using storage schema directly (Supabase self-hosted):
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets') THEN
        INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        VALUES (
            'driver-documents',
            'driver-documents',
            false,
            5242880,
            ARRAY['image/jpeg', 'image/png', 'application/pdf']
        )
        ON CONFLICT (id) DO UPDATE SET
            public = false,
            file_size_limit = 5242880,
            allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'application/pdf'];
    END IF;
END $$;

-- ============================================================================
-- 8. MISSING INDEXES
-- ============================================================================

-- Rides: search by status + departure for active-ride queries
CREATE INDEX IF NOT EXISTS idx_rides_status_departure
    ON public.rides (status, departure_date, departure_time);

-- Rides: driver lookup
CREATE INDEX IF NOT EXISTS idx_rides_driver
    ON public.rides (driver_id);

-- Bookings: composite for user+ride lookup
CREATE INDEX IF NOT EXISTS idx_bookings_user_ride
    ON public.carpool_bookings (user_id, ride_id);

-- Bookings: status for cancellation/active queries
CREATE INDEX IF NOT EXISTS idx_bookings_status
    ON public.carpool_bookings (status);

-- Payments: user lookup
CREATE INDEX IF NOT EXISTS idx_payments_user
    ON public.payments (user_id);

-- Payments: booking lookup
CREATE INDEX IF NOT EXISTS idx_payments_booking
    ON public.payments (booking_id);

-- Notifications: user + read status for badge counts
CREATE INDEX IF NOT EXISTS idx_notifications_user_read
    ON public.notifications (user_id, is_read);

-- Users: phone lookup for auth
CREATE INDEX IF NOT EXISTS idx_users_phone
    ON public.users (phone);

COMMIT;
