/**
 * NEXORA RIDE — Production Carpool Service (France & India Compliant)
 *
 * Rules:
 * 1. Single Source of Truth: Supabase tables (rides, carpool_bookings). AsyncStorage only caches.
 * 2. France: Code des transports L3132-1 cost-sharing carpool only (<= 0.20 EUR/km).
 *    - Passenger pays 10% advance online upon booking (NEXORA service fee).
 *    - Remaining 90% is paid directly to driver in person after the ride.
 *    - No 100% full online payment option, no priority bump, no local booking credits.
 * 3. India: 100% Free Community Cost-Sharing (0% fee, no advance payment).
 * 4. Zero fake ratings: hide ratings until a real review exists.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, isSupabaseConfigured } from '@/services/supabaseClient';
import { authService } from '@/services/authService';
import { dbService } from '@/services/dbService';
import { countryService } from '@/services/countryService';
import {
  formatRideDuration,
  generateUUID,
  normalizeRideDepartureTime,
  normalizeRideMetrics,
} from '@/utils/validation';
import type {
  CarpoolRide,
  CarpoolTicket,
  PublishRideInput,
  ChatMessage,
} from '@/models/carpool';

const STORAGE_CARPOOL_RIDES = '@nexora_carpool_published_rides_real';
const STORAGE_CARPOOL_BOOKING_IDEMPOTENCY = '@nexora_carpool_booking_idempotency_v1';

async function getStableBookingIdempotencyKey(
  userId: string,
  rideId: string,
  seatsCount: number
): Promise<{ storageKey: string; value: string }> {
  const storageKey = `${STORAGE_CARPOOL_BOOKING_IDEMPOTENCY}:${userId}:${rideId}:${seatsCount}`;
  try {
    const existing = await AsyncStorage.getItem(storageKey);
    if (existing && existing.length <= 128) {
      return { storageKey, value: existing };
    }
    const value = generateUUID();
    await AsyncStorage.setItem(storageKey, value);
    return { storageKey, value };
  } catch {
    // Do not silently downgrade to a random key: that would make a network
    // retry capable of creating a duplicate booking.
    throw new Error('Booking retry protection is unavailable. Please try again.');
  }
}

export class CarpoolService {
  /** Resolves verified auth session token from Supabase Auth or persistent local session */
  static async getAuthToken(): Promise<string | undefined> {
    try {
      if (isSupabaseConfigured()) {
        const { data } = await supabase.auth.getSession();
        return data.session?.access_token;
      }
      if (process.env.EXPO_PUBLIC_APP_ENV !== 'development' && process.env.EXPO_PUBLIC_APP_ENV !== 'test') return undefined;
      const localToken = await AsyncStorage.getItem('@nexora_auth_session_token');
      return localToken || undefined;
    } catch {
      return undefined;
    }
  }

  /** Initialize rides */
  static async init(): Promise<void> {
    // No-op in production.
  }

  /**
   * Get all active published rides from Supabase (source of truth) with offline cache fallback
   */
  static async getAllRides(
    requireLiveResult = false,
    search?: { date?: string; seats: number }
  ): Promise<CarpoolRide[]> {
    const ridesMap = new Map<string, CarpoolRide>();
    const activeCountry = await countryService.getActiveCountry();

    // 1. Fetch live published rides from Supabase
    if (isSupabaseConfigured()) {
      try {
        const pageSize = 200;
        for (let offset = 0; ; offset += pageSize) {
          let query = supabase
            .from('rides')
            .select('*')
            .eq('status', 'active')
            .eq('country_code', activeCountry);
          if (search) {
            query = query.gte('available_seats', search.seats);
            if (search.date) query = query.eq('departure_date', search.date);
          }
          const { data, error } = await query
            .order('created_at', { ascending: false })
            .order('id')
            .range(offset, offset + pageSize - 1);
          if (error || !data) throw new Error('Unable to load rides.');
          for (const raw of data) {
            const ride = mapServerRide(raw);
            ridesMap.set(ride.id, ride);
          }
          if (data.length < pageSize) break;
        }

        const rides = Array.from(ridesMap.values());
        if (!search) {
          try {
            await AsyncStorage.setItem(STORAGE_CARPOOL_RIDES, JSON.stringify(rides));
          } catch {
            // A local cache write must not invalidate a successful live response.
          }
        }
        return rides;
      } catch {
        // Strict search callers distinguish a failed live request from zero matches.
      }
      if (requireLiveResult) throw new Error('Ride search is temporarily unavailable.');
    }

    // Do not show stale inventory as currently bookable after a hosted query failure.
    if (isSupabaseConfigured()) return [];
    if (requireLiveResult && !['development', 'test'].includes(process.env.EXPO_PUBLIC_APP_ENV || '')) {
      throw new Error('Ride search is not configured.');
    }
    // Local cache is only available for explicit development/test builds.
    if (ridesMap.size === 0 && (process.env.EXPO_PUBLIC_APP_ENV === 'development' || process.env.EXPO_PUBLIC_APP_ENV === 'test')) {
      try {
        const stored = await AsyncStorage.getItem(STORAGE_CARPOOL_RIDES);
        if (stored) {
          const localRides = JSON.parse(stored) as CarpoolRide[];
          if (Array.isArray(localRides)) {
            for (const lr of localRides) {
              if (lr.country === activeCountry) {
                ridesMap.set(lr.id, lr);
              }
            }
          }
        }
      } catch {
        // Ignore
      }
    }

    return Array.from(ridesMap.values());
  }

  /**
   * Search carpool rides with real country isolation.
   */
  static async searchRides(
    originQuery: string,
    destinationQuery: string,
    targetDate?: string,
    requiredSeats: number = 1,
    timeFilter?: 'all' | 'morning' | 'afternoon' | 'evening'
  ): Promise<CarpoolRide[]> {
    const origClean = originQuery.trim().toLowerCase();
    const destClean = destinationQuery.trim().toLowerCase();

    if (!origClean && !destClean) return [];

    const activeCountry = await countryService.getActiveCountry();
    const all = await this.getAllRides(true, { date: targetDate, seats: requiredSeats });
    return all.filter((ride) => {
      // Country isolation: only return rides in the active country
      const rideCountry = ride.country || (ride.currency === 'EUR' ? 'FR' : 'IN');
      if (rideCountry !== activeCountry) return false;

      if (ride.availableSeats < requiredSeats) return false;
      if (ride.status !== 'active') return false;

      // Date match if specified
      if (targetDate && ride.date && ride.date !== targetDate) {
        return false;
      }

      // Time of day filter
      if (timeFilter && timeFilter !== 'all') {
        const hour = parseInt(ride.departureTime.split(':')[0], 10);
        const meridiem = /\b(AM|PM)\b/i.exec(ride.departureTime)?.[1].toUpperCase();
        const hour24 = meridiem ? (hour % 12) + (meridiem === 'PM' ? 12 : 0) : hour;
        if (!Number.isFinite(hour24) || hour24 < 0 || hour24 > 23) return false;

        if (timeFilter === 'morning' && (hour24 < 6 || hour24 >= 12)) return false;
        if (timeFilter === 'afternoon' && (hour24 < 12 || hour24 >= 18)) return false;
        if (timeFilter === 'evening' && hour24 < 18) return false;
      }

      const originMatch =
        !origClean ||
        ride.origin.city.toLowerCase().includes(origClean) ||
        ride.origin.spot.toLowerCase().includes(origClean);

      const destMatch =
        !destClean ||
        ride.destination.city.toLowerCase().includes(destClean) ||
        ride.destination.spot.toLowerCase().includes(destClean);

      return originMatch && destMatch;
    });
  }

  /** Get single ride by ID */
  static async getRideById(rideId: string): Promise<CarpoolRide | null> {
    if (isSupabaseConfigured()) {
      const activeCountry = await countryService.getActiveCountry();
      const { data, error } = await supabase
        .from('rides')
        .select('*')
        .eq('id', rideId)
        .eq('status', 'active')
        .eq('country_code', activeCountry)
        .maybeSingle();
      if (error) throw new Error('Unable to load ride details.');
      return data ? mapServerRide(data) : null;
    }
    const all = await this.getAllRides();
    return all.find((r) => r.id === rideId) || null;
  }

  /**
   * Publish a new carpool ride:
   * - France: Enforces Code des transports L3132-1 (max 0.20 EUR / km). Persists to Supabase `rides`.
   * - India: Free community cost-sharing. Persists to Supabase `rides`.
   */
  static async publishRide(input: PublishRideInput): Promise<CarpoolRide> {
    const user = await authService.getCurrentUser();
    const activeCountry = await countryService.getActiveCountry();
    if (!user || user.country !== activeCountry || (input.country && input.country !== activeCountry) ||
        (input.currency && input.currency !== (activeCountry === 'FR' ? 'EUR' : 'INR'))) {
      throw new Error('Account, route market and currency must match.');
    }
    // France cannot publish through the legacy client-authored distance and payment flow.
    // Re-enable only via the reviewed server-side route, cost-sharing and Connect workflow.
    if (activeCountry === 'FR') throw new Error('La publication de trajets en France n’est pas encore ouverte.');
    const departureTime = normalizeRideDepartureTime(input.departureTime);
    if (departureTime === null) throw new Error('Enter a valid departure time such as 07:00 AM or 19:00.');
    const isFrance = (input.country || activeCountry) === 'FR' || input.currency === 'EUR';
    const country = isFrance ? 'FR' : 'IN';
    const currency = isFrance ? 'EUR' : 'INR';

    const { distanceKm, durationMin } = normalizeRideMetrics(input.distanceKm, input.durationMin);

    // France Price Cap Enforcement (Code des transports L3132-1)
    if (isFrance) {
      const maxAllowed = Math.round(distanceKm * 0.20 * 100) / 100;
      if (input.pricePerSeat > maxAllowed) {
        throw new Error(
          `Le prix par place (${input.pricePerSeat.toFixed(2)} €) dépasse le plafond de partage de frais configuré par YANA. Le maximum autorisé pour ce trajet de ${Math.round(distanceKm)} km est de ${maxAllowed.toFixed(2)} €.`
        );
      }
    }

    const price = input.pricePerSeat;
    let platformCommission: number | undefined;
    let driverPayout: number | undefined;
    let fuelShare = 0;
    let tollShare = 0;
    let platformSafetyFee = 0;

    if (isFrance) {
      platformCommission = Math.round(price * 0.10 * 100) / 100; // 10% Advance fee
      driverPayout = Math.round((price - platformCommission) * 100) / 100; // 90% direct to driver
      platformSafetyFee = platformCommission;
    } else {
      fuelShare = Math.round(price * 0.78);
      tollShare = Math.max(0, price - fuelShare);
      platformSafetyFee = 0;
      platformCommission = 0;
      driverPayout = price;
    }

    const durationStr = formatRideDuration(durationMin);

    if (!isSupabaseConfigured() || !user) {
      throw new Error('Connectez-vous et réessayez lorsque le service est disponible.');
    }

    let createdRideId: string | undefined;

    // 1. Insert into Supabase `rides` table as primary source of truth
    try {
        const { data, error } = await supabase.from('rides').insert([
          {
            driver_id: user.id,
            origin_city: input.originCity,
            origin_spot: input.originSpot || `${input.originCity} Central`,
            destination_city: input.destinationCity,
            destination_spot: input.destinationSpot || `${input.destinationCity} Drop Point`,
            stopovers: input.stopovers || [],
            departure_date: input.date,
            departure_time: departureTime,
            price_per_seat: price,
            total_seats: input.seatsAvailable,
            available_seats: input.seatsAvailable,
            country_code: country,
            currency,
            distance_km: distanceKm,
            duration_min: durationMin,
            amenities: {
              ac: input.ac,
              maxTwoInBack: input.maxTwoInBack,
              luggage: input.luggageSize,
              ladiesOnly: false,
            },
            is_instant_booking: input.instantBooking,
            notes: input.notes || '',
            status: 'active',
          },
        ]).select().maybeSingle();

      if (!error && data) {
        createdRideId = data.id;
      } else {
        throw new Error(error?.message || 'Erreur lors de la publication du trajet sur le serveur.');
      }
    } catch (err: any) {
      throw new Error(err?.message || 'Impossible de publier ce trajet. Aucun trajet local n’a été créé.');
    }

    if (!createdRideId) throw new Error('Le serveur n’a pas confirmé la publication du trajet.');

    const newRide: CarpoolRide = {
      id: createdRideId,
      driver: {
        id: user?.id || 'usr-driver',
        name: user?.fullName || (isFrance ? 'Conducteur' : 'Host'),
        rating: null,
        reviewCount: 0,
        isIdVerified: false,
        isPhoneVerified: false,
        isEmailVerified: false,
        isBackgroundChecked: false,
        memberSince: '—',
        miniBio: isFrance ? 'Conducteur certifié sur NEXORA RIDE France.' : 'Verified carpool host on NEXORA RIDE.',
        tripsCompleted: 0,
      },
      origin: {
        city: input.originCity,
        spot: input.originSpot || `${input.originCity} Central`,
        address: `${input.originSpot || input.originCity}, ${isFrance ? 'France' : 'India'}`,
      },
      destination: {
        city: input.destinationCity,
        spot: input.destinationSpot || `${input.destinationCity} Drop Point`,
        address: `${input.destinationSpot || input.destinationCity}, ${isFrance ? 'France' : 'India'}`,
      },
      stopovers: input.stopovers || [],
      date: input.date,
      departureTime,
      arrivalTime: 'Estimated on arrival',
      duration: durationStr,
      distanceKm,
      totalSeats: input.seatsAvailable,
      availableSeats: input.seatsAvailable,
      pricePerSeat: price,
      currency,
      country,
      priceBreakdown: {
        fuelShare,
        tollShare,
        platformSafetyFee,
        totalPerSeat: price,
        co2SavedKg: Math.round(distanceKm * 0.12 * 10) / 10,
        platformCommission,
        driverPayout,
      },
      car: {
        make: input.carMake || (isFrance ? 'Véhicule vérifié' : 'Private Car'),
        model: input.carModel || '',
        color: input.carColor || 'White',
        year: 2024,
        fuelType: 'Petrol',
      },
      amenities: {
        ac: input.ac,
        maxTwoInBack: input.maxTwoInBack,
        luggageSize: input.luggageSize,
        smokingAllowed: input.smokingAllowed,
        petsAllowed: input.petsAllowed,
        chargingPorts: true,
        musicAllowed: true,
      },
      isInstantBooking: input.instantBooking,
      passengers: [],
      notes: input.notes,
      status: 'active',
      createdAt: new Date().toISOString(),
    };

    // Cache locally
    try {
      const stored = await AsyncStorage.getItem(STORAGE_CARPOOL_RIDES);
      const existing = stored ? (JSON.parse(stored) as CarpoolRide[]) : [];
      await AsyncStorage.setItem(STORAGE_CARPOOL_RIDES, JSON.stringify([newRide, ...existing]));
    } catch {
      // Ignore
    }

    return newRide;
  }

  /**
   * Book seats in a carpool ride:
   * - France: 10% advance online fee (NEXORA service fee). Remaining 90% balance directly to driver.
   * - India: 100% free community cost sharing.
   */
  static async bookRide(
    rideId: string,
    seatsCount: number,
    passengerName: string,
    passengerPhone: string,
    userId?: string
  ): Promise<CarpoolTicket> {
    const all = await this.getAllRides();
    const targetRide = all.find((r) => r.id === rideId);
    if (!targetRide) {
      throw new Error('Carpool ride not found');
    }

    if (targetRide.availableSeats < seatsCount) {
      throw new Error(`Seulement ${targetRide.availableSeats} place(s) disponible(s).`);
    }

    const isFrance = targetRide.country === 'FR' || targetRide.currency === 'EUR';
    const authenticatedUser = await authService.getCurrentUser();
    const effectiveUserId = userId || authenticatedUser?.id;
    if (!effectiveUserId || !authenticatedUser) {
      throw new Error('Connectez-vous avant de réserver une place.');
    }
    if (isFrance && !authenticatedUser.isPhoneVerified) {
      throw new Error('France bookings require a verified mobile number.');
    }
    const contact = authenticatedUser.contactPhone;
    if (!contact || !/^\+(91[6-9]\d{9}|33[67]\d{8})$/.test(contact) || passengerPhone !== contact) {
      throw new Error('Save a valid mobile contact number before booking.');
    }
    if (userId && userId !== authenticatedUser.id) {
      throw new Error('Le compte de réservation ne correspond pas à la session active.');
    }
    const bookingIdempotency = await getStableBookingIdempotencyKey(
      effectiveUserId,
      rideId,
      seatsCount
    );
    let totalAmount = roundToCents(targetRide.pricePerSeat * seatsCount);

    let advanceAmountPaid = 0;
    let remainingAmountDue = totalAmount;
    let platformCommission = 0;
    let driverPayout = totalAmount;
    let bookingStatus: CarpoolTicket['status'] = 'confirmed';
    let stripeClientSecret: string | undefined;
    let stripePaymentIntentId: string | undefined;
    let stripeCheckoutUrl: string | undefined;
    let expiresAt: string | undefined;

    let bookingCode: string | undefined;
    let boardingPin: string | undefined;
    let bookingId: string | undefined;

    if (isFrance) {
      // 10% advance platform fee, 90% balance to driver in person
      advanceAmountPaid = roundToCents(totalAmount * 0.10);
      remainingAmountDue = roundToCents(totalAmount - advanceAmountPaid);
      platformCommission = advanceAmountPaid;
      driverPayout = remainingAmountDue;
      bookingStatus = 'pending_payment'; // Held pending Stripe payment confirmation

      // The server is the sole source of France payment-hold state.
      const authToken = await CarpoolService.getAuthToken();
      const backendUrl = process.env.EXPO_PUBLIC_BACKEND_URL;
      if (!backendUrl || !authToken) {
        throw new Error('Le service de paiement France n’est pas configuré.');
      }
      try {
        const res = await fetch(`${backendUrl}/api/v1/france/carpool/book`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
            'Idempotency-Key': bookingIdempotency.value,
          },
          body: JSON.stringify({
            ride_id: rideId,
            seats_booked: seatsCount,
            passenger_name: passengerName,
            passenger_phone: passengerPhone,
          }),
        });

        const json = await res.json();
        if (!res.ok || !json.booking_id || !json.booking_code || !json.boarding_pin) {
          throw new Error(json.detail || 'La réservation France n’a pas été confirmée par le serveur.');
        }
        stripeClientSecret = json.stripe_client_secret;
        stripePaymentIntentId = json.stripe_payment_intent_id;
        stripeCheckoutUrl = json.stripe_checkout_url;
        bookingId = json.booking_id;
        bookingCode = json.booking_code;
        boardingPin = json.boarding_pin;
        expiresAt = json.expires_at;
      } catch (error: any) {
        throw new Error(error?.message || 'Impossible de créer une réservation France sécurisée.');
      }
    } else {
      if (!isSupabaseConfigured()) {
        throw new Error('Le service de réservation Inde n’est pas configuré.');
      }
      const persisted = await dbService.createBooking({
        rideId,
        userId: effectiveUserId,
        bookingCode: '',
        boardingPin: '',
        passengerName,
        passengerPhone,
        seatsBooked: seatsCount,
        totalAmount,
        status: 'confirmed',
      }, bookingIdempotency.value);
      totalAmount = persisted.totalAmount;
      remainingAmountDue = totalAmount;
      driverPayout = totalAmount;
      bookingStatus = persisted.status;
      bookingId = persisted.id;
      bookingCode = persisted.bookingCode;
      boardingPin = persisted.boardingPin;
    }

    if (!bookingId || !bookingCode || !boardingPin) {
      throw new Error('Le serveur n’a pas confirmé la réservation.');
    }

    const ticket: CarpoolTicket = {
      bookingId,
      bookingCode,
      boardingPin,
      rideId,
      passengerId: effectiveUserId,
      passengerName,
      passengerPhone,
      seatsBooked: seatsCount,
      totalAmount,
      currency: targetRide.currency,
      country: targetRide.country,
      status: bookingStatus,
      paymentType: isFrance ? 'advance_10_percent' : undefined,
      paymentStatus: isFrance ? 'unpaid' : 'free_community',
      advanceAmountPaid,
      remainingAmountDue,
      platformCommission,
      driverPayout,
      stripePaymentIntentId,
      stripeClientSecret,
      stripeCheckoutUrl,
      expiresAt,
      bookedAt: new Date().toISOString(),
      // Do not leak boarding credentials to an unaffiliated QR-code generator.
      qrCodeUrl: '',
      ride: targetRide,
    };

    // Server acknowledgement must not be replaced by a local storage failure.
    try { await AsyncStorage.removeItem(bookingIdempotency.storageKey); } catch {
      // Retaining the retry key preserves idempotency.
    }

    return ticket;
  }

  /** Authoritative booking history from the owner-protected database rows. */
  static async getMyBookings(): Promise<CarpoolTicket[]> {
    const user = await authService.getCurrentUser();
    if (!user || !isSupabaseConfigured()) return [];
    const { data, error } = await supabase.from('carpool_bookings')
      .select('id,ride_id,user_id,booking_code,boarding_pin,passenger_name,passenger_phone,seats_booked,total_amount,advance_amount,remaining_due,platform_fee,country_code,payment_status,status,created_at,expires_at,rides!carpool_bookings_ride_id_fkey(*)')
      .eq('user_id', user.id)
      .eq('country_code', user.country || 'IN')
      .order('created_at', { ascending: false });
    if (error || !Array.isArray(data)) throw new Error('Unable to load bookings. Please retry.');
    return data.map((row: any): CarpoolTicket => {
      const raw = Array.isArray(row.rides) ? row.rides[0] : row.rides;
      if (!raw || row.user_id !== user.id || raw.country_code !== row.country_code) {
        throw new Error('Booking details are unavailable. Please retry.');
      }
      const ride = mapServerRide(raw);
      return {
        bookingId: row.id, bookingCode: row.booking_code, boardingPin: row.boarding_pin || '',
        rideId: row.ride_id, passengerId: row.user_id, passengerName: row.passenger_name || '',
        passengerPhone: row.passenger_phone || '', seatsBooked: row.seats_booked,
        totalAmount: Number(row.total_amount), currency: ride.currency, country: ride.country,
        status: row.status, paymentStatus: row.payment_status,
        advanceAmountPaid: Number(row.advance_amount || 0), remainingAmountDue: Number(row.remaining_due || 0),
        platformCommission: Number(row.platform_fee || 0),
        expiresAt: row.expires_at || undefined, bookedAt: row.created_at, qrCodeUrl: '', ride,
      };
    });
  }

  /** The RPC only returns contacts to the verified driver of the confirmed ride. */
  static async getPassengerContacts(rideId: string): Promise<{ booking_id: string; passenger_name: string; passenger_phone: string; phone_verified: boolean; seats_booked: number }[]> {
    if (!isSupabaseConfigured()) throw new Error('Passenger contacts unavailable.');
    const { data, error } = await supabase.rpc('get_confirmed_ride_passenger_contacts', { p_ride_id: rideId });
    if (error || !Array.isArray(data)) throw new Error('Unable to load passenger contacts.');
    return data;
  }

  /** Get all rides published by the user */
  static async getMyPublishedRides(): Promise<CarpoolRide[]> {
    const user = await authService.getCurrentUser();
    if (!user) return [];
    if (isSupabaseConfigured()) {
      const activeCountry = await countryService.getActiveCountry();
      if (user.country !== activeCountry) return [];
      const rides = new Map<string, CarpoolRide>();
      const pageSize = 200;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await supabase
          .from('rides')
          .select('*')
          .eq('driver_id', user.id)
          .eq('country_code', activeCountry)
          .order('created_at', { ascending: false })
          .order('id')
          .range(offset, offset + pageSize - 1);
        if (error || !data) throw new Error('Unable to load your published rides.');
        for (const raw of data) {
          const ride = mapServerRide(raw);
          rides.set(ride.id, ride);
        }
        if (data.length < pageSize) return Array.from(rides.values());
      }
    }
    const all = await this.getAllRides();
    return all.filter((r) => r.driver.id === user.id);
  }

  /**
   * Cancel a booked ticket:
   * - France: >=24h before departure gets full Stripe advance refund. <24h is non-refundable.
   * - India: Community cost-share cancelled, seats released.
   */
  static async cancelBooking(bookingId: string): Promise<{ success: boolean; refundStatus?: string; message?: string }> {
    let tickets: CarpoolTicket[];
    try { tickets = await this.getMyBookings(); } catch { return { success: false, message: 'Unable to verify booking. Please retry.' }; }
    const ticketIndex = tickets.findIndex((t) => t.bookingId === bookingId);
    if (ticketIndex === -1) return { success: false, message: 'Ticket not found' };

    const ticket = tickets[ticketIndex];
    const isFrance = ticket.country === 'FR' || ticket.currency === 'EUR';

    // The server/database must acknowledge the state transition before the
    // local cache changes. Otherwise a transient network failure falsely tells
    // the passenger the seat was released while the server still holds it.
    if (isFrance) {
      try {
        const authToken = await CarpoolService.getAuthToken();
        const backendUrl = process.env.EXPO_PUBLIC_BACKEND_URL;
        if (!backendUrl || !authToken) {
          return { success: false, message: 'Le service de réservation France n’est pas disponible.' };
        }
        const res = await fetch(`${backendUrl}/api/v1/france/carpool/cancel`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ booking_id: bookingId, reason: 'Passenger cancelled from app' }),
        });
        if (res.ok) {
          const json = await res.json();
          ticket.status = 'cancelled';
          tickets[ticketIndex] = ticket;
          return { success: true, refundStatus: json.refund_status, message: json.message };
        }
        const json = await res.json().catch(() => ({}));
        return { success: false, message: json.detail || 'La réservation France n’a pas été annulée.' };
      } catch (error: any) {
        return { success: false, message: error?.message || 'Impossible de joindre le service d’annulation.' };
      }
    }

    try {
      const user = await authService.getCurrentUser();
      if (!user) return { success: false, message: 'Sign in before cancelling your booking.' };
      const cancelled = await dbService.cancelIndiaCommunityBooking(bookingId, user.id);
      ticket.status = cancelled.status as CarpoolTicket['status'];
      tickets[ticketIndex] = ticket;
      return { success: true, message: 'Your booking has been cancelled.' };
    } catch (error: any) {
      return { success: false, message: error?.message || 'Unable to cancel your booking.' };
    }
  }

  /**
   * Confirm passenger boarding via 4-digit PIN (Driver only).
   */
  static async confirmBoarding(bookingId: string, boardingPin: string): Promise<{ success: boolean; remainingDue: number; message: string }> {
    try {
      const authToken = await CarpoolService.getAuthToken();
      const backendUrl = process.env.EXPO_PUBLIC_BACKEND_URL?.trim();
      if (!backendUrl) {
        return { success: false, remainingDue: 0, message: 'Backend service is not configured.' };
      }
      const res = await fetch(`${backendUrl}/api/v1/france/carpool/board`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({ booking_id: bookingId, boarding_pin: boardingPin }),
      });

      if (res.ok) {
        const json = await res.json();
        return {
          success: true,
          remainingDue: json.remaining_due_to_collect,
          message: json.message,
        };
      }
      const err = await res.json();
      return { success: false, remainingDue: 0, message: err.detail || 'Erreur lors de la validation du code PIN.' };
    } catch {
      return { success: false, remainingDue: 0, message: 'Impossible de joindre le serveur de validation.' };
    }
  }

  /** Messaging has no authenticated server implementation yet. */
  static async getChatMessages(_rideId: string): Promise<ChatMessage[]> {
    return [];
  }

  static async sendMessage(
    _rideId: string,
    _text: string
  ): Promise<{ userMessage: ChatMessage; replyMessage?: ChatMessage }> {
    throw new Error('Driver messaging is not available yet. No message was sent.');
  }
}

// Map only information available from the server row.
function mapServerRide(raw: any): CarpoolRide {
  const price = Number(raw.price_per_seat) || 0;
  const countryCode = (raw.country_code || (raw.currency === 'EUR' ? 'FR' : 'IN')) as 'IN' | 'FR';
  const isFrance = countryCode === 'FR' || raw.currency === 'EUR';
  const currency = isFrance ? 'EUR' : 'INR';

  const { distanceKm, durationMin } = normalizeRideMetrics(Number(raw.distance_km), Number(raw.duration_min));
  const duration = formatRideDuration(durationMin);

  let fuelShare = 0;
  let tollShare = 0;
  let platformSafetyFee = 0;
  let platformCommission: number | undefined;
  let driverPayout: number | undefined;

  if (isFrance) {
    // France Model: 10% Advance service fee, 90% direct to driver in person
    platformCommission = Math.round(price * 0.10 * 100) / 100;
    driverPayout = Math.round((price - platformCommission) * 100) / 100;
    platformSafetyFee = platformCommission;
  } else {
    // India Model: 100% Free Community Cost-Sharing
    fuelShare = Math.round(price * 0.78);
    tollShare = Math.max(0, price - fuelShare);
    platformSafetyFee = 0;
    platformCommission = 0;
    driverPayout = price;
  }

  const driverData = raw.drivers || {};
  const driverName = driverData.full_name || raw.driver_name || (isFrance ? 'Conducteur' : 'Carpool host');
  const isVerified = driverData.verification_status === 'approved' || Boolean(raw.is_id_verified);

  return {
    id: raw.id,
    driver: {
      id: raw.driver_id,
      name: driverName,
      rating: raw.driver_rating ?? null, // Real rating only; null if no reviews yet
      reviewCount: raw.driver_review_count ?? 0,
      isIdVerified: isVerified,
      isPhoneVerified: Boolean(driverData.phone_verified_at),
      isEmailVerified: Boolean(driverData.email_verified_at),
      isBackgroundChecked: false,
      memberSince: raw.created_at ? new Date(raw.created_at).getFullYear().toString() : '—',
      miniBio: isFrance ? 'Membre NEXORA RIDE France.' : 'NEXORA RIDE carpool host.',
      tripsCompleted: raw.driver_trips_completed ?? 0,
    },
    origin: {
      city: raw.origin_city,
      spot: raw.origin_spot,
      address: `${raw.origin_spot}, ${raw.origin_city}`,
    },
    destination: {
      city: raw.destination_city,
      spot: raw.destination_spot,
      address: `${raw.destination_spot}, ${raw.destination_city}`,
    },
    stopovers: Array.isArray(raw.stopovers) ? raw.stopovers : [],
    date: raw.departure_date,
    departureTime: raw.departure_time,
    arrivalTime: raw.arrival_time || 'Estimated on arrival',
    duration,
    distanceKm,
    totalSeats: raw.total_seats ?? 0,
    availableSeats: raw.available_seats ?? 0,
    pricePerSeat: price,
    currency,
    country: countryCode,
    priceBreakdown: {
      fuelShare,
      tollShare,
      platformSafetyFee,
      totalPerSeat: price,
      co2SavedKg: Math.round(distanceKm * 0.12 * 10) / 10,
      platformCommission,
      driverPayout,
    },
    car: {
      make: driverData.vehicle_make || raw.car_make || (isFrance ? 'Véhicule vérifié' : 'Private Car'),
      model: driverData.vehicle_model || raw.car_model || '',
      color: driverData.vehicle_color || raw.car_color || 'Not specified',
      year: driverData.vehicle_year || undefined,
      
    },
    amenities: {
      ac: raw.amenities?.ac ?? false,
      maxTwoInBack: raw.amenities?.maxTwoInBack ?? false,
      luggageSize: raw.amenities?.luggage ?? 'medium',
      smokingAllowed: false,
      petsAllowed: false,
      ladiesOnly: raw.amenities?.ladiesOnly ?? false,
      chargingPorts: false,
      musicAllowed: false,
    },
    isInstantBooking: raw.is_instant_booking ?? false,
    passengers: [],
    notes: raw.notes || '',
    status: raw.status || 'active',
    createdAt: raw.created_at,
  };
}

function roundToCents(amount: number): number {
  return Math.round(amount * 100) / 100;
}


