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
  private async backendRequest(path: string, init: RequestInit = {}): Promise<Response | null> {
    if (!isSupabaseConfigured()) return null;
    const backendUrl = process.env.EXPO_PUBLIC_BACKEND_URL?.trim();
    if (!backendUrl) return null;
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return null;
    return fetch(`${backendUrl}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers || {}),
        Authorization: `Bearer ${token}`,
      },
    });
  }

  /**
   * List all driver applications for review with optional country filter
   */
  async listApplications(statusFilter?: string, countryFilter?: string): Promise<AdminDriverRecord[]> {
    if (isSupabaseConfigured()) {
      try {
        const normalized = statusFilter && statusFilter !== 'all' ? statusFilter : 'all';
        const response = await this.backendRequest(
          `/api/v1/admin/kyc-drivers?status=${encodeURIComponent(normalized)}`
        );
        if (!response) return [];
        if (!response.ok) return [];
        const payload = await response.json();
        const records = Array.isArray(payload?.drivers) ? payload.drivers : [];
        return records
          .map(mapAdminDriverRecord)
          .filter((record: AdminDriverRecord) => !countryFilter || countryFilter === 'all' || record.countryCode === countryFilter);
      } catch {
        return [];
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
        void trustScore;
        const response = await this.backendRequest(`/api/v1/admin/kyc-approve/${encodeURIComponent(driverId)}`, {
          method: 'POST',
        });
        if (!response) return { success: false, error: 'Administrator session is unavailable.' };
        if (!response.ok) return { success: false, error: (await response.json().catch(() => ({}))).detail || 'Approval failed.' };
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }

    return { success: false, error: 'Administrator service is unavailable.' };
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
        const response = await this.backendRequest(`/api/v1/admin/kyc-reject/${encodeURIComponent(driverId)}`, {
          method: 'POST',
          body: JSON.stringify({ reason: reason.trim() }),
        });
        if (!response) return { success: false, error: 'Administrator session is unavailable.' };
        if (!response.ok) return { success: false, error: (await response.json().catch(() => ({}))).detail || 'Rejection failed.' };
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }

    return { success: false, error: 'Administrator service is unavailable.' };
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
    driver_totals: { driver_id: string; direct_amount_eur: number }[];
  }> {
    const backendUrl = process.env.EXPO_PUBLIC_BACKEND_URL?.trim();
    if (!backendUrl) throw new Error('India backend service is not configured.');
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
    const backendUrl = process.env.EXPO_PUBLIC_BACKEND_URL?.trim();
    if (!backendUrl) throw new Error('India backend service is not configured.');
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

function mapAdminDriverRecord(d: any): AdminDriverRecord {
  const profile = d.profiles || {};
  const details = d.kyc_details || {};
  const vehicle = details.vehicle || {};
  const phone = profile.phone || '';
  const status = d.verification_status === 'verified'
    ? 'approved'
    : d.verification_status === 'pending'
      ? 'under_review'
      : d.verification_status;
  return {
    id: d.id,
    userId: d.user_id || d.id,
    fullName: details.fullName || profile.full_name || '',
    city: details.city || '',
    dateOfBirth: details.dateOfBirth,
    email: profile.email || '',
    phone,
    countryCode: d.country_code === 'FR' ? 'FR' : 'IN',
    status,
    drivingLicenseNumber: d.license_number || '',
    drivingLicenseExpiry: details.drivingLicenseExpiry || '',
    licenseDocPath: d.license_doc_url,
    identityDocPath: details.identityDocPath,
    selfieDocPath: details.selfieDocPath,
    nationalIdType: details.nationalIdType || (d.country_code === 'FR' ? 'cni' : 'aadhaar'),
    nationalIdMasked: d.aadhaar_masked || '',
    vehicle: {
      registrationNumber: vehicle.registrationNumber || '',
      make: vehicle.make || '',
      model: vehicle.model || '',
      year: vehicle.year,
      color: vehicle.color || '',
      fuelType: vehicle.fuelType || 'petrol',
      rcDocPath: vehicle.rcDocPath,
      insuranceDocPath: vehicle.insuranceDocPath,
      insuranceValidUntil: vehicle.insuranceValidUntil || '',
      vehiclePhotoPath: vehicle.vehiclePhotoPath,
      seatingCapacity: vehicle.seatingCapacity || 0,
      isCommercial: Boolean(vehicle.isCommercial),
    },
    submittedAt: d.created_at,
    verifiedAt: d.verified_at,
    trustScore: d.rating ? Math.round(Number(d.rating) * 20) : 40,
    isOnline: false,
    declarationsConfirmed: details.declarationsConfirmed === true,
    termsVersionAccepted: details.termsVersionAccepted,
    validationNotes: [],
  };
}

export const adminService = new AdminService();

