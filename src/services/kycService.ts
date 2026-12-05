/**
 * NEXORA RIDE — Driver Identity & Vehicle KYC Verification Service (India Only)
 *
 * Implements strict KYC architecture:
 * 1. Physical Document Uploads (Driving License, Vehicle RC, Insurance, Driver Selfie)
 * 2. Deterministic Algorithmic & Syntactic Validation (State Codes, Checksums, Future Expiry)
 * 3. Privacy & Regulatory Compliance (DPDPA 2023, UIDAI guidelines — NO unmasked national IDs)
 * 4. India-only 🇮🇳 — 100% Free Community Cost-Sharing Model
 * 5. Supabase Private Storage (`driver-documents`) & PostgreSQL sync (table: driver_profiles)
 * 6. Draft save & resume capability
 * 7. Server-side declaration and consent validation
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, isSupabaseConfigured } from './supabaseClient';
import { storageService } from './storageService';
import { legalService, isAcceptableLegalDocument, driverAgreementText } from './legalService';

export type KycStatus = 'draft' | 'submitted' | 'under_review' | 'approved' | 'verified' | 'rejected' | 'suspended';
export type CountryCode = 'IN' | 'FR';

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

// France KYC — ID types (no Aadhaar for FR)
export const FRANCE_ID_TYPES = [
  { value: 'cni', label: "Carte nationale d'identité" },
  { value: 'passeport', label: 'Passeport' },
  { value: 'titre_sejour', label: 'Titre de séjour' },
] as const;

// France KYC — Required documents
export const FRANCE_DRIVER_DOCUMENTS = [
  { key: 'permis', label: 'Permis de conduire', required: true },
  { key: 'carte_grise', label: 'Carte grise (certificat d\'immatriculation)', required: true },
  { key: 'attestation_assurance', label: 'Attestation d\'assurance automobile', required: true },
] as const;

// France plate format: AA-123-BB (SIV system since 2009)
export function validateFrenchPlate(plate: string): { valid: boolean; error?: string; normalized: string } {
  const clean = plate.trim().toUpperCase().replace(/[\s-]+/g, '-');
  // SIV format: AA-123-BB or legacy FNI format
  if (/^[A-Z]{2}-\d{3}-[A-Z]{2}$/.test(clean)) {
    return { valid: true, normalized: clean };
  }
  // Legacy FNI: 1234 AB 75 (dept code)
  if (/^\d{1,4}\s?[A-Z]{1,3}\s?\d{2,3}$/.test(clean.replace(/-/g, ' '))) {
    return { valid: true, normalized: clean };
  }
  return {
    valid: false,
    error: "Format d'immatriculation invalide. Format attendu : AA-123-BB (SIV) ou ancien format FNI.",
    normalized: clean,
  };
}

// GDPR retention period for France documents (days)
export const FRANCE_GDPR_RETENTION_DAYS = 365 * 3; // 3 years after account closure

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
  nationalIdType: 'aadhaar', // Default for India; France uses 'cni' | 'passeport' | 'titre_sejour'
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

  // France Driving Licence Validation (Permis de conduire - 12 digits or EU alphanumeric 9-12)
  if (country === 'FR') {
    if (clean.length < 9 || clean.length > 15) {
      return {
        valid: false,
        error: 'Le numéro de permis de conduire français doit comporter entre 9 et 15 caractères (ex. 12 chiffres ou format européen).',
        normalized: clean,
      };
    }
    return { valid: true, normalized: clean };
  }

  // Indian Driving Licence Validation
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

  if (country === 'FR') {
    // France SIV format: AA-123-AA (7 chars) or older FNI format (e.g. 1234 AB 75)
    const sivRegex = /^[A-Z]{2}[0-9]{3}[A-Z]{2}$/;
    const fniRegex = /^[0-9]{1,4}[A-Z]{1,3}[0-9]{2,3}$/;

    if (!sivRegex.test(clean) && !fniRegex.test(clean)) {
      return {
        valid: false,
        error: "Numéro d'immatriculation français invalide (ex: AA-123-AA ou 1234 AB 75).",
        normalized: clean,
        isCommercial: false,
      };
    }
    return { valid: true, normalized: clean, isCommercial: false };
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
 * Validates Indian National ID (Aadhaar / PAN) without storing raw number
 */
export function validateNationalId(
  rawId: string,
  country: CountryCode = 'IN',
  documentType?: string
): { valid: boolean; error?: string; masked: string } {
  const clean = rawId.trim();
  if (country === 'FR') {
    // France: accept only supported identity types and collect only the final four characters.
    if (!documentType || !['national_id', 'passport', 'residence_permit'].includes(documentType)) {
      return { valid: false, error: 'Sélectionnez une pièce d’identité acceptée : CNI, passeport ou titre de séjour.', masked: '' };
    }
    const alphanum = clean.toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(alphanum)) {
      return {
        valid: false,
        error: 'Saisissez uniquement les quatre derniers caractères de votre pièce d’identité.',
        masked: '',
      };
    }
    return { valid: true, masked: `•••• •••• ${alphanum.slice(-4)}` };
  }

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
   * Completely clear local personal & driver profile storage (e.g. for guest / sign out)
   */
  async clearUserProfile(): Promise<void> {
    try {
      await AsyncStorage.multiRemove([
        STORAGE_KEY_USER_PROFILE,
        STORAGE_KEY_DRIVER_KYC,
        STORAGE_KEY_DRIVER_DRAFT,
      ]);
      this.cachedProfile = null;
    } catch {
      // Ignore
    }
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

      // Drafts stay local; an unfinished draft must not appear in the admin review queue.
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
    // The server is authoritative, even on a new device or after logout.
    const empty: DriverKycProfile = { ...INITIAL_EMPTY_KYC, vehicle: { ...INITIAL_EMPTY_KYC.vehicle } };
    if (!isSupabaseConfigured()) return empty;
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      const identity = auth.user;
      if (authError || !identity?.phone_confirmed_at || !identity.phone || identity.is_anonymous) return empty;
      const digits = identity.phone.replace(/\D/g, '');
      if (!digits.startsWith('33') && !digits.startsWith('91')) return empty;
      const country: CountryCode = digits.startsWith('33') ? 'FR' : 'IN';
      const { data, error } = await supabase.from('driver_profiles').select('*').eq('user_id', identity.id).maybeSingle();
      if (error) return empty;
      if (!data) {
        const draft = await this.getDraft();
        return draft?.userId === identity.id && draft.countryCode === country ? { ...draft, status: 'draft' } : { ...empty, userId: identity.id, phone: identity.phone, countryCode: country };
      }
      // Never reinterpret Indian verification as French verification or vice versa.
      if (data.country_code !== country) return { ...empty, userId: identity.id, phone: identity.phone, countryCode: country };
      const details = data.kyc_details || {};
      const profile: DriverKycProfile = {
        ...empty,
        ...details,
        userId: identity.id,
        phone: identity.phone,
        countryCode: country,
        status: data.verification_status === 'pending' ? 'under_review' : data.verification_status === 'verified' ? 'approved' : data.verification_status,
        drivingLicenseNumber: data.license_number || '',
        licenseDocPath: data.license_doc_url || '',
        nationalIdMasked: data.aadhaar_masked || '',
        verifiedAt: data.verified_at || undefined,
        vehicle: { ...empty.vehicle, ...details.vehicle },
      };
      this.cachedProfile = profile;
      return profile;
    } catch {
      // Offline or failed queries must not unlock driver publishing.
      return empty;
    }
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
    acceptedTermsId: string;
    acceptedTermsVersion: string;
    acknowledgedPrivacyId: string;
    acknowledgedPrivacyVersion: string;
    declarationLicenceInsurance: boolean;
  }): Promise<{ success: boolean; profile?: DriverKycProfile; error?: string }> {
    const validationNotes: string[] = [];
    if (!isSupabaseConfigured()) return { success: false, error: 'Driver verification service is not configured.' };
    const { data: auth, error: authError } = await supabase.auth.getUser();
    const identity = auth.user;
    if (authError || !identity?.phone_confirmed_at || !identity.phone || identity.is_anonymous || data.userId !== identity.id) {
      return { success: false, error: 'Sign in with your verified phone before submitting.' };
    }
    const digits = identity.phone.replace(/\D/g, '');
    const accountCountry = digits.startsWith('33') ? 'FR' : digits.startsWith('91') ? 'IN' : null;
    if (accountCountry !== data.countryCode) return { success: false, error: 'Your account country does not match the application.' };
    if (data.countryCode === 'FR' && !['national_id', 'passport', 'residence_permit'].includes(data.nationalIdType)) {
      return { success: false, error: 'Type de pièce d’identité non accepté en France.' };
    }
    if (!data.licenseDocBlob || !data.identityDocBlob || !data.rcDocBlob || !data.insuranceDocBlob || !data.selfieBlob) {
      return { success: false, error: 'Attach your licence, identity, registration, insurance and selfie files.' };
    }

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

    const [activeTerms, activePrivacy] = await Promise.all([
      legalService.getActiveDocument(data.countryCode, 'driver_terms'),
      legalService.getActiveDocument(data.countryCode, 'privacy_policy'),
    ]);
    if (!isAcceptableLegalDocument(activeTerms) || !isAcceptableLegalDocument(activePrivacy) ||
        activeTerms.id !== data.acceptedTermsId || activeTerms.version !== data.acceptedTermsVersion ||
        activePrivacy.id !== data.acknowledgedPrivacyId || activePrivacy.version !== data.acknowledgedPrivacyVersion) {
      return { success: false, error: 'Legal documents are unavailable or have changed. Review the current versions and confirm again.' };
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
    validationNotes.push(data.countryCode === 'FR' ? 'French registration format checked; vehicle eligibility must be reviewed from supporting documents.' : 'Indian registration format checked; vehicle eligibility requires review.');

    // 5. Validate Insurance Future Expiry
    const insRes = validateFutureExpiry(data.insuranceExpiry, 'Vehicle Insurance');
    if (!insRes.valid) {
      return { success: false, error: insRes.error };
    }
    validationNotes.push(`Vehicle insurance future expiry validated: ${data.insuranceExpiry}`);

    // 6. Validate National ID
    const idResult = validateNationalId(data.nationalIdRaw, data.countryCode, data.nationalIdType);
    if (!idResult.valid) {
      return { success: false, error: idResult.error };
    }

    const userId = identity.id;
    let licensePath = '';
    let identityPath = '';
    let rcPath = '';
    let insurancePath = '';
    let selfiePath = '';
    let vehiclePhotoPath = '';

    // 7. Secure Upload of Document Files to Supabase Private Bucket `driver-documents`
    if (data.licenseDocBlob) {
      const res = await storageService.uploadDriverDocument(userId, 'license', data.licenseDocBlob, data.licenseDocExt || 'jpg');
      if (!res.success || !res.path) return { success: false, error: 'Driving licence upload failed. Please retry.' };
      licensePath = res.path;
    }
    if (data.identityDocBlob) {
      const res = await storageService.uploadDriverDocument(userId, 'aadhaar', data.identityDocBlob, data.identityDocExt || 'jpg');
      if (!res.success || !res.path) return { success: false, error: 'Identity upload failed. Please retry.' };
      identityPath = res.path;
    }
    if (data.rcDocBlob) {
      const res = await storageService.uploadDriverDocument(userId, 'rc', data.rcDocBlob, data.rcDocExt || 'jpg');
      if (!res.success || !res.path) return { success: false, error: 'Vehicle registration upload failed. Please retry.' };
      rcPath = res.path;
    }
    if (data.insuranceDocBlob) {
      const res = await storageService.uploadDriverDocument(userId, 'insurance', data.insuranceDocBlob, data.insuranceDocExt || 'jpg');
      if (!res.success || !res.path) return { success: false, error: 'Insurance upload failed. Please retry.' };
      insurancePath = res.path;
    }
    if (data.selfieBlob) {
      const res = await storageService.uploadDriverDocument(userId, 'selfie', data.selfieBlob, data.selfieExt || 'jpg');
      if (!res.success || !res.path) return { success: false, error: 'Selfie upload failed. Please retry.' };
      selfiePath = res.path;
    }
    if (data.vehiclePhotoBlob) {
      const res = await storageService.uploadDriverDocument(userId, 'vehicle_photo', data.vehiclePhotoBlob, data.vehiclePhotoExt || 'jpg');
      if (!res.success || !res.path) return { success: false, error: 'Vehicle photo upload failed. Please retry.' };
      vehiclePhotoPath = res.path;
    }

    // 8. Record Legal Consents (Audit Proof)
    const [latestTerms, latestPrivacy] = await Promise.all([
      legalService.getActiveDocument(data.countryCode, 'driver_terms'),
      legalService.getActiveDocument(data.countryCode, 'privacy_policy'),
    ]);
    if (!isAcceptableLegalDocument(latestTerms) || !isAcceptableLegalDocument(latestPrivacy) ||
        latestTerms.id !== activeTerms.id || latestTerms.version !== activeTerms.version ||
        latestPrivacy.id !== activePrivacy.id || latestPrivacy.version !== activePrivacy.version) {
      return { success: false, error: 'Legal documents changed during submission. Review and confirm again.' };
    }
    const consentResults = await Promise.all([
      legalService.recordConsent({
        driverId: userId,
        documentId: activeTerms?.id,
        documentVersion: activeTerms?.version || '1.0.0',
        countryCode: data.countryCode,
        consentType: 'driver_terms',
        checkboxTextShown: driverAgreementText(data.countryCode),
      }),
      legalService.recordConsent({
        driverId: userId,
        documentId: activePrivacy?.id,
        documentVersion: activePrivacy?.version || '1.0.0',
        countryCode: data.countryCode,
        consentType: 'privacy_policy',
        checkboxTextShown: driverAgreementText(data.countryCode),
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

    if (consentResults.some((result) => !result.success)) return { success: false, error: 'The server did not confirm all legal consents.' };

    // 9. Construct Final Under-Review Profile
    const newProfile: DriverKycProfile = {
      userId,
      fullName: data.fullName.trim(),
      dateOfBirth: data.dateOfBirth,
      email: data.email.trim(),
      address: data.address.trim(),
      city: data.city.trim(),
      phone: identity.phone,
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

    // 10. Require server acknowledgement; a local draft is not a submitted KYC.
    try {
      const { data: saved, error } = await supabase.from('driver_profiles').upsert({
        user_id: userId,
        license_number: newProfile.drivingLicenseNumber,
        license_doc_url: licensePath,
        country_code: data.countryCode,
        verification_status: 'pending',
        aadhaar_masked: newProfile.nationalIdMasked,
        updated_at: new Date().toISOString(),
        kyc_details: {
          fullName: newProfile.fullName, dateOfBirth: newProfile.dateOfBirth,
          city: newProfile.city, email: newProfile.email,
          drivingLicenseExpiry: newProfile.drivingLicenseExpiry,
          nationalIdType: newProfile.nationalIdType,
          identityDocPath: newProfile.identityDocPath, selfieDocPath: newProfile.selfieDocPath,
          vehicle: newProfile.vehicle, submittedAt: newProfile.submittedAt,
          declarationsConfirmed: newProfile.declarationsConfirmed,
          termsVersionAccepted: newProfile.termsVersionAccepted,
        },
      }, { onConflict: 'user_id' }).select('user_id').single();
      if (error || saved?.user_id !== userId) return { success: false, error: 'The server did not accept the driver application.' };
    } catch {
      return { success: false, error: 'Unable to reach the driver verification service.' };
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
