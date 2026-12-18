/**
 * NEXORA RIDE — Production Driver Onboarding & Verification Screen
 *
 * Implements full 4-step regulatory driver onboarding:
 * Step 1: Personal Details (DOB 18+, address, city, country, verified phone)
 * Step 2: Documents & Uploads (DL, expiry, ID proof, selfie, Supabase private bucket)
 * Step 3: Vehicle Information (make, model, year, plate, seats, RC, insurance & expiry, photos)
 * Step 4: Review, Country Legal Terms Acceptance, Consent Audit Trail & Submit
 *
 * Lifecycle: draft -> submitted -> under_review -> approved / rejected -> suspended
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Platform,
  Switch,
  Linking,
  Modal,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useRouter } from 'expo-router';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { colors, spacing, borderRadius, shadows, typography } from '@/theme/tokens';
import { supabase } from '@/services/supabaseClient';
import { useAuth } from '@/context/AuthContext';
import { countryService } from '@/services/countryService';
import {
  kycService,
  DriverKycProfile,
  CountryCode,
  validateDateOfBirth,
  validateFutureExpiry,
  validateDrivingLicense,
  validateVehicleRC,
  validateNationalId,
} from '@/services/kycService';
import { legalService, LegalDocument, isAcceptableLegalDocument, driverAgreementText, driverTruthDeclarationText, driverLicenceInsuranceDeclarationText } from '@/services/legalService';
import { adminService } from '@/services/adminService';
import { privacyService } from '@/services/privacyService';
import { LegalDocumentModal } from '@/components/legal/LegalDocumentModal';
import { LoadingRing } from '@/components/common/PremiumLoading';
import { triggerHaptic } from '@/utils/haptics';
import { generateUUID } from '@/utils/validation';
import type { DriverDocumentUpload } from '@/services/storageService';

interface DocumentFile {
  uri: string;
  name: string;
  blob?: Blob;
  ext: string;
}

export default function DriverVerificationScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user: authUser, isAuthenticated } = useAuth();

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const submissionInProgress = useRef(false);
  const documentUploads = useRef(new WeakMap<DocumentFile, DriverDocumentUpload>());
  const [submissionError, setSubmissionError] = useState('');
  const [profile, setProfile] = useState<DriverKycProfile | null>(null);

  // Flow Step: 1 = Personal, 2 = Documents, 3 = Vehicle, 4 = Review & Confirm
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [hasDraft, setHasDraft] = useState(false);

  // Step 1: Personal (India 🇮🇳 & France 🇫🇷)
  const [selectedCountry, setSelectedCountry] = useState<CountryCode>(countryService.getActiveCountrySync());
  const isFrance = selectedCountry === 'FR';
  const [fullName, setFullName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState(authUser?.phone || '');

  // Step 2: Documents
  const [dlNumber, setDlNumber] = useState('');
  const [dlExpiry, setDlExpiry] = useState('');
  const [nationalIdType, setNationalIdType] = useState(countryService.getActiveCountrySync() === 'FR' ? 'national_id' : 'aadhaar');
  const [nationalIdRaw, setNationalIdRaw] = useState('');
  const [dlFile, setDlFile] = useState<DocumentFile | null>(null);
  const [idFile, setIdFile] = useState<DocumentFile | null>(null);
  const [selfieFile, setSelfieFile] = useState<DocumentFile | null>(null);

  // Step 3: Vehicle
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState('2022');
  const [color, setColor] = useState('White');
  const [plateNumber, setPlateNumber] = useState('');
  const [seatCount, setSeatCount] = useState(3);
  const [fuelType, setFuelType] = useState<'petrol' | 'diesel' | 'cng' | 'ev'>('petrol');
  const [insuranceExpiry, setInsuranceExpiry] = useState('');
  const [rcFile, setRcFile] = useState<DocumentFile | null>(null);
  const [insuranceFile, setInsuranceFile] = useState<DocumentFile | null>(null);
  const [vehiclePhotoFile, setVehiclePhotoFile] = useState<DocumentFile | null>(null);

  // Step 4: Legal Declarations & Country Terms
  const [isCountrySupported, setIsCountrySupported] = useState(false);
  const [declarationTruth, setDeclarationTruth] = useState(false);
  const [declarationTerms, setDeclarationTerms] = useState(false);
  const [termsDoc, setTermsDoc] = useState<LegalDocument | null>(null);
  const [privacyDoc, setPrivacyDoc] = useState<LegalDocument | null>(null);
  const [termsRead, setTermsRead] = useState(false);
  const [privacyRead, setPrivacyRead] = useState(false);
  const [declarationLicenceInsurance, setDeclarationLicenceInsurance] = useState(false);

  // Legal Document View Modal
  const [legalModalDoc, setLegalModalDoc] = useState<LegalDocument | null>(null);
  const [isLegalModalOpen, setIsLegalModalOpen] = useState(false);

  // Privacy Data Modal
  const [isPrivacyModalOpen, setIsPrivacyModalOpen] = useState(false);
  const [exportData, setExportData] = useState<any>(null);

  // Expiry Alerts
  const [expiryAlert, setExpiryAlert] = useState<{ dlExpiringSoon: boolean; insuranceExpiringSoon: boolean; daysDlLeft: number; daysInsuranceLeft: number } | null>(null);

  // Load existing profile / draft on mount
  const loadInitialData = useCallback(async () => {
    setLoading(true);
    try {
      const market = await countryService.getActiveCountry();
      setSelectedCountry(market);
      const p = await kycService.getDriverProfile();
      setProfile(p.countryCode === market ? p : null);
      setNationalIdType(market === 'FR' ? (p.countryCode === market && ['national_id', 'passport', 'residence_permit'].includes(p.nationalIdType || '') ? p.nationalIdType! : 'national_id') : (p.countryCode === market && p.nationalIdType ? p.nationalIdType : 'aadhaar'));
      if (p.countryCode && p.countryCode !== market) return;

      if (authUser?.phone) setPhone(authUser.phone);

      if (p.fullName) setFullName(p.fullName);
      if (p.dateOfBirth) setDateOfBirth(p.dateOfBirth);
      if (p.email) setEmail(p.email);
      if (p.address) setAddress(p.address);
      if (p.city) setCity(p.city);
      if (p.drivingLicenseNumber) setDlNumber(p.drivingLicenseNumber);
      if (p.drivingLicenseExpiry) setDlExpiry(p.drivingLicenseExpiry);
      if (p.nationalIdMasked) setNationalIdRaw(p.nationalIdMasked.replace(/[^A-Z0-9]/gi, ''));
      if (p.vehicle?.make) setMake(p.vehicle.make);
      if (p.vehicle?.model) setModel(p.vehicle.model);
      if (p.vehicle?.year) setYear(p.vehicle.year.toString());
      if (p.vehicle?.color) setColor(p.vehicle.color);
      if (p.vehicle?.registrationNumber) setPlateNumber(p.vehicle.registrationNumber);
      if (p.vehicle?.seatingCapacity) setSeatCount(p.vehicle.seatingCapacity);
      if (p.vehicle?.fuelType) setFuelType(p.vehicle.fuelType);
      if (p.vehicle?.insuranceValidUntil) setInsuranceExpiry(p.vehicle.insuranceValidUntil);

      const draft = await kycService.getDraft();
      if (draft && draft.userId === authUser?.id && draft.countryCode === market && draft.fullName && p.status === 'draft') {
        setHasDraft(true);
      }

      // Check document expiry if approved
      if (p.status === 'approved') {
        const exp = await adminService.checkDocumentExpiries(p);
        setExpiryAlert(exp);
      }

      // Check country support for selected country
      const supported = await legalService.isCountrySupported(market);
      setIsCountrySupported(supported);
    } finally {
      setLoading(false);
    }
  }, [authUser]);

  useEffect(() => {
    void Promise.resolve().then(loadInitialData);
  }, [loadInitialData]);

  // Update country support status whenever country changes
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      setIsCountrySupported(false);
      setDeclarationTerms(false);
      setTermsDoc(null); setPrivacyDoc(null); setTermsRead(false); setPrivacyRead(false);
      const [terms, privacy] = await Promise.all([legalService.getActiveDocument(selectedCountry, 'driver_terms'), legalService.getActiveDocument(selectedCountry, 'privacy_policy')]);
      if (!active) return;
      setTermsDoc(terms); setPrivacyDoc(privacy);
      setIsCountrySupported(isAcceptableLegalDocument(terms) && isAcceptableLegalDocument(privacy));
    });
    return () => { active = false; };
  }, [selectedCountry, step, authUser?.id]);

  // ─── File Pickers ──────────────────────────────────────────────────────────
  const pickFile = async (
    target: 'dl' | 'id' | 'selfie' | 'rc' | 'insurance' | 'vehiclePhoto',
    source: 'camera' | 'library' = 'library'
  ) => {
    try {
      let result;
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('Permission Denied', 'Camera access is required to capture documents.');
          return;
        }
        result = await ImagePicker.launchCameraAsync({
          quality: 0.85,
          allowsEditing: true,
        });
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('Permission Denied', 'Media library access is required.');
          return;
        }
        result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          quality: 0.85,
          allowsEditing: true,
        });
      }

      if (!result.canceled && result.assets && result.assets[0]) {
        const asset = result.assets[0];
        const uri = asset.uri;
        const ext = uri.split('.').pop()?.toLowerCase() || 'jpg';
        const docFile: DocumentFile = {
          uri,
          name: `${target}_${Date.now()}.${ext}`,
          ext,
        };

        if (target === 'dl') setDlFile(docFile);
        if (target === 'id') setIdFile(docFile);
        if (target === 'selfie') setSelfieFile(docFile);
        if (target === 'rc') setRcFile(docFile);
        if (target === 'insurance') setInsuranceFile(docFile);
        if (target === 'vehiclePhoto') setVehiclePhotoFile(docFile);

        triggerHaptic.selection();
      }
    } catch {
      Alert.alert('Error', 'Unable to load file. Please try again.');
    }
  };

  // ─── Save Draft ────────────────────────────────────────────────────────────
  const handleSaveDraft = async () => {
    await kycService.saveDraft({
      userId: authUser?.id,
      fullName: fullName.trim(),
      dateOfBirth,
      email: email.trim(),
      address: address.trim(),
      city: city.trim(),
      phone,
      countryCode: selectedCountry,
      drivingLicenseNumber: dlNumber.trim(),
      drivingLicenseExpiry: dlExpiry,
      nationalIdType,
      nationalIdMasked: nationalIdRaw ? `•••• ${nationalIdRaw.slice(-4)}` : '',
      vehicle: {
        make: make.trim(),
        model: model.trim(),
        year: parseInt(year, 10) || 2022,
        color,
        registrationNumber: plateNumber.trim(),
        seatingCapacity: seatCount,
        fuelType,
        insuranceValidUntil: insuranceExpiry,
        isCommercial: false,
      },
    });

    triggerHaptic.success();
    Alert.alert('Draft Saved', 'Your application progress has been saved. You can resume at any time.');
  };

  // ─── Step Navigation Handlers ──────────────────────────────────────────────
  const handleNextFromPersonal = () => {
    if (!fullName.trim() || fullName.trim().length < 3) {
      Alert.alert('Required Field', 'Please enter your Full Legal Name as printed on your Driving Licence.');
      triggerHaptic.error();
      return;
    }

    const dobRes = validateDateOfBirth(dateOfBirth);
    if (!dobRes.valid) {
      Alert.alert('Date of Birth Validation', dobRes.error);
      triggerHaptic.error();
      return;
    }

    if (!email.trim() || !email.includes('@')) {
      Alert.alert('Invalid Email', 'Please provide a valid email address.');
      triggerHaptic.error();
      return;
    }

    if (!address.trim() || address.trim().length < 5) {
      Alert.alert('Required Field', 'Please provide your residential address.');
      triggerHaptic.error();
      return;
    }

    if (!city.trim() || city.trim().length < 2) {
      Alert.alert('Required Field', 'Please provide your city.');
      triggerHaptic.error();
      return;
    }

    triggerHaptic.selection();
    setStep(2);
  };

  const handleNextFromDocuments = () => {
    if (!dlFile || !idFile || !selfieFile) {
      Alert.alert(isFrance ? 'Justificatifs requis' : 'Required documents', isFrance ? 'Ajoutez le permis de conduire, la pièce d’identité et la photo du conducteur.' : 'Attach your licence, identity document and selfie.');
      return;
    }
    const dlRes = validateDrivingLicense(dlNumber, selectedCountry, dlExpiry);
    if (!dlRes.valid) {
      Alert.alert('Driving Licence Error', dlRes.error);
      triggerHaptic.error();
      return;
    }

    const idRes = validateNationalId(nationalIdRaw, selectedCountry, nationalIdType);
    if (!idRes.valid) {
      Alert.alert('National ID Error', idRes.error);
      triggerHaptic.error();
      return;
    }

    triggerHaptic.selection();
    setStep(3);
  };

  const handleNextFromVehicle = () => {
    if (!make.trim() || !model.trim()) {
      Alert.alert('Vehicle Details Required', 'Please enter your vehicle make and model.');
      triggerHaptic.error();
      return;
    }

    if (!rcFile || !insuranceFile) {
      Alert.alert(isFrance ? 'Justificatifs requis' : 'Required documents', isFrance ? 'Ajoutez la carte grise et le justificatif d’assurance automobile.' : 'Attach vehicle registration and insurance documents.');
      return;
    }
    const rcRes = validateVehicleRC(plateNumber, selectedCountry);
    if (!rcRes.valid) {
      Alert.alert('Registration Plate Error', rcRes.error);
      triggerHaptic.error();
      return;
    }

    const insRes = validateFutureExpiry(insuranceExpiry, 'Vehicle Insurance');
    if (!insRes.valid) {
      Alert.alert('Insurance Expiry Error', insRes.error);
      triggerHaptic.error();
      return;
    }

    triggerHaptic.selection();
    setStep(4);
  };

  // ─── Open Legal Terms Modal ────────────────────────────────────────────────
  const handleOpenTerms = async (type: 'driver_terms' | 'privacy_policy') => {
    const doc = type === 'driver_terms' ? termsDoc : privacyDoc;
    if (!doc) {
      Alert.alert('Not Operating in Country', `We are not yet operating in ${selectedCountry}. Terms not available.`);
      return;
    }
    setLegalModalDoc(doc);
    setIsLegalModalOpen(true);
  };

  // ─── Submit Application ────────────────────────────────────────────────────
  const handleSubmitApplication = async () => {
    if (submissionInProgress.current) return;
    setSubmissionError('');
    if (!isCountrySupported) {
      Alert.alert(
        'Country Not Supported',
        `We are not yet operating in your country (${selectedCountry}). Submission is strictly blocked until local regulations are active.`
      );
      triggerHaptic.error();
      return;
    }

    if (!declarationTruth || !declarationTerms || !declarationLicenceInsurance || !termsRead || !privacyRead || !isAcceptableLegalDocument(termsDoc) || !isAcceptableLegalDocument(privacyDoc)) {
      Alert.alert(
        'Declarations Required',
        'You must tick all 3 checkboxes confirming your details, accepting country terms, and confirming valid insurance.'
      );
      triggerHaptic.error();
      return;
    }

    submissionInProgress.current = true;
    setSubmitting(true);
    triggerHaptic.impactMedium();

    try {
      if (!authUser || !dlFile || !idFile || !rcFile || !insuranceFile || !selfieFile) {
        Alert.alert('Required documents', 'Sign in and select all required driver documents before submitting.');
        return;
      }
      const readDocument = async (file: DocumentFile): Promise<ArrayBuffer> => {
        const response = await fetch(file.uri);
        if (!response.ok) throw new Error('Unable to read selected document. Please select it again.');
        const bytes = await response.arrayBuffer();
        if (bytes.byteLength === 0 || bytes.byteLength > 10 * 1024 * 1024) throw new Error('Document is empty or exceeds 10 MB.');
        return bytes;
      };
      const [licenseDocBlob, identityDocBlob, rcDocBlob, insuranceDocBlob, selfieBlob, vehiclePhotoBlob] = await Promise.all([
        readDocument(dlFile), readDocument(idFile), readDocument(rcFile), readDocument(insuranceFile), readDocument(selfieFile),
        vehiclePhotoFile ? readDocument(vehiclePhotoFile) : Promise.resolve(undefined),
      ]);
      const getUpload = (file: DocumentFile): DriverDocumentUpload => {
        const existing = documentUploads.current.get(file);
        if (existing) return existing;
        const attempt = { id: generateUUID() };
        documentUploads.current.set(file, attempt);
        return attempt;
      };

      const res = await kycService.submitKyc({
        documentUploads: {
          license: getUpload(dlFile),
          aadhaar: getUpload(idFile),
          rc: getUpload(rcFile),
          insurance: getUpload(insuranceFile),
          selfie: getUpload(selfieFile),
          vehicle_photo: vehiclePhotoFile ? getUpload(vehiclePhotoFile) : undefined,
        },
        licenseDocBlob, licenseDocExt: dlFile.ext,
        identityDocBlob, identityDocExt: idFile.ext,
        rcDocBlob, rcDocExt: rcFile.ext,
        insuranceDocBlob, insuranceDocExt: insuranceFile.ext,
        selfieBlob, selfieExt: selfieFile.ext,
        vehiclePhotoBlob, vehiclePhotoExt: vehiclePhotoFile?.ext,
        userId: authUser?.id,
        fullName: fullName.trim(),
        dateOfBirth,
        email: email.trim(),
        address: address.trim(),
        city: city.trim(),
        phone: phone.trim(),
        countryCode: selectedCountry,
        drivingLicenseNumber: dlNumber.trim(),
        drivingLicenseExpiry: dlExpiry,
        nationalIdType,
        nationalIdRaw,
        vehicleRegistration: plateNumber.trim(),
        make: make.trim(),
        model: model.trim(),
        year: parseInt(year, 10) || 2022,
        color: color.trim() || 'White',
        fuelType,
        seatingCapacity: seatCount,
        insuranceExpiry,
        declarationTruth,
        declarationTerms,
        acceptedTermsId: termsDoc.id,
        acceptedTermsVersion: termsDoc.version,
        acknowledgedPrivacyId: privacyDoc.id,
        acknowledgedPrivacyVersion: privacyDoc.version,
        declarationLicenceInsurance,
      });

      if (res.success && res.profile) {
        setProfile(res.profile);
        triggerHaptic.success();
        Alert.alert(
          '🎉 Application Submitted!',
          'Your application has been received for review. Approval is required before you can publish rides.'
        );
      } else {
        setSubmissionError(res.error || 'Unable to submit the application. Please check your details and retry.');
        triggerHaptic.error();
      }
    } catch (error: unknown) {
      setSubmissionError(error instanceof Error ? error.message : 'Unable to submit the application. Please retry.');
      triggerHaptic.error();
    } finally {
      submissionInProgress.current = false;
      setSubmitting(false);
    }
  };

  // ─── Privacy: Export & Delete ──────────────────────────────────────────────
  const [openingStripe, setOpeningStripe] = useState(false);
  const openDriverOnboarding = async () => {
    setOpeningStripe(true);
    try {
      const { data } = await supabase.auth.getSession();
      if (!data.session) throw new Error('Veuillez vous reconnecter.');
      const base = process.env.EXPO_PUBLIC_BACKEND_URL?.trim();
      if (!base) throw new Error('Backend service is not configured.');
      const response = await fetch(base + '/api/v1/france/driver/payout-onboarding', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + data.session.access_token },
      });
      if (!response.ok) throw new Error('Impossible de démarrer la configuration Stripe.');
      const { url } = await response.json();
      if (typeof url !== 'string' || !url.startsWith('https://connect.stripe.com/')) {
        throw new Error('Lien Stripe indisponible.');
      }
      await Linking.openURL(url);
    } catch (error) {
      Alert.alert('Stripe', error instanceof Error ? error.message : 'Veuillez réessayer.');
    } finally {
      setOpeningStripe(false);
    }
  };

  const handleExportData = async () => {
    if (!authUser?.id) return;
    try {
      const data = await privacyService.exportUserData(authUser.id);
      setExportData(data);
      setIsPrivacyModalOpen(true);
    } catch {
      Alert.alert(isFrance ? 'Export indisponible' : 'Export unavailable', isFrance ? 'Réessayez après avoir vérifié votre connexion.' : 'Check your connection and retry.');
    }
  };

  const handleDeleteRequest = () => {
    Alert.alert(
      'Request Account & Data Deletion',
      isFrance ? 'Vous pouvez demander l’effacement de vos données au titre du RGPD, sous réserve des exceptions légales. Continuer ?' : 'Request deletion of your data, subject to applicable legal retention requirements. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Submit Deletion Request',
          style: 'destructive',
          onPress: async () => {
            if (authUser?.id) {
              const result = await privacyService.requestAccountDeletion(authUser.id);
              Alert.alert(result.success ? (isFrance ? 'Demande enregistrée' : 'Request recorded') : (isFrance ? 'Demande non enregistrée' : 'Request not recorded'), isFrance ? (result.success ? 'Votre demande a été enregistrée et doit être examinée.' : 'Réessayez ultérieurement.') : result.message);
            }
          },
        },
      ]
    );
  };

  if (loading) {
    const label = isFrance ? 'Chargement du statut de vérification…' : 'Loading driver verification status…';
    return (
      <SafeAreaView style={styles.centerContainer} accessibilityRole="progressbar" accessibilityLabel={label} accessibilityState={{ busy: true }}>
        <LoadingRing color="#0D9488" size={26} />
        <Text style={styles.loadingText}>{label}</Text>
      </SafeAreaView>
    );
  }

  // ─── POST-SUBMISSION STATUS VIEWS ──────────────────────────────────────────
  if (profile && (profile.status === 'under_review' || profile.status === 'approved' || profile.status === 'rejected')) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <StatusBar style="dark" />
        <ScrollView contentContainerStyle={styles.statusContent} showsVerticalScrollIndicator={false}>
          {/* Header */}
          <View style={styles.topBar}>
            <TouchableOpacity onPress={() => router.back()} hitSlop={10}>
              <Ionicons name="arrow-back" size={24} color="#0F172A" />
            </TouchableOpacity>
            <Text style={styles.topBarTitle}>{isFrance ? "Vérification du conducteur" : "Driver Verification"}</Text>
            <TouchableOpacity onPress={handleExportData} hitSlop={10}>
              <Ionicons name="shield-checkmark-outline" size={22} color="#0D9488" />
            </TouchableOpacity>
          </View>

          {/* Expiry Alert Warning if document near expiry */}
          {expiryAlert && (expiryAlert.dlExpiringSoon || expiryAlert.insuranceExpiringSoon) && (
            <View style={styles.urgentExpiryBanner}>
              <Ionicons name="alert-circle" size={20} color="#DC2626" />
              <View style={{ flex: 1 }}>
                <Text style={styles.urgentExpiryTitle}>{isFrance ? "Renouvellement des justificatifs requis" : "Mandatory Document Renewal Required"}</Text>
                <Text style={styles.urgentExpirySub}>
                  {expiryAlert.dlExpiringSoon
                    ? `Driving licence expires in ${expiryAlert.daysDlLeft} days.`
                    : `Vehicle insurance expires in ${expiryAlert.daysInsuranceLeft} days.`}{' '}
                  Upload renewal to prevent driving interruption.
                </Text>
              </View>
            </View>
          )}

          {/* Status Hero Card */}
          <View style={[styles.statusHeroCard, profile.status === 'approved' && styles.statusHeroCardApproved, profile.status === 'rejected' && styles.statusHeroCardRejected]}>
            <View style={[styles.statusHeroIconBox, profile.status === 'approved' && styles.statusHeroIconBoxApproved, profile.status === 'rejected' && styles.statusHeroIconBoxRejected]}>
              <Ionicons
                name={
                  profile.status === 'approved'
                    ? 'checkmark-circle'
                    : profile.status === 'rejected'
                    ? 'close-circle'
                    : 'time'
                }
                size={40}
                color={
                  profile.status === 'approved'
                    ? '#059669'
                    : profile.status === 'rejected'
                    ? '#DC2626'
                    : '#0284C7'
                }
              />
            </View>

            <Text style={styles.statusHeroTitle}>
              {profile.status === 'approved'
                ? (isFrance ? 'Compte conducteur vérifié ✓' : 'Verified Driver Account ✓')
                : profile.status === 'rejected'
                ? (isFrance ? 'Demande à corriger' : 'Application Action Required')
                : (isFrance ? 'Demande en cours d’examen' : 'Application Under Review')}
            </Text>

            <Text style={styles.statusHeroSub}>
              {profile.status === 'approved'
                ? (isFrance ? 'Votre permis de conduire et votre certificat d’immatriculation ont été examinés et approuvés. La publication reste soumise aux conditions applicables.' : 'Your Government Driving License and private vehicle RC have been approved. You are licensed to offer empty carpool seats.')
                : profile.status === 'rejected'
                ? profile.rejectionReason || (isFrance ? 'Vérifiez vos justificatifs puis renvoyez votre demande.' : 'Please review your uploaded documents and resubmit.')
                : (isFrance ? 'Vos justificatifs sont en cours d’examen.' : 'Your submitted driving documents are under review.')}
            </Text>

            {/* Stepper progress for under_review */}
            {profile.status === 'under_review' && (
              <View style={styles.stepperContainer}>
                <View style={styles.stepperRow}>
                  <Ionicons name="checkmark-circle" size={18} color="#059669" />
                  <Text style={styles.stepperLabelDone}>{isFrance ? "1. Demande et consentements enregistrés" : "1. Application & Legal Consents Recorded"}</Text>
                </View>
                <View style={styles.stepperRow}>
                  <ActivityIndicator size="small" color="#0284C7" style={{ marginRight: 4 }} />
                  <Text style={styles.stepperLabelActive}>{isFrance ? '2. Vérification des justificatifs en cours' : '2. Regional RTO Verification in Progress'}</Text>
                </View>
                <View style={styles.stepperRow}>
                  <Ionicons name="ellipse-outline" size={18} color="#94A3B8" />
                  <Text style={styles.stepperLabelPending}>{isFrance ? "3. Accès à la publication de trajets" : "3. Publishing Studio Unlock"}</Text>
                </View>
              </View>
            )}

            {/* Actions depending on status */}
            {profile.status === 'approved' ? (
              <TouchableOpacity
                style={styles.actionPrimaryBtn}
                onPress={() => router.push('/(tabs)/publish')}
                activeOpacity={0.88}
              >
                <Ionicons name="add-circle" size={18} color="#0A2500" />
                <Text style={styles.actionPrimaryBtnText}>{isFrance ? "Publier un trajet" : "Go to Publish Studio"}</Text>
              </TouchableOpacity>
            ) : profile.status === 'rejected' ? (
              <TouchableOpacity
                style={styles.actionPrimaryBtn}
                onPress={() => {
                  setStep(1);
                  setProfile(null);
                }}
                activeOpacity={0.88}
              >
                <Ionicons name="refresh" size={18} color="#0A2500" />
                <Text style={styles.actionPrimaryBtnText}>{isFrance ? "Modifier et renvoyer la demande" : "Edit & Resubmit Application"}</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Submitted Details Summary Card */}
          <View style={styles.card}>
            <Text style={styles.cardSectionTitle}>{isFrance ? "JUSTIFICATIFS ENREGISTRÉS" : "RECORDED VERIFICATION DETAILS"}</Text>

            <View style={styles.summaryItem}>
              <Text style={styles.summaryLabel}>{isFrance ? "Nom légal du conducteur" : "Driver Legal Name"}</Text>
              <Text style={styles.summaryValue}>{profile.fullName}</Text>
            </View>

            <View style={styles.summaryItem}>
              <Text style={styles.summaryLabel}>{isFrance ? "Téléphone vérifié" : "Verified Phone"}</Text>
              <Text style={styles.summaryValue}>{profile.phone}</Text>
            </View>

            <View style={styles.summaryItem}>
              <Text style={styles.summaryLabel}>{isFrance ? "Permis de conduire" : "Driving Licence (DL)"}</Text>
              <Text style={styles.summaryValue}>{profile.drivingLicenseNumber}</Text>
            </View>

            <View style={styles.summaryItem}>
              <Text style={styles.summaryLabel}>{isFrance ? "Expiration du permis" : "Licence Expiry"}</Text>
              <Text style={styles.summaryValue}>{profile.drivingLicenseExpiry}</Text>
            </View>

            <View style={styles.summaryItem}>
              <Text style={styles.summaryLabel}>{isFrance ? "Immatriculation" : "Vehicle Plate"}</Text>
              <Text style={styles.summaryValue}>{profile.vehicle?.registrationNumber}{isFrance ? '' : ' (White Plate)'}</Text>
            </View>

            <View style={styles.summaryItem}>
              <Text style={styles.summaryLabel}>{isFrance ? "Expiration de l’assurance" : "Insurance Expiry"}</Text>
              <Text style={styles.summaryValue}>{profile.vehicle?.insuranceValidUntil}</Text>
            </View>

            <View style={styles.summaryItem}>
              <Text style={styles.summaryLabel}>{isFrance ? "Version des conditions acceptées" : "Terms Version Consented"}</Text>
              <Text style={styles.summaryValue}>{profile.termsVersionAccepted || '—'}</Text>
            </View>
          </View>

          {/* Privacy & Data Rights Links */}
          <View style={styles.privacyLinkRow}>
            {profile.status === 'approved' && profile.countryCode === 'FR' && (
              <TouchableOpacity disabled={openingStripe} onPress={openDriverOnboarding} style={styles.privacyLinkBtn}>
                <Text>{openingStripe ? 'Ouverture de Stripe…' : 'Configurer mes versements Stripe'}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={handleExportData} style={styles.privacyLinkBtn}>
              <Ionicons name="download-outline" size={15} color="#0D9488" />
              <Text style={styles.privacyLinkText}>{isFrance ? "Exporter mes données (JSON)" : "Export My Data (JSON)"}</Text>
            </TouchableOpacity>

            <TouchableOpacity onPress={handleDeleteRequest} style={styles.privacyLinkBtn}>
              <Ionicons name="trash-outline" size={15} color="#EF4444" />
              <Text style={[styles.privacyLinkText, { color: '#EF4444' }]}>{isFrance ? "Demander l’effacement de mes données" : "Request Data Deletion"}</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ─── 4-STEP ONBOARDING FORM ───────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar style="dark" />

      {/* Top Bar with Stepper & Save Draft */}
      <View style={styles.topBar}>
        <TouchableOpacity
          onPress={() => {
            if (step > 1) {
              setStep((prev) => (prev - 1) as any);
            } else {
              router.back();
            }
          }}
          hitSlop={10}
        >
          <Ionicons name="arrow-back" size={24} color="#0F172A" />
        </TouchableOpacity>

        <View style={styles.stepIndicator}>
          <Text style={styles.stepIndicatorText}>Step {step} of 4</Text>
          <Text style={styles.stepIndicatorTitle}>
            {step === 1 ? 'Personal' : step === 2 ? 'Documents' : step === 3 ? 'Vehicle' : 'Review & Legal'}
          </Text>
        </View>

        <TouchableOpacity onPress={handleSaveDraft} style={styles.saveDraftBtn}>
          <Ionicons name="bookmark-outline" size={16} color="#0D9488" />
          <Text style={styles.saveDraftBtnText}>{isFrance ? "Enregistrer" : "Save"}</Text>
        </TouchableOpacity>
      </View>

      {/* Resumed draft hint banner */}
      {hasDraft && step === 1 && (
        <View style={styles.draftHintBanner}>
          <Ionicons name="information-circle-outline" size={16} color="#0F766E" />
          <Text style={styles.draftHintText}>{isFrance ? "Brouillon enregistré restauré." : "Resumed your previously saved draft."}</Text>
        </View>
      )}

      {/* Model Announcement Banner */}
      <View style={styles.freeDriverBanner}>
        <Ionicons name="sparkles" size={15} color="#059669" />
        <Text style={styles.freeDriverBannerText}>
          {selectedCountry === 'FR'
            ? 'France • Covoiturage avec partage des frais'
            : '100% Free Verification in India • Zero Subscription • 0% Commission'}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.formScroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {/* ── STEP 1: PERSONAL DETAILS ── */}
        {step === 1 && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{isFrance ? "1. Informations personnelles" : "1. Personal Information"}</Text>
            <Text style={styles.cardSub}>{isFrance ? "Les informations doivent correspondre à votre permis de conduire." : "Details must match your official Government Driving Licence."}</Text>

            <Text style={styles.inputLabel}>{isFrance ? 'PAYS D’ACTIVITÉ' : 'OPERATING JURISDICTION'}</Text>
            <View style={styles.indiaLockedCard}>
              <Text style={styles.indiaLockedTitle}>{isFrance ? 'France — Covoiturage avec partage des frais' : 'India — Community carpooling'}</Text>
              <Text style={styles.indiaLockedSub}>{isFrance ? 'Code des transports — articles L. 3132-1 et R. 3132-1' : 'Indian market — applicable local transport rules'}</Text>
            </View>

            {/* Full Name */}
            <Text style={styles.inputLabel}>{isFrance ? "NOM COMPLET (SUR LA PIÈCE D’IDENTITÉ) *" : "FULL NAME (AS ON ID) *"}</Text>
            <TextInput
              style={styles.textInput}
              placeholder={isFrance ? 'ex. Camille Martin' : 'e.g. Rahul Sharma'}
              placeholderTextColor="#94A3B8"
              value={fullName}
              onChangeText={setFullName}
            />

            {/* Date of Birth */}
            <Text style={styles.inputLabel}>{isFrance ? "DATE DE NAISSANCE (18 ANS MINIMUM) *" : "DATE OF BIRTH (MUST BE 18+) *"}</Text>
            <TextInput
              style={styles.textInput}
              placeholder="YYYY-MM-DD (e.g. 1996-08-15)"
              placeholderTextColor="#94A3B8"
              value={dateOfBirth}
              onChangeText={setDateOfBirth}
            />

            {/* Phone (Read-Only from auth) */}
            <Text style={styles.inputLabel}>{isFrance ? "NUMÉRO DE MOBILE VÉRIFIÉ (LECTURE SEULE) *" : "VERIFIED MOBILE NUMBER (READ-ONLY) *"}</Text>
            <View style={styles.readOnlyInput}>
              <Ionicons name="lock-closed" size={14} color="#64748B" style={{ marginRight: 6 }} />
              <Text style={styles.readOnlyText}>{phone || authUser?.phone || (isFrance ? '+33 •••••••••' : '+91 ••••••••••')}</Text>
              <View style={styles.verifiedTag}>
                <Ionicons name="checkmark-circle" size={12} color="#059669" />
                <Text style={styles.verifiedTagText}>{isFrance ? "Vérifié" : "Auth Verified"}</Text>
              </View>
            </View>

            {/* Email */}
            <Text style={styles.inputLabel}>{isFrance ? "ADRESSE E-MAIL *" : "CONTACT EMAIL *"}</Text>
            <TextInput
              style={styles.textInput}
              placeholder={isFrance ? 'ex. camille.martin@example.com' : 'e.g. rahul.sharma@example.com'}
              placeholderTextColor="#94A3B8"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
            />

            {/* Residential Address */}
            <Text style={styles.inputLabel}>{isFrance ? "ADRESSE DU DOMICILE *" : "RESIDENTIAL STREET ADDRESS *"}</Text>
            <TextInput
              style={[styles.textInput, { height: 60 }]}
              placeholder={isFrance ? 'ex. 12 rue de la République' : 'e.g. 42 Indiranagar, 100ft Road'}
              placeholderTextColor="#94A3B8"
              value={address}
              onChangeText={setAddress}
              multiline
            />

            {/* City */}
            <Text style={styles.inputLabel}>{isFrance ? "VILLE *" : "CITY *"}</Text>
            <TextInput
              style={styles.textInput}
              placeholder={isFrance ? 'ex. Lyon' : 'e.g. Bengaluru'}
              placeholderTextColor="#94A3B8"
              value={city}
              onChangeText={setCity}
            />

            {/* CTA */}
            <TouchableOpacity style={styles.continueBtn} onPress={handleNextFromPersonal} activeOpacity={0.88}>
              <Text style={styles.continueBtnText}>{isFrance ? "Continuer vers les justificatifs" : "Continue to Documents"}</Text>
              <Ionicons name="arrow-forward" size={18} color="#0A2500" />
            </TouchableOpacity>
          </View>
        )}

        {/* ── STEP 2: DOCUMENTS & UPLOADS ── */}
        {step === 2 && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{isFrance ? "2. Identité et permis" : "2. Identity & Licences"}</Text>
            <Text style={styles.cardSub}>{isFrance ? "Ajoutez des copies ou photos lisibles dans l’espace de stockage privé." : "Upload clear scans or photos. Encrypted in private vault."}</Text>

            {/* Driving Licence Number */}
            <Text style={styles.inputLabel}>{isFrance ? "NUMÉRO DU PERMIS DE CONDUIRE *" : "DRIVING LICENCE (DL) NUMBER *"}</Text>
            <TextInput
              style={styles.textInput}
              placeholder={isFrance ? 'Numéro de permis de conduire' : 'e.g. KA0120180012345'}
              placeholderTextColor="#94A3B8"
              value={dlNumber}
              onChangeText={(t) => setDlNumber(t.toUpperCase())}
              autoCapitalize="characters"
            />

            {/* Licence Expiry */}
            <Text style={styles.inputLabel}>{isFrance ? "DATE DE VALIDITÉ DU PERMIS *" : "LICENCE EXPIRY DATE (MUST BE IN FUTURE) *"}</Text>
            <TextInput
              style={styles.textInput}
              placeholder="YYYY-MM-DD (e.g. 2031-12-31)"
              placeholderTextColor="#94A3B8"
              value={dlExpiry}
              onChangeText={setDlExpiry}
            />

            {/* Upload DL */}
            <Text style={styles.inputLabel}>{isFrance ? "PERMIS DE CONDUIRE (RECTO/VERSO) *" : "DRIVING LICENCE DOCUMENT (FRONT/BACK) *"}</Text>
            <TouchableOpacity style={styles.uploadBox} onPress={() => pickFile('dl', 'library')}>
              <Ionicons name={dlFile ? 'checkmark-circle' : 'cloud-upload-outline'} size={24} color={dlFile ? '#059669' : '#0D9488'} />
              <Text style={styles.uploadBoxText}>{dlFile ? `Selected: ${dlFile.name}` : (isFrance ? 'Ajouter le permis de conduire (10 Mo max.)' : 'Tap to select DL photo or PDF (max 10MB)')}</Text>
            </TouchableOpacity>

            {/* National ID Type */}
            <Text style={styles.inputLabel}>{isFrance ? "TYPE DE PIÈCE D’IDENTITÉ *" : "GOVERNMENT ID TYPE *"}</Text>
            <View style={styles.idTypeRow}>
              {(isFrance ? ['national_id', 'passport', 'residence_permit'] : ['aadhaar', 'passport', 'national_id']).map((t) => (
                <TouchableOpacity
                  key={t}
                  style={[styles.idTypeChip, nationalIdType === t && styles.idTypeChipActive]}
                  onPress={() => setNationalIdType(t)}
                >
                  <Text style={[styles.idTypeChipText, nationalIdType === t && styles.idTypeChipTextActive]}>
                    {isFrance ? (t === 'national_id' ? 'Carte d’identité' : t === 'passport' ? 'Passeport' : 'Titre de séjour') : (t === 'aadhaar' ? 'Aadhaar (IN)' : t === 'passport' ? 'Passport' : 'Govt ID')}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Masked National ID */}
            <Text style={styles.inputLabel}>{isFrance ? "PIÈCE D’IDENTITÉ (4 DERNIERS CARACTÈRES) *" : "NATIONAL ID NUMBER (LAST 4 DIGITS STORED ONLY) *"}</Text>
            <TextInput
              style={styles.textInput}
              placeholder={isFrance ? '4 derniers caractères' : 'e.g. Last 4 digits (8842) or 12 digits'}
              placeholderTextColor="#94A3B8"
              value={nationalIdRaw}
              onChangeText={setNationalIdRaw}
              keyboardType={isFrance ? 'default' : 'number-pad'}
              maxLength={isFrance ? 4 : 12}
            />
            {nationalIdRaw.length >= 4 && (
              <Text style={styles.maskPreview}>
                Masked for privacy: •••• •••• {nationalIdRaw.slice(-4)}
              </Text>
            )}

            {/* Upload ID Proof */}
            <Text style={styles.inputLabel}>{isFrance ? "JUSTIFICATIF D’IDENTITÉ *" : "NATIONAL ID PROOF DOCUMENT *"}</Text>
            <TouchableOpacity style={styles.uploadBox} onPress={() => pickFile('id', 'library')}>
              <Ionicons name={idFile ? 'checkmark-circle' : 'cloud-upload-outline'} size={24} color={idFile ? '#059669' : '#0D9488'} />
              <Text style={styles.uploadBoxText}>{idFile ? `Selected: ${idFile.name}` : (isFrance ? 'Ajouter la pièce d’identité (10 Mo max.)' : 'Tap to select ID document (max 10MB)')}</Text>
            </TouchableOpacity>

            {/* Profile Selfie */}
            <Text style={styles.inputLabel}>{isFrance ? "PHOTO DU CONDUCTEUR (SELFIE NET) *" : "DRIVER PROFILE PHOTO (CLEAR SELFIE) *"}</Text>
            <TouchableOpacity style={styles.uploadBox} onPress={() => pickFile('selfie', 'camera')}>
              <Ionicons name={selfieFile ? 'checkmark-circle' : 'camera-outline'} size={24} color={selfieFile ? '#059669' : '#0D9488'} />
              <Text style={styles.uploadBoxText}>{selfieFile ? 'Selfie Captured ✓' : 'Take selfie with camera'}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.continueBtn} onPress={handleNextFromDocuments} activeOpacity={0.88}>
              <Text style={styles.continueBtnText}>{isFrance ? "Continuer vers le véhicule" : "Continue to Vehicle"}</Text>
              <Ionicons name="arrow-forward" size={18} color="#0A2500" />
            </TouchableOpacity>
          </View>
        )}

        {/* ── STEP 3: VEHICLE DETAILS ── */}
        {step === 3 && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{isFrance ? "3. Informations sur le véhicule" : "3. Vehicle Information"}</Text>
            <Text style={styles.cardSub}>{isFrance ? 'Véhicule utilisé pour un trajet personnel avec partage des frais, sans bénéfice.' : 'Private White-Plate passenger vehicle only (commercial taxis prohibited).'}</Text>

            {/* Make & Model */}
            <Text style={styles.inputLabel}>{isFrance ? "MARQUE DU VÉHICULE *" : "VEHICLE MAKE *"}</Text>
            <TextInput
              style={styles.textInput}
              placeholder={isFrance ? 'ex. Renault, Peugeot, Citroën' : 'e.g. Maruti Suzuki, Hyundai, Honda'}
              placeholderTextColor="#94A3B8"
              value={make}
              onChangeText={setMake}
            />

            <Text style={styles.inputLabel}>{isFrance ? "MODÈLE DU VÉHICULE *" : "VEHICLE MODEL *"}</Text>
            <TextInput
              style={styles.textInput}
              placeholder={isFrance ? 'ex. Clio, 208, C3' : 'e.g. Swift, i20, Nexon, City'}
              placeholderTextColor="#94A3B8"
              value={model}
              onChangeText={setModel}
            />

            {/* Year & Color */}
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>{isFrance ? "ANNÉE DE FABRICATION *" : "MANUFACTURING YEAR *"}</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="2022"
                  placeholderTextColor="#94A3B8"
                  value={year}
                  onChangeText={setYear}
                  keyboardType="number-pad"
                  maxLength={4}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>{isFrance ? "COULEUR *" : "COLOUR *"}</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="White"
                  placeholderTextColor="#94A3B8"
                  value={color}
                  onChangeText={setColor}
                />
              </View>
            </View>

            {/* Registration Plate */}
            <Text style={styles.inputLabel}>{isFrance ? "NUMÉRO D’IMMATRICULATION *" : "REGISTRATION NUMBER (PLATE) *"}</Text>
            <TextInput
              style={styles.textInput}
              placeholder={isFrance ? 'ex. AA-123-BB' : 'e.g. KA01AB1234 (White Plate)'}
              placeholderTextColor="#94A3B8"
              value={plateNumber}
              onChangeText={(t) => setPlateNumber(t.toUpperCase())}
              autoCapitalize="characters"
            />

            {/* Seating Capacity */}
            <Text style={styles.inputLabel}>{isFrance ? "PLACES PASSAGERS DISPONIBLES (1–7) *" : "PASSENGER SEATS AVAILABLE (1-7) *"}</Text>
            <View style={styles.seatRow}>
              {[1, 2, 3, 4, 5, 6].map((num) => (
                <TouchableOpacity
                  key={num}
                  style={[styles.seatPill, seatCount === num && styles.seatPillActive]}
                  onPress={() => setSeatCount(num)}
                >
                  <Text style={[styles.seatPillText, seatCount === num && styles.seatPillTextActive]}>{num}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Fuel Type */}
            <Text style={styles.inputLabel}>{isFrance ? "ÉNERGIE *" : "FUEL TYPE *"}</Text>
            <View style={styles.fuelRow}>
              {(['petrol', 'diesel', 'cng', 'ev'] as const).map((f) => (
                <TouchableOpacity
                  key={f}
                  style={[styles.fuelChip, fuelType === f && styles.fuelChipActive]}
                  onPress={() => setFuelType(f)}
                >
                  <Text style={[styles.fuelChipText, fuelType === f && styles.fuelChipTextActive]}>
                    {f.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Insurance Expiry */}
            <Text style={styles.inputLabel}>{isFrance ? "DATE DE FIN DE VALIDITÉ DE L’ASSURANCE *" : "INSURANCE EXPIRY DATE (MUST BE IN FUTURE) *"}</Text>
            <TextInput
              style={styles.textInput}
              placeholder="YYYY-MM-DD (e.g. 2028-12-31)"
              placeholderTextColor="#94A3B8"
              value={insuranceExpiry}
              onChangeText={setInsuranceExpiry}
            />

            {/* RC Upload */}
            <Text style={styles.inputLabel}>{isFrance ? "CERTIFICAT D’IMMATRICULATION (CARTE GRISE) *" : "VEHICLE RC DOCUMENT (REGISTRATION CERTIFICATE) *"}</Text>
            <TouchableOpacity style={styles.uploadBox} onPress={() => pickFile('rc', 'library')}>
              <Ionicons name={rcFile ? 'checkmark-circle' : 'cloud-upload-outline'} size={24} color={rcFile ? '#059669' : '#0D9488'} />
              <Text style={styles.uploadBoxText}>{rcFile ? `Selected: ${rcFile.name}` : (isFrance ? 'Ajouter la carte grise (10 Mo max.)' : 'Tap to select RC document (max 10MB)')}</Text>
            </TouchableOpacity>

            {/* Insurance Upload */}
            <Text style={styles.inputLabel}>{isFrance ? "JUSTIFICATIF D’ASSURANCE AUTOMOBILE *" : "VEHICLE INSURANCE POLICY DOCUMENT *"}</Text>
            <TouchableOpacity style={styles.uploadBox} onPress={() => pickFile('insurance', 'library')}>
              <Ionicons name={insuranceFile ? 'checkmark-circle' : 'cloud-upload-outline'} size={24} color={insuranceFile ? '#059669' : '#0D9488'} />
              <Text style={styles.uploadBoxText}>{insuranceFile ? `Selected: ${insuranceFile.name}` : (isFrance ? 'Ajouter le justificatif d’assurance (10 Mo max.)' : 'Tap to select Insurance Policy (max 10MB)')}</Text>
            </TouchableOpacity>

            {/* Vehicle Photos */}
            <Text style={styles.inputLabel}>{isFrance ? "PHOTO EXTÉRIEURE DU VÉHICULE (FACULTATIF)" : "VEHICLE EXTERIOR PHOTO (OPTIONAL)"}</Text>
            <TouchableOpacity style={styles.uploadBox} onPress={() => pickFile('vehiclePhoto', 'library')}>
              <Ionicons name={vehiclePhotoFile ? 'checkmark-circle' : 'camera-outline'} size={24} color={vehiclePhotoFile ? '#059669' : '#0D9488'} />
              <Text style={styles.uploadBoxText}>{vehiclePhotoFile ? 'Vehicle Photo Added ✓' : 'Add vehicle exterior photo'}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.continueBtn} onPress={handleNextFromVehicle} activeOpacity={0.88}>
              <Text style={styles.continueBtnText}>{isFrance ? "Vérifier et accepter les conditions" : "Review & Accept Terms"}</Text>
              <Ionicons name="arrow-forward" size={18} color="#0A2500" />
            </TouchableOpacity>
          </View>
        )}

        {/* ── STEP 4: REVIEW & CONFIRM SCREEN ── */}
        {step === 4 && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{isFrance ? "4. Vérification et confirmation" : "4. Review & Confirm"}</Text>
            <Text style={styles.cardSub}>{isFrance ? "Vérifiez vos informations et acceptez les conditions applicables en France." : "Review your details and accept country-specific statutory terms."}</Text>

            {/* Summary Section 1: Personal */}
            <View style={styles.reviewSectionBox}>
              <View style={styles.reviewSectionHeader}>
                <Text style={styles.reviewSectionTitle}>{isFrance ? "Informations personnelles" : "Personal Details"}</Text>
                <TouchableOpacity onPress={() => setStep(1)} hitSlop={6}>
                  <Text style={styles.editLink}>{isFrance ? "Modifier" : "Edit"}</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.reviewRow}>Name: <Text style={styles.reviewRowBold}>{fullName}</Text></Text>
              <Text style={styles.reviewRow}>DOB: <Text style={styles.reviewRowBold}>{dateOfBirth}</Text></Text>
              <Text style={styles.reviewRow}>Phone: <Text style={styles.reviewRowBold}>{phone}</Text></Text>
              <Text style={styles.reviewRow}>Address: <Text style={styles.reviewRowBold}>{address}, {city}</Text></Text>
              <Text style={styles.reviewRow}>Jurisdiction: <Text style={styles.reviewRowBold}>{isFrance ? 'France — Covoiturage' : 'India 🇮🇳 (100% Free Model)'}</Text></Text>
            </View>

            {/* Summary Section 2: Documents */}
            <View style={styles.reviewSectionBox}>
              <View style={styles.reviewSectionHeader}>
                <Text style={styles.reviewSectionTitle}>{isFrance ? "Identité et permis" : "Identity & Licences"}</Text>
                <TouchableOpacity onPress={() => setStep(2)} hitSlop={6}>
                  <Text style={styles.editLink}>{isFrance ? "Modifier" : "Edit"}</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.reviewRow}>DL Number: <Text style={styles.reviewRowBold}>{dlNumber}</Text></Text>
              <Text style={styles.reviewRow}>DL Expiry: <Text style={styles.reviewRowBold}>{dlExpiry}</Text></Text>
              <Text style={styles.reviewRow}>National ID: <Text style={styles.reviewRowBold}>•••• •••• {nationalIdRaw.slice(-4)}</Text></Text>
              <Text style={styles.reviewRow}>DL Scan: <Text style={styles.reviewRowBold}>{dlFile ? 'Attached ✓' : 'Self-verified'}</Text></Text>
            </View>

            {/* Summary Section 3: Vehicle */}
            <View style={styles.reviewSectionBox}>
              <View style={styles.reviewSectionHeader}>
                <Text style={styles.reviewSectionTitle}>{isFrance ? "Informations sur le véhicule" : "Vehicle Details"}</Text>
                <TouchableOpacity onPress={() => setStep(3)} hitSlop={6}>
                  <Text style={styles.editLink}>{isFrance ? "Modifier" : "Edit"}</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.reviewRow}>Vehicle: <Text style={styles.reviewRowBold}>{make} {model} ({year})</Text></Text>
              <Text style={styles.reviewRow}>Plate: <Text style={styles.reviewRowBold}>{plateNumber}{isFrance ? '' : ' (White Plate)'}</Text></Text>
              <Text style={styles.reviewRow}>Seats: <Text style={styles.reviewRowBold}>{seatCount} passenger seats</Text></Text>
              <Text style={styles.reviewRow}>Insurance Valid: <Text style={styles.reviewRowBold}>{insuranceExpiry}</Text></Text>
            </View>

            {/* Country Terms Availability Check */}
            {!isCountrySupported ? (
              <View style={styles.countryBlockedBanner}>
                <Ionicons name="ban-outline" size={24} color="#DC2626" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.countryBlockedTitle}>{isFrance ? "Les inscriptions ne sont pas encore ouvertes" : "We are not yet operating in your country"}</Text>
                  <Text style={styles.countryBlockedSub}>
                    {isFrance ? 'Les inscriptions de conducteurs sont bloquées tant que les conditions françaises ne sont pas approuvées.' : 'Driver submission is blocked until local regulatory terms are formally approved.'}
                  </Text>
                </View>
              </View>
            ) : (
              /* Mandatory 3 Checkboxes */
              <View style={styles.declarationsBox}>
                <Text style={styles.declarationsHeader}>{isFrance ? "DÉCLARATIONS OBLIGATOIRES" : "MANDATORY LEGAL DECLARATIONS"}</Text>

                {/* Checkbox 1 */}
                <TouchableOpacity
                  style={styles.checkboxRow}
                  onPress={() => setDeclarationTruth(!declarationTruth)}
                  activeOpacity={0.8}
                >
                  <View style={[styles.checkboxSquare, declarationTruth && styles.checkboxSquareChecked]}>
                    {declarationTruth && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
                  </View>
                  <Text style={styles.checkboxText}>
                    {driverTruthDeclarationText(selectedCountry)}
                  </Text>
                </TouchableOpacity>

                <Text style={styles.declarationsHeader}>{isFrance ? 'Conditions et confidentialité' : 'Terms & Conditions'}</Text>
                <TouchableOpacity accessibilityRole="button" onPress={() => handleOpenTerms('driver_terms')} style={styles.checkboxRow}>
                  <Text style={styles.legalLink}>{isFrance ? 'Lire les conditions conducteurs' : 'Read Driver Terms & Conditions'} {termsRead ? '✓' : ''} · v{termsDoc?.version}</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" onPress={() => handleOpenTerms('privacy_policy')} style={styles.checkboxRow}>
                  <Text style={styles.legalLink}>{isFrance ? 'Lire la politique de confidentialité' : 'Read Privacy Policy'} {privacyRead ? '✓' : ''} · v{privacyDoc?.version}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.checkboxRow}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: declarationTerms, disabled: !termsRead || !privacyRead }}
                  disabled={!termsRead || !privacyRead}
                  onPress={() => setDeclarationTerms(!declarationTerms)}
                >
                  <View style={[styles.checkboxSquare, declarationTerms && styles.checkboxSquareChecked]}>
                    {declarationTerms && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
                  </View>
                  <Text style={styles.checkboxText}>{driverAgreementText(selectedCountry)}</Text>
                </TouchableOpacity>
                {(!termsRead || !privacyRead) && <Text style={styles.cardSub}>{isFrance ? 'Ouvrez les deux documents avant de confirmer.' : 'Open and acknowledge both documents before ticking the box.'}</Text>}

                {/* Checkbox 3 */}
                <TouchableOpacity
                  style={styles.checkboxRow}
                  onPress={() => setDeclarationLicenceInsurance(!declarationLicenceInsurance)}
                  activeOpacity={0.8}
                >
                  <View style={[styles.checkboxSquare, declarationLicenceInsurance && styles.checkboxSquareChecked]}>
                    {declarationLicenceInsurance && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
                  </View>
                  <Text style={styles.checkboxText}>
                    {driverLicenceInsuranceDeclarationText(selectedCountry)}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Final Submit Button */}
            {!!submissionError && (
              <Text accessibilityRole="alert" style={{ color: colors.error, marginVertical: spacing.sm }}>
                {submissionError}
              </Text>
            )}
            <TouchableOpacity
              style={[
                styles.submitApplicationBtn,
                (!declarationTruth || !declarationTerms || !declarationLicenceInsurance || !termsRead || !privacyRead || !isCountrySupported || submitting) &&
                  styles.btnDisabled,
              ]}
              onPress={handleSubmitApplication}
              accessibilityRole="button"
              accessibilityState={{ busy: submitting }}
              disabled={!declarationTruth || !declarationTerms || !declarationLicenceInsurance || !termsRead || !privacyRead || !isCountrySupported || submitting}
              activeOpacity={0.88}
            >
              {submitting ? (
                <>
                  <LoadingRing color="#064E3B" size={18} />
                  <Text style={styles.submitApplicationBtnText}>{isFrance ? 'Envoi en cours…' : 'Submitting…'}</Text>
                </>
              ) : (
                <>
                  <Ionicons name="shield-checkmark" size={20} color="#0A2500" />
                  <Text style={styles.submitApplicationBtnText}>{isFrance ? 'Envoyer la demande de vérification' : 'Submit Application for Verification'}</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {/* Country Terms Markdown Modal */}
      <LegalDocumentModal
        visible={isLegalModalOpen}
        document={legalModalDoc}
        onClose={() => setIsLegalModalOpen(false)}
        onAccept={() => {
          if (legalModalDoc?.docType === 'driver_terms') setTermsRead(true);
          if (legalModalDoc?.docType === 'privacy_policy') setPrivacyRead(true);
          setIsLegalModalOpen(false);
        }}
      />

      {/* Privacy Data Export Modal */}
      <Modal visible={isPrivacyModalOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalSheetHeader}>
              <Text style={styles.modalSheetTitle}>Personal Data Export (JSON)</Text>
              <TouchableOpacity onPress={() => setIsPrivacyModalOpen(false)}>
                <Ionicons name="close" size={22} color="#0F172A" />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 350 }}>
              <Text style={styles.exportJsonText}>
                {exportData ? JSON.stringify(exportData, null, 2) : 'Loading export...'}
              </Text>
            </ScrollView>
            <TouchableOpacity style={styles.closeModalBtn} onPress={() => setIsPrivacyModalOpen(false)}>
              <Text style={styles.closeModalBtnText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  centerContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: '#64748B',
    fontWeight: '500',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  topBarTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  stepIndicator: {
    alignItems: 'center',
  },
  stepIndicatorText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0D9488',
    letterSpacing: 0.5,
  },
  stepIndicatorTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  saveDraftBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#F0FDFA',
  },
  saveDraftBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0D9488',
  },
  draftHintBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#CCFBF1',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  draftHintText: {
    fontSize: 12,
    color: '#0F766E',
    fontWeight: '600',
  },
  formScroll: {
    padding: 16,
    paddingBottom: 40,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 3,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 4,
  },
  cardSub: {
    fontSize: 13,
    color: '#64748B',
    marginBottom: 16,
    lineHeight: 18,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    letterSpacing: 0.6,
    marginTop: 12,
    marginBottom: 6,
  },
  textInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
  },
  readOnlyInput: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  readOnlyText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: '#475569',
  },
  verifiedTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#D1FAE5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  verifiedTagText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#064E3B',
  },
  freeDriverBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginHorizontal: 16,
    marginTop: 8,
    borderRadius: 10,
  },
  freeDriverBannerText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#065F46',
    flex: 1,
  },
  indiaLockedCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    padding: 12,
    marginBottom: 6,
  },
  indiaLockedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  indiaFlag: {
    fontSize: 24,
  },
  indiaLockedTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  indiaLockedSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  indiaFreePill: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  indiaFreePillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D',
  },
  countryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 6,
  },
  countryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  countryChipActive: {
    backgroundColor: '#F0FDFA',
    borderColor: '#0D9488',
  },
  countryChipFlag: {
    fontSize: 16,
  },
  countryChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  countryChipTextActive: {
    color: '#0D9488',
    fontWeight: '700',
  },
  idTypeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 6,
  },
  idTypeChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  idTypeChipActive: {
    backgroundColor: '#F0FDFA',
    borderColor: '#0D9488',
  },
  idTypeChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  idTypeChipTextActive: {
    color: '#0D9488',
    fontWeight: '700',
  },
  uploadBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderStyle: 'dashed',
    borderRadius: 12,
    padding: 12,
    backgroundColor: '#F8FAFC',
    marginBottom: 4,
  },
  uploadBoxText: {
    flex: 1,
    fontSize: 13,
    color: '#475569',
    fontWeight: '500',
  },
  maskPreview: {
    fontSize: 11.5,
    color: '#0D9488',
    fontWeight: '600',
    marginTop: 4,
  },
  seatRow: {
    flexDirection: 'row',
    gap: 8,
  },
  seatPill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  seatPillActive: {
    backgroundColor: '#0D9488',
    borderColor: '#0D9488',
  },
  seatPillText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
  seatPillTextActive: {
    color: '#FFFFFF',
  },
  fuelRow: {
    flexDirection: 'row',
    gap: 8,
  },
  fuelChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  fuelChipActive: {
    backgroundColor: '#F0FDFA',
    borderColor: '#0D9488',
  },
  fuelChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#475569',
  },
  fuelChipTextActive: {
    color: '#0D9488',
  },
  continueBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#D1FAE5',
    borderWidth: 1.5,
    borderColor: '#6EE7B7',
    paddingVertical: 13,
    borderRadius: 14,
    marginTop: 20,
  },
  continueBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#064E3B',
  },
  reviewSectionBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  reviewSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  reviewSectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F766E',
    letterSpacing: 0.5,
  },
  editLink: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0284C7',
  },
  reviewRow: {
    fontSize: 12.5,
    color: '#475569',
    lineHeight: 18,
  },
  reviewRowBold: {
    fontWeight: '700',
    color: '#0F172A',
  },
  countryBlockedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FEF2F2',
    borderWidth: 1.5,
    borderColor: '#FCA5A5',
    borderRadius: 14,
    padding: 14,
    marginVertical: 14,
  },
  countryBlockedTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#991B1B',
  },
  countryBlockedSub: {
    fontSize: 12,
    color: '#7F1D1D',
    marginTop: 2,
    lineHeight: 16,
  },
  declarationsBox: {
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 16,
    padding: 14,
    marginVertical: 14,
  },
  declarationsHeader: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0F766E',
    letterSpacing: 0.6,
    marginBottom: 12,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 12,
  },
  checkboxSquare: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#0D9488',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkboxSquareChecked: {
    backgroundColor: '#0D9488',
  },
  checkboxText: {
    flex: 1,
    fontSize: 12.5,
    color: '#334155',
    lineHeight: 18,
  },
  legalLink: {
    color: '#0284C7',
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  submitApplicationBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#D1FAE5',
    borderWidth: 1.5,
    borderColor: '#6EE7B7',
    paddingVertical: 14,
    borderRadius: 16,
    marginTop: 8,
  },
  submitApplicationBtnText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#064E3B',
  },
  btnDisabled: {
    opacity: 0.5,
    backgroundColor: '#E2E8F0',
    borderColor: '#CBD5E1',
  },
  statusContent: {
    padding: 16,
    paddingBottom: 40,
  },
  urgentExpiryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#F87171',
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
  },
  urgentExpiryTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#991B1B',
  },
  urgentExpirySub: {
    fontSize: 11.5,
    color: '#B91C1C',
    marginTop: 2,
  },
  statusHeroCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 22,
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
  },
  statusHeroCardApproved: {
    borderColor: '#A7F3D0',
    backgroundColor: '#F0FDF4',
  },
  statusHeroCardRejected: {
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
  },
  statusHeroIconBox: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#E0F2FE',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  statusHeroIconBoxApproved: {
    backgroundColor: '#D1FAE5',
  },
  statusHeroIconBoxRejected: {
    backgroundColor: '#FEE2E2',
  },
  statusHeroTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 6,
    textAlign: 'center',
  },
  statusHeroSub: {
    fontSize: 13,
    color: '#475569',
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: 10,
  },
  stepperContainer: {
    width: '100%',
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    padding: 14,
    marginVertical: 14,
    gap: 10,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepperLabelDone: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#059669',
  },
  stepperLabelActive: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0284C7',
  },
  stepperLabelPending: {
    fontSize: 12.5,
    color: '#94A3B8',
  },
  actionPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#D1FAE5',
    borderWidth: 1.5,
    borderColor: '#6EE7B7',
    paddingVertical: 13,
    paddingHorizontal: 24,
    borderRadius: 14,
    marginTop: 14,
  },
  actionPrimaryBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#064E3B',
  },
  cardSectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.6,
    marginBottom: 12,
  },
  summaryItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  summaryLabel: {
    fontSize: 12.5,
    color: '#64748B',
  },
  summaryValue: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  privacyLinkRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: 16,
  },
  privacyLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    padding: 8,
  },
  privacyLinkText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0D9488',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '80%',
  },
  modalSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalSheetTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  exportJsonText: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: '#334155',
    backgroundColor: '#F8FAFC',
    padding: 10,
    borderRadius: 8,
  },
  closeModalBtn: {
    backgroundColor: '#0F172A',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 14,
  },
  closeModalBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});

