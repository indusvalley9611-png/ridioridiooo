/**
 * NEXORA RIDE — Privacy & Data Rights Compliance Service
 *
 * Implements GDPR & DPDPA 2023 compliant data subject access requests:
 * 1. Data Export (download personal JSON profile, bookings, consents)
 * 2. Data Deletion / Erasure request
 */

import { supabase, isSupabaseConfigured } from './supabaseClient';
import { kycService } from './kycService';
import { dbService } from './dbService';

export interface PrivacyRequest {
  id: string;
  userId: string;
  requestType: 'data_export' | 'data_deletion';
  status: 'pending' | 'processing' | 'completed' | 'rejected';
  notes?: string;
  createdAt: string;
}

class PrivacyService {
  private async requireOwnSession(userId: string): Promise<void> {
    if (!isSupabaseConfigured() || !userId) throw new Error('Privacy service unavailable.');
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user || data.user.is_anonymous || data.user.id !== userId) {
      throw new Error('A verified account session is required.');
    }
  }

  async exportUserData(userId: string): Promise<Record<string, any>> {
    await this.requireOwnSession(userId);
    const [profile, kyc, bookings, consentResult] = await Promise.all([
      dbService.getUserProfile(userId),
      kycService.getDriverProfile(),
      dbService.getUserBookings(userId),
      supabase.from('driver_consents').select('*').eq('driver_id', userId),
    ]);
    if (!profile || consentResult.error) throw new Error('Unable to retrieve account data.');
    await this.requireOwnSession(userId);
    return {
      platform: 'YANA',
      exportTimestamp: new Date().toISOString(),
      country: profile.country,
      scope: 'Available account, driver, booking and consent records only; not a complete statutory access response.',
      userProfile: profile,
      driverRegistration: kyc.userId === userId ? kyc : null,
      bookingsHistory: bookings,
      legalConsentsRecorded: consentResult.data ?? [],
    };
  }

  async requestAccountDeletion(userId: string, reason?: string): Promise<{ success: boolean; message: string }> {
    try {
      await this.requireOwnSession(userId);
      const { error } = await supabase.from('privacy_requests').insert({
        user_id: userId,
        request_type: 'data_deletion',
        status: 'pending',
        notes: reason?.trim().slice(0, 500) || 'Account holder requested data erasure.',
      });
      if (error) throw error;
      return { success: true, message: 'Request recorded. Deletion is subject to review and applicable retention obligations.' };
    } catch {
      return { success: false, message: 'Request could not be recorded. Please retry later.' };
    }
  }
}

export const privacyService = new PrivacyService();
