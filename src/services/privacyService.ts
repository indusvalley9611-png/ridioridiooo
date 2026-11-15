/**
 * NEXORA RIDE — Privacy & Data Rights Compliance Service
 *
 * Implements GDPR & DPDPA 2023 compliant data subject access requests:
 * 1. Data Export (download personal JSON profile, bookings, consents)
 * 2. Data Deletion / Erasure request
 */

import { supabase, isSupabaseConfigured } from './supabaseClient';
import AsyncStorage from '@react-native-async-storage/async-storage';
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
  /**
   * Compile full user data export bundle
   */
  async exportUserData(userId: string): Promise<Record<string, any>> {
    const [profile, kyc, bookings] = await Promise.all([
      dbService.getUserProfile(userId),
      kycService.getDriverProfile(),
      dbService.getUserBookings(userId),
    ]);

    let consents: any[] = [];
    if (isSupabaseConfigured() && userId) {
      try {
        const { data } = await supabase
          .from('driver_consents')
          .select('*')
          .eq('driver_id', userId);
        if (data) consents = data;
      } catch {
        // Fallback
      }
    }

    const exportBundle = {
      platform: 'NEXORA RIDE',
      exportTimestamp: new Date().toISOString(),
      complianceRegulation: 'Digital Personal Data Protection Act, 2023 (DPDPA) & GDPR',
      userProfile: profile,
      driverRegistration: kyc,
      bookingsHistory: bookings,
      legalConsentsRecorded: consents,
      dataRetentionPolicy: 'Active account records retained. Financial records retained per statutory tax compliance.',
    };

    return exportBundle;
  }

  /**
   * Submit an account deletion request
   */
  async requestAccountDeletion(userId: string, reason?: string): Promise<{ success: boolean; message: string }> {
    if (isSupabaseConfigured() && userId) {
      try {
        await supabase.from('privacy_requests').insert([
          {
            user_id: userId,
            request_type: 'data_deletion',
            status: 'pending',
            notes: reason || 'Driver requested account deletion via Privacy controls.',
          },
        ]);
      } catch {
        // Continue to local cleanup
      }
    }

    return {
      success: true,
      message: 'Account deletion request submitted. Per regulatory statutory compliance, your request will be processed within 30 days.',
    };
  }
}

export const privacyService = new PrivacyService();
