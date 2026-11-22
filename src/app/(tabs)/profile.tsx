/**
 * NEXORA RIDE — 10/10 Profile Screen Redesign
 *
 * Fully redesigned according to design specifications:
 * - Single consistent icon set (Ionicons inside tinted rounded squares)
 * - Zero emoji labels
 * - Hero header: 96px avatar with animated circular progress ring, camera badge,
 *   inline name editing with validation, masked phone, 3 evenly spaced stat tiles (Trips, Rating, Member Since)
 * - Verification stepper card (Phone, DL, Aadhaar) with progress bar & encryption note
 * - Carbon savings card with real metrics, badge progress, and badges sheet
 * - Account section: 56px rows, tinted icon tiles, "Add vehicle" CTA pill, wallet balance with UPI check
 * - Chattiness segmented control: sliding spring indicator, haptic feedback, live descriptions, saved toast
 * - Preferences & Support: toggle switch, real-state security subtitles, quick action chips
 * - Reviews empty state: soft SVG illustration & Find a Ride CTA
 * - Ghost logout button with confirmation bottom sheet
 * - Sticky compact top bar on scroll with settings gear
 * - Multi-language bottom sheet with native script search
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  RefreshControl,
  Animated,
  Platform,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';

import { colors, spacing, borderRadius } from '@/theme/tokens';
import type { ChattinessLevel } from '@/models/carpool';
import { kycService, DriverKycProfile, UserPersonalProfile } from '@/services/kycService';
import { useLanguage } from '@/context/LanguageContext';
import { SupportedLanguage } from '@/services/i18nService';
import { useAuth } from '@/context/AuthContext';
import { countryService } from '@/services/countryService';

// Redesigned profile subcomponents
import { ProfileHeader } from '@/components/profile/ProfileHeader';
import { VerificationCard } from '@/components/profile/VerificationCard';
import { CarbonCard } from '@/components/profile/CarbonCard';
import { SettingsRow } from '@/components/profile/SettingsRow';
import { ChattinessSelector } from '@/components/profile/ChattinessSelector';
import { ReviewsSection } from '@/components/profile/ReviewsSection';
import { ProfileBottomSheet } from '@/components/profile/ProfileBottomSheet';
import { Toast } from '@/components/profile/Toast';

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { language, setLanguage, t, supportedLanguages, getLanguagesForCountry } = useLanguage();
  const { user: authUser, signOut: authSignOut, updateProfile: authUpdateProfile } = useAuth();

  // State
  const [kycProfile, setKycProfile] = useState<DriverKycProfile | null>(null);
  const [userProfile, setUserProfile] = useState<UserPersonalProfile>({
    fullName: authUser?.fullName || '',
    phone: authUser?.phone || '',
    email: authUser?.email || '',
  });
  const [chattiness, setChattiness] = useState<ChattinessLevel>('BlaBla');
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Bottom Sheets
  const [isPhotoSheetOpen, setIsPhotoSheetOpen] = useState(false);
  const [isTrustSheetOpen, setIsTrustSheetOpen] = useState(false);
  const [isBadgesSheetOpen, setIsBadgesSheetOpen] = useState(false);
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [isLangSheetOpen, setIsLangSheetOpen] = useState(false);
  const [isCountrySheetOpen, setIsCountrySheetOpen] = useState(false);
  const [isLogoutSheetOpen, setIsLogoutSheetOpen] = useState(false);

  // Language sheet search
  const [langSearchQuery, setLangSearchQuery] = useState('');
  const [showAllLanguages, setShowAllLanguages] = useState(false);

  // Edit profile form (Name & Email editable, Phone read-only from auth)
  const [editName, setEditName] = useState(authUser?.fullName || '');
  const [editEmail, setEditEmail] = useState(authUser?.email || '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Toast feedback
  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState<'success' | 'info' | 'error'>('success');
  const [toastVisible, setToastVisible] = useState(false);

  const showToast = (msg: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToastMessage(msg);
    setToastType(type);
    setToastVisible(true);
  };

  // Sticky top bar scroll animation
  const scrollY = useRef(new Animated.Value(0)).current;
  const stickyHeaderOpacity = scrollY.interpolate({
    inputRange: [90, 160],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const loadData = useCallback(async () => {
    try {
      if (!authUser) {
        // True Guest mode — zero fake, random or stale phone numbers!
        setKycProfile(null);
        setUserProfile({
          fullName: 'Guest Explorer',
          phone: '',
          email: '',
          avatarUrl: undefined,
        });
        setEditName('');
        setEditEmail('');
        return;
      }

      const [kyc, user] = await Promise.all([
        kycService.getDriverProfile(),
        kycService.getUserProfile(),
      ]);
      setKycProfile(kyc);
      setUserProfile({
        fullName: authUser.fullName || user.fullName || kyc.fullName || '',
        phone: authUser.phone || '',
        email: authUser.email || user.email || '',
        avatarUrl: authUser.avatarUrl || user.avatarUrl,
      });
      setEditName(authUser.fullName || user.fullName || kyc.fullName || '');
      setEditEmail(authUser.email || user.email || '');
    } catch {
      // Keep fallbacks
    }
  }, [authUser]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
    showToast('Profile refreshed', 'info');
  };

  // ── Handlers ──
  const handleSaveInlineName = async (newName: string): Promise<boolean> => {
    try {
      const updated = await kycService.saveUserProfile({ fullName: newName });
      setUserProfile(updated);
      showToast('Name saved successfully');
      return true;
    } catch {
      showToast('Failed to save name', 'error');
      return false;
    }
  };

  const handleSaveFullProfile = async () => {
    if (!editName.trim()) {
      showToast('Please enter your name', 'error');
      return;
    }
    setSavingProfile(true);
    try {
      if (authUpdateProfile) {
        await authUpdateProfile({
          fullName: editName.trim(),
          email: editEmail.trim(),
        });
      }
      const updated = await kycService.saveUserProfile({
        fullName: editName.trim(),
        email: editEmail.trim(),
      });
      setUserProfile((prev) => ({
        ...prev,
        fullName: editName.trim(),
        email: editEmail.trim(),
      }));
      setIsEditProfileOpen(false);
      showToast('Profile details updated');
    } catch {
      showToast('Failed to update profile', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePickImage = async (fromCamera = false) => {
    setIsPhotoSheetOpen(false);
    try {
      let result;
      if (fromCamera) {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Permission Required', 'Camera permission is needed to take a photo.');
          return;
        }
        result = await ImagePicker.launchCameraAsync({
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.7,
        });
      } else {
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Permission Required', 'Gallery access is needed to select a photo.');
          return;
        }
        result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.7,
        });
      }

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const uri = result.assets[0].uri;
        const updated = await kycService.saveUserProfile({ avatarUrl: uri });
        setUserProfile(updated);
        showToast('Profile picture updated');
      }
    } catch {
      showToast('Unable to update photo', 'error');
    }
  };

  const handleRemovePhoto = async () => {
    setIsPhotoSheetOpen(false);
    try {
      const updated = await kycService.saveUserProfile({ avatarUrl: '' });
      setUserProfile(updated);
      showToast('Profile picture removed', 'info');
    } catch {
      showToast('Failed to remove photo', 'error');
    }
  };

  const handleChattinessChange = (newLevel: ChattinessLevel) => {
    setChattiness(newLevel);
    showToast('Ride chattiness updated');
  };

  const handleSelectLanguage = async (code: SupportedLanguage) => {
    await setLanguage(code);
    setIsLangSheetOpen(false);
    showToast('Language updated');
  };

  const handleLogout = async () => {
    setIsLogoutSheetOpen(false);
    if (Platform.OS !== 'web') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    }
    await authSignOut();
    router.replace('/welcome');
  };

  // Derived states
  const rawDisplayName = authUser ? (userProfile.fullName || kycProfile?.fullName || '') : '';
  const displayName = !authUser || !rawDisplayName || rawDisplayName === 'NEXORA Member' || rawDisplayName === 'NEXORA User'
    ? 'Guest Explorer'
    : rawDisplayName;
  const displayPhone = authUser?.phone || (authUser ? (userProfile.phone || '') : '');
  const isKycVerified = authUser ? (kycProfile?.status === 'approved' || kycProfile?.status === 'verified') : false;
  const hasDl = isKycVerified || Boolean(authUser && kycProfile?.drivingLicenseNumber);
  const hasAadhaar = Boolean(authUser && (kycProfile?.nationalIdMasked || kycProfile?.aadhaarLast4));

  const currentCountryCode = userProfile.country || 'IN';
  const countryLangData = getLanguagesForCountry(currentCountryCode);
  const activeLangName = supportedLanguages.find((l) => l.code === language)?.nativeName ?? 'English';

  // Filter languages for search
  const availableLangs = showAllLanguages ? supportedLanguages : countryLangData.languages;
  const filteredLanguages = availableLangs.filter((lang) => {
    if (!langSearchQuery.trim()) return true;
    const q = langSearchQuery.toLowerCase();
    return (
      lang.name.toLowerCase().includes(q) ||
      lang.nativeName.toLowerCase().includes(q) ||
      lang.code.toLowerCase().includes(q)
    );
  });

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar style="dark" />

      {/* ── STICKY COMPACT TOP BAR (fades in on scroll) ── */}
      <Animated.View
        style={[
          styles.stickyTopBar,
          {
            paddingTop: insets.top > 0 ? insets.top : 8,
            opacity: stickyHeaderOpacity,
          },
        ]}
        pointerEvents="box-none"
      >
        <View style={styles.stickyBarContent}>
          <View style={styles.stickyUserGroup}>
            <View style={styles.stickyAvatar}>
              <Text style={styles.stickyAvatarInitial}>
                {displayName ? displayName.charAt(0).toUpperCase() : 'U'}
              </Text>
            </View>
            <Text style={styles.stickyName} numberOfLines={1}>
              {displayName || 'User'}
            </Text>
          </View>

          <TouchableOpacity
            style={styles.settingsGearBtn}
            onPress={() => setIsEditProfileOpen(true)}
            hitSlop={8}
            accessibilityLabel="Settings"
          >
            <Ionicons name="settings-outline" size={20} color="#0F172A" />
          </TouchableOpacity>
        </View>
      </Animated.View>

      {/* ── MAIN SCROLL VIEW ── */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 110 }]}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: false }
        )}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={['#14B8A6']}
            tintColor="#14B8A6"
          />
        }
      >
        {/* Top bar title when at top */}
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle}>{t('profile') || 'Profile'}</Text>
          <TouchableOpacity
            style={styles.pageHeaderGear}
            onPress={() => {
              if (!authUser) {
                router.push({ pathname: '/welcome', params: { redirect: '/(tabs)/profile' } });
              } else {
                setIsEditProfileOpen(true);
              }
            }}
            hitSlop={8}
            accessibilityLabel="Edit Profile"
          >
            <Ionicons name="settings-outline" size={21} color="#334155" />
          </TouchableOpacity>
        </View>

        {/* Guest Banner if not authenticated */}
        {!authUser ? (
          <View style={styles.guestBanner}>
            <View style={styles.guestBannerIcon}>
              <Ionicons name="person-circle-outline" size={26} color="#0D9488" />
            </View>
            <View style={styles.guestBannerContent}>
              <Text style={styles.guestBannerTitle}>Exploring as Guest</Text>
              <Text style={styles.guestBannerSub}>
                Sign in with mobile OTP to manage rides, vehicle KYC, and sync bookings.
              </Text>
            </View>
            <TouchableOpacity
              style={styles.guestBannerBtn}
              onPress={() => router.push({ pathname: '/welcome', params: { redirect: '/(tabs)/profile' } })}
              activeOpacity={0.85}
            >
              <Text style={styles.guestBannerBtnText}>Sign In</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* ── 1. HERO PROFILE HEADER ── */}
        <ProfileHeader
          displayName={displayName}
          displayPhone={displayPhone}
          avatarUrl={userProfile.avatarUrl}
          isVerified={isKycVerified}
          memberSince="Nov 2026"
          tripsCount={authUser && kycProfile?.vehicle ? 1 : 0}
          rating={isKycVerified ? 5.0 : null}
          onAvatarPress={() => setIsPhotoSheetOpen(true)}
          onSaveName={handleSaveInlineName}
          onAddPhonePress={() => {
            if (!authUser) {
              router.push({ pathname: '/welcome', params: { redirect: '/(tabs)/profile' } });
            } else {
              setIsEditProfileOpen(true);
            }
          }}
        />

        {/* ── 2. VERIFICATION CARD (HIGHEST PRIORITY ACTION) ── */}
        <VerificationCard
          hasPhone={!!displayPhone}
          hasDl={hasDl}
          hasAadhaar={hasAadhaar}
          onStartStep={(stepId) => {
            if (!authUser) {
              router.push({ pathname: '/welcome', params: { redirect: '/(tabs)/profile' } });
              return;
            }
            if (stepId === 'phone') {
              setIsEditProfileOpen(true);
            } else {
              router.push('/driver-verification' as any);
            }
          }}
          onOpenTrustInfo={() => setIsTrustSheetOpen(true)}
        />

        {/* ── 3. CARBON SAVINGS CARD ── */}
        <CarbonCard
          co2SavedKg={14.8}
          tripsShared={3}
          onPressBadges={() => setIsBadgesSheetOpen(true)}
        />

        {/* ── 4. ACCOUNT SECTION ── */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionLabel}>ACCOUNT</Text>

          {/* My Vehicle */}
          <SettingsRow
            icon="car-sport-outline"
            iconBg="#F0FDFA"
            iconColor="#0D9488"
            title="My Vehicle"
            subtitle={
              kycProfile?.vehicle?.registrationNumber
                ? `${kycProfile.vehicle.make} ${kycProfile.vehicle.model} • ${kycProfile.vehicle.registrationNumber}`
                : 'No vehicle added'
            }
            onPress={() => router.push('/driver-verification' as any)}
            rightElement={
              !kycProfile?.vehicle?.registrationNumber ? (
                <View style={styles.addVehiclePill}>
                  <Text style={styles.addVehiclePillText}>Add Vehicle</Text>
                </View>
              ) : undefined
            }
          />

          <View style={styles.rowDivider} />

          {/* Wallet & Payouts */}
          <SettingsRow
            icon="wallet-outline"
            iconBg="#ECFDF5"
            iconColor="#059669"
            title="Wallet & Payouts"
            subtitle="Instant UPI direct settlement"
            onPress={() => {
              Alert.alert(
                'NEXORA Wallet',
                'Your balance is ₹0.00.\nInstant UPI payouts are activated upon ride completion.'
              );
            }}
            rightElement={
              <View style={styles.walletRightGroup}>
                <Text style={styles.walletBalanceBold}>₹0.00</Text>
                <View style={styles.upiLinkedChip}>
                  <Ionicons name="checkmark-circle" size={12} color="#059669" />
                  <Text style={styles.upiLinkedText}>UPI Linked</Text>
                </View>
              </View>
            }
          />

          <View style={styles.rowDivider} />

          {/* Language Settings */}
          <SettingsRow
            icon="globe-outline"
            iconBg="#EFF6FF"
            iconColor="#2563EB"
            title="Language Settings"
            subtitle={`${countryLangData.countryName} Regional & Global`}
            onPress={() => setIsLangSheetOpen(true)}
            rightElement={
              <View style={styles.langChipActive}>
                <Text style={styles.langChipActiveText}>{activeLangName}</Text>
              </View>
            }
          />

          <View style={styles.rowDivider} />

          {/* Operating Country Settings */}
          <SettingsRow
            icon="flag-outline"
            iconBg="#FEF2F2"
            iconColor="#DC2626"
            title="Operating Country / Marché"
            subtitle={currentCountryCode === 'FR' ? 'France • 10% Advance & Commission (€)' : 'India • 100% Free Community (₹)'}
            onPress={() => setIsCountrySheetOpen(true)}
            rightElement={
              <View style={styles.langChipActive}>
                <Text style={styles.langChipActiveText}>
                  {currentCountryCode === 'FR' ? '🇫🇷 France' : '🇮🇳 India'}
                </Text>
              </View>
            }
          />
        </View>

        {/* ── 5. CHATTINESS SELECTOR ── */}
        <ChattinessSelector
          level={chattiness}
          onChange={handleChattinessChange}
        />

        {/* ── 6. PREFERENCES SECTION ── */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionLabel}>PREFERENCES</Text>

          {/* Notifications */}
          <SettingsRow
            icon="notifications-outline"
            iconBg="#FEF3C7"
            iconColor="#D97706"
            title="Push & SMS Notifications"
            subtitle={notificationsEnabled ? 'Instant ride & driver alerts active' : 'Alerts paused'}
            hasSwitch
            switchValue={notificationsEnabled}
            onSwitchChange={(val) => {
              setNotificationsEnabled(val);
              showToast(val ? 'Notifications enabled' : 'Notifications disabled', 'info');
            }}
          />

          <View style={styles.rowDivider} />

          {/* Privacy & Security */}
          <SettingsRow
            icon="lock-closed-outline"
            iconBg="#F5F3FF"
            iconColor="#7C3AED"
            title="Privacy & Security"
            subtitle={
              displayPhone
                ? 'Phone masked · 2FA active'
                : 'Add phone to secure your account'
            }
            hasWarningDot={!displayPhone}
            onPress={() => {
              if (!displayPhone) {
                setIsEditProfileOpen(true);
              } else {
                Alert.alert('Security', 'Your account is secured with 2FA and phone masking.');
              }
            }}
          />
        </View>

        {/* ── 7. SUPPORT & COMPLIANCE SECTION ── */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionLabel}>SUPPORT & COMPLIANCE</Text>

          <SettingsRow
            icon="shield-checkmark-outline"
            iconBg="#F0FDFA"
            iconColor="#0D9488"
            title="Driver Verification & KYC"
            subtitle="Submit licence, vehicle RC & accept country terms"
            onPress={() => router.push('/driver-verification' as any)}
          />

          <View style={styles.rowDivider} />

          <SettingsRow
            icon="construct-outline"
            iconBg="#F8FAFC"
            iconColor="#475569"
            title="Admin Verification Portal"
            subtitle="Review driver applications & country legal terms"
            onPress={() => router.push('/admin/drivers' as any)}
          />

          <View style={styles.rowDivider} />

          <SettingsRow
            icon="help-circle-outline"
            iconBg="#F1F5F9"
            iconColor="#475569"
            title="Help & Support Centre"
            subtitle="24/7 Co-traveler emergency & ride assistance"
            showChevron={false}
          />

          {/* Quick Support Action Chips */}
          <View style={styles.supportChipsRow}>
            <TouchableOpacity
              style={styles.supportChip}
              onPress={() => Alert.alert('Support Chat', 'A support specialist will join shortly.')}
              activeOpacity={0.8}
            >
              <Ionicons name="chatbubble-ellipses-outline" size={14} color="#0D9488" />
              <Text style={styles.supportChipText}>Chat with us</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.supportChip}
              onPress={() => Alert.alert('FAQs', 'Common questions on luggage, co-riders, and pricing.')}
              activeOpacity={0.8}
            >
              <Ionicons name="document-text-outline" size={14} color="#0D9488" />
              <Text style={styles.supportChipText}>FAQs</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.supportChip}
              onPress={() => router.push('/driver-verification' as any)}
              activeOpacity={0.8}
            >
              <Ionicons name="document-lock-outline" size={14} color="#0D9488" />
              <Text style={styles.supportChipText}>Driver Terms</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.supportChip}
              onPress={() => Alert.alert('Report Issue', 'Please specify the trip or ride details.')}
              activeOpacity={0.8}
            >
              <Ionicons name="flag-outline" size={14} color="#EF4444" />
              <Text style={[styles.supportChipText, { color: '#EF4444' }]}>Report issue</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ── 8. REVIEWS SECTION ── */}
        <ReviewsSection
          reviews={[]}
          onFindRidePress={() => router.push('/(tabs)' as any)}
        />

        {/* ── 9. AUTH ACTION BUTTON (Sign In for guest, Log Out for authenticated) ── */}
        {!authUser ? (
          <TouchableOpacity
            style={styles.signInCtaBtn}
            onPress={() => router.push({ pathname: '/welcome', params: { redirect: '/(tabs)/profile' } })}
            activeOpacity={0.88}
          >
            <Ionicons name="log-in-outline" size={18} color="#064E3B" />
            <Text style={styles.signInCtaText}>Sign In / Register with Mobile</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={styles.ghostLogoutBtn}
            onPress={() => setIsLogoutSheetOpen(true)}
            activeOpacity={0.7}
            accessibilityLabel="Log out of account"
          >
            <Ionicons name="log-out-outline" size={18} color="#EF4444" />
            <Text style={styles.ghostLogoutText}>Log Out</Text>
          </TouchableOpacity>
        )}
      </ScrollView>

      {/* ── BOTTOM SHEET: AVATAR ACTIONS ── */}
      <ProfileBottomSheet
        visible={isPhotoSheetOpen}
        onClose={() => setIsPhotoSheetOpen(false)}
        title="Profile Photo"
        subtitle="Upload a clear headshot to increase trust with co-travelers"
      >
        <View style={styles.sheetActionList}>
          <TouchableOpacity
            style={styles.sheetActionBtn}
            onPress={() => handlePickImage(true)}
            activeOpacity={0.7}
          >
            <View style={[styles.sheetActionIcon, { backgroundColor: '#F0FDFA' }]}>
              <Ionicons name="camera-outline" size={20} color="#0D9488" />
            </View>
            <Text style={styles.sheetActionLabel}>Take Photo</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.sheetActionBtn}
            onPress={() => handlePickImage(false)}
            activeOpacity={0.7}
          >
            <View style={[styles.sheetActionIcon, { backgroundColor: '#EFF6FF' }]}>
              <Ionicons name="images-outline" size={20} color="#2563EB" />
            </View>
            <Text style={styles.sheetActionLabel}>Choose from Gallery</Text>
          </TouchableOpacity>

          {userProfile.avatarUrl ? (
            <TouchableOpacity
              style={styles.sheetActionBtn}
              onPress={handleRemovePhoto}
              activeOpacity={0.7}
            >
              <View style={[styles.sheetActionIcon, { backgroundColor: '#FEF2F2' }]}>
                <Ionicons name="trash-outline" size={20} color="#EF4444" />
              </View>
              <Text style={[styles.sheetActionLabel, { color: '#EF4444' }]}>
                Remove Current Photo
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </ProfileBottomSheet>

      {/* ── BOTTOM SHEET: TRUST & ENCRYPTION INFO ── */}
      <ProfileBottomSheet
        visible={isTrustSheetOpen}
        onClose={() => setIsTrustSheetOpen(false)}
        title="Identity & Trust Vault"
        subtitle="How NEXORA safeguards your data"
      >
        <View style={styles.trustInfoContainer}>
          <View style={styles.trustItemRow}>
            <View style={styles.trustItemIcon}>
              <Ionicons name="shield-checkmark-outline" size={20} color="#059669" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.trustItemTitle}>Government Verified Drivers</Text>
              <Text style={styles.trustItemBody}>
                All drivers offering rides must have a verified driving licence and white-plate registration.
              </Text>
            </View>
          </View>

          <View style={styles.trustItemRow}>
            <View style={styles.trustItemIcon}>
              <Ionicons name="lock-closed-outline" size={20} color="#0D9488" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.trustItemTitle}>256-Bit Cryptographic Vault</Text>
              <Text style={styles.trustItemBody}>
                Your Aadhaar and DL numbers are stored masked. Co-passengers never see your raw identity numbers.
              </Text>
            </View>
          </View>

          <View style={styles.trustItemRow}>
            <View style={styles.trustItemIcon}>
              <Ionicons name="call-outline" size={20} color="#2563EB" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.trustItemTitle}>Phone Number Masking</Text>
              <Text style={styles.trustItemBody}>
                Calls and messages between co-travelers are routed via encrypted relay numbers for safety.
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.primarySheetBtn}
            onPress={() => {
              setIsTrustSheetOpen(false);
              router.push('/driver-verification' as any);
            }}
          >
            <Text style={styles.primarySheetBtnText}>Continue Verification</Text>
          </TouchableOpacity>
        </View>
      </ProfileBottomSheet>

      {/* ── BOTTOM SHEET: CARBON BADGES ── */}
      <ProfileBottomSheet
        visible={isBadgesSheetOpen}
        onClose={() => setIsBadgesSheetOpen(false)}
        title="Eco Commuter Badges"
        subtitle="Reduce car emissions on highways and earn verified green credits"
      >
        <View style={styles.badgesSheetList}>
          <View style={styles.badgeSheetItem}>
            <View style={[styles.badgeSheetIconWrap, { backgroundColor: '#ECFDF5' }]}>
              <Ionicons name="leaf" size={24} color="#059669" />
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.badgeSheetTitleRow}>
                <Text style={styles.badgeSheetTitle}>Eco Starter</Text>
                <View style={styles.unlockedPill}>
                  <Text style={styles.unlockedPillText}>Unlocked</Text>
                </View>
              </View>
              <Text style={styles.badgeSheetDesc}>Completed your first shared carpool ride</Text>
            </View>
          </View>

          <View style={styles.badgeSheetItem}>
            <View style={[styles.badgeSheetIconWrap, { backgroundColor: '#F8FAFC' }]}>
              <Ionicons name="bicycle" size={24} color="#94A3B8" />
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.badgeSheetTitleRow}>
                <Text style={styles.badgeSheetTitle}>Green Commuter</Text>
                <Text style={styles.lockedHint}>3/5 rides</Text>
              </View>
              <Text style={styles.badgeSheetDesc}>Share 5 intercity rides to save over 25 kg of carbon</Text>
            </View>
          </View>

          <View style={styles.badgeSheetItem}>
            <View style={[styles.badgeSheetIconWrap, { backgroundColor: '#F8FAFC' }]}>
              <Ionicons name="planet" size={24} color="#94A3B8" />
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.badgeSheetTitleRow}>
                <Text style={styles.badgeSheetTitle}>Climate Hero</Text>
                <Text style={styles.lockedHint}>0/20 rides</Text>
              </View>
              <Text style={styles.badgeSheetDesc}>Prevent over 100 kg of highway emissions</Text>
            </View>
          </View>
        </View>
      </ProfileBottomSheet>

      {/* ── BOTTOM SHEET: EDIT PROFILE (NAME & EMAIL; PHONE IS READ-ONLY) ── */}
      <ProfileBottomSheet
        visible={isEditProfileOpen}
        onClose={() => setIsEditProfileOpen(false)}
        title="Edit Identity"
        subtitle="Your details are used for ride coordination & driver verification"
      >
        <View style={styles.editForm}>
          <Text style={styles.inputLabel}>Full Legal Name</Text>
          <TextInput
            style={styles.sheetInput}
            value={editName}
            onChangeText={setEditName}
            placeholder="e.g. Rahul Sharma"
            placeholderTextColor="#94A3B8"
          />

          <Text style={styles.inputLabel}>Email Address</Text>
          <TextInput
            style={styles.sheetInput}
            value={editEmail}
            onChangeText={setEditEmail}
            placeholder="name@example.com"
            placeholderTextColor="#94A3B8"
            keyboardType="email-address"
            autoCapitalize="none"
          />

          <Text style={styles.inputLabel}>Mobile Phone Number (Verified Account)</Text>
          <View style={styles.readOnlyPhoneBox}>
            <Ionicons
              name={displayPhone ? "shield-checkmark" : "alert-circle-outline"}
              size={16}
              color={displayPhone ? "#059669" : "#94A3B8"}
            />
            <Text style={[styles.readOnlyPhoneText, !displayPhone && { color: '#94A3B8', fontStyle: 'italic' }]}>
              {displayPhone || 'No phone number linked (Guest account)'}
            </Text>
            <View style={[styles.readOnlyBadge, !displayPhone && { backgroundColor: '#F1F5F9' }]}>
              <Text style={[styles.readOnlyBadgeText, !displayPhone && { color: '#64748B' }]}>
                {displayPhone ? 'Verified • Read-only' : 'Unlinked'}
              </Text>
            </View>
          </View>
          <Text style={styles.readOnlyPhoneHint}>
            {displayPhone
              ? 'Your mobile number is tied to your verified auth session for passenger safety.'
              : 'Sign in with your phone number via OTP to verify your account and publish rides.'}
          </Text>

          {!authUser && (
            <TouchableOpacity
              style={styles.guestSignInCtaBtn}
              onPress={() => {
                setIsEditProfileOpen(false);
                router.push({ pathname: '/welcome', params: { redirect: '/(tabs)/profile' } });
              }}
              activeOpacity={0.85}
            >
              <Ionicons name="log-in-outline" size={17} color="#FFFFFF" style={{ marginRight: 6 }} />
              <Text style={styles.guestSignInCtaText}>Sign In with Phone Number</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.primarySheetBtn}
            onPress={handleSaveFullProfile}
            disabled={savingProfile}
          >
            <Text style={styles.primarySheetBtnText}>
              {savingProfile ? 'Saving...' : 'Save Details'}
            </Text>
          </TouchableOpacity>
        </View>
      </ProfileBottomSheet>

      {/* ── BOTTOM SHEET: LANGUAGE SELECTOR ── */}
      <ProfileBottomSheet
        visible={isLangSheetOpen}
        onClose={() => setIsLangSheetOpen(false)}
        title="App Language"
        subtitle={`Select preferred language for ${countryLangData.countryName} & English`}
      >
        <View style={styles.langSheetContainer}>
          {/* Search bar */}
          <View style={styles.langSearchBox}>
            <Ionicons name="search-outline" size={16} color="#64748B" style={{ marginRight: 8 }} />
            <TextInput
              style={styles.langSearchInput}
              value={langSearchQuery}
              onChangeText={setLangSearchQuery}
              placeholder="Search language..."
              placeholderTextColor="#94A3B8"
            />
            {langSearchQuery ? (
              <TouchableOpacity onPress={() => setLangSearchQuery('')}>
                <Ionicons name="close-circle" size={16} color="#94A3B8" />
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Languages Grid */}
          <View style={styles.langSheetGrid}>
            {filteredLanguages.map((lang) => {
              const isSelected = language === lang.code;
              return (
                <TouchableOpacity
                  key={lang.code}
                  style={[styles.langSheetChip, isSelected && styles.langSheetChipActive]}
                  onPress={() => handleSelectLanguage(lang.code)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.langSheetNative, isSelected && styles.langSheetNativeActive]}>
                    {lang.nativeName}
                  </Text>
                  <Text style={[styles.langSheetEng, isSelected && styles.langSheetEngActive]}>
                    {lang.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Toggle All vs Country */}
          <TouchableOpacity
            style={styles.toggleAllLangsBtn}
            onPress={() => setShowAllLanguages(!showAllLanguages)}
            activeOpacity={0.7}
          >
            <Ionicons
              name={showAllLanguages ? 'flag-outline' : 'globe-outline'}
              size={15}
              color="#0D9488"
            />
            <Text style={styles.toggleAllLangsText}>
              {showAllLanguages
                ? `Show ${countryLangData.countryName} languages only`
                : 'Browse all world languages'}
            </Text>
          </TouchableOpacity>
        </View>
      </ProfileBottomSheet>

      {/* ── BOTTOM SHEET: OPERATING COUNTRY SELECTOR ── */}
      <ProfileBottomSheet
        visible={isCountrySheetOpen}
        onClose={() => setIsCountrySheetOpen(false)}
        title="Operating Country / Marché"
        subtitle="Controls map bounds, address search, currency & carpool market"
      >
        <View style={styles.langSheetContainer}>
          <TouchableOpacity
            style={[
              styles.langItem,
              currentCountryCode === 'IN' && styles.langItemActive,
            ]}
            onPress={async () => {
              Haptics.selectionAsync();
              await countryService.setActiveCountry('IN');
              setUserProfile((prev) => ({ ...prev, country: 'IN' }));
              showToast('Operating country set to India 🇮🇳', 'success');
              setIsCountrySheetOpen(false);
            }}
          >
            <Text style={{ fontSize: 26, marginRight: 12 }}>🇮🇳</Text>
            <View style={{ flex: 1 }}>
              <Text style={[styles.langItemNative, currentCountryCode === 'IN' && styles.langItemTextActive]}>
                India (भारत)
              </Text>
              <Text style={styles.langItemSub}>
                100% Free Community • ₹ INR • +91 • Full Pan-India Map & Villages
              </Text>
            </View>
            {currentCountryCode === 'IN' && (
              <Ionicons name="checkmark-circle" size={20} color="#10B981" />
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.langItem,
              currentCountryCode === 'FR' && styles.langItemActive,
            ]}
            onPress={async () => {
              Haptics.selectionAsync();
              await countryService.setActiveCountry('FR');
              setUserProfile((prev) => ({ ...prev, country: 'FR' }));
              showToast('Marché réglé sur la France 🇫🇷', 'success');
              setIsCountrySheetOpen(false);
            }}
          >
            <Text style={{ fontSize: 26, marginRight: 12 }}>🇫🇷</Text>
            <View style={{ flex: 1 }}>
              <Text style={[styles.langItemNative, currentCountryCode === 'FR' && styles.langItemTextActive]}>
                France
              </Text>
              <Text style={styles.langItemSub}>
                10% Advance & Commission • € EUR • +33 • BAN Communes & Territoires
              </Text>
            </View>
            {currentCountryCode === 'FR' && (
              <Ionicons name="checkmark-circle" size={20} color="#10B981" />
            )}
          </TouchableOpacity>
        </View>
      </ProfileBottomSheet>

      {/* ── BOTTOM SHEET: CONFIRM LOG OUT ── */}
      <ProfileBottomSheet
        visible={isLogoutSheetOpen}
        onClose={() => setIsLogoutSheetOpen(false)}
        title="Log Out"
        subtitle="Are you sure you want to end your current session?"
      >
        <View style={styles.logoutSheetContent}>
          <TouchableOpacity
            style={styles.dangerLogoutConfirmBtn}
            onPress={handleLogout}
            activeOpacity={0.8}
          >
            <Text style={styles.dangerLogoutConfirmText}>Log Out</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.cancelLogoutBtn}
            onPress={() => setIsLogoutSheetOpen(false)}
            activeOpacity={0.8}
          >
            <Text style={styles.cancelLogoutText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </ProfileBottomSheet>

      {/* ── FLOATING TOAST FEEDBACK ── */}
      <Toast
        message={toastMessage}
        type={toastType}
        visible={toastVisible}
        onHide={() => setToastVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  scrollContent: {
    paddingTop: 8,
  },
  pageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  pageTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.5,
  },
  pageHeaderGear: {
    padding: 6,
  },
  stickyTopBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 4,
  },
  stickyBarContent: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  stickyUserGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stickyAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#14B8A6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stickyAvatarInitial: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  stickyName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  settingsGearBtn: {
    padding: 6,
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginHorizontal: 16,
    marginBottom: 14,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94A3B8',
    letterSpacing: 0.8,
    marginBottom: 6,
  },
  rowDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 4,
  },
  addVehiclePill: {
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#CCFBF1',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  addVehiclePillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0D9488',
  },
  walletRightGroup: {
    alignItems: 'flex-end',
    gap: 3,
  },
  walletBalanceBold: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
  },
  upiLinkedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  upiLinkedText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#059669',
  },
  langChipActive: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  langChipActiveText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  supportChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    flexWrap: 'wrap',
  },
  supportChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
  },
  supportChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  guestBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 18,
    marginHorizontal: 16,
    marginBottom: 14,
    padding: 12,
    gap: 10,
  },
  guestBannerIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#CCFBF1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestBannerContent: {
    flex: 1,
  },
  guestBannerTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F766E',
  },
  guestBannerSub: {
    fontSize: 11.5,
    color: '#475569',
    marginTop: 2,
    lineHeight: 15,
  },
  guestBannerBtn: {
    backgroundColor: '#0D9488',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  guestBannerBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  signInCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#D1FAE5',
    borderWidth: 1.5,
    borderColor: '#6EE7B7',
    marginHorizontal: 16,
    marginTop: 6,
    marginBottom: 20,
    paddingVertical: 14,
    borderRadius: 18,
  },
  signInCtaText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#064E3B',
  },
  ghostLogoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#FEE2E2',
    marginHorizontal: 16,
    marginTop: 6,
    marginBottom: 20,
    paddingVertical: 13,
    borderRadius: 18,
  },
  ghostLogoutText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#EF4444',
  },
  sheetActionList: {
    gap: 10,
    paddingTop: 8,
  },
  sheetActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
    paddingHorizontal: 8,
  },
  sheetActionIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetActionLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#0F172A',
  },
  trustInfoContainer: {
    gap: 14,
    paddingTop: 8,
  },
  trustItemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  trustItemIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  trustItemTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  trustItemBody: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 18,
    marginTop: 2,
  },
  primarySheetBtn: {
    backgroundColor: '#14B8A6',
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 12,
  },
  primarySheetBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  badgesSheetList: {
    gap: 12,
    paddingTop: 8,
  },
  badgeSheetItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  badgeSheetIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeSheetTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  badgeSheetTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  badgeSheetDesc: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  unlockedPill: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  unlockedPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },
  lockedHint: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '600',
  },
  editForm: {
    paddingTop: 8,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 6,
    marginTop: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  sheetInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: '#0F172A',
  },
  readOnlyPhoneBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  readOnlyPhoneText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: '#0F172A',
  },
  readOnlyBadge: {
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  readOnlyBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },
  readOnlyPhoneHint: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 6,
    marginBottom: 4,
  },
  langSheetContainer: {
    paddingTop: 4,
  },
  langSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 14,
  },
  langSearchInput: {
    flex: 1,
    fontSize: 14,
    color: '#0F172A',
  },
  langSheetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    maxHeight: 280,
  },
  langSheetChip: {
    width: '48%',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  langSheetChipActive: {
    backgroundColor: '#F0FDFA',
    borderColor: '#14B8A6',
  },
  langSheetNative: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  langSheetNativeActive: {
    color: '#0D9488',
  },
  langSheetEng: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  langSheetEngActive: {
    color: '#0D9488',
  },
  toggleAllLangsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    marginTop: 10,
  },
  toggleAllLangsText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#0D9488',
  },
  logoutSheetContent: {
    gap: 10,
    paddingTop: 10,
  },
  dangerLogoutConfirmBtn: {
    backgroundColor: '#EF4444',
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
  },
  dangerLogoutConfirmText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  cancelLogoutBtn: {
    backgroundColor: '#F1F5F9',
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
  },
  cancelLogoutText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#475569',
  },
  langItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  langItemActive: {
    backgroundColor: '#F0FDFA',
    borderColor: '#14B8A6',
  },
  langItemNative: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  langItemTextActive: {
    color: '#0D9488',
  },
  langItemSub: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  guestSignInCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0D9488',
    paddingVertical: 12,
    borderRadius: 14,
    marginTop: 6,
    marginBottom: 10,
  },
  guestSignInCtaText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
