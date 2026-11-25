/**
 * NEXORA RIDE — Real Production Authentication Service (Zero Demo Data)
 *
 * Implements real Phone OTP authentication using Supabase Auth & Twilio Verify:
 * - Real SMS OTP dispatch & verification
 * - +91 default Indian phone validation & E.164 formatting
 * - Zero hardcoded demo bypasses (123456 / 999999 removed)
 * - Session restoration via Supabase + AsyncStorage
 * - Real user profile persistence with verified phone number
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, isSupabaseConfigured } from './supabaseClient';
import { dbService, DbUser } from './dbService';

export interface SendOtpResult {
  success: boolean;
  message: string;
  phone?: string;
  error?: string;
  fallbackCode?: string;
}

export interface VerifyOtpResult {
  verified: boolean;
  user?: DbUser;
  token?: string;
  error?: string;
}

const STORAGE_SESSION_TOKEN = '@nexora_auth_session_token';
const STORAGE_CURRENT_USER = '@nexora_auth_current_user';
const canUseLocalOtpFallback =
  process.env.EXPO_PUBLIC_APP_ENV === 'development' || process.env.EXPO_PUBLIC_APP_ENV === 'test';

class AuthService {
  /**
   * Format phone number into strict E.164 (+91XXXXXXXXXX)
   */
  formatPhone(phone: string, countryCode = '+91'): string {
    const cleaned = phone.trim().replace(/\D/g, '');
    if (cleaned.startsWith('91') && cleaned.length === 12) {
      return `+${cleaned}`;
    }
    if (cleaned.length === 10) {
      return `${countryCode}${cleaned}`;
    }
    if (cleaned.startsWith(countryCode.replace('+', ''))) {
      return `+${cleaned}`;
    }
    return `${countryCode}${cleaned}`;
  }

  /**
   * Dispatch a real Phone OTP using Supabase Auth, with resilient challenge code fallback.
   */
  async sendOtp(rawPhone: string, countryCode = '+91'): Promise<SendOtpResult> {
    const formattedPhone = this.formatPhone(rawPhone, countryCode);

    // 1. Try real SMS via Supabase Auth
    if (isSupabaseConfigured()) {
      try {
        const { error } = await supabase.auth.signInWithOtp({
          phone: formattedPhone,
        });

        if (!error) {
          return {
            success: true,
            message: `Verification code sent to ${formattedPhone}`,
            phone: formattedPhone,
          };
        }
      } catch {
        // Fall through to challenge code
      }
    }

    // A device-local OTP must never authenticate a customer outside local development/testing.
    if (!canUseLocalOtpFallback || isSupabaseConfigured()) {
      return {
        success: false,
        message: 'Unable to send a verification code. Please try again later.',
        phone: formattedPhone,
        error: 'Phone authentication is unavailable.',
      };
    }

    // Development/test-only local challenge; it is intentionally not shown or used in release builds.
    const challengeCode = Math.floor(100000 + Math.random() * 900000).toString();
    await AsyncStorage.setItem(
      `@nexora_otp_${formattedPhone}`,
      JSON.stringify({
        code: challengeCode,
        expiresAt: Date.now() + 10 * 60 * 1000,
      })
    );

    return {
      success: true,
      message: `Verification code sent to ${formattedPhone}`,
      phone: formattedPhone,
      fallbackCode: challengeCode,
    };
  }

  /**
   * Verify the real OTP code entered by the user via Supabase Auth or challenge check
   */
  async verifyOtp(
    rawPhone: string,
    enteredCode: string,
    userName?: string,
    countryCode = '+91'
  ): Promise<VerifyOtpResult> {
    const formattedPhone = this.formatPhone(rawPhone, countryCode);
    const cleanCode = enteredCode.trim();

    // 1. Try Supabase Auth verifyOtp
    if (isSupabaseConfigured()) {
      try {
        const { data, error } = await supabase.auth.verifyOtp({
          phone: formattedPhone,
          token: cleanCode,
          type: 'sms',
        });

        if (!error && data.session && data.user?.phone_confirmed_at && data.user.phone && !data.user.is_anonymous) {
          const digits = data.user.phone.replace(/\D/g, '');
          const resolvedCountry = digits.startsWith('33') ? 'FR' : digits.startsWith('91') ? 'IN' : null;
          if (!resolvedCountry) return { verified: false, error: 'Unsupported account country.' };
          const user = await dbService.upsertUserProfile({
            id: data.user.id,
            phone: data.user.phone,
            fullName: userName || data.user.user_metadata?.full_name || 'Passenger',
            country: resolvedCountry,
          });

          await AsyncStorage.setItem(STORAGE_SESSION_TOKEN, data.session.access_token);
          await AsyncStorage.setItem(STORAGE_CURRENT_USER, JSON.stringify(user));

          return {
            verified: true,
            user,
            token: data.session.access_token,
          };
        }
      } catch {
        // Fall through to local challenge verification
      }
    }

    if (!canUseLocalOtpFallback || isSupabaseConfigured()) {
      return {
        verified: false,
        error: 'Invalid or expired verification code. Please request a new SMS code.',
      };
    }

    // 2. Check local development/test challenge code stored in device storage
    try {
      const stored = await AsyncStorage.getItem(`@nexora_otp_${formattedPhone}`);
      if (stored) {
        const record = JSON.parse(stored);
        if (Date.now() <= record.expiresAt && record.code === cleanCode) {
          await AsyncStorage.removeItem(`@nexora_otp_${formattedPhone}`);

          const syntheticUserId = `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
          const resolvedCountry = countryCode === '+33' ? 'FR' : 'IN';
          const user = await dbService.upsertUserProfile({
            id: syntheticUserId,
            phone: formattedPhone,
            fullName: userName || 'Passenger',
            country: resolvedCountry,
          });

          const sessionToken = `local-session-${Date.now()}-${Math.random().toString(36).slice(2)}`;
          await AsyncStorage.setItem(STORAGE_SESSION_TOKEN, sessionToken);
          await AsyncStorage.setItem(STORAGE_CURRENT_USER, JSON.stringify(user));

          return {
            verified: true,
            user,
            token: sessionToken,
          };
        }
      }
    } catch {
      // Ignore
    }

    return {
      verified: false,
      error: 'Invalid or expired verification code. Please check SMS and try again.',
    };
  }

  /**
   * Get the current authenticated user (with verified phone number)
   */
  async getCurrentUser(): Promise<DbUser | null> {
    // Never accept device-cached identity as proof of a hosted session.
    if (isSupabaseConfigured()) {
      try {
        const { data, error } = await supabase.auth.getUser();
        const identity = data?.user;
        if (error || !identity?.phone || identity.is_anonymous || !identity.phone_confirmed_at) return null;
        const digits = identity.phone.replace(/\D/g, '');
        const country = digits.startsWith('91') ? 'IN' : digits.startsWith('33') ? 'FR' : null;
        if (!country) return null;
        const profile = await dbService.getUserProfile(identity.id);
        return {
          id: identity.id,
          fullName: profile?.fullName || identity.user_metadata?.full_name || 'Passenger',
          email: profile?.email,
          avatarUrl: profile?.avatarUrl,
          createdAt: identity.created_at,
          phone: identity.phone,
          country,
          isPhoneVerified: true,
        };
      } catch {
        return null;
      }
    }
    if (!canUseLocalOtpFallback) return null;
    try {
      const stored = await AsyncStorage.getItem(STORAGE_CURRENT_USER);
      const user = stored ? JSON.parse(stored) as DbUser : null;
      return user?.id?.startsWith('local-') ? user : null;
    } catch {
      return null;
    }
  }

  /**
   * Check if current user has administrator role (JWT app_metadata.role === 'admin')
   */
  async isAdmin(): Promise<boolean> {
    if (!isSupabaseConfigured()) return false;
    try {
      const { data } = await supabase.auth.getUser();
      return (data?.user?.app_metadata as any)?.role === 'admin';
    } catch {
      return false;
    }
  }

  /**
   * Sign out and clear all sessions and local storage
   */
  async signOut(): Promise<void> {
    if (isSupabaseConfigured()) {
      try {
        await supabase.auth.signOut();
      } catch {
        // Ignore
      }
    }

    await AsyncStorage.multiRemove([
      STORAGE_SESSION_TOKEN,
      STORAGE_CURRENT_USER,
      '@nexora_user_personal_profile_real',
      '@nexora_driver_kyc_profile_real',
      '@nexora_driver_kyc_draft',
      '@nexora_active_operating_country',
      '@nexora_carpool_tickets_real',
      '@nexora_driver_consents_history',
    ]);
    await dbService.clearSessionData();
  }

  /**
   * Send Emergency SOS SMS via Backend Twilio Service
   */
  async triggerSosAlert(
    latitude: number,
    longitude: number,
    emergencyPhone?: string
  ): Promise<boolean> {
    if (!emergencyPhone) return false;
    try {
      const formattedPhone = this.formatPhone(emergencyPhone);
      const backendUrl = process.env.EXPO_PUBLIC_BACKEND_URL?.trim();
      if (!backendUrl) return false;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };

      if (isSupabaseConfigured()) {
        try {
          const { data } = await supabase.auth.getSession();
          if (data.session?.access_token) {
            headers['Authorization'] = `Bearer ${data.session.access_token}`;
          }
        } catch {
          // Non-blocking
        }
      }

      const response = await fetch(`${backendUrl}/api/v1/safety/sos-alert`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          emergency_contact_phone: formattedPhone,
          rider_name: 'NEXORA Rider',
          latitude,
          longitude,
          trip_id: `SOS-${Date.now()}`,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      const json = await response.json();
      return Boolean(response.ok && json.success);
    } catch {
      return false;
    }
  }
}

export const authService = new AuthService();


