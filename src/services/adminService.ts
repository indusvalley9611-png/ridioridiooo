/**
 * NEXORA RIDE — Admin Verification & Review Service
 *
 * Implements driver application review, document inspection,
 * approval/rejection workflows, and automated expiry alerts.
 */

import { supabase, isSupabaseConfigured } from './supabaseClient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DriverKycProfile } from './kycService';
import { generateUUID } from '../utils/validation';

export interface AdminDriverRecord extends DriverKycProfile {
  id: string;
  isOnline: boolean;
  declarationsConfirmed: boolean;
  termsVersionAccepted?: string;
  submittedAt?: string;
}

export interface InAppNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: 'kyc_approved' | 'kyc_rejected' | 'kyc_under_review' | 'document_expiring' | 'system';
  isRead: boolean;
  createdAt: string;
}

const STORAGE_KEY_ADMIN_DRIVERS = '@nexora_admin_driver_applications';
const STORAGE_KEY_NOTIFICATIONS = '@nexora_user_notifications';

class AdminService {
  /**
   * List all driver applications for review with optional country filter
   */
  async listApplications(statusFilter?: string, countryFilter?: string): Promise<AdminDriverRecord[]> {
    if (isSupabaseConfigured()) {
      try {
        let query = supabase
          .from('driver_profiles')
          .select('*')
          .order('created_at', { ascending: false });

        if (statusFilter && statusFilter !== 'all') {
          query = query.eq('verification_status', statusFilter);
        }
        if (countryFilter && countryFilter !== 'all') {
          query = query.eq('country_code', countryFilter);
        }

        const { data, error } = await query;
        if (!error && Array.isArray(data) && data.length > 0) {
           return data.map((d) => ({
            id: d.id,
            userId: d.user_id || d.id,
            fullName: d.full_name || '',
            phone: d.phone || '',
            countryCode: (d.country_code || 'IN') as any,
            status: d.verification_status,
            drivingLicenseNumber: d.license_number,
            drivingLicenseExpiry: '',
            licenseDocPath: d.license_doc_url,
            nationalIdType: 'aadhaar',
            nationalIdMasked: '',
            vehicle: {
              registrationNumber: '',
              make: '',
              model: '',
              year: 2022,
              color: 'White',
              fuelType: 'petrol' as const,
              insuranceValidUntil: '',
              seatingCapacity: 3,
              isCommercial: false,
            },
            submittedAt: d.created_at,
            trustScore: 40,
            isOnline: false,
            declarationsConfirmed: false,
            validationNotes: [],
          }));
        }
      } catch {
        // Fallback
      }
    }

    // Local cached records fallback
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY_ADMIN_DRIVERS);
      if (stored) {
        const list: AdminDriverRecord[] = JSON.parse(stored);
        if (statusFilter && statusFilter !== 'all') {
          return list.filter((a) => a.status === statusFilter);
        }
        return list;
      }
    } catch {
      // Ignore
    }

    return [];
  }

  /**
   * Approve a driver application
   */
  async approveApplication(driverId: string, trustScore = 100): Promise<{ success: boolean; error?: string }> {
    if (isSupabaseConfigured()) {
      try {
        const { error } = await supabase
          .from('driver_profiles')
          .update({
            verification_status: 'approved',
          })
          .eq('id', driverId);

        if (error) return { success: false, error: error.message };

        // Send in-app notification
        await this.createNotification({
          userId: driverId,
          title: '🎉 Driver Verification Approved!',
          message: 'Congratulations! Your Driving License and Vehicle RC have been verified. You can now publish carpool rides and accept passengers.',
          type: 'kyc_approved',
        });

        return { success: true };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }

    // Local mock update
    await this.updateLocalApplicationStatus(driverId, 'approved', undefined, trustScore);
    await this.createNotification({
      userId: driverId,
      title: '🎉 Driver Verification Approved!',
      message: 'Congratulations! Your Driving License and Vehicle RC have been verified. You can now publish carpool rides and accept passengers.',
      type: 'kyc_approved',
    });

    return { success: true };
  }

  /**
   * Reject a driver application with mandatory reason
   */
  async rejectApplication(driverId: string, reason: string): Promise<{ success: boolean; error?: string }> {
    if (!reason || reason.trim().length < 5) {
      return { success: false, error: 'Please provide a clear explanation for rejection (at least 5 characters).' };
    }

    if (isSupabaseConfigured()) {
      try {
        const { error } = await supabase
          .from('driver_profiles')
          .update({
            verification_status: 'rejected',
          })
          .eq('id', driverId);

        if (error) return { success: false, error: error.message };

        // Send in-app notification
        await this.createNotification({
          userId: driverId,
          title: '⚠️ Driver Verification Action Required',
          message: `Your driver verification was not approved: "${reason.trim()}". Please review your details and resubmit.`,
          type: 'kyc_rejected',
        });

        return { success: true };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }

    // Local update
    await this.updateLocalApplicationStatus(driverId, 'rejected', reason.trim());
    await this.createNotification({
      userId: driverId,
      title: '⚠️ Driver Verification Action Required',
      message: `Your driver verification was not approved: "${reason.trim()}". Please review your details and resubmit.`,
      type: 'kyc_rejected',
    });

    return { success: true };
  }

  /**
   * Check for documents expiring within 30 days and trigger alerts
   */
  async checkDocumentExpiries(driver: DriverKycProfile): Promise<{ dlExpiringSoon: boolean; insuranceExpiringSoon: boolean; daysDlLeft: number; daysInsuranceLeft: number }> {
    const now = Date.now();
    const oneDay = 24 * 60 * 60 * 1000;

    let daysDlLeft = 999;
    if (driver.drivingLicenseExpiry) {
      daysDlLeft = Math.ceil((new Date(driver.drivingLicenseExpiry).getTime() - now) / oneDay);
    }

    let daysInsuranceLeft = 999;
    if (driver.vehicle?.insuranceValidUntil) {
      daysInsuranceLeft = Math.ceil((new Date(driver.vehicle.insuranceValidUntil).getTime() - now) / oneDay);
    }

    const dlExpiringSoon = daysDlLeft <= 30 && daysDlLeft > 0;
    const insuranceExpiringSoon = daysInsuranceLeft <= 30 && daysInsuranceLeft > 0;

    if ((dlExpiringSoon || insuranceExpiringSoon) && driver.userId) {
      await this.createNotification({
        userId: driver.userId,
        title: '⚠️ Document Expiring Soon',
        message: dlExpiringSoon
          ? `Your Driving Licence expires in ${daysDlLeft} days. Please update your document to avoid suspension.`
          : `Your Vehicle Insurance expires in ${daysInsuranceLeft} days. Please renew promptly.`,
        type: 'document_expiring',
      });
    }

    return { dlExpiringSoon, insuranceExpiringSoon, daysDlLeft, daysInsuranceLeft };
  }

  /**
   * Create an in-app notification
   */
  async createNotification(notif: { userId: string; title: string; message: string; type: InAppNotification['type'] }): Promise<void> {
    const record: InAppNotification = {
      id: generateUUID(),
      userId: notif.userId,
      title: notif.title,
      message: notif.message,
      type: notif.type,
      isRead: false,
      createdAt: new Date().toISOString(),
    };

    // Save locally
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY_NOTIFICATIONS);
      const list: InAppNotification[] = stored ? JSON.parse(stored) : [];
      list.unshift(record);
      await AsyncStorage.setItem(STORAGE_KEY_NOTIFICATIONS, JSON.stringify(list));
    } catch {
      // Ignore
    }

    // Sync to Supabase
    if (isSupabaseConfigured() && notif.userId) {
      try {
        await supabase.from('notifications').insert([
          {
            user_id: notif.userId,
            title: notif.title,
            message: notif.message,
            type: notif.type,
            is_read: false,
          },
        ]);
      } catch {
        // Ignore
      }
    }
  }

  /**
   * Fetch unread in-app notifications for current user
   */
  async getNotifications(userId: string): Promise<InAppNotification[]> {
    if (isSupabaseConfigured() && userId) {
      try {
        const { data, error } = await supabase
          .from('notifications')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false });

        if (!error && Array.isArray(data)) {
          return data.map((n) => ({
            id: n.id,
            userId: n.user_id,
            title: n.title,
            message: n.message,
            type: n.type,
            isRead: n.is_read,
            createdAt: n.created_at,
          }));
        }
      } catch {
        // Fallback
      }
    }

    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY_NOTIFICATIONS);
      if (stored) return JSON.parse(stored);
    } catch {
      // Ignore
    }

    return [];
  }

  /**
   * Fetch France financial aggregates (advances, refunds, fees) via backend admin endpoint
   */
  async getFranceFinanceStats(): Promise<{
    total_advances_collected: number;
    total_refunds_processed: number;
    net_platform_fees: number;
    total_confirmed_bookings: number;
    driver_totals: Array<{ driver_id: string; direct_amount_eur: number }>;
  }> {
    const backendUrl = process.env.EXPO_PUBLIC_BACKEND_URL || 'https://ridioridiooo.onrender.com';
    let token = '';
    if (isSupabaseConfigured()) {
      const { data } = await supabase.auth.getSession();
      token = data.session?.access_token || '';
    }
    const res = await fetch(`${backendUrl}/api/v1/france/admin/finance`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`Failed to load France finance data: ${res.statusText}`);
    }
    return res.json();
  }

  /**
   * Export France finance data as CSV string
   */
  async exportFranceFinanceCsv(): Promise<string> {
    const backendUrl = process.env.EXPO_PUBLIC_BACKEND_URL || 'https://ridioridiooo.onrender.com';
    let token = '';
    if (isSupabaseConfigured()) {
      const { data } = await supabase.auth.getSession();
      token = data.session?.access_token || '';
    }
    const res = await fetch(`${backendUrl}/api/v1/france/admin/finance/csv`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) {
      throw new Error(`Failed to export CSV: ${res.statusText}`);
    }
    return res.text();
  }

  private async updateLocalApplicationStatus(driverId: string, status: string, reason?: string, trustScore?: number) {
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY_ADMIN_DRIVERS);
      const list: AdminDriverRecord[] = stored ? JSON.parse(stored) : [];
      const updated = list.map((a) => {
        if (a.id === driverId || a.userId === driverId) {
          return {
            ...a,
            status: status as any,
            rejectionReason: reason,
            trustScore: trustScore ?? a.trustScore,
          };
        }
        return a;
      });
      await AsyncStorage.setItem(STORAGE_KEY_ADMIN_DRIVERS, JSON.stringify(updated));
    } catch {
      // Ignore
    }
  }
}

export const adminService = new AdminService();
