/**
 * NEXORA RIDE — Production-Ready "Publish a Ride" Screen
 *
 * Real BlaBlaCar carpool model with strict verification & economics:
 * - Driver Identity (Full Name & Verified Phone)
 * - Vehicle Information (Plate Registration, Make, Model, Color, Fuel)
 * - Transparent Platform Economics (12% platform fee, driver net payout)
 * - Supabase production database sync
 * - Multi-language reactive localization
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
  Switch,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { colors, spacing, borderRadius, typography, shadows } from '@/theme/tokens';
import { CarpoolService } from '@/services/carpoolService';
import { kycService, DriverKycProfile } from '@/services/kycService';
import { supabase, isSupabaseConfigured } from '@/services/supabaseClient';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { countryService } from '@/services/countryService';
import { geocoder } from '@/services/geocoding';
import { normalizeRideDepartureTime } from '@/utils/validation';
import type { PlaceSuggestion } from '@/models/types';

export default function PublishRideScreen() {
  const router = useRouter();
  const { t } = useLanguage();
  const { isAuthenticated, user: authUser } = useAuth();

  // Driver Profile & KYC
  const [kycProfile, setKycProfile] = useState<DriverKycProfile | null>(null);

  // Country & Currency Selection (India 🇮🇳 vs France 🇫🇷)
  const [selectedCountry, setSelectedCountry] = useState<'IN' | 'FR'>(countryService.getActiveCountrySync());
  const isFrance = selectedCountry === 'FR';
  const currSymbol = isFrance ? '€' : '₹';
  const [marketReady, setMarketReady] = useState(false);
  const verifiedDriver = Boolean(isAuthenticated && marketReady && kycProfile?.countryCode === selectedCountry && (kycProfile.status === 'approved' || kycProfile.status === 'verified'));
  const gateAction = !isAuthenticated ? (isFrance ? 'Se connecter pour vérifier mon profil' : 'Sign In to Verify Driver Account') : kycProfile?.status === 'under_review' ? (isFrance ? 'Consulter mes justificatifs' : 'View Uploaded Documents') : (isFrance ? 'Envoyer mes justificatifs' : 'Submit Documents for Verification');

  // Driver Identity Fields
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [dlNumber, setDlNumber] = useState('');

  // Itinerary
  const [originCity, setOriginCity] = useState('');
  const [originSpot, setOriginSpot] = useState('');
  const [destinationCity, setDestinationCity] = useState('');
  const [destinationSpot, setDestinationSpot] = useState('');
  const [stopoversInput, setStopoversInput] = useState('');

  // Location Autocomplete Suggestions
  const [originSuggestions, setOriginSuggestions] = useState<PlaceSuggestion[]>([]);
  const [destSuggestions, setDestSuggestions] = useState<PlaceSuggestion[]>([]);
  const originDebounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const destDebounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleOriginCityChange = (text: string) => {
    setOriginCity(text);
    if (originDebounceRef.current) clearTimeout(originDebounceRef.current);
    if (!text.trim() || text.length < 2) {
      setOriginSuggestions([]);
      return;
    }
    originDebounceRef.current = setTimeout(async () => {
      try {
        const results = await geocoder.searchPlaces(text, selectedCountry);
        setOriginSuggestions(results.slice(0, 5));
      } catch {
        setOriginSuggestions([]);
      }
    }, 200);
  };

  const handleDestCityChange = (text: string) => {
    setDestinationCity(text);
    if (destDebounceRef.current) clearTimeout(destDebounceRef.current);
    if (!text.trim() || text.length < 2) {
      setDestSuggestions([]);
      return;
    }
    destDebounceRef.current = setTimeout(async () => {
      try {
        const results = await geocoder.searchPlaces(text, selectedCountry);
        setDestSuggestions(results.slice(0, 5));
      } catch {
        setDestSuggestions([]);
      }
    }, 200);
  };

  const selectOriginCity = (item: PlaceSuggestion) => {
    setOriginCity(item.name);
    if (!originSpot.trim()) {
      setOriginSpot(item.address.split(',')[0] || (isFrance ? 'Centre-ville' : 'Main Stand'));
    }
    setOriginSuggestions([]);
  };

  const selectDestCity = (item: PlaceSuggestion) => {
    setDestinationCity(item.name);
    if (!destinationSpot.trim()) {
      setDestinationSpot(item.address.split(',')[0] || (isFrance ? 'Centre-ville' : 'Main Drop Point'));
    }
    setDestSuggestions([]);
  };

  // Schedule & Pricing - start 100% empty for user input
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [departureTime, setDepartureTime] = useState('');
  const [seatsAvailable, setSeatsAvailable] = useState(3);
  const [pricePerSeat, setPricePerSeat] = useState('');

  // Vehicle Details (White-Plate Private Vehicle)
  const [vehicleRegNumber, setVehicleRegNumber] = useState('');
  const [carMake, setCarMake] = useState('');
  const [carModel, setCarModel] = useState('');
  const [carColor, setCarColor] = useState('');
  const [fuelType, setFuelType] = useState<'petrol' | 'diesel' | 'cng' | 'ev'>('petrol');

  // Preferences & Rules
  const [ac, setAc] = useState(true);
  const [maxTwoInBack, setMaxTwoInBack] = useState(true);
  const [instantBooking, setInstantBooking] = useState(true);
  const [ladiesOnly, setLadiesOnly] = useState(false);
  const [luggageSize, setLuggageSize] = useState<'small' | 'medium' | 'large'>('medium');
  const [smokingAllowed, setSmokingAllowed] = useState(false);
  const [petsAllowed, setPetsAllowed] = useState(false);
  const [notes, setNotes] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);

  const handleRefreshKycStatus = async () => {
    setIsCheckingStatus(true);
    try {
      const fresh = await kycService.getDriverProfile();
      setKycProfile(fresh.countryCode === selectedCountry ? fresh : null);
      if (fresh.countryCode === selectedCountry && (fresh.status === 'approved' || fresh.status === 'verified')) {
        Alert.alert('🎉 Account Verified!', 'Your driver KYC has been verified and approved by the admin! The publishing studio is now unlocked.');
      } else if (fresh.status === 'under_review' || fresh.status === 'submitted') {
        Alert.alert('Verification In Progress', 'Your documents are currently undergoing safety compliance review. Our team cross-checks every record before approving.');
      } else {
        Alert.alert('Verification Required', 'Please submit your Driving License and Vehicle RC documents.');
      }
    } finally {
      setIsCheckingStatus(false);
    }
  };

  useEffect(() => {
    let isMounted = true;
    const unsubscribe = countryService.subscribe(market => { if (isMounted && market !== selectedCountry) { setSelectedCountry(market); setKycProfile(null); setMarketReady(false); } });
    void Promise.resolve().then(async () => {
      if (!isMounted) return;
      setMarketReady(false);
      setKycProfile(null);
      try {
        const [kyc, user, activeCountry] = await Promise.all([
          kycService.getDriverProfile(),
          kycService.getUserProfile(),
          countryService.getActiveCountry(),
        ]);
        if (isMounted) {
          setSelectedCountry(activeCountry);
          setKycProfile(isAuthenticated && kyc.countryCode === activeCountry ? kyc : null);
          setMarketReady(true);
          setDriverName(authUser?.fullName || (isAuthenticated ? (user.fullName || (kyc.countryCode === activeCountry ? kyc.fullName : '') || '') : ''));
          setDriverPhone(authUser?.phone || (isAuthenticated ? (user.phone || (kyc.countryCode === activeCountry ? kyc.phone : '') || '') : ''));
          setDlNumber(kyc.countryCode === activeCountry && isAuthenticated ? kyc.drivingLicenseNumber || '' : '');
          setVehicleRegNumber(''); setCarMake(''); setCarModel(''); setCarColor(''); setFuelType('petrol');
          if (isAuthenticated && kyc.countryCode === activeCountry && kyc.vehicle?.registrationNumber) {
            setVehicleRegNumber(kyc.vehicle.registrationNumber);
            setCarMake(kyc.vehicle.make);
            setCarModel(kyc.vehicle.model);
            setCarColor(kyc.vehicle.color || 'White');
            setFuelType(kyc.vehicle.fuelType || 'petrol');
          }
        }
      } catch {
        // Fallback
      }
    });
    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [isAuthenticated, authUser, selectedCountry]);

  // Platform Economics Calculation
  const seatPriceNum = Math.max(0, parseFloat(pricePerSeat) || 0);
  const platformFee = isFrance
    ? Math.round(seatPriceNum * 0.10 * 100) / 100 // 10% commission in France
    : 0; // 0% commission in India (100% Free Community)
  const driverNetPerSeat = isFrance
    ? Math.round(seatPriceNum * 0.90 * 100) / 100 // 90% payout in France
    : seatPriceNum;
  const totalNetEarnings = Math.round(driverNetPerSeat * seatsAvailable * 100) / 100;

  const handlePublish = async () => {
    // 0. Strict KYC Approval Gate
    if (!verifiedDriver) {
      Alert.alert(
        'Driver Verification Required',
        kycProfile?.status === 'under_review' || kycProfile?.status === 'submitted'
          ? 'Your documents have been submitted and are under review by our compliance team. You can publish rides as soon as we cross-check and approve your records.'
          : isFrance
          ? 'Conformément à la réglementation française, veuillez soumettre votre Permis de Conduire et Carte Grise avant de publier un trajet.'
          : 'Under Indian Motor Vehicles Guidelines, you must submit your Driving License and Vehicle RC before publishing a ride.'
      );
      return;
    }

    if (isFrance) {
      Alert.alert('Publication indisponible', 'Le lancement du covoiturage en France est suspendu jusqu’à la validation des conditions, du calcul des frais et des paiements.');
      return;
    }

    // 1. Validate Driver Identity
    if (!driverName.trim()) {
      Alert.alert('Required Field', 'Please provide your Full Legal Name as the driver.');
      return;
    }
    if (!driverPhone.trim() || driverPhone.trim().length < (isFrance ? 9 : 10)) {
      Alert.alert('Required Field', `Please provide a valid mobile contact number.`);
      return;
    }

    // 2. Validate Vehicle
    if (!vehicleRegNumber.trim()) {
      Alert.alert(
        'Vehicle Required',
        isFrance
          ? 'Veuillez saisir votre plaque d’immatriculation (ex. AA-123-AA).'
          : 'Please enter your Vehicle Registration Plate Number (e.g. KA 05 AB 1234).'
      );
      return;
    }
    if (!carMake.trim() || !carModel.trim()) {
      Alert.alert('Vehicle Required', 'Please enter your car Brand/Make and Model.');
      return;
    }

    // 3. Validate Itinerary
    if (!originCity.trim() || !originSpot.trim()) {
      Alert.alert('Location Required', 'Please provide the departure city and specific pickup point.');
      return;
    }
    if (!destinationCity.trim() || !destinationSpot.trim()) {
      Alert.alert('Location Required', 'Please provide the arrival city and specific drop-off point.');
      return;
    }

    const normalizedDepartureTime = normalizeRideDepartureTime(departureTime);
    if (normalizedDepartureTime === null) {
      Alert.alert('Invalid departure time', 'Enter a time such as 07:00 AM or 19:00.');
      return;
    }

    // 4. Validate Pricing
    const minPrice = isFrance ? 3 : 50;
    if (!pricePerSeat.trim() || seatPriceNum < minPrice) {
      Alert.alert('Price Required', `Please set a price of at least ${currSymbol}${minPrice} per passenger seat.`);
      return;
    }

    setIsSubmitting(true);
    try {
      const stopoversList = stopoversInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((city, idx) => ({
          city,
          spot: 'Highway Boarding Point',
          eta: `Stop ${idx + 1}`,
          isStopForRefreshment:
            city.toLowerCase().includes('coffee') || city.toLowerCase().includes('food'),
        }));

      // A) Save vehicle & driver details
      if (kycProfile) {
        await kycService.saveProfile({
          ...kycProfile,
          fullName: driverName.trim(),
          phone: driverPhone.trim(),
          vehicle: {
            ...kycProfile.vehicle,
            registrationNumber: vehicleRegNumber.toUpperCase().trim(),
            make: carMake.trim(),
            model: carModel.trim(),
            color: carColor.trim(),
            fuelType,
          },
        });
      }
      await kycService.saveUserProfile({
        fullName: driverName.trim(),
        phone: driverPhone.trim(),
      });

      // B) Publish in CarpoolService
      const createdRide = await CarpoolService.publishRide({
        originCity: originCity.trim(),
        originSpot: originSpot.trim(),
        destinationCity: destinationCity.trim(),
        destinationSpot: destinationSpot.trim(),
        stopovers: stopoversList,
        date,
        departureTime: normalizedDepartureTime,
        seatsAvailable,
        pricePerSeat: seatPriceNum,
        country: selectedCountry,
        currency: isFrance ? 'EUR' : 'INR',
        carMake: carMake.trim(),
        carModel: carModel.trim(),
        carColor: carColor.trim(),
        ac,
        maxTwoInBack,
        luggageSize,
        smokingAllowed,
        petsAllowed,
        instantBooking,
        notes: notes.trim(),
      });

      Alert.alert(
        '🎉 Ride Published Live!',
        `Your ride from ${createdRide.origin.city} to ${createdRide.destination.city} is live.\n\n${isFrance ? `💰 Montant à régler directement au conducteur : ${currSymbol}${totalNetEarnings}` : `💰 Expected Earnings: ${currSymbol}${totalNetEarnings}`}\n🚗 Vehicle: ${vehicleRegNumber.toUpperCase()}`,
        [
          {
            text: 'View My Rides',
            onPress: () => router.push('/(tabs)/rides'),
          },
        ]
      );
    } catch {
      Alert.alert('Error', 'Unable to publish ride. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text accessibilityRole="header" style={styles.headerTitle}>{t('publish_ride')}</Text>
              <Text style={styles.headerSubtitle}>{isFrance ? 'Partagez votre trajet et vos frais' : 'Share your journey · Split travel costs'}</Text>
            </View>
            <View style={styles.iconCircle}>
              <Ionicons name="car-sport" size={24} color={colors.primary} />
            </View>
          </View>

          {/* KYC Gate: Displayed when driver is NOT verified yet */}
          {!marketReady ? <ActivityIndicator color={colors.primary} accessibilityLabel={isFrance ? 'Chargement' : 'Loading'} /> : !verifiedDriver ? (
            <View style={styles.gateContainer}>
              <View
                style={[
                  styles.gateCard,
                  kycProfile?.status === 'under_review' || kycProfile?.status === 'submitted'
                    ? styles.gateCardReview
                    : styles.gateCardPending,
                ]}
              >
                <View
                  style={[
                    styles.gateIconCircle,
                    kycProfile?.status === 'under_review'
                      ? styles.gateIconCircleReview
                      : styles.gateIconCirclePending,
                  ]}
                >
                  <Ionicons
                    name={
                      kycProfile?.status === 'under_review' ? 'time' : 'shield-checkmark'
                    }
                    size={36}
                    color={
                      kycProfile?.status === 'under_review' ? '#0284C7' : '#D97706'
                    }
                  />
                </View>

                <Text style={styles.gateTitle}>
                  {kycProfile?.status === 'under_review'
                    ? (isFrance ? 'Vérification en cours' : 'Verification Under Review')
                    : (isFrance ? 'Vérification du conducteur requise' : 'Driver Verification Required')}
                </Text>

                <Text style={styles.gateDescription}>
                  {kycProfile?.status === 'under_review'
                    ? (isFrance ? 'Vos justificatifs sont en cours d’examen. La publication reste bloquée.' : 'Your driver application is pending review. Publishing remains locked until approval.')
                    : (isFrance ? 'Connectez-vous et faites vérifier vos justificatifs avant de proposer un trajet.' : 'Sign in and complete the required driver and vehicle document review before publishing.')}
                </Text>

                {kycProfile?.status === 'under_review' ? (
                  <View style={styles.gateDetailsBox}>
                    <View style={styles.gateDetailRow}>
                      <Ionicons name="card-outline" size={16} color="#0284C7" />
                      <Text style={styles.gateDetailText}>
                        {isFrance ? 'Permis de conduire' : 'DL'}: {kycProfile.drivingLicenseNumber ? (isFrance ? 'Transmis' : 'Submitted') : '—'}
                      </Text>
                      <View style={styles.gateStatusBadge}>
                        <Text style={styles.gateStatusBadgeText}>{isFrance ? 'En cours d’examen' : 'Pending Admin OK'}</Text>
                      </View>
                    </View>
                    <View style={styles.gateDetailRow}>
                      <Ionicons name="car-outline" size={16} color="#0284C7" />
                      <Text style={styles.gateDetailText}>
                        {isFrance ? 'Carte grise' : 'RC'}: {kycProfile.vehicle?.registrationNumber ? (isFrance ? 'Transmis' : 'Submitted') : '—'}
                      </Text>
                      <View style={styles.gateStatusBadge}>
                        <Text style={styles.gateStatusBadgeText}>{isFrance ? 'En cours d’examen' : 'Pending Admin OK'}</Text>
                      </View>
                    </View>
                  </View>
                ) : (
                  <View style={styles.gateRequirementsBox}>
                    <Text style={styles.sectionTitle}>{isFrance ? 'Justificatifs requis' : 'Required documents'}</Text>
                    {(isFrance ? [
                      'Permis de conduire valable en France',
                      'Pièce d’identité acceptée (CNI, passeport ou titre de séjour)',
                      'Certificat d’immatriculation (carte grise)',
                      'Justificatif d’assurance automobile adaptée au covoiturage',
                      'Photo du conducteur (selfie)',
                      'Contrôle technique valide, le cas échéant',
                    ] : [
                      'Government Driving License (DL)',
                      'Private White-Plate Vehicle (RC)',
                      'Driver identity selfie',
                      'Eligible identity document and valid motor insurance',
                    ]).map((label, index) => (
                      <View key={label} style={styles.gateReqItem}>
                        <Ionicons name="document-text-outline" size={16} color={colors.textSecondary} />
                        <Text style={styles.gateReqText}>{index + 1}. {label}</Text>
                      </View>
                    ))}
                    <Text style={styles.subtext}>{isFrance ? 'L’examen des justificatifs et l’acceptation des conditions françaises restent obligatoires. Les inscriptions et paiements ne sont pas encore ouverts.' : 'Other required documents and terms remain part of verification.'}</Text>
                  </View>
                )}

                <TouchableOpacity
                  style={styles.gatePrimaryBtn}
                  accessibilityRole="button"
                  accessibilityLabel={gateAction}
                  onPress={() => {
                    if (!isAuthenticated) {
                      router.push({
                        pathname: '/welcome',
                        params: { redirect: '/driver-verification' },
                      });
                    } else {
                      router.push('/driver-verification' as any);
                    }
                  }}
                  activeOpacity={0.88}
                >
                  <Ionicons name="document-attach" size={18} color="#FFFFFF" />
                  <Text style={styles.gatePrimaryBtnText}>
                    {gateAction}
                  </Text>
                </TouchableOpacity>

                {kycProfile?.status === 'under_review' && (
                  <TouchableOpacity
                    style={styles.gateSecondaryBtn}
                    onPress={handleRefreshKycStatus}
                    accessibilityRole="button"
                    accessibilityLabel={isFrance ? 'Actualiser la vérification' : 'Refresh driver verification status'}
                    accessibilityState={{ disabled: isCheckingStatus, busy: isCheckingStatus }}
                    disabled={isCheckingStatus}
                    activeOpacity={0.8}
                  >
                    {isCheckingStatus ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <>
                        <Ionicons name="refresh" size={16} color={colors.primary} />
                        <Text style={styles.gateSecondaryBtnText}>{isFrance ? "Actualiser la vérification" : "Check if Admin Approved"}</Text>
                      </>
                    )}
                  </TouchableOpacity>
                )}
              </View>
              <View style={[styles.card, { marginTop: spacing.md }]}>
                <Text style={styles.sectionTitle}>{isFrance ? "Après validation" : "After approval"}</Text>
                <Text style={styles.gateReqText}>{isFrance ? "01  Confirmer les informations du conducteur et du véhicule" : "01  Confirm driver and vehicle details"}</Text>
                <Text style={styles.gateReqText}>{isFrance ? "02  Définir le trajet et les points de rendez-vous" : "02  Set your route and pickup points"}</Text>
                <Text style={styles.gateReqText}>{isFrance ? "03  Choisir les horaires, les places et la participation aux frais" : "03  Schedule, seats and cost contribution"}</Text>
                <Text style={styles.gateReqText}>{isFrance ? "04  Vérifier les informations avant publication" : "04  Review your information and publish"}</Text>
              </View>
            </View>
          ) : isFrance ? (
            <View style={styles.card}><Text style={styles.sectionTitle}>Publication bientôt disponible</Text><Text style={styles.subtext}>Les conditions françaises, le calcul du partage des frais et les paiements doivent être validés avant l’ouverture du service.</Text></View>
          ) : (
            <>
              {/* Country Display (derived from verified phone, read-only) */}
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>🌍 {isFrance ? 'Marché' : 'Market'}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8, padding: 12, backgroundColor: isFrance ? '#EFF6FF' : '#F0FDF4', borderRadius: 10 }}>
                  <Text style={{ fontSize: 20, marginRight: 10 }}>{isFrance ? '🇫🇷' : '🇮🇳'}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: colors.textPrimary }}>
                      {isFrance ? 'France (€ EUR)' : 'India (₹ INR)'}
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                      {isFrance ? 'Covoiturage frais partagés • Frais de service 10 %' : '100% Free Community • 0% Fee'}
                    </Text>
                  </View>
                  <Ionicons name="checkmark-circle" size={16} color="#10B981" />
                </View>
              </View>

              {/* Section 1: Driver Identity Verification */}
              <View style={styles.card}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>1. Verified Driver Details</Text>
              <View style={styles.complianceChip}>
                <Ionicons name="shield-checkmark" size={12} color="#059669" />
                <Text style={styles.complianceChipText}>
                  {isFrance ? 'Code des transports' : 'Govt Compliance'}
                </Text>
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>{t('full_name')} *</Text>
              <View style={styles.inputRow}>
                <Ionicons name="person-outline" size={18} color={colors.textSecondary} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  accessibilityLabel={isFrance ? "Nom complet du conducteur" : "Driver full name"}
                  value={driverName}
                  onChangeText={setDriverName}
                  placeholder="e.g. Ramesh Kumar"
                  placeholderTextColor={colors.textTertiary}
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>{t('phone_number')} (For co-travelers OTP & Call) *</Text>
              <View style={styles.inputRow}>
                <Ionicons name="call-outline" size={18} color={colors.textSecondary} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  accessibilityLabel={isFrance ? "Téléphone du conducteur" : "Driver contact number"}
                  value={driverPhone}
                  onChangeText={setDriverPhone}
                  placeholder="e.g. 9876543210"
                  keyboardType="phone-pad"
                  placeholderTextColor={colors.textTertiary}
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Driving License Number (DL)</Text>
              <View style={styles.inputRow}>
                <Ionicons name="card-outline" size={18} color={colors.textSecondary} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  accessibilityLabel={isFrance ? "Numéro de permis de conduire" : "Driving license number"}
                  value={dlNumber}
                  onChangeText={setDlNumber}
                  placeholder="e.g. KA-01-20220012345"
                  autoCapitalize="characters"
                  placeholderTextColor={colors.textTertiary}
                />
              </View>
            </View>
          </View>

          {/* Section 2: Vehicle Details */}
          <View style={styles.card}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>2. White-Plate Vehicle Details</Text>
              <Text style={styles.hintBadge}>Private Vehicles Only</Text>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Vehicle Plate / Reg Number *</Text>
              <View style={styles.inputRow}>
                <Ionicons name="car-outline" size={18} color={colors.primary} style={styles.inputIcon} />
                <TextInput
                  style={[styles.input, styles.regPlateInput]}
                  accessibilityLabel={isFrance ? "Immatriculation" : "Vehicle registration number"}
                  value={vehicleRegNumber}
                  onChangeText={setVehicleRegNumber}
                  placeholder="e.g. KA 05 MJ 4321"
                  autoCapitalize="characters"
                  placeholderTextColor={colors.textTertiary}
                />
              </View>
              <Text style={styles.subtext}>
                Under Motor Vehicles Rules, carpooling is legal only for private white-plate cars.
              </Text>
            </View>

            <View style={styles.dualRow}>
              <View style={[styles.fieldGroup, { flex: 1, marginRight: spacing.sm }]}>
                <Text style={styles.label}>Make / Brand *</Text>
                <TextInput
                  style={styles.input}
                  accessibilityLabel={isFrance ? "Marque du véhicule" : "Vehicle make"}
                  value={carMake}
                  onChangeText={setCarMake}
                  placeholder="e.g. Maruti, Tata"
                  placeholderTextColor={colors.textTertiary}
                />
              </View>

              <View style={[styles.fieldGroup, { flex: 1 }]}>
                <Text style={styles.label}>Model *</Text>
                <TextInput
                  style={styles.input}
                  accessibilityLabel={isFrance ? "Modèle du véhicule" : "Vehicle model"}
                  value={carModel}
                  onChangeText={setCarModel}
                  placeholder="e.g. Swift, Nexon"
                  placeholderTextColor={colors.textTertiary}
                />
              </View>
            </View>

            <View style={styles.dualRow}>
              <View style={[styles.fieldGroup, { flex: 1, marginRight: spacing.sm }]}>
                <Text style={styles.label}>Color</Text>
                <TextInput
                  style={styles.input}
                  accessibilityLabel={isFrance ? "Couleur du véhicule" : "Vehicle color"}
                  value={carColor}
                  onChangeText={setCarColor}
                  placeholder="e.g. White, Grey"
                  placeholderTextColor={colors.textTertiary}
                />
              </View>

              <View style={[styles.fieldGroup, { flex: 1 }]}>
                <Text style={styles.label}>Fuel</Text>
                <View style={styles.fuelBtnRow}>
                  {(['petrol', 'diesel', 'cng', 'ev'] as const).map((f) => (
                    <TouchableOpacity
                      key={f}
                      accessibilityRole="button"
                      accessibilityLabel={f.toUpperCase()}
                      accessibilityState={{ selected: fuelType === f }}
                      style={[styles.fuelBtn, fuelType === f && styles.fuelBtnActive]}
                      onPress={() => setFuelType(f)}
                    >
                      <Text style={[styles.fuelBtnText, fuelType === f && styles.fuelBtnTextActive]}>
                        {f.toUpperCase()}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </View>
          </View>

          {/* Section 3: Itinerary */}
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>3. Itinerary</Text>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>{t('origin_city')} *</Text>
              <View style={styles.inputRow}>
                <Ionicons name="radio-button-on" size={18} color="#0284C7" style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  accessibilityLabel={isFrance ? "Ville de départ" : "Departure city"}
                  value={originCity}
                  onChangeText={handleOriginCityChange}
                  placeholder={isFrance ? 'ex. Paris, Lyon, 05350 Saint-Véran...' : 'e.g. Bengaluru, Mumbai, Rampur...'}
                  placeholderTextColor={colors.textTertiary}
                />
              </View>
              {originSuggestions.length > 0 && (
                <View style={styles.publishSuggestionsList}>
                  {originSuggestions.map((item) => (
                    <TouchableOpacity
                      key={item.placeId}
                      style={styles.publishSuggestionItem}
                      accessibilityRole="button"
                      accessibilityLabel={`${item.name}, ${item.address}`}
                      onPress={() => selectOriginCity(item)}
                    >
                      <Ionicons name="location-outline" size={15} color="#0284C7" />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.publishSugName} numberOfLines={1}>{item.name}</Text>
                        <Text style={styles.publishSugAddr} numberOfLines={1}>{item.address}</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>{t('origin_spot')} *</Text>
              <View style={styles.inputRow}>
                <Ionicons name="location-outline" size={18} color={colors.textSecondary} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  accessibilityLabel={isFrance ? "Point de départ" : "Pickup point"}
                  value={originSpot}
                  onChangeText={setOriginSpot}
                  placeholder={isFrance ? 'ex. Gare de Lyon, Porte Maillot, Station Métro' : 'e.g. Silk Board Metro, Terminal 2, Toll Gate'}
                  placeholderTextColor={colors.textTertiary}
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>{t('dest_city')} *</Text>
              <View style={styles.inputRow}>
                <Ionicons name="location" size={18} color={colors.primary} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  accessibilityLabel={isFrance ? "Ville de destination" : "Destination city"}
                  value={destinationCity}
                  onChangeText={handleDestCityChange}
                  placeholder={isFrance ? 'ex. Marseille, Nice, Bordeaux...' : 'e.g. Chennai, Pune, Hampi...'}
                  placeholderTextColor={colors.textTertiary}
                />
              </View>
              {destSuggestions.length > 0 && (
                <View style={styles.publishSuggestionsList}>
                  {destSuggestions.map((item) => (
                    <TouchableOpacity
                      key={item.placeId}
                      style={styles.publishSuggestionItem}
                      accessibilityRole="button"
                      accessibilityLabel={`${item.name}, ${item.address}`}
                      onPress={() => selectDestCity(item)}
                    >
                      <Ionicons name="location-outline" size={15} color="#10B981" />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.publishSugName} numberOfLines={1}>{item.name}</Text>
                        <Text style={styles.publishSugAddr} numberOfLines={1}>{item.address}</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>{t('dest_spot')} *</Text>
              <View style={styles.inputRow}>
                <Ionicons name="flag-outline" size={18} color={colors.textSecondary} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  accessibilityLabel={isFrance ? "Point d'arrivée" : "Drop-off point"}
                  value={destinationSpot}
                  onChangeText={setDestinationSpot}
                  placeholder={isFrance ? 'ex. Gare Saint-Charles, Promenade des Anglais' : 'e.g. Koyambedu Bus Stand, Hinjewadi Bridge'}
                  placeholderTextColor={colors.textTertiary}
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Highway Stopovers (Optional, Comma-Separated)</Text>
              <View style={styles.inputRow}>
                <Ionicons name="git-commit-outline" size={18} color="#0284C7" style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  accessibilityLabel={isFrance ? "Étapes facultatives" : "Optional stopovers"}
                  value={stopoversInput}
                  onChangeText={setStopoversInput}
                  placeholder="e.g. Hosur, Krishnagiri, Vellore"
                  placeholderTextColor={colors.textTertiary}
                />
              </View>
            </View>
          </View>

          {/* Section 4: Schedule & Economics */}
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>4. Schedule & Revenue Breakdown</Text>

            <View style={styles.dualRow}>
              <View style={[styles.fieldGroup, { flex: 1, marginRight: spacing.sm }]}>
                <Text style={styles.label}>{t('departure_date')}</Text>
                <TextInput
                  style={styles.input}
                  accessibilityLabel={isFrance ? "Date de départ, année mois jour" : "Departure date, year month day"}
                  value={date}
                  onChangeText={setDate}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.textTertiary}
                />
              </View>

              <View style={[styles.fieldGroup, { flex: 1 }]}>
                <Text style={styles.label}>{t('departure_time')}</Text>
                <TextInput
                  style={styles.input}
                  accessibilityLabel={isFrance ? "Heure de départ" : "Departure time"}
                  value={departureTime}
                  onChangeText={setDepartureTime}
                  placeholder="e.g. 07:00 AM"
                  placeholderTextColor={colors.textTertiary}
                />
              </View>
            </View>

            {/* Empty Seats */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>{t('seats_available')}</Text>
              <View style={styles.seatSelectorRow}>
                {[1, 2, 3, 4, 5, 6].map((s) => (
                  <TouchableOpacity
                    key={s}
                    accessibilityRole="button"
                    accessibilityLabel={isFrance ? `${s} places` : `${s} seats`}
                    accessibilityState={{ selected: seatsAvailable === s }}
                    style={[styles.seatBtn, seatsAvailable === s && styles.seatBtnActive]}
                    onPress={() => setSeatsAvailable(s)}
                  >
                    <Text style={[styles.seatBtnText, seatsAvailable === s && styles.seatBtnTextActive]}>
                      {s}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* Seat Price */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>
                {t('price_per_seat')} ({currSymbol}) *
              </Text>
              <View style={styles.inputRow}>
                <Text style={styles.currencyPrefix}>{currSymbol}</Text>
                <TextInput
                  style={[styles.input, styles.priceInput]}
                  accessibilityLabel={isFrance ? "Prix par place" : "Price per seat"}
                  value={pricePerSeat}
                  onChangeText={setPricePerSeat}
                  keyboardType="numeric"
                  placeholder={isFrance ? '35' : '450'}
                  placeholderTextColor={colors.textTertiary}
                />
              </View>
            </View>

            {/* Economics Breakdown Card (Money-Making Model) */}
            <View style={styles.economicsCard}>
              <Text style={styles.economicsTitle}>
                {isFrance ? '💶 Répartition des Revenus (France)' : '💵 Revenue Breakdown'}
              </Text>
              <View style={styles.econRow}>
                <Text style={styles.econLabel}>
                  {isFrance ? 'Prix par passager :' : 'Passenger Fare (per seat):'}
                </Text>
                <Text style={styles.econVal}>{currSymbol}{seatPriceNum}</Text>
              </View>
              <View style={styles.econRow}>
                <Text style={styles.econLabel}>
                  {isFrance ? 'Frais de service Nexora (10 %) :' : `${t('platform_commission')} :`}
                </Text>
                <Text style={styles.econFee}>- {currSymbol}{platformFee}</Text>
              </View>
              <View style={styles.econDivider} />
              <View style={styles.econRow}>
                <Text style={styles.econLabelBold}>
                  {isFrance ? 'Montant à percevoir directement des passagers (90 %) :' : `${t('driver_net_earnings')} (per seat):`}
                </Text>
                <Text style={styles.econValBold}>{currSymbol}{driverNetPerSeat}</Text>
              </View>
              <View style={styles.payoutHighlight}>
                <Ionicons name="wallet-outline" size={18} color="#059669" />
                <Text style={styles.payoutHighlightText}>
                  {isFrance ? `Montant total à percevoir en direct (${seatsAvailable} places) : ` : `Total Payout for ${seatsAvailable} Seats: `}
                  <Text style={styles.payoutAmount}>{currSymbol}{totalNetEarnings}</Text>
                </Text>
              </View>

              {isFrance && (
                <View style={{ marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#E2E8F0' }}>
                  <Text style={{ fontSize: 11, color: '#0F766E', lineHeight: 16 }}>
                    ℹ️ Vos passagers réservent avec un acompte de 10 % (€{Math.round(seatPriceNum * 0.10 * 100) / 100}), frais de service Nexora. Le solde de 90 % (€{Math.round(seatPriceNum * 0.90 * 100) / 100}) est à régler directement au conducteur en personne.
                  </Text>
                </View>
              )}
            </View>
          </View>

          {/* Section 5: Preferences */}
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>{t('rules_preferences')}</Text>

            <View style={styles.switchRow}>
              <View>
                <Text style={styles.switchLabel}>{t('ac_ride')}</Text>
                <Text style={styles.switchDesc}>Air conditioning enabled throughout</Text>
              </View>
              <Switch value={ac} onValueChange={setAc} trackColor={{ true: colors.primary }} />
            </View>

            <View style={styles.switchRow}>
              <View>
                <Text style={styles.switchLabel}>{t('max_two_back')}</Text>
                <Text style={styles.switchDesc}>Share your seating preference</Text>
              </View>
              <Switch value={maxTwoInBack} onValueChange={setMaxTwoInBack} trackColor={{ true: colors.primary }} />
            </View>

            <View style={styles.switchRow}>
              <View>
                <Text style={styles.switchLabel}>{t('ladies_only')}</Text>
                <Text style={styles.switchDesc}>Women co-travelers only</Text>
              </View>
              <Switch value={ladiesOnly} onValueChange={setLadiesOnly} trackColor={{ true: colors.primary }} />
            </View>

            <View style={styles.switchRow}>
              <View>
                <Text style={styles.switchLabel}>{t('instant_booking_opt')}</Text>
                <Text style={styles.switchDesc}>Bookings confirmed automatically</Text>
              </View>
              <Switch value={instantBooking} onValueChange={setInstantBooking} trackColor={{ true: colors.primary }} />
            </View>
          </View>

          {/* Submit Button */}
          <TouchableOpacity
            style={[styles.publishBtn, isSubmitting && styles.publishBtnDisabled]}
            onPress={handlePublish}
            accessibilityRole="button"
            accessibilityLabel={t('publish_now')}
            accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}
            disabled={isSubmitting}
            activeOpacity={0.8}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <Ionicons name="checkmark-done" size={20} color="#FFFFFF" />
                <Text style={styles.publishBtnText}>{t('publish_now')}</Text>
              </>
            )}
          </TouchableOpacity>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: { width: '100%', maxWidth: 800, alignSelf: 'center',
    padding: spacing.lg,
    paddingBottom: spacing.huge,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  headerSubtitle: {
    fontSize: 12,
    fontWeight: typography.fontWeights.heavy,
    color: colors.textSecondary,
    letterSpacing: 1,
  },
  headerTitle: {
    fontSize: typography.fontSizes.xxl,
    fontWeight: typography.fontWeights.heavy,
    color: colors.textPrimary,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.xl,
    padding: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.sm,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.xs,
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
    flexShrink: 1,
  },
  complianceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: borderRadius.pill,
  },
  complianceChipText: {
    fontSize: 12,
    fontWeight: typography.fontWeights.bold,
    color: '#059669',
  },
  hintBadge: {
    fontSize: 12,
    fontWeight: typography.fontWeights.bold,
    color: colors.textSecondary,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: borderRadius.sm,
  },
  fieldGroup: {
    marginBottom: spacing.sm,
  },
  label: {
    fontSize: 14,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textPrimary,
    marginBottom: 4,
  },
  subtext: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 4,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: spacing.sm,
  },
  inputIcon: {
    marginRight: spacing.xs,
  },
  input: {
    flex: 1,
    paddingVertical: spacing.sm,
    fontSize: typography.fontSizes.sm,
    color: colors.textPrimary,
  },
  regPlateInput: {
    fontWeight: typography.fontWeights.bold,
    letterSpacing: 1.5,
  },
  dualRow: {
    flexDirection: 'row',
  },
  currencyPrefix: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
    color: colors.textPrimary,
    marginRight: 4,
  },
  priceInput: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
  },
  seatSelectorRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  seatBtn: {
    flex: 1,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
  },
  seatBtnActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  seatBtnText: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
    color: colors.textPrimary,
  },
  seatBtnTextActive: {
    color: '#FFFFFF',
  },
  fuelBtnRow: {
    flexDirection: 'row',
    gap: 3,
  },
  fuelBtn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    backgroundColor: colors.surfaceMuted,
  },
  fuelBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  fuelBtnText: {
    fontSize: 9,
    fontWeight: typography.fontWeights.bold,
    color: colors.textSecondary,
  },
  fuelBtnTextActive: {
    color: '#FFFFFF',
  },

  /* Economics Card */
  economicsCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginTop: spacing.sm,
  },
  economicsTitle: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.heavy,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  econRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 3,
  },
  econLabel: {
    fontSize: typography.fontSizes.xs,
    color: colors.textSecondary,
  },
  econVal: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textPrimary,
  },
  econFee: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    color: '#EF4444',
  },
  econDivider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: 4,
  },
  econLabelBold: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
    color: colors.textPrimary,
  },
  econValBold: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.heavy,
    color: '#059669',
  },
  payoutHighlight: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    padding: spacing.xs,
    borderRadius: borderRadius.md,
    marginTop: spacing.xs,
    gap: 6,
  },
  payoutHighlightText: {
    fontSize: 11,
    fontWeight: typography.fontWeights.semibold,
    color: '#065F46',
  },
  payoutAmount: {
    fontWeight: typography.fontWeights.heavy,
    fontSize: typography.fontSizes.sm,
  },

  /* Switches */
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  switchLabel: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textPrimary,
  },
  switchDesc: {
    fontSize: 12,
    color: colors.textSecondary,
  },

  /* Publish Button */
  publishBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.xl,
    gap: spacing.xs,
    marginTop: spacing.xs,
    ...shadows.md,
  },
  publishBtnDisabled: {
    opacity: 0.6,
  },
  publishBtnText: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
    color: '#FFFFFF',
  },

  /* KYC Gate */
  gateContainer: {
    marginVertical: spacing.md,
  },
  gateCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.xl,
    alignItems: 'center',
    borderWidth: 1.5,
    ...shadows.sm,
  },
  gateCardPending: {
    borderColor: '#F59E0B',
    backgroundColor: '#FFFDF5',
  },
  gateCardReview: {
    borderColor: '#0284C7',
    backgroundColor: '#F0F9FF',
  },
  gateIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  gateIconCirclePending: {
    backgroundColor: '#FEF3C7',
  },
  gateIconCircleReview: {
    backgroundColor: '#E0F2FE',
  },
  gateTitle: {
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.heavy,
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  gateDescription: {
    fontSize: typography.fontSizes.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: spacing.lg,
  },
  gateDetailsBox: {
    width: '100%',
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    marginBottom: spacing.lg,
    borderWidth: 1,
    borderColor: '#BAE6FD',
    gap: spacing.sm,
  },
  gateDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  gateDetailText: {
    flex: 1,
    fontSize: 12,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textPrimary,
  },
  gateStatusBadge: {
    backgroundColor: '#E0F2FE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: borderRadius.pill,
  },
  gateStatusBadgeText: {
    fontSize: 12,
    fontWeight: typography.fontWeights.bold,
    color: '#0284C7',
  },
  gateRequirementsBox: {
    width: '100%',
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    marginBottom: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  gateReqItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  gateReqText: {
    fontSize: 14,
    fontWeight: typography.fontWeights.medium,
    color: colors.textPrimary,
    lineHeight: 21,
    flexShrink: 1,
  },
  gatePrimaryBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0369A1',
    minHeight: 50,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.lg,
    gap: spacing.xs,
    ...shadows.sm,
  },
  gatePrimaryBtnText: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
    color: '#FFFFFF',
    flexShrink: 1,
    textAlign: 'center',
  },
  gateSecondaryBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.pill,
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  gateSecondaryBtnText: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
    color: colors.primary,
  },
  countryToggleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    padding: 10,
    borderRadius: borderRadius.md,
  },
  countryToggleBtnActive: {
    borderColor: '#10B981',
    backgroundColor: '#ECFDF5',
  },
  countryToggleTitle: {
    fontSize: 13,
    fontWeight: typography.fontWeights.bold,
    color: colors.textPrimary,
  },
  countryToggleTitleActive: {
    color: '#065F46',
  },
  countryToggleSub: {
    fontSize: 12,
    color: colors.textTertiary,
    marginTop: 1,
  },
  publishSuggestionsList: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: borderRadius.md,
    marginTop: 4,
    overflow: 'hidden',
    ...shadows.sm,
  },
  publishSuggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  publishSugName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
  },
  publishSugAddr: {
    fontSize: 11,
    color: '#64748B',
  },
});
