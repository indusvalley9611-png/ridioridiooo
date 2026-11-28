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
import { dbService, DbUser, EMAIL_OTP_ENABLED } from './dbService';

export type OtpChannel = 'sms' | 'email';

export interface SendOtpResult {
  success: boolean;
  message: string;
  phone?: string;
  error?: string;
}

export interface VerifyOtpResult {
  verified: boolean;
  user?: DbUser;
  token?: string;
  error?: string;
}

const STORAGE_SESSION_TOKEN = '@nexora_auth_session_token';
const STORAGE_CURRENT_USER = '@nexora_auth_current_user';

class AuthService {
  /**
   * Format phone number into strict E.164 (+91XXXXXXXXXX)
   */
  formatPhone(phone: string, countryCode = '+91'): string {
    const cleaned = phone.trim().replace(/\D/g, '');
    if (countryCode === '+33') {
      const national = cleaned.startsWith('33') && cleaned.length === 11 ? cleaned.slice(2) : cleaned.replace(/^0/, '');
      return '+33' + national;
    }
    return '+91' + (cleaned.startsWith('91') && cleaned.length === 12 ? cleaned.slice(2) : cleaned);
  }

  async sendEmailOtp(rawEmail: string): Promise<SendOtpResult> {
    const email = rawEmail.trim().toLowerCase();
    if (!EMAIL_OTP_ENABLED || !isSupabaseConfigured() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return { success: false, message: 'Email verification is unavailable or the email address is invalid.' };
    }
    try {
      const { error } = await supabase.auth.signInWithOtp({ email });
      if (!error) return { success: true, message: 'Check your email for a verification code.' };
      if (error.status === 429) return { success: false, message: 'For security, allow at least 60 seconds between email code requests.' };
    } catch {
      // Never substitute local OTPs for genuine delivery.
    }
    return { success: false, message: 'Unable to send an email code. Please try again later.' };
  }

  async verifyEmailOtp(rawEmail: string, enteredCode: string, userName?: string, countryCode = '+91', rawContactPhone = ''): Promise<VerifyOtpResult> {
    const email = rawEmail.trim().toLowerCase();
    if (!EMAIL_OTP_ENABLED || !isSupabaseConfigured() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(enteredCode.trim())) {
      return { verified: false, error: 'Enter a valid email address and verification code.' };
    }
    let verifiedSession = false;
    try {
      const { data, error } = await supabase.auth.verifyOtp({ email, token: enteredCode.trim(), type: 'email' });
      if (error || !data.session || !data.user?.email_confirmed_at || data.user.is_anonymous) {
        return { verified: false, error: 'Invalid or expired email code. Request a new code.' };
      }
      verifiedSession = true;
      if (data.user.email?.toLowerCase() !== email) throw new Error('Email mismatch');
      const existing = await dbService.getUserProfile(data.user.id);
      const fullName = existing?.fullName && existing.fullName !== 'Passenger' ? existing.fullName : userName?.trim() || 'Passenger';
      const country = existing?.country || (countryCode === '+33' ? 'FR' : 'IN');
      const contactPhone = this.formatPhone(rawContactPhone, country === 'FR' ? '+33' : '+91');
      if (!/^\+(91[6-9]\d{9}|33[67]\d{8})$/.test(contactPhone)) throw new Error('Valid contact number required');
      const user = await dbService.upsertUserProfile({ id: data.user.id, phone: '', contactPhone, email, country, fullName });
      return { verified: true, user, token: data.session.access_token };
    } catch {
      if (verifiedSession) {
        try { await this.signOut(); } catch { /* Do not report success. */ }
      }
      return { verified: false, error: 'Verification or profile saving failed. Request a new code and try again.' };
    }
  }

  async sendOtp(rawPhone: string, countryCode = '+91'): Promise<SendOtpResult> {
    const phone = this.formatPhone(rawPhone, countryCode);
    if (!/^\+(91[6-9]\d{9}|33[67]\d{8})$/.test(phone)) {
      return { success: false, message: 'Enter a valid mobile number for the selected country.' };
    }
    if (process.env.EXPO_PUBLIC_APP_ENV === 'staging') {
      return { success: false, message: 'SMS verification is disabled in this test preview. Explore without signing in instead.' };
    }
    if (!isSupabaseConfigured()) {
      return { success: false, message: 'Phone verification is temporarily unavailable. Explore without signing in or try again later.' };
    }
    try {
      const { error } = await supabase.auth.signInWithOtp({ phone });
      if (!error) return { success: true, message: 'Verification code sent by SMS.', phone };
    } catch {
      // No local OTP or synthetic account.
    }
    return { success: false, message: 'Unable to send an SMS code. Please try again later.' };
  }

  async verifyOtp(rawPhone: string, enteredCode: string, userName?: string, countryCode = '+91'): Promise<VerifyOtpResult> {
    const phone = this.formatPhone(rawPhone, countryCode);
    if (process.env.EXPO_PUBLIC_APP_ENV === 'staging') {
      return { verified: false, error: 'SMS verification is disabled in this test preview.' };
    }
    if (!isSupabaseConfigured()) {
      return { verified: false, error: 'Phone verification is temporarily unavailable. Please try again later.' };
    }
    if (!/^\+(91[6-9]\d{9}|33[67]\d{8})$/.test(phone) || !/^\d{6}$/.test(enteredCode.trim())) {
      return { verified: false, error: 'Enter a valid mobile number and SMS verification code.' };
    }
    let verifiedSession = false;
    try {
      const { data, error } = await supabase.auth.verifyOtp({ phone, token: enteredCode.trim(), type: 'sms' });
      if (error || !data.session || !data.user?.phone_confirmed_at || !data.user.phone || data.user.is_anonymous) {
        return { verified: false, error: 'Invalid or expired SMS code. Request a new code.' };
      }
      verifiedSession = true;
      const digits = data.user.phone.replace(/\D/g, '');
      if (digits !== phone.replace(/\D/g, '')) throw new Error('Phone mismatch');
      const country = digits.startsWith('91') ? 'IN' : 'FR';
      const existing = await dbService.getUserProfile(data.user.id);
      const fullName = existing?.fullName && existing.fullName !== 'Passenger' ? existing.fullName : userName?.trim() || 'Passenger';
      const user = await dbService.upsertUserProfile({ id: data.user.id, phone: data.user.phone, country, fullName });
      return { verified: true, user, token: data.session.access_token };
    } catch {
      if (verifiedSession) {
        try { await this.signOut(); } catch { /* Do not report success. */ }
        return { verified: false, error: 'Your code was verified, but your profile could not be saved. Request a new code and try again.' };
      }
      return { verified: false, error: 'Verification unavailable. Please try again.' };
    }
  }

  async getCurrentUser(): Promise<DbUser | null> {
    if (!isSupabaseConfigured()) return null;
    try {
      const { data, error } = await supabase.auth.getUser();
      const identity = data?.user;
      if (error || !identity || identity.is_anonymous) return null;
      const digits = identity.phone?.replace(/\D/g, '') || '';
      const phoneCountry = identity.phone_confirmed_at ? (/^91[6-9]\d{9}$/.test(digits) ? 'IN' : /^33[67]\d{8}$/.test(digits) ? 'FR' : null) : null;
      const emailVerified = Boolean(identity.email && identity.email_confirmed_at);
      if (!phoneCountry && !(EMAIL_OTP_ENABLED && emailVerified)) return null;
      const profile = await dbService.getUserProfile(identity.id);
      const country = phoneCountry || profile?.country;
      if (!profile || (country !== 'IN' && country !== 'FR')) return null;
      return { ...profile, id: identity.id, phone: phoneCountry ? identity.phone || '' : '', contactPhone: phoneCountry ? '+' + digits : profile.contactPhone, email: emailVerified ? identity.email : profile.email, country, isPhoneVerified: Boolean(phoneCountry), isEmailVerified: emailVerified };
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


