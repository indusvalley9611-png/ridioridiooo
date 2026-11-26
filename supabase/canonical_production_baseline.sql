-- Reviewed schema-only reconstruction from the production public catalog (2026-11-26).

-- Contains no rows, customer data, legal-document seeds, or hosted credentials.

-- Represents the implicit production baseline before its two recorded migrations.

-- CI ONLY: never apply this file to an existing hosted project.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE public."bookings" (
  "id" uuid DEFAULT uuid_generate_v4() NOT NULL,
  "ride_id" uuid NOT NULL,
  "passenger_id" uuid NOT NULL,
  "seats_booked" integer DEFAULT 1 NOT NULL,
  "total_price" numeric(10,2) NOT NULL,
  "booking_code" text NOT NULL,
  "boarding_pin" text NOT NULL,
  "status" text DEFAULT 'confirmed'::text,
  "booked_at" timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  "updated_at" timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE public."carpool_bookings" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "ride_id" uuid,
  "user_id" uuid,
  "booking_code" text NOT NULL,
  "boarding_pin" text NOT NULL,
  "passenger_name" text NOT NULL,
  "passenger_phone" text NOT NULL,
  "seats_booked" integer DEFAULT 1 NOT NULL,
  "total_amount" numeric NOT NULL,
  "advance_amount" numeric DEFAULT 0 NOT NULL,
  "remaining_due" numeric DEFAULT 0 NOT NULL,
  "platform_fee" numeric DEFAULT 0 NOT NULL,
  "country_code" character varying(2) DEFAULT 'IN'::character varying NOT NULL,
  "payment_status" character varying(32) DEFAULT 'unpaid'::character varying NOT NULL,
  "stripe_payment_intent_id" character varying(128),
  "expires_at" timestamp with time zone,
  "status" text DEFAULT 'confirmed'::text,
  "qr_code_url" text,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now()
);

CREATE TABLE public."driver_consents" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "driver_id" uuid NOT NULL,
  "document_id" uuid,
  "document_version" character varying(20) NOT NULL,
  "country_code" character varying(10) NOT NULL,
  "consent_type" character varying(50) NOT NULL,
  "checkbox_text_shown" text NOT NULL,
  "ip_address" text,
  "user_agent" text,
  "accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now()
);

CREATE TABLE public."driver_profiles" (
  "id" uuid DEFAULT uuid_generate_v4() NOT NULL,
  "user_id" uuid NOT NULL,
  "license_number" text NOT NULL,
  "license_doc_url" text,
  "aadhaar_masked" text,
  "verification_status" text DEFAULT 'pending'::text,
  "rating" numeric(3,2) DEFAULT 5.00,
  "trips_completed" integer DEFAULT 0,
  "verified_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  "updated_at" timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE public."legal_documents" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "country_code" character varying(10) NOT NULL,
  "doc_type" character varying(50) NOT NULL,
  "version" character varying(20) NOT NULL,
  "language" character varying(10) DEFAULT 'en'::character varying NOT NULL,
  "title" text NOT NULL,
  "content" text NOT NULL,
  "effective_date" date DEFAULT CURRENT_DATE NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now()
);

CREATE TABLE public."payments" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "booking_id" text,
  "user_id" text,
  "amount" numeric(10,2) DEFAULT 0 NOT NULL,
  "currency" character varying(3) DEFAULT 'EUR'::character varying NOT NULL,
  "payment_method" character varying(64),
  "status" character varying(32) DEFAULT 'pending'::character varying NOT NULL,
  "transaction_id" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."profiles" (
  "id" uuid NOT NULL,
  "full_name" text NOT NULL,
  "email" text,
  "phone" text,
  "avatar_url" text,
  "user_role" text DEFAULT 'both'::text,
  "bio" text,
  "created_at" timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  "updated_at" timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE public."reviews" (
  "id" uuid DEFAULT uuid_generate_v4() NOT NULL,
  "ride_id" uuid NOT NULL,
  "passenger_id" uuid NOT NULL,
  "driver_id" uuid NOT NULL,
  "rating" integer NOT NULL,
  "feedback" text,
  "created_at" timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE public."rides" (
  "id" uuid DEFAULT uuid_generate_v4() NOT NULL,
  "driver_id" uuid NOT NULL,
  "vehicle_id" uuid,
  "origin_city" text NOT NULL,
  "origin_spot" text NOT NULL,
  "destination_city" text NOT NULL,
  "destination_spot" text NOT NULL,
  "stopovers" jsonb DEFAULT '[]'::jsonb,
  "departure_date" date NOT NULL,
  "departure_time" text NOT NULL,
  "price_per_seat" numeric(10,2) NOT NULL,
  "total_seats" integer NOT NULL,
  "available_seats" integer NOT NULL,
  "amenities" jsonb DEFAULT '{"ac": true, "luggage": "medium", "max_two_in_back": true}'::jsonb,
  "is_instant_booking" boolean DEFAULT true,
  "status" text DEFAULT 'active'::text,
  "notes" text,
  "created_at" timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  "updated_at" timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  "country_code" character varying(2) DEFAULT 'IN'::character varying NOT NULL,
  "currency" character varying(3) DEFAULT 'INR'::character varying NOT NULL,
  "distance_km" numeric(8,2) DEFAULT 0 NOT NULL,
  "duration_min" integer DEFAULT 0 NOT NULL
);

CREATE TABLE public."vehicles" (
  "id" uuid DEFAULT uuid_generate_v4() NOT NULL,
  "driver_id" uuid NOT NULL,
  "make" text NOT NULL,
  "model" text NOT NULL,
  "color" text NOT NULL,
  "registration_number" text NOT NULL,
  "total_seats" integer DEFAULT 4,
  "fuel_type" text DEFAULT 'Petrol'::text,
  "created_at" timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public."bookings" ADD CONSTRAINT "bookings_pkey" PRIMARY KEY (id);

ALTER TABLE public."carpool_bookings" ADD CONSTRAINT "carpool_bookings_pkey" PRIMARY KEY (id);

ALTER TABLE public."driver_consents" ADD CONSTRAINT "driver_consents_pkey" PRIMARY KEY (id);

ALTER TABLE public."driver_profiles" ADD CONSTRAINT "driver_profiles_pkey" PRIMARY KEY (id);

ALTER TABLE public."legal_documents" ADD CONSTRAINT "legal_documents_pkey" PRIMARY KEY (id);

ALTER TABLE public."payments" ADD CONSTRAINT "payments_pkey" PRIMARY KEY (id);

ALTER TABLE public."profiles" ADD CONSTRAINT "profiles_pkey" PRIMARY KEY (id);

ALTER TABLE public."reviews" ADD CONSTRAINT "reviews_pkey" PRIMARY KEY (id);

ALTER TABLE public."rides" ADD CONSTRAINT "rides_pkey" PRIMARY KEY (id);

ALTER TABLE public."vehicles" ADD CONSTRAINT "vehicles_pkey" PRIMARY KEY (id);

ALTER TABLE public."carpool_bookings" ADD CONSTRAINT "carpool_bookings_booking_code_key" UNIQUE (booking_code);

ALTER TABLE public."driver_profiles" ADD CONSTRAINT "driver_profiles_user_id_key" UNIQUE (user_id);

ALTER TABLE public."legal_documents" ADD CONSTRAINT "uq_legal_doc_country_type_ver_lang" UNIQUE (country_code, doc_type, version, language);

ALTER TABLE public."profiles" ADD CONSTRAINT "profiles_email_key" UNIQUE (email);

ALTER TABLE public."vehicles" ADD CONSTRAINT "vehicles_registration_number_key" UNIQUE (registration_number);

ALTER TABLE public."bookings" ADD CONSTRAINT "bookings_seats_booked_check" CHECK (seats_booked >= 1);

ALTER TABLE public."bookings" ADD CONSTRAINT "bookings_status_check" CHECK (status = ANY (ARRAY['confirmed'::text, 'boarded'::text, 'completed'::text, 'cancelled'::text]));

ALTER TABLE public."carpool_bookings" ADD CONSTRAINT "carpool_bookings_advance_amount_check" CHECK (advance_amount >= 0::numeric);

ALTER TABLE public."carpool_bookings" ADD CONSTRAINT "carpool_bookings_platform_fee_check" CHECK (platform_fee >= 0::numeric);

ALTER TABLE public."carpool_bookings" ADD CONSTRAINT "carpool_bookings_remaining_due_check" CHECK (remaining_due >= 0::numeric);

ALTER TABLE public."carpool_bookings" ADD CONSTRAINT "carpool_bookings_seats_booked_check" CHECK (seats_booked > 0);

ALTER TABLE public."carpool_bookings" ADD CONSTRAINT "carpool_bookings_status_check" CHECK (status = ANY (ARRAY['pending_payment'::text, 'confirmed'::text, 'boarded'::text, 'completed'::text, 'cancelled'::text]));

ALTER TABLE public."carpool_bookings" ADD CONSTRAINT "carpool_bookings_total_amount_check" CHECK (total_amount >= 0::numeric);

ALTER TABLE public."driver_profiles" ADD CONSTRAINT "driver_profiles_verification_status_check" CHECK (verification_status = ANY (ARRAY['pending'::text, 'verified'::text, 'rejected'::text]));

ALTER TABLE public."profiles" ADD CONSTRAINT "profiles_user_role_check" CHECK (user_role = ANY (ARRAY['passenger'::text, 'driver'::text, 'both'::text]));

ALTER TABLE public."reviews" ADD CONSTRAINT "reviews_rating_check" CHECK (rating >= 1 AND rating <= 5);

ALTER TABLE public."rides" ADD CONSTRAINT "rides_available_seats_check" CHECK (available_seats >= 0);

ALTER TABLE public."rides" ADD CONSTRAINT "rides_price_per_seat_check" CHECK (price_per_seat >= 50::numeric);

ALTER TABLE public."rides" ADD CONSTRAINT "rides_status_check" CHECK (status = ANY (ARRAY['active'::text, 'in_progress'::text, 'completed'::text, 'cancelled'::text]));

ALTER TABLE public."rides" ADD CONSTRAINT "rides_total_seats_check" CHECK (total_seats >= 1);

ALTER TABLE public."vehicles" ADD CONSTRAINT "vehicles_fuel_type_check" CHECK (fuel_type = ANY (ARRAY['Petrol'::text, 'Diesel'::text, 'CNG'::text, 'Electric'::text, 'Hybrid'::text]));

ALTER TABLE public."vehicles" ADD CONSTRAINT "vehicles_total_seats_check" CHECK (total_seats >= 1 AND total_seats <= 8);

ALTER TABLE public."bookings" ADD CONSTRAINT "bookings_passenger_id_fkey" FOREIGN KEY (passenger_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public."bookings" ADD CONSTRAINT "bookings_ride_id_fkey" FOREIGN KEY (ride_id) REFERENCES rides(id) ON DELETE CASCADE;

ALTER TABLE public."carpool_bookings" ADD CONSTRAINT "carpool_bookings_ride_id_fkey" FOREIGN KEY (ride_id) REFERENCES rides(id) ON DELETE CASCADE;

ALTER TABLE public."carpool_bookings" ADD CONSTRAINT "carpool_bookings_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public."driver_consents" ADD CONSTRAINT "driver_consents_document_id_fkey" FOREIGN KEY (document_id) REFERENCES legal_documents(id);

ALTER TABLE public."driver_consents" ADD CONSTRAINT "driver_consents_driver_id_fkey" FOREIGN KEY (driver_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public."driver_profiles" ADD CONSTRAINT "driver_profiles_user_id_fkey" FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public."profiles" ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public."reviews" ADD CONSTRAINT "reviews_driver_id_fkey" FOREIGN KEY (driver_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public."reviews" ADD CONSTRAINT "reviews_passenger_id_fkey" FOREIGN KEY (passenger_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public."reviews" ADD CONSTRAINT "reviews_ride_id_fkey" FOREIGN KEY (ride_id) REFERENCES rides(id) ON DELETE CASCADE;

ALTER TABLE public."rides" ADD CONSTRAINT "rides_driver_id_fkey" FOREIGN KEY (driver_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public."rides" ADD CONSTRAINT "rides_vehicle_id_fkey" FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE SET NULL;

ALTER TABLE public."vehicles" ADD CONSTRAINT "vehicles_driver_id_fkey" FOREIGN KEY (driver_id) REFERENCES profiles(id) ON DELETE CASCADE;

CREATE OR REPLACE FUNCTION public.book_ride_seats(p_ride_id uuid, p_passenger_id uuid, p_seats integer, p_total_price numeric, p_booking_code text, p_boarding_pin text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
    v_available_seats INTEGER;
    v_booking_id UUID;
BEGIN
    -- Lock the ride record for update to prevent race conditions
    SELECT available_seats INTO v_available_seats
    FROM public.rides
    WHERE id = p_ride_id
    FOR UPDATE;

    IF v_available_seats IS NULL THEN
        RAISE EXCEPTION 'Ride does not exist.';
    END IF;

    IF v_available_seats < p_seats THEN
        RAISE EXCEPTION 'Not enough seats available. Requested: %, Available: %', p_seats, v_available_seats;
    END IF;

    -- Decrement available seats
    UPDATE public.rides
    SET available_seats = available_seats - p_seats,
        updated_at = TIMEZONE('utc', NOW())
    WHERE id = p_ride_id;

    -- Create booking
    INSERT INTO public.bookings (
        ride_id,
        passenger_id,
        seats_booked,
        total_price,
        booking_code,
        boarding_pin,
        status
    ) VALUES (
        p_ride_id,
        p_passenger_id,
        p_seats,
        p_total_price,
        p_booking_code,
        p_boarding_pin,
        'confirmed'
    ) RETURNING id INTO v_booking_id;

    RETURN v_booking_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_booking(p_booking_id uuid, p_user_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
    v_ride_id UUID;
    v_seats INTEGER;
    v_passenger_id UUID;
    v_driver_id UUID;
BEGIN
    SELECT b.ride_id, b.seats_booked, b.passenger_id, r.driver_id
    INTO v_ride_id, v_seats, v_passenger_id, v_driver_id
    FROM public.bookings b
    JOIN public.rides r ON b.ride_id = r.id
    WHERE b.id = p_booking_id;

    -- Check if booking belongs to user or driver
    IF p_user_id != v_passenger_id AND p_user_id != v_driver_id THEN
        RAISE EXCEPTION 'Unauthorized to cancel this booking.';
    END IF;

    -- Update booking status
    UPDATE public.bookings
    SET status = 'cancelled',
        updated_at = TIMEZONE('utc', NOW())
    WHERE id = p_booking_id;

    -- Restore seats back to ride
    UPDATE public.rides
    SET available_seats = available_seats + v_seats,
        updated_at = TIMEZONE('utc', NOW())
    WHERE id = v_ride_id;

    RETURN TRUE;
END;
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
BEGIN
  INSERT INTO public.profiles (id, full_name, email, phone)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', 'Passenger'),
    NEW.email,
    NEW.phone
  )
  ON CONFLICT (id) DO UPDATE
  SET phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
      full_name = CASE WHEN EXCLUDED.full_name <> 'Passenger' THEN EXCLUDED.full_name ELSE public.profiles.full_name END,
      updated_at = NOW();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.trg_enforce_france_ride_cost_cap()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.sweep_expired_payment_holds()
 RETURNS integer
 LANGUAGE plpgsql
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.trg_restore_seats_on_cancellation()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF NEW.status = 'cancelled' AND OLD.status != 'cancelled' THEN
        UPDATE public.rides
        SET available_seats = available_seats + OLD.seats_booked
        WHERE id = OLD.ride_id;
    END IF;
    RETURN NEW;
END;
$function$;

CREATE VIEW public."driver_public_profiles" AS  SELECT id,
    user_id,
    verification_status,
    rating,
    trips_completed
   FROM driver_profiles;;

ALTER TABLE public."profiles" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."driver_profiles" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."vehicles" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."bookings" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."reviews" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."rides" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."legal_documents" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."driver_consents" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."carpool_bookings" ENABLE ROW LEVEL SECURITY;

ALTER TABLE public."payments" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can edit own profile" ON public."profiles" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((auth.uid() = id));

CREATE POLICY "Users can insert own profile" ON public."profiles" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((auth.uid() = id));

CREATE POLICY "Public profiles are readable by authenticated users" ON public."profiles" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);

CREATE POLICY "Drivers can submit/update own KYC" ON public."driver_profiles" AS PERMISSIVE FOR ALL TO "authenticated" USING ((auth.uid() = user_id)) WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Drivers can view own KYC details" ON public."driver_profiles" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((auth.uid() = user_id));

CREATE POLICY "Drivers can manage own vehicles" ON public."vehicles" AS PERMISSIVE FOR ALL TO "authenticated" USING ((auth.uid() = driver_id)) WITH CHECK ((auth.uid() = driver_id));

CREATE POLICY "Vehicles are viewable by all authenticated users" ON public."vehicles" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);

CREATE POLICY "Passengers or Drivers can cancel booking" ON public."bookings" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (((auth.uid() = passenger_id) OR (auth.uid() IN ( SELECT rides.driver_id
   FROM rides
  WHERE (rides.id = bookings.ride_id)))));

CREATE POLICY "Passengers can create bookings via authenticated role" ON public."bookings" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((auth.uid() = passenger_id));

CREATE POLICY "Passengers can view own bookings" ON public."bookings" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((auth.uid() = passenger_id) OR (auth.uid() IN ( SELECT rides.driver_id
   FROM rides
  WHERE (rides.id = bookings.ride_id)))));

CREATE POLICY "Passengers can create reviews for completed rides" ON public."reviews" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((auth.uid() = passenger_id));

CREATE POLICY "Reviews are viewable by everyone" ON public."reviews" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);

CREATE POLICY "Drivers can update their own rides" ON public."rides" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((auth.uid() = driver_id));

CREATE POLICY "Authenticated users can insert rides" ON public."rides" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((auth.uid() = driver_id));

CREATE POLICY "Active rides are viewable by anyone" ON public."rides" AS PERMISSIVE FOR SELECT TO PUBLIC USING ((status = 'active'::text));

CREATE POLICY "Drivers can update own rides" ON public."rides" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((auth.uid() = driver_id));

CREATE POLICY "Verified drivers can publish rides" ON public."rides" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((auth.uid() = driver_id));

CREATE POLICY "Active rides are searchable by everyone" ON public."rides" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);

CREATE POLICY "Active legal documents are readable by everyone" ON public."legal_documents" AS PERMISSIVE FOR SELECT TO PUBLIC USING ((is_active = true));

CREATE POLICY "Drivers can view own consent records" ON public."driver_consents" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((auth.uid() = driver_id));

CREATE POLICY "Drivers can insert own consent records" ON public."driver_consents" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((auth.uid() = driver_id));

CREATE POLICY "Users can update own bookings" ON public."carpool_bookings" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((auth.uid() = user_id));

CREATE POLICY "Users can create own bookings" ON public."carpool_bookings" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "Users can view own bookings" ON public."carpool_bookings" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((auth.uid() = user_id));

CREATE POLICY "Users can view own payments" ON public."payments" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((auth.uid())::text = user_id));

CREATE TRIGGER trg_enforce_france_ride_cost_cap BEFORE INSERT OR UPDATE ON rides FOR EACH ROW EXECUTE FUNCTION trg_enforce_france_ride_cost_cap();

CREATE TRIGGER trg_restore_seats_on_cancellation BEFORE UPDATE ON carpool_bookings FOR EACH ROW EXECUTE FUNCTION trg_restore_seats_on_cancellation();

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."bookings" TO "anon";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."bookings" TO "authenticated";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."bookings" TO "service_role";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."carpool_bookings" TO "anon";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."carpool_bookings" TO "authenticated";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."carpool_bookings" TO "service_role";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."driver_consents" TO "anon";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."driver_consents" TO "authenticated";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."driver_consents" TO "service_role";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."driver_profiles" TO "anon";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."driver_profiles" TO "authenticated";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."driver_profiles" TO "service_role";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."driver_public_profiles" TO "authenticated";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."driver_public_profiles" TO "service_role";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."legal_documents" TO "anon";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."legal_documents" TO "authenticated";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."legal_documents" TO "service_role";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."payments" TO "anon";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."payments" TO "authenticated";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."payments" TO "service_role";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."profiles" TO "anon";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."profiles" TO "authenticated";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."profiles" TO "service_role";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."reviews" TO "anon";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."reviews" TO "authenticated";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."reviews" TO "service_role";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."rides" TO "anon";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."rides" TO "authenticated";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."rides" TO "service_role";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."vehicles" TO "anon";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."vehicles" TO "authenticated";

GRANT DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public."vehicles" TO "service_role";

-- Recorded migration 20261124162234 revokes the historical anonymous view grant.

GRANT SELECT ON TABLE public.driver_public_profiles TO anon;
