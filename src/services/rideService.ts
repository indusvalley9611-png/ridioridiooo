/**
 * NEXORA RIDE — Ride Booking Service (Phase 3)
 *
 * Handles persistent ride requests, status querying, and cancellation.
 * Server responses are authoritative. Never create or cancel bookings locally.
 */

import { Platform } from 'react-native';
import type { Booking, BookingStatus, CreateBookingPayload, CustomerIdentity } from '@/models/types';
import { authService } from './authService';
import { supabase } from './supabaseClient';

async function getAuthHeaders(): Promise<Record<string, string>> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) {
      return { Authorization: `Bearer ${token}` };
    }
  } catch {
    // Session retrieval error
  }
  throw new Error('Sign in before accessing bookings.');
}

// Real Verified Customer Identity Resolver
export async function getActiveCustomer(): Promise<CustomerIdentity> {
  const user = await authService.getCurrentUser();
  if (user) {
    return {
      customerId: user.id,
      name: user.fullName || 'Passenger',
      phone: user.contactPhone || user.phone,
      isDemo: false,
    };
  }
  return {
    customerId: 'guest_user',
    name: 'Guest Passenger',
    phone: '',
    isDemo: false,
  };
}

export const CURRENT_CUSTOMER: CustomerIdentity = {
  customerId: 'guest_user',
  name: 'Passenger',
  phone: '',
  isDemo: false,
};

const REQUEST_TIMEOUT_MS = 5000;

/**
 * Determine the backend API URL:
 * - If EXPO_PUBLIC_API_URL is configured, use it.
 * - On Android emulator, localhost is 10.0.2.2.
 * - On iOS simulator / web, localhost is 127.0.0.1.
 */
function getBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL || process.env.EXPO_PUBLIC_BACKEND_URL;
  if (configured && /^https:\/\//.test(configured)) return configured.replace(/\/+$/, '');
  if (process.env.EXPO_PUBLIC_APP_ENV === 'development' || process.env.EXPO_PUBLIC_APP_ENV === 'test') {
    if (configured && /^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?\/?$/.test(configured)) return configured.replace(/\/+$/, '');
    return Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://127.0.0.1:8000';
  }
  return 'https://not-configured.invalid';
}

export interface RideServiceResult<T> {
  data?: T;
  error?: string;
  isServerConnected: boolean;
}

class RideService {
  private baseUrl: string = getBaseUrl();

  /**
   * Health check to detect if backend API is reachable.
   */
  async checkBackendHealth(): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      const res = await fetch(`${this.baseUrl}/health`, {
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      return res.ok;
    } catch {
      return false;
    }
  }

  /**
   * Create a new ride booking request.
   */
  async createBooking(
    payload: CreateBookingPayload,
    idempotencyKey?: string
  ): Promise<RideServiceResult<Booking>> {
    const key = idempotencyKey || `idem_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const fullPayload: CreateBookingPayload = {
      ...payload,
      idempotency_key: key,
    };

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      const authHeaders = await getAuthHeaders();
      const response = await fetch(`${this.baseUrl}/api/v1/rides`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': key,
          ...authHeaders,
        },
        body: JSON.stringify(fullPayload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (response.ok) {
        const raw = await response.json();
        const booking = this.mapServerBookingToModel(raw, false);
        return { data: booking, isServerConnected: true };
      }

      const errorData = await response.json().catch(() => ({}));
      const errorMsg = errorData.detail || `Server returned error (${response.status})`;
      return { error: errorMsg, isServerConnected: true };
    } catch {
      return { error: 'Booking not confirmed. Check your connection and try again.', isServerConnected: false };
    }
  }

  /**
   * Fetch all bookings for the current customer.
   */
  async listBookings(statusFilter?: BookingStatus): Promise<RideServiceResult<Booking[]>> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      const url = statusFilter
        ? `${this.baseUrl}/api/v1/rides?status=${statusFilter}`
        : `${this.baseUrl}/api/v1/rides`;

      const authHeaders = await getAuthHeaders();
      const response = await fetch(url, {
        headers: {
          ...authHeaders,
        },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (response.ok) {
        const data = await response.json();
        const bookings: Booking[] = (data.bookings || []).map((b: any) =>
          this.mapServerBookingToModel(b, false)
        );
        return { data: bookings, isServerConnected: true };
      }
    } catch {
      // Never show another account's cached bookings.
    }
    return { error: 'Unable to retrieve bookings from the server.', isServerConnected: false };
  }

  /**
   * Fetch single booking details by ID.
   */
  async getBooking(rideId: string): Promise<RideServiceResult<Booking>> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      const authHeaders = await getAuthHeaders();
      const response = await fetch(`${this.baseUrl}/api/v1/rides/${rideId}`, {
        headers: {
          ...authHeaders,
        },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (response.ok) {
        const raw = await response.json();
        const booking = this.mapServerBookingToModel(raw, false);
        return { data: booking, isServerConnected: true };
      }
    } catch {
      // Server acknowledgement is required.
    }
    return { error: 'Unable to verify booking on the server.', isServerConnected: false };
  }

  /**
   * Cancel an eligible booking.
   */
  async cancelBooking(rideId: string, reason: string = 'Customer cancelled'): Promise<RideServiceResult<Booking>> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      const authHeaders = await getAuthHeaders();
      const response = await fetch(`${this.baseUrl}/api/v1/rides/${rideId}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({ reason }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (response.ok) {
        const raw = await response.json();
        const updated = this.mapServerBookingToModel(raw, false);
        return { data: updated, isServerConnected: true };
      }

      const errorData = await response.json().catch(() => ({}));
      const msg = errorData.detail || 'Could not cancel booking';
      return { error: msg, isServerConnected: true };
    } catch {
      return { error: 'Cancellation not confirmed by the server.', isServerConnected: false };
    }
  }

  private mapServerBookingToModel(raw: any, isLocalDemo: boolean): Booking {
    return {
      id: raw.id,
      customerId: raw.customer_id,
      pickup: {
        name: raw.pickup.name,
        address: raw.pickup.address,
        coordinates: {
          latitude: raw.pickup.latitude,
          longitude: raw.pickup.longitude,
        },
        isDemo: Boolean(raw.pickup.is_demo),
      },
      destination: {
        name: raw.destination.name,
        address: raw.destination.address,
        coordinates: {
          latitude: raw.destination.latitude,
          longitude: raw.destination.longitude,
        },
        isDemo: Boolean(raw.destination.is_demo),
      },
      rideCategory: raw.ride_category,
      estimatedDistanceKm: raw.estimated_distance_km,
      estimatedDurationMinutes: raw.estimated_duration_minutes ?? null,
      estimatedFareMin: raw.estimated_fare_min,
      estimatedFareMax: raw.estimated_fare_max,
      currency: raw.currency || 'INR',
      status: raw.status as BookingStatus,
      createdAt: raw.created_at,
      updatedAt: raw.updated_at,
      cancelledAt: raw.cancelled_at,
      cancellationReason: raw.cancellation_reason,
      isLocalDemo,
    };
  }

}

export const rideService = new RideService();
