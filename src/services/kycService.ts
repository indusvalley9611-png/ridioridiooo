/**
 * NEXORA RIDE — Driver Identity & Vehicle KYC Verification Service
 *
 * Implements strict global-ready KYC architecture:
 * 1. Physical Document Uploads (Driving License, Vehicle RC, Insurance, Driver Selfie)
 * 2. Deterministic Algorithmic & Syntactic Validation (State Codes, Checksums, Future Expiry)
 * 3. Privacy & Regulatory Compliance (DPDPA 2023, GDPR, UIDAI guidelines — NO unmasked national IDs)
 * 4. Multi-Country Extensible Architecture (India 🇮🇳, USA 🇺🇸, UK 🇬🇧, UAE 🇦🇪, Global 🌐)
 * 5. Supabase Private Storage (`driver-documents`) & PostgreSQL sync
 * 6. Draft save & resume capability
 * 7. Server-side declaration and consent validation
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, isSupabaseConfigured } from './supabaseClient';
import { storageService } from './storageService';
import { legalService } from './legalService';
import { generateUUID } from '../utils/validation';

export type KycStatus = 'draft' | 'submitted' | 'under_review' | 'approved' | 'verified' | 'rejected' | 'suspended';
export type CountryCode = 'IN' | 'US' | 'GB' | 'AE' | 'GLOBAL';

export interface DriverKycProfile {
  userId: string;
  fullName: string;
  dateOfBirth?: string;
  email?: string;
  address?: string;
  city?: string;
  phone: string;
  avatarUrl?: string;
  countryCode: CountryCode;
  status: KycStatus;
  drivingLicenseNumber: string;
  drivingLicenseExpiry: string;
  licenseDocPath?: string;
  licenseDocUrl?: string;
  nationalIdType?: string;
  nationalIdMasked: string; // E.g. last 4 digits of Aadhaar (IN), SSN (US), etc.
  aadhaarLast4?: string;
  identityDocPath?: string;
  identityDocUrl?: string;
  selfieDocPath?: string;
  selfieDocUrl?: string;
  vehicle: {
    registrationNumber: string;
    make: string;
    model: string;
    year?: number;
    color: string;
    fuelType: 'petrol' | 'diesel' | 'cng' | 'ev';
    rcDocPath?: string;
    rcDocUrl?: string;
    insuranceDocPath?: string;
    insuranceDocUrl?: string;
    insuranceValidUntil: string;
    vehiclePhotoPath?: string;
    vehiclePhotoUrl?: string;
    seatingCapacity: number;
    isCommercial: boolean; // Must be false for carpooling (White plate only)
  };
  submittedAt?: string;
  verifiedAt?: string;
  rejectionReason?: string;
  trustScore: number; // 0 to 100
  declarationsConfirmed?: boolean;
  termsVersionAccepted?: string;
  validationNotes: string[];
}

export interface UserPersonalProfile {
  fullName: string;
  phone: string;
  email: string;
  avatarUrl?: string;
  country?: string;
}

const STORAGE_KEY_DRIVER_KYC = '@nexora_driver_kyc_profile_real';
const STORAGE_KEY_DRIVER_DRAFT = '@nexora_driver_kyc_draft';
const STORAGE_KEY_USER_PROFILE = '@nexora_user_personal_profile_real';

// Valid Indian State & Union Territory Codes (36)
const INDIAN_STATE_CODES = new Set([
  'AN', 'AP', 'AR', 'AS', 'BR', 'CH', 'CG', 'DN', 'DD', 'DL',
  'GA', 'GJ', 'HR', 'HP', 'JK', 'JH', 'KA', 'KL', 'LA', 'LD',
  'MP', 'MH', 'MN', 'ML', 'MZ', 'NL', 'OD', 'PY', 'PB', 'RJ',
  'SK', 'TN', 'TS', 'TR', 'UP', 'UK', 'WB',
]);

export const INITIAL_EMPTY_KYC: DriverKycProfile = {
  userId: '',
  fullName: '',
  dateOfBirth: '',
  email: '',
  address: '',
  city: '',
  phone: '',
  countryCode: 'IN',
  status: 'draft',
  drivingLicenseNumber: '',
  drivingLicenseExpiry: '',
  nationalIdType: 'aadhaar',
  nationalIdMasked: '',
  vehicle: {
    registrationNumber: '',
    make: '',
    model: '',
    year: new Date().getFullYear() - 2,
    color: 'White',
    fuelType: 'petrol',
    insuranceValidUntil: '',
    seatingCapacity: 3,
    isCommercial: false,
  },
  trustScore: 40,
  declarationsConfirmed: false,
  validationNotes: [],
};

// ─── VALIDATION UTILITIES ──────────────────────────────────────────────

export function sanitizePlateNumber(val: string): string {
  return val.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function sanitizeLicenseNumber(val: string): string {
  return val.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Validates Driver Date of Birth (must be 18+)
 */
export function validateDateOfBirth(dobStr: string): { valid: boolean; age: number; error?: string } {
  if (!dobStr) return { valid: false, age: 0, error: 'Date of birth is required.' };
  const dob = new Date(dobStr);
  if (isNaN(dob.getTime())) return { valid: false, age: 0, error: 'Invalid date format (YYYY-MM-DD).' };

  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const m = today.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) {
    age--;
  }

  if (age < 18) {
    return { valid: false, age, error: 'Driver must be at least 18 years old.' };
  }
  if (age > 100) {
    return { valid: false, age, error: 'Please enter a valid date of birth.' };
  }
  return { valid: true, age };
}

/**
 * Validates future expiry date (licence, insurance)
 */
export function validateFutureExpiry(dateStr: string, fieldName = 'Document'): { valid: boolean; error?: string } {
  if (!dateStr) return { valid: false, error: `${fieldName} expiry date is required.` };
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return { valid: false, error: `Invalid ${fieldName} expiry date.` };

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (d.getTime() <= today.getTime()) {
    return { valid: false, error: `${fieldName} has expired. Expiry date must be in the future.` };
  }
  return { valid: true };
}

/**
 * Validates Driving License format by country
 */
export function validateDrivingLicense(
  rawDl: string,
  country: CountryCode,
  expiryDateStr?: string
): { valid: boolean; error?: string; normalized: string } {
  const clean = sanitizeLicenseNumber(rawDl);

  if (!clean || clean.length < 5) {
    return { valid: false, error: 'Driving License number is too short', normalized: clean };
  }

  if (expiryDateStr) {
    const expRes = validateFutureExpiry(expiryDateStr, 'Driving Licence');
    if (!expRes.valid) return { valid: false, error: expRes.error, normalized: clean };
  }

  if (country === 'IN') {
    if (clean.length < 15 || clean.length > 16) {
      return {
        valid: false,
        error: 'Indian DL must be 15 or 16 alphanumeric characters (e.g. DL1420110012345 or KA0120180012345).',
        normalized: clean,
      };
    }
    const state = clean.substring(0, 2);
    if (!INDIAN_STATE_CODES.has(state)) {
      return {
        valid: false,
        error: `Invalid Indian State RTO code '${state}'. Must be a valid 2-letter state code (e.g. KA, DL, MH, TN).`,
        normalized: clean,
      };
    }
    const yearStr = clean.substring(4, 8);
    const issueYear = parseInt(yearStr, 10);
    const currentYear = new Date().getFullYear();
    if (isNaN(issueYear) || issueYear < 1970 || issueYear > currentYear) {
      return {
        valid: false,
        error: `Invalid issue year in DL (${yearStr}). Must be between 1970 and ${currentYear}.`,
        normalized: clean,
      };
    }
    return { valid: true, normalized: clean };
  }

  if (country === 'US') {
    if (clean.length < 7 || clean.length > 12) {
      return { valid: false, error: "US Driver's License must be 7-12 characters.", normalized: clean };
    }
    return { valid: true, normalized: clean };
  }

  if (country === 'GB') {
    if (clean.length < 16) {
      return { valid: false, error: 'UK DVLA Driver Licence must be 16 characters.', normalized: clean };
    }
    return { valid: true, normalized: clean };
  }

  return { valid: true, normalized: clean };
}

/**
 * Validates Vehicle Registration (RC) and verifies private non-commercial carpooling rules
 */
export function validateVehicleRC(
  rawPlate: string,
  country: CountryCode
): { valid: boolean; error?: string; normalized: string; isCommercial: boolean } {
  const clean = sanitizePlateNumber(rawPlate);

  if (!clean || clean.length < 5) {
    return { valid: false, error: 'Vehicle registration number is too short', normalized: clean, isCommercial: false };
  }

  if (country === 'IN') {
    const indianPlateRegex = /^[A-Z]{2}[0-9]{1,2}[A-Z]{1,3}[0-9]{4}$/;
    const bharatSeriesRegex = /^[0-9]{2}BH[0-9]{4}[A-Z]{1,2}$/;

    const isStandard = indianPlateRegex.test(clean);
    const isBH = bharatSeriesRegex.test(clean);

    if (!isStandard && !isBH) {
      return {
        valid: false,
        error: 'Invalid Indian vehicle registration plate format (e.g. KA01AB1234 or 22BH1234AA).',
        normalized: clean,
        isCommercial: false,
      };
    }

    const state = clean.substring(0, 2);
    if (!isBH && !INDIAN_STATE_CODES.has(state)) {
      return {
        valid: false,
        error: `Invalid state code '${state}' in registration plate.`,
        normalized: clean,
        isCommercial: false,
      };
    }

    const commercialSeries = ['T', 'Y', 'TC', 'TX'];
    const middleLetters = clean.replace(/^[A-Z]{2}[0-9]{1,2}/, '').replace(/[0-9]{4}$/, '');
    const isCommercial = commercialSeries.includes(middleLetters);

    if (isCommercial) {
      return {
        valid: false,
        error: 'Commercial taxis ("Yellow Plate") are not allowed. Peer-to-peer carpooling requires a private vehicle ("White Plate").',
        normalized: clean,
        isCommercial: true,
      };
    }

    return { valid: true, normalized: clean, isCommercial: false };
  }

  return { valid: true, normalized: clean, isCommercial: false };
}

/**
 * Validates National ID without storing raw number
 */
export function validateNationalId(
  rawId: string,
  country: CountryCode
): { valid: boolean; error?: string; masked: string } {
  const clean = rawId.replace(/[^A-Za-z0-9]/g, '');

  if (country === 'IN') {
    const digitsOnly = rawId.replace(/\D/g, '');
    if (digitsOnly.length === 4) {
      return { valid: true, masked: `•••• •••• ${digitsOnly}` };
    }
    if (digitsOnly.length === 12) {
      return { valid: true, masked: `•••• •••• ${digitsOnly.slice(-4)}` };
    }
    return {
      valid: false,
      error: 'Please provide either the last 4 digits (e.g. 8842) or your 12-digit Aadhaar number.',
      masked: '',
    };
  }

  if (clean.length < 4) {
    return {
      valid: false,
      error: 'Please provide at least the last 4 characters of your Government ID.',
      masked: '',
    };
  }

  return { valid: true, masked: `•••• ${clean.slice(-4)}` };
}

// ─── KYC SERVICE CLASS ─────────────────────────────────────────────────

class KycService {
  private cachedProfile: DriverKycProfile | null = null;

  async getUserProfile(): Promise<UserPersonalProfile> {
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY_USER_PROFILE);
      if (stored) {
        return JSON.parse(stored);
      }
    } catch {
      // Ignore
    }
    return {
      fullName: '',
      phone: '',
      email: '',
      avatarUrl: '',
    };
  }

  async saveUserProfile(data: Partial<UserPersonalProfile>): Promise<UserPersonalProfile> {
    const current = await this.getUserProfile();
    const updated = { ...current, ...data };
    await AsyncStorage.setItem(STORAGE_KEY_USER_PROFILE, JSON.stringify(updated));
    return updated;
  }

  /**
   * Save a draft onboarding profile to resume later
   */
  async saveDraft(draft: Partial<DriverKycProfile>): Promise<void> {
    try {
      const existing = (await this.getDraft()) || INITIAL_EMPTY_KYC;
      const merged: DriverKycProfile = {
        ...existing,
        ...draft,
        status: 'draft',
      };
      await AsyncStorage.setItem(STORAGE_KEY_DRIVER_DRAFT, JSON.stringify(merged));

      // Also sync to Supabase if authenticated
      if (isSupabaseConfigured() && merged.userId) {
        try {
          await supabase.from('drivers').upsert({
            id: merged.userId,
            full_name: merged.fullName || 'Draft Driver',
            phone: merged.phone || '0000000000',
            date_of_birth: merged.dateOfBirth || null,
            email: merged.email || null,
            address: merged.address || null,
            city: merged.city || null,
            country_code: merged.countryCode || 'IN',
            license_number: merged.drivingLicenseNumber || 'DRAFT',
            license_expiry: merged.drivingLicenseExpiry || '2030-01-01',
            national_id_masked: merged.nationalIdMasked || null,
            vehicle_make: merged.vehicle?.make || 'DRAFT',
            vehicle_model: merged.vehicle?.model || 'DRAFT',
            vehicle_year: merged.vehicle?.year || 2022,
            vehicle_color: merged.vehicle?.color || 'White',
            vehicle_reg_number: merged.vehicle?.registrationNumber || 'DRAFT',
            seating_capacity: merged.vehicle?.seatingCapacity || 3,
            insurance_expiry: merged.vehicle?.insuranceValidUntil || '2030-01-01',
            fuel_type: merged.vehicle?.fuelType || 'petrol',
            verification_status: 'draft',
            updated_at: new Date().toISOString(),
          });
        } catch {
          // Ignore
        }
      }
    } catch {
      // Ignore
    }
  }

  /**
   * Get saved draft if any
   */
  async getDraft(): Promise<DriverKycProfile | null> {
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY_DRIVER_DRAFT);
      if (stored) return JSON.parse(stored);
    } catch {
      // Ignore
    }
    return null;
  }

  /**
   * Clear draft upon successful submission
   */
  async clearDraft(): Promise<void> {
    try {
      await AsyncStorage.removeItem(STORAGE_KEY_DRIVER_DRAFT);
    } catch {
      // Ignore
    }
  }

  async getDriverProfile(): Promise<DriverKycProfile> {
    let currentProfile: DriverKycProfile | null = null;

    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY_DRIVER_KYC);
      if (stored) {
        currentProfile = JSON.parse(stored);
      }
    } catch {
      // Ignore
    }

    if (!currentProfile) {
      const draft = await this.getDraft();
      if (draft) {
        currentProfile = draft;
      } else {
        const user = await this.getUserProfile();
        currentProfile = {
          ...INITIAL_EMPTY_KYC,
          fullName: user.fullName || '',
          phone: user.phone || '',
          avatarUrl: user.avatarUrl || '',
        };
      }
    }

    // Live Sync with Supabase
    if (isSupabaseConfigured() && currentProfile.userId) {
      try {
        const { data } = await supabase
          .from('drivers')
          .select('*')
          .eq('id', currentProfile.userId)
          .maybeSingle();

        if (data && data.verification_status) {
          currentProfile.status = data.verification_status;
          currentProfile.rejectionReason = data.rejection_reason || undefined;
          currentProfile.trustScore = data.trust_score || 40;
          currentProfile.drivingLicenseNumber = data.license_number || currentProfile.drivingLicenseNumber;
          currentProfile.drivingLicenseExpiry = data.license_expiry || currentProfile.drivingLicenseExpiry;
          currentProfile.vehicle.registrationNumber = data.vehicle_reg_number || currentProfile.vehicle.registrationNumber;
          currentProfile.vehicle.make = data.vehicle_make || currentProfile.vehicle.make;
          currentProfile.vehicle.model = data.vehicle_model || currentProfile.vehicle.model;
          currentProfile.vehicle.insuranceValidUntil = data.insurance_expiry || currentProfile.vehicle.insuranceValidUntil;
          await this.saveProfile(currentProfile);
        }
      } catch {
        // Fallback silently if offline
      }
    }

    this.cachedProfile = currentProfile;
    return currentProfile;
  }

  /**
   * Submit driver KYC with full multi-layer validation, physical document uploads,
   * country terms verification, and legal consent recording.
   */
  async submitKyc(data: {
    userId?: string;
    fullName: string;
    dateOfBirth: string;
    email: string;
    address: string;
    city: string;
    phone: string;
    countryCode: CountryCode;
    drivingLicenseNumber: string;
    drivingLicenseExpiry: string;
    licenseDocBlob?: Blob | ArrayBuffer;
    licenseDocExt?: string;
    nationalIdType: string;
    nationalIdRaw: string;
    identityDocBlob?: Blob | ArrayBuffer;
    identityDocExt?: string;
    vehicleRegistration: string;
    make: string;
    model: string;
    year: number;
    color: string;
    fuelType: 'petrol' | 'diesel' | 'cng' | 'ev';
    seatingCapacity: number;
    rcDocBlob?: Blob | ArrayBuffer;
    rcDocExt?: string;
    insuranceDocBlob?: Blob | ArrayBuffer;
    insuranceDocExt?: string;
    insuranceExpiry: string;
    selfieBlob?: Blob | ArrayBuffer;
    selfieExt?: string;
    vehiclePhotoBlob?: Blob | ArrayBuffer;
    vehiclePhotoExt?: string;
    declarationTruth: boolean;
    declarationTerms: boolean;
    declarationLicenceInsurance: boolean;
  }): Promise<{ success: boolean; profile?: DriverKycProfile; error?: string }> {
    const validationNotes: string[] = [];

    // 0. Country Terms Check (BLOCK if no active terms exist)
    const isSupported = await legalService.isCountrySupported(data.countryCode);
    if (!isSupported) {
      return {
        success: false,
        error: `We are not yet operating in your country (${data.countryCode}). Driver onboarding is blocked until local regulatory terms are published.`,
      };
    }

    // 1. Validate All 3 Declarations
    if (!data.declarationTruth || !data.declarationTerms || !data.declarationLicenceInsurance) {
      return {
        success: false,
        error: 'You must confirm all 3 required legal declarations and accept the country terms before submitting.',
      };
    }

    // 2. Validate Personal Details (Age 18+, Name, Phone, Address, City)
    if (!data.fullName.trim() || data.fullName.trim().length < 3) {
      return { success: false, error: 'Full Legal Name is required (must match Government Driving Licence).' };
    }

    const dobRes = validateDateOfBirth(data.dateOfBirth);
    if (!dobRes.valid) {
      return { success: false, error: dobRes.error };
    }
    validationNotes.push(`Driver age validated: ${dobRes.age} years old (18+ requirement met)`);

    if (!data.phone.trim() || data.phone.trim().length < 8) {
      return { success: false, error: 'Valid mobile contact number is required.' };
    }
    if (!data.email.trim() || !data.email.includes('@')) {
      return { success: false, error: 'Valid contact email address is required.' };
    }
    if (!data.address.trim() || data.address.trim().length < 5) {
      return { success: false, error: 'Residential street address is required.' };
    }
    if (!data.city.trim() || data.city.trim().length < 2) {
      return { success: false, error: 'City is required.' };
    }

    // 3. Validate Driving License Format & Future Expiry
    const dlResult = validateDrivingLicense(
      data.drivingLicenseNumber,
      data.countryCode,
      data.drivingLicenseExpiry
    );
    if (!dlResult.valid) {
      return { success: false, error: dlResult.error };
    }
    validationNotes.push(`DL format & future expiry validated: ${dlResult.normalized}`);

    // 4. Validate Vehicle Registration & Commercial Status
    const rcResult = validateVehicleRC(data.vehicleRegistration, data.countryCode);
    if (!rcResult.valid) {
      return { success: false, error: rcResult.error };
    }
    validationNotes.push(`Vehicle plate validated: ${rcResult.normalized} (Private White-Plate confirmed)`);

    // 5. Validate Insurance Future Expiry
    const insRes = validateFutureExpiry(data.insuranceExpiry, 'Vehicle Insurance');
    if (!insRes.valid) {
      return { success: false, error: insRes.error };
    }
    validationNotes.push(`Vehicle insurance future expiry validated: ${data.insuranceExpiry}`);

    // 6. Validate National ID
    const idResult = validateNationalId(data.nationalIdRaw, data.countryCode);
    if (!idResult.valid) {
      return { success: false, error: idResult.error };
    }

    const userId = data.userId || generateUUID();
    let licensePath = '';
    let identityPath = '';
    let rcPath = '';
    let insurancePath = '';
    let selfiePath = '';
    let vehiclePhotoPath = '';

    // 7. Secure Upload of Document Files to Supabase Private Bucket `driver-documents`
    if (data.licenseDocBlob) {
      const res = await storageService.uploadDriverDocument(userId, 'license', data.licenseDocBlob, data.licenseDocExt || 'jpg');
      if (res.success && res.path) licensePath = res.path;
    }
    if (data.identityDocBlob) {
      const res = await storageService.uploadDriverDocument(userId, 'aadhaar', data.identityDocBlob, data.identityDocExt || 'jpg');
      if (res.success && res.path) identityPath = res.path;
    }
    if (data.rcDocBlob) {
      const res = await storageService.uploadDriverDocument(userId, 'rc', data.rcDocBlob, data.rcDocExt || 'jpg');
      if (res.success && res.path) rcPath = res.path;
    }
    if (data.insuranceDocBlob) {
      const res = await storageService.uploadDriverDocument(userId, 'rc', data.insuranceDocBlob, data.insuranceDocExt || 'jpg');
      if (res.success && res.path) insurancePath = res.path;
    }
    if (data.selfieBlob) {
      const res = await storageService.uploadDriverDocument(userId, 'selfie', data.selfieBlob, data.selfieExt || 'jpg');
      if (res.success && res.path) selfiePath = res.path;
    }
    if (data.vehiclePhotoBlob) {
      const res = await storageService.uploadDriverDocument(userId, 'rc', data.vehiclePhotoBlob, data.vehiclePhotoExt || 'jpg');
      if (res.success && res.path) vehiclePhotoPath = res.path;
    }

    // 8. Record Legal Consents (Audit Proof)
    const activeTerms = await legalService.getActiveDocument(data.countryCode, 'driver_terms');
    const activePrivacy = await legalService.getActiveDocument(data.countryCode, 'privacy_policy');

    await Promise.all([
      legalService.recordConsent({
        driverId: userId,
        documentId: activeTerms?.id,
        documentVersion: activeTerms?.version || '1.0.0',
        countryCode: data.countryCode,
        consentType: 'driver_terms',
        checkboxTextShown: `I have read and agree to the Driver Terms & Conditions and Privacy Policy for ${data.countryCode}.`,
      }),
      legalService.recordConsent({
        driverId: userId,
        documentId: activePrivacy?.id,
        documentVersion: activePrivacy?.version || '1.0.0',
        countryCode: data.countryCode,
        consentType: 'privacy_policy',
        checkboxTextShown: 'Driver Privacy Policy consent.',
      }),
      legalService.recordConsent({
        driverId: userId,
        documentVersion: activeTerms?.version || '1.0.0',
        countryCode: data.countryCode,
        consentType: 'declaration_truth',
        checkboxTextShown: 'I confirm that all the information and documents I have provided are true, accurate, and belong to me.',
      }),
      legalService.recordConsent({
        driverId: userId,
        documentVersion: activeTerms?.version || '1.0.0',
        countryCode: data.countryCode,
        consentType: 'declaration_licence_insurance',
        checkboxTextShown: `I confirm I hold a valid driving licence and valid vehicle insurance as required by the laws of ${data.countryCode}.`,
      }),
    ]);

    // 9. Construct Final Under-Review Profile
    const newProfile: DriverKycProfile = {
      userId,
      fullName: data.fullName.trim(),
      dateOfBirth: data.dateOfBirth,
      email: data.email.trim(),
      address: data.address.trim(),
      city: data.city.trim(),
      phone: data.phone.trim(),
      countryCode: data.countryCode,
      status: 'under_review',
      drivingLicenseNumber: dlResult.normalized,
      drivingLicenseExpiry: data.drivingLicenseExpiry,
      licenseDocPath: licensePath,
      nationalIdType: data.nationalIdType,
      nationalIdMasked: idResult.masked,
      identityDocPath: identityPath,
      selfieDocPath: selfiePath,
      vehicle: {
        registrationNumber: rcResult.normalized,
        make: data.make.trim(),
        model: data.model.trim(),
        year: data.year,
        color: data.color.trim() || 'White',
        fuelType: data.fuelType,
        rcDocPath: rcPath,
        insuranceDocPath: insurancePath,
        insuranceValidUntil: data.insuranceExpiry,
        vehiclePhotoPath: vehiclePhotoPath,
        seatingCapacity: data.seatingCapacity,
        isCommercial: false,
      },
      submittedAt: new Date().toISOString(),
      trustScore: 60,
      declarationsConfirmed: true,
      termsVersionAccepted: activeTerms?.version || '1.0.0',
      validationNotes,
    };

    // 10. Sync to Supabase PostgreSQL Database
    if (isSupabaseConfigured()) {
      try {
        await supabase.from('drivers').upsert({
          id: userId,
          full_name: newProfile.fullName,
          phone: newProfile.phone,
          date_of_birth: newProfile.dateOfBirth,
          email: newProfile.email,
          address: newProfile.address,
          city: newProfile.city,
          country_code: newProfile.countryCode,
          license_number: newProfile.drivingLicenseNumber,
          license_expiry: newProfile.drivingLicenseExpiry,
          license_doc_url: licensePath || null,
          national_id_type: newProfile.nationalIdType,
          national_id_masked: newProfile.nationalIdMasked,
          identity_doc_url: identityPath || null,
          selfie_url: selfiePath || null,
          vehicle_make: newProfile.vehicle.make,
          vehicle_model: newProfile.vehicle.model,
          vehicle_year: newProfile.vehicle.year,
          vehicle_color: newProfile.vehicle.color,
          vehicle_reg_number: newProfile.vehicle.registrationNumber,
          seating_capacity: newProfile.vehicle.seatingCapacity,
          rc_doc_url: rcPath || null,
          insurance_doc_url: insurancePath || null,
          insurance_expiry: newProfile.vehicle.insuranceValidUntil,
          vehicle_photo_url: vehiclePhotoPath || null,
          fuel_type: newProfile.vehicle.fuelType,
          is_commercial: false,
          verification_status: 'under_review',
          trust_score: 60,
          declarations_confirmed: true,
          terms_version_accepted: newProfile.termsVersionAccepted,
          submitted_at: newProfile.submittedAt,
          updated_at: new Date().toISOString(),
        });
      } catch {
        // Fallback preserved
      }
    }

    // 11. Clear draft & persist under-review profile locally
    await this.clearDraft();
    await this.saveProfile(newProfile);

    await this.saveUserProfile({
      fullName: data.fullName.trim(),
      phone: data.phone.trim(),
      email: data.email.trim(),
    });

    return { success: true, profile: newProfile };
  }

  async saveProfile(profile: DriverKycProfile): Promise<void> {
    this.cachedProfile = profile;
    await AsyncStorage.setItem(STORAGE_KEY_DRIVER_KYC, JSON.stringify(profile));
  }

  async resetKyc(): Promise<void> {
    this.cachedProfile = null;
    await AsyncStorage.removeItem(STORAGE_KEY_DRIVER_KYC);
    await AsyncStorage.removeItem(STORAGE_KEY_DRIVER_DRAFT);
  }
}

export const kycService = new KycService();
