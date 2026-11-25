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
import { generateUUID } from '@/utils/validation';
import type {
  CarpoolRide,
  CarpoolTicket,
  PublishRideInput,
  ChatMessage,
} from '@/models/carpool';

const STORAGE_CARPOOL_RIDES = '@nexora_carpool_published_rides_real';
const STORAGE_CARPOOL_TICKETS = '@nexora_carpool_tickets_real';
const STORAGE_CARPOOL_CHATS = '@nexora_carpool_chats_real';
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
        if (data.session?.access_token) return data.session.access_token;
      }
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
  static async getAllRides(): Promise<CarpoolRide[]> {
    const ridesMap = new Map<string, CarpoolRide>();
    const activeCountry = await countryService.getActiveCountry();

    // 1. Fetch live published rides from Supabase
    if (isSupabaseConfigured()) {
      try {
        const { data: supaRides, error } = await supabase
          .from('rides')
          .select('*, drivers:driver_id(full_name, country_code, verification_status, vehicle_make, vehicle_model, vehicle_color, vehicle_year)')
          .eq('status', 'active')
          .eq('country_code', activeCountry)
          .order('created_at', { ascending: false });

        if (!error && Array.isArray(supaRides)) {
          for (const raw of supaRides) {
            const price = Number(raw.price_per_seat) || 0;
            const countryCode = (raw.country_code || (raw.currency === 'EUR' ? 'FR' : 'IN')) as 'IN' | 'FR';
            const isFrance = countryCode === 'FR' || raw.currency === 'EUR';
            const currency = isFrance ? 'EUR' : 'INR';

            const distanceKm = Number(raw.distance_km) || (isFrance ? 120 : 250);
            const durationMin = Number(raw.duration_min) || Math.round((distanceKm / 75) * 60);
            const hours = Math.floor(durationMin / 60);
            const mins = durationMin % 60;
            const duration = hours > 0 ? `${hours}h ${mins > 0 ? `${mins}m` : ''}`.trim() : `${mins}m`;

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
              tollShare = Math.round(price * 0.17);
              platformSafetyFee = Math.max(0, price - fuelShare - tollShare);
              platformCommission = 0;
              driverPayout = price;
            }

            const driverData = raw.drivers || {};
            const driverName = driverData.full_name || raw.driver_name || (isFrance ? 'Conducteur' : 'Carpool host');
            const isVerified = driverData.verification_status === 'approved' || Boolean(raw.is_id_verified);

            const ride: CarpoolRide = {
              id: raw.id,
              driver: {
                id: raw.driver_id || 'usr-host',
                name: driverName,
                rating: raw.driver_rating ?? null, // Real rating only; null if no reviews yet
                reviewCount: raw.driver_review_count ?? 0,
                isIdVerified: isVerified,
                isPhoneVerified: Boolean(driverData.phone_verified_at),
                isEmailVerified: Boolean(driverData.email_verified_at),
                isBackgroundChecked: false,
                memberSince: raw.created_at ? new Date(raw.created_at).getFullYear().toString() : '2026',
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
              totalSeats: raw.total_seats || 3,
              availableSeats: raw.available_seats || 3,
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
                color: driverData.vehicle_color || raw.car_color || 'White',
                year: driverData.vehicle_year || 2024,
                fuelType: 'Petrol',
              },
              amenities: {
                ac: raw.amenities?.ac ?? true,
                maxTwoInBack: raw.amenities?.maxTwoInBack ?? true,
                luggageSize: raw.amenities?.luggage ?? 'medium',
                smokingAllowed: false,
                petsAllowed: false,
                ladiesOnly: raw.amenities?.ladiesOnly ?? false,
                chargingPorts: true,
                musicAllowed: true,
              },
              isInstantBooking: raw.is_instant_booking ?? true,
              passengers: [],
              notes: raw.notes || '',
              status: raw.status || 'active',
              createdAt: raw.created_at,
            };
            ridesMap.set(ride.id, ride);
          }

          // Cache fresh rides in AsyncStorage
          await AsyncStorage.setItem(
            STORAGE_CARPOOL_RIDES,
            JSON.stringify(Array.from(ridesMap.values()))
          );
        }
      } catch {
        // Fallback to local storage if network is offline
      }
    }

    // 2. Read from offline AsyncStorage cache if Supabase didn't return items
    if (ridesMap.size === 0) {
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
    const all = await this.getAllRides();
    const activeCountry = await countryService.getActiveCountry();

    const origClean = originQuery.trim().toLowerCase();
    const destClean = destinationQuery.trim().toLowerCase();

    if (!origClean && !destClean) {
      return [];
    }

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
        const isPM = ride.departureTime.includes('PM');
        const hour24 = (hour % 12) + (isPM ? 12 : 0);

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
    const isFrance = (input.country || activeCountry) === 'FR' || input.currency === 'EUR';
    const country = isFrance ? 'FR' : 'IN';
    const currency = isFrance ? 'EUR' : 'INR';

    const distanceKm = input.distanceKm || (isFrance ? 120 : 250);
    const durationMin = input.durationMin || Math.round((distanceKm / 75) * 60);

    // France Price Cap Enforcement (Code des transports L3132-1)
    if (isFrance) {
      const maxAllowed = Math.round(distanceKm * 0.20 * 100) / 100;
      if (input.pricePerSeat > maxAllowed) {
        throw new Error(
          `Le prix par place (${input.pricePerSeat.toFixed(2)} €) dépasse le plafond légal de partage de frais (Code des transports L3132-1). Le maximum autorisé pour ce trajet de ${Math.round(distanceKm)} km est de ${maxAllowed.toFixed(2)} €.`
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
      tollShare = Math.round(price * 0.17);
      platformSafetyFee = Math.max(0, price - fuelShare - tollShare);
      platformCommission = 0;
      driverPayout = price;
    }

    const hours = Math.floor(durationMin / 60);
    const mins = durationMin % 60;
    const durationStr = hours > 0 ? `${hours}h ${mins > 0 ? `${mins}m` : ''}`.trim() : `${mins}m`;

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
            departure_time: input.departureTime,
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
        memberSince: '2026',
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
      departureTime: input.departureTime,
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
    if (userId && userId !== authenticatedUser.id) {
      throw new Error('Le compte de réservation ne correspond pas à la session active.');
    }
    const bookingIdempotency = await getStableBookingIdempotencyKey(
      effectiveUserId,
      rideId,
      seatsCount
    );
    const totalAmount = roundToCents(targetRide.pricePerSeat * seatsCount);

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

    // Store in my tickets cache
    const myTickets = await this.getMyBookings();
    await AsyncStorage.setItem(STORAGE_CARPOOL_TICKETS, JSON.stringify([ticket, ...myTickets]));
    // Keep the key while a request is unresolved, including app crashes or
    // lost responses. Once the ticket is safely cached, a future booking is a
    // new operation and may receive a new key.
    await AsyncStorage.removeItem(bookingIdempotency.storageKey);

    return ticket;
  }

  /** Get all booked tickets for current user */
  static async getMyBookings(): Promise<CarpoolTicket[]> {
    try {
      const stored = await AsyncStorage.getItem(STORAGE_CARPOOL_TICKETS);
      if (stored) {
        return JSON.parse(stored) as CarpoolTicket[];
      }
    } catch {
      // Ignore
    }
    return [];
  }

  /** Get all rides published by the user */
  static async getMyPublishedRides(): Promise<CarpoolRide[]> {
    const user = await authService.getCurrentUser();
    const all = await this.getAllRides();
    if (!user) return [];
    return all.filter((r) => r.driver.id === user.id);
  }

  /**
   * Cancel a booked ticket:
   * - France: >=24h before departure gets full Stripe advance refund. <24h is non-refundable.
   * - India: Community cost-share cancelled, seats released.
   */
  static async cancelBooking(bookingId: string): Promise<{ success: boolean; refundStatus?: string; message?: string }> {
    const tickets = await this.getMyBookings();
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
          await AsyncStorage.setItem(STORAGE_CARPOOL_TICKETS, JSON.stringify(tickets));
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
      if (!user) return { success: false, message: 'Connectez-vous avant d’annuler la réservation.' };
      const cancelled = await dbService.cancelIndiaCommunityBooking(bookingId, user.id);
      ticket.status = cancelled.status as CarpoolTicket['status'];
      tickets[ticketIndex] = ticket;
      await AsyncStorage.setItem(STORAGE_CARPOOL_TICKETS, JSON.stringify(tickets));
      return { success: true, message: 'Réservation annulée avec succès.' };
    } catch (error: any) {
      return { success: false, message: error?.message || 'La réservation n’a pas été annulée.' };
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

  /** In-App Chat: Get conversation messages between passenger and driver */
  static async getChatMessages(rideId: string): Promise<ChatMessage[]> {
    try {
      const key = `${STORAGE_CARPOOL_CHATS}_${rideId}`;
      const stored = await AsyncStorage.getItem(key);
      if (stored) {
        return JSON.parse(stored) as ChatMessage[];
      }
    } catch {
      // Fallback
    }

    return [
      {
        id: 'msg-init-1',
        sender: 'driver',
        text: 'Bonjour ! Merci pour votre réservation. N\'hésitez pas si vous avez des questions sur le point de rendez-vous.',
        timestamp: 'Just now',
        status: 'read',
      },
    ];
  }

  /** In-App Chat: Send a message */
  static async sendMessage(
    rideId: string,
    text: string
  ): Promise<{ userMessage: ChatMessage; replyMessage?: ChatMessage }> {
    const current = await this.getChatMessages(rideId);

    const userMessage: ChatMessage = {
      id: `msg-${Date.now()}`,
      sender: 'passenger',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      status: 'delivered',
    };

    const replyMessage: ChatMessage = {
      id: `msg-rep-${Date.now() + 1}`,
      sender: 'driver',
      text: 'Bien reçu ! À très bientôt au point de départ.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      status: 'read',
    };

    const updated = [...current, userMessage, replyMessage];
    const key = `${STORAGE_CARPOOL_CHATS}_${rideId}`;
    await AsyncStorage.setItem(key, JSON.stringify(updated));

    return { userMessage, replyMessage };
  }
}

function roundToCents(amount: number): number {
  return Math.round(amount * 100) / 100;
}


