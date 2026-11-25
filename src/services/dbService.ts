/**
 * NEXORA RIDE — Production Database Service
 *
 * Implements real CRUD operations against Supabase Postgres:
 * - users / profiles
 * - rides
 * - drivers
 * - carpool_bookings
 * - payments
 *
 * Zero mock or dummy data. Real authenticated queries only.
 */

import { supabase, isSupabaseConfigured } from './supabaseClient';
import AsyncStorage from '@react-native-async-storage/async-storage';

// India always uses Email OTP. Future France SMS is disabled by default.
export const EMAIL_OTP_ENABLED = true;
export const FRANCE_SMS_ENABLED = process.env.EXPO_PUBLIC_FRANCE_SMS_ENABLED === 'true';

export interface DbUser {
  id: string;
  phone: string;
  contactPhone?: string;
  fullName: string;
  email?: string;
  avatarUrl?: string;
  country?: string;
  isPhoneVerified: boolean;
  isEmailVerified?: boolean;
  createdAt?: string;
}

export interface DbBooking {
  id: string;
  rideId: string;
  userId: string;
  bookingCode: string;
  boardingPin: string;
  passengerName: string;
  passengerPhone: string;
  seatsBooked: number;
  totalAmount: number;
  status: 'confirmed' | 'provisional' | 'bumped' | 'boarded' | 'completed' | 'cancelled';
  qrCodeUrl?: string;
  createdAt?: string;
}

const STORAGE_KEY_USER_PROFILE = '@nexora_user_personal_profile_real';
const STORAGE_KEY_USER_BOOKINGS = '@nexora_user_carpool_bookings_real';

class DbService {
  /**
   * Fetch current user profile by user ID
   */
  async getUserProfile(userId: string): Promise<DbUser | null> {
    if (!isSupabaseConfigured() || !userId) return null;
    const { data, error } = await supabase.from('profiles').select('id,phone,contact_phone,full_name,email,avatar_url,country_code,created_at').eq('id', userId).maybeSingle();
    if (error) throw new Error('Unable to read your saved profile.');
    if (!data || data.id !== userId) return null;
    return this.mapProfile(data);
  }

  private mapProfile(data: { id: string; phone: string | null; contact_phone: string | null; full_name: string | null; email: string | null; avatar_url: string | null; country_code: string | null; created_at: string }): DbUser {
    return { id: data.id, phone: data.phone || '', contactPhone: data.contact_phone || undefined, fullName: data.full_name || '', email: data.email || '', avatarUrl: data.avatar_url || '', country: data.country_code || undefined, isPhoneVerified: false, isEmailVerified: false, createdAt: data.created_at };
  }

  /** Persist only the verified user's own profile. The server response is authoritative. */
  async upsertUserProfile(profile: {
    id: string; phone: string; contactPhone?: string; fullName?: string; email?: string; avatarUrl?: string; country?: string;
  }): Promise<DbUser> {
    if (!isSupabaseConfigured()) throw new Error('Profile storage is unavailable.');
    const { data: auth, error: authError } = await supabase.auth.getUser();
    const identity = auth?.user;
    if (authError || !identity || identity.is_anonymous || identity.id !== profile.id) {
      throw new Error('A verified session is required to save your profile.');
    }
    const digits = identity.phone?.replace(/\D/g, '') || '';
    const phoneCountry = identity.phone_confirmed_at ? (/^91[6-9]\d{9}$/.test(digits) ? 'IN' : /^33[67]\d{8}$/.test(digits) ? 'FR' : null) : null;
    const emailVerified = Boolean(identity.email && identity.email_confirmed_at);
    const existing = await this.getUserProfile(identity.id);
    const country = existing?.country || profile.country || phoneCountry || 'IN';
    if (country === 'IN' && !emailVerified) throw new Error('Verified email is required in India.');
    if (country === 'FR' && (!FRANCE_SMS_ENABLED || phoneCountry !== 'FR')) throw new Error('France authentication is not available.');
    if (country !== 'IN' && country !== 'FR') throw new Error('Unsupported account country.');
    const contactPhone = country === 'FR' ? '+' + digits : profile.contactPhone ?? existing?.contactPhone ?? (phoneCountry === 'IN' ? '+' + digits : undefined);
    const contactPattern = country === 'IN' ? /^\+91[6-9]\d{9}$/ : /^\+33[67]\d{8}$/;
    if (!contactPhone || !contactPattern.test(contactPhone)) throw new Error('A valid mobile contact number is required.');
    const payload = {
      id: identity.id, phone: phoneCountry ? identity.phone : null, contact_phone: contactPhone, country_code: country,
      ...(profile.fullName !== undefined ? { full_name: profile.fullName.trim() || 'Passenger' } : {}),
      ...(emailVerified ? { email: identity.email } : {}),
      ...(profile.avatarUrl !== undefined ? { avatar_url: profile.avatarUrl || null } : {}),
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase.from('profiles').upsert(payload, { onConflict: 'id' })
      .select('id,phone,contact_phone,full_name,email,avatar_url,country_code,created_at').single();
    if (error || !data || data.id !== identity.id) throw new Error('Profile was not saved by the server.');
    return { ...this.mapProfile(data), isPhoneVerified: Boolean(phoneCountry && contactPhone === '+' + digits), isEmailVerified: emailVerified };
  }

  /**
   * Save a confirmed ride booking to Supabase & local storage
   */
  async createBooking(
    booking: Omit<DbBooking, 'id' | 'createdAt'>,
    idempotencyKey: string
  ): Promise<DbBooking> {
    if (!isSupabaseConfigured()) {
      throw new Error('Booking service is not configured. No local booking was created.');
    }
    if (!idempotencyKey || idempotencyKey.length > 128) {
      throw new Error('Booking retry protection is unavailable. Please try again.');
    }

    const { data, error } = await supabase.rpc('book_india_community_seats', {
      p_ride_id: booking.rideId,
      p_seats: booking.seatsBooked,
      p_passenger_name: booking.passengerName,
      p_passenger_phone: booking.passengerPhone,
      p_idempotency_key: idempotencyKey,
    });

    if (error || !data) {
      throw new Error(error?.message || 'Booking was not confirmed by the server.');
    }

    const fullBooking: DbBooking = {
      ...booking,
      id: data.id,
      bookingCode: data.booking_code,
      boardingPin: data.boarding_pin,
      totalAmount: Number(data.total_amount),
      status: data.status,
      createdAt: data.created_at || new Date().toISOString(),
    };

    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY_USER_BOOKINGS);
      const list: DbBooking[] = stored ? (JSON.parse(stored) as DbBooking[]).filter((b) => b.userId === booking.userId && b.id !== fullBooking.id) : [];
      list.unshift(fullBooking);
      await AsyncStorage.setItem(STORAGE_KEY_USER_BOOKINGS, JSON.stringify(list));
    } catch {
      // The server booking remains authoritative if the device cache is unavailable.
    }

    return fullBooking;
  }

  /**
   * Cancel an India community booking on the server. The RPC is the
   * authoritative state transition and restores the held seats through the
   * database trigger. The direct-update fallback is only for older databases
   * that predate the hardening migration; it remains scoped to the owner.
   */
  async cancelIndiaCommunityBooking(bookingId: string, userId: string): Promise<DbBooking> {
    if (!isSupabaseConfigured() || !bookingId || !userId) {
      throw new Error('Booking service is not configured.');
    }

    const { data, error } = await supabase.rpc('cancel_india_community_booking', {
      p_booking_id: bookingId,
    });

    if (!error && data) {
      const cancelled = Array.isArray(data) ? data[0] : data;
      if (cancelled?.user_id !== userId) {
        throw new Error('Booking ownership could not be verified.');
      }
      return {
        id: cancelled.id,
        rideId: cancelled.ride_id,
        userId: cancelled.user_id,
        bookingCode: cancelled.booking_code,
        boardingPin: cancelled.boarding_pin,
        passengerName: cancelled.passenger_name || '',
        passengerPhone: cancelled.passenger_phone || '',
        seatsBooked: cancelled.seats_booked,
        totalAmount: Number(cancelled.total_amount || 0),
        status: cancelled.status,
        createdAt: cancelled.created_at,
      };
    }

    throw new Error(error?.message || 'Booking cancellation was not confirmed by the server.');
  }

  /**
   * Fetch all bookings for a user
   */
  async getUserBookings(userId: string): Promise<DbBooking[]> {
    if (isSupabaseConfigured() && userId) {
      try {
        const { data, error } = await supabase
          .from('carpool_bookings')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false });

        if (!error && Array.isArray(data)) {
          return data.map((b) => ({
            id: b.id,
            rideId: b.ride_id,
            userId: b.user_id,
            bookingCode: b.booking_code,
            boardingPin: b.boarding_pin,
            passengerName: b.passenger_name || '',
            passengerPhone: b.passenger_phone || '',
            seatsBooked: b.seats_booked,
            totalAmount: Number(b.total_amount || 0),
            status: b.status,
            createdAt: b.created_at,
          }));
        }
      } catch {
        // Fallback
      }
    }

    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY_USER_BOOKINGS);
      if (stored) {
        const cached = JSON.parse(stored) as DbBooking[];
        return Array.isArray(cached) ? cached.filter((b) => b.userId === userId) : [];
      }
    } catch {
      // Ignore
    }

    return [];
  }

  /**
   * Clear all user data upon logout
   */
  async clearSessionData(): Promise<void> {
    await AsyncStorage.multiRemove([
      STORAGE_KEY_USER_PROFILE,
      STORAGE_KEY_USER_BOOKINGS,
      '@nexora_driver_kyc_profile_real',
      '@nexora_carpool_tickets_v1',
    ]);
  }
}

export const dbService = new DbService();

