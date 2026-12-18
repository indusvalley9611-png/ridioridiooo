/**
 * NEXORA RIDE — Production Authentication Screen (India Only)
 *
 * Real Phone OTP Verification:
 * 1. Heading: "One last thing"
 * 2. Full Name
 * 3. Country: India (fixed, +91)
 * 4. Mobile number (validated 10-digit)
 * 5. Optional invite code
 * 6. Send OTP with 30s resend timer
 * 7. 6 auto-advancing OTP digit boxes
 * 8. Real verification via Supabase / Twilio
 * 9. Persistent authenticated user session with verified phone number
 * 10. 100% Free — Zero Subscription — No Hidden Fees
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
  TextInput,
  NativeSyntheticEvent,
  Modal,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { BrandLogo } from '@/components/common/BrandLogo';
import { LoadingRing } from '@/components/common/PremiumLoading';
import { colors, spacing, borderRadius, shadows } from '@/theme/tokens';
import { validateIndianMobileNumber } from '@/utils/validation';
import { authService } from '@/services/authService';
import { useAuth } from '@/context/AuthContext';
import { EMAIL_OTP_ENABLED } from '@/services/dbService';
import type { OtpChannel } from '@/services/authService';
import { kycService } from '@/services/kycService';
import { useLanguage } from '@/context/LanguageContext';
import { countryService } from '@/services/countryService';
import { triggerHaptic } from '@/utils/haptics';

type TextInputKeyPressEventData = { key: string };

const OTP_LENGTH = 6;
const RESEND_TIMEOUT = 60; // Align with the server OTP cooldown.

const COUNTRIES = [
  { name: 'India', code: 'IN', flag: '🇮🇳', phoneCode: '+91' },
  { name: 'France', code: 'FR', flag: '🇫🇷', phoneCode: '+33' },
];

export default function WelcomeScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ redirect?: string }>();
  const { sendOtp, verifyOtp } = useAuth();
  const { setLanguage } = useLanguage();

  // Screen step: 'details' -> 'otp'
  const [step, setStep] = useState<'details' | 'otp'>('details');

  // Country Selection (Default: India, selectable from modal)
  const [selectedCountryCode, setSelectedCountryCode] = useState<'IN' | 'FR'>('IN');
  const selectedCountry = COUNTRIES.find((c) => c.code === selectedCountryCode) || COUNTRIES[0];
  const local = (english: string, french: string) => selectedCountryCode === 'FR' ? french : english;
  const countryName = (country: typeof selectedCountry) => country.code === 'IN' ? local('India', 'Inde') : 'France';
  const [isCountryModalOpen, setIsCountryModalOpen] = useState(false);

  // Form Fields
  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [emailAddress, setEmailAddress] = useState('');
  const [channel, setChannel] = useState<OtpChannel>(EMAIL_OTP_ENABLED ? 'email' : 'sms');
  const [inviteCode, setInviteCode] = useState('');
  const [inviteExpanded, setInviteExpanded] = useState(false);

  const [focusedField, setFocusedField] = useState<'name' | 'phone' | 'email' | 'invite' | null>(null);

  // OTP State
  const [otpDigits, setOtpDigits] = useState<string[]>(Array(OTP_LENGTH).fill(''));
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);

  const otpRefs = useRef<Array<any>>(Array(OTP_LENGTH).fill(null));
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const otpCode = otpDigits.join('');

  // Server-aligned resend timer
  const startResendTimer = useCallback(() => {
    setResendTimer(RESEND_TIMEOUT);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setResendTimer((prev) => {
        if (prev <= 1) {
          if (timerRef.current) clearInterval(timerRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const formatTimer = (secs: number): string => {
    return `${Math.floor(secs / 60).toString().padStart(2, '0')}:${(secs % 60).toString().padStart(2, '0')}`;
  };

  const handlePhoneChange = (text: string) => {
    const cleaned = text.replace(/\D/g, '').slice(0, 10);
    setPhoneNumber(cleaned);
    if (error) setError(null);
  };

  // OTP digit handling
  const handleOtpChange = (text: string, index: number) => {
    const cleaned = text.replace(/\D/g, '');

    if (cleaned.length >= OTP_LENGTH) {
      const digits = cleaned.slice(0, OTP_LENGTH).split('');
      setOtpDigits(digits);
      otpRefs.current[OTP_LENGTH - 1]?.focus?.();
      if (error) setError(null);
      return;
    }

    const digit = cleaned.slice(-1);
    const newDigits = [...otpDigits];
    newDigits[index] = digit;
    setOtpDigits(newDigits);
    if (error) setError(null);

    if (digit && index < OTP_LENGTH - 1) {
      otpRefs.current[index + 1]?.focus?.();
    }
  };

  const handleOtpKeyPress = (
    e: NativeSyntheticEvent<TextInputKeyPressEventData>,
    index: number
  ) => {
    if (e.nativeEvent.key === 'Backspace' && !otpDigits[index] && index > 0) {
      const newDigits = [...otpDigits];
      newDigits[index - 1] = '';
      setOtpDigits(newDigits);
      otpRefs.current[index - 1]?.focus?.();
    }
  };

  // Submit Details -> Send Real OTP
  const handleSaveAndContinue = async () => {
    if (!fullName.trim() || fullName.trim().length < 2) {
      setError(local('Please enter your full name (at least 2 characters)', 'Saisissez votre nom complet (au moins 2 caractères).'));
      triggerHaptic.error();
      return;
    }

    if (channel === 'email') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailAddress.trim())) {
        setError(local('Please enter a valid email address.', 'Saisissez une adresse e-mail valide.'));
        return;
      }
    }
    if (selectedCountryCode === 'IN') {
      const phoneValidation = validateIndianMobileNumber(phoneNumber);
      if (!phoneValidation.isValid) {
        setError(phoneValidation.error || 'Please enter a valid 10-digit mobile number');
        triggerHaptic.error();
        return;
      }
    } else {
      // France phone validation: 9 or 10 digits
      const cleaned = phoneNumber.replace(/\D/g, '').replace(/^0/, '');
      if (!/^[67]\d{8}$/.test(cleaned)) {
        setError('Veuillez saisir un numéro de mobile français valide (9 ou 10 chiffres)');
        triggerHaptic.error();
        return;
      }
    }

    setError(null);
    setIsLoading(true);
    triggerHaptic.impactLight();

    const res = await sendOtp(channel === 'email' ? emailAddress : phoneNumber, selectedCountry.phoneCode, channel);
    setIsLoading(false);

    if (res.success) {
      triggerHaptic.success();
      setStep('otp');
      startResendTimer();
    } else {
      setError(res.message);
      triggerHaptic.error();
      Alert.alert('Verification Notice', res.message);
    }
  };

  // Verify Real OTP
  const handleVerifyOtp = async () => {
    if (otpCode.length < 6) {
      setError(local('Please enter the 6-digit verification code.', 'Saisissez le code de vérification à six chiffres.'));
      triggerHaptic.error();
      return;
    }

    setIsLoading(true);
    triggerHaptic.impactMedium();

    const res = await verifyOtp(
      channel === 'email' ? emailAddress : phoneNumber,
      otpCode,
      fullName.trim(),
      selectedCountry.phoneCode,
      channel,
      phoneNumber
    );
    setIsLoading(false);

    if (res.verified) {
      triggerHaptic.success();
      // Resolve the map market from the verified session, not a stale guest choice.
      await countryService.setActiveCountry(res.user?.country === 'FR' ? 'FR' : 'IN');
      // Sync local personal profile
      try {
        await kycService.saveUserProfile({
          fullName: res.user?.fullName || '',
          phone: res.user?.phone || '',
          email: res.user?.email || '',
          country: res.user?.country === 'FR' ? 'FR' : 'IN',
        });
      } catch {
        // Non-blocking
      }

      // Redirect user back to originally requested route, or tabs
      if (params.redirect) {
        router.replace(decodeURIComponent(params.redirect) as any);
      } else {
        router.replace('/(tabs)');
      }
    } else {
      setError(res.error || local('Invalid or expired code. Please try again.', 'Code invalide ou expiré. Veuillez réessayer.'));
      triggerHaptic.error();
    }
  };

  const handleQuickExplore = async () => {
    try {
      // Completely wipe any previous/stale auth or profile so Guest Explorer starts clean
      await authService.signOut();
      await kycService.clearUserProfile();
      await setLanguage(selectedCountryCode === 'FR' ? 'fr' : 'en');
      // Preserve the country selected on the welcome screen for guest browsing.
      // Without this, selecting France and then exploring anonymously silently
      // falls back to the previously persisted country (usually India).
      await countryService.setActiveCountry(selectedCountryCode);
    } catch {
      // Non-blocking
    }
    triggerHaptic.impactLight();
    router.replace('/(tabs)');
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.mainCard}>
            <View style={styles.brandHeader}><BrandLogo variant="light" size="sm" showTagline={false} /></View>
            {step === 'details' ? (
              <>
                {/* Title */}
                <View style={styles.titleSection}>
                  <Text style={styles.headline} accessibilityRole="header">{local('Welcome to YANA', 'Bienvenue sur YANA')}</Text>
                  <Text style={styles.subheadline}>
                    {EMAIL_OTP_ENABLED ? local('Sign in or create your account with a verification code.', 'Connectez-vous ou créez un compte avec un code de vérification.') : local('Sign in or create your account.', 'Connectez-vous ou créez un compte.')}
                  </Text>
                </View>

                {error ? (
                  <View style={styles.errorBanner}>
                    <Ionicons name="alert-circle" size={16} color="#DC2626" />
                    <Text style={styles.errorBannerText} accessibilityRole="alert">{error}</Text>
                  </View>
                ) : null}

                {/* 1. Full name */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>{local('Full name *', 'Nom complet *')}</Text>
                  <View
                    testID="rounded-input-shell"
                    style={[
                      styles.inputWrapper,
                      focusedField === 'name' && styles.inputWrapperFocused,
                    ]}
                  >
                    <TextInput
                      style={styles.textInput}
                      placeholder={selectedCountryCode === 'FR' ? 'ex. Jean Dupont' : 'e.g. Rahul Sharma'}
                      placeholderTextColor="#526174"
                      accessibilityLabel={local('Full name', 'Nom complet')}
                      value={fullName}
                      onChangeText={(t) => {
                        setFullName(t);
                        if (error) setError(null);
                      }}
                      onFocus={() => setFocusedField('name')}
                      onBlur={() => setFocusedField(null)}
                      autoCapitalize="words"
                    />
                  </View>
                </View>

                {/* 2. Country Dropdown Selector */}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>{local('Country *', 'Pays *')}</Text>
                  <TouchableOpacity
                    style={styles.countryPickerBtn}
                    accessibilityRole="button"
                    accessibilityLabel={`${local("Country", "Pays")}, ${countryName(selectedCountry)}`}
                    accessibilityState={{ expanded: isCountryModalOpen }}
                    onPress={() => {
                      setIsCountryModalOpen(true);
                      triggerHaptic.selection();
                    }}
                    activeOpacity={0.8}
                  >
                    <View style={styles.countryPickerLeft}>
                      <Text style={styles.countryPickerFlag}>{selectedCountry.flag}</Text>
                      <Text style={styles.countryPickerName}>{countryName(selectedCountry)}</Text>
                    </View>
                    <Ionicons name="chevron-down" size={18} color="#64748B" />
                  </TouchableOpacity>
                </View>

                {/* Country Selection Modal */}
                <Modal
                  visible={isCountryModalOpen}
                  transparent
                  animationType={Platform.OS === 'web' ? 'none' : 'fade'}
                  onRequestClose={() => setIsCountryModalOpen(false)}
                >
                  <TouchableOpacity
                    style={styles.modalOverlay}
                    activeOpacity={1}
                    onPress={() => setIsCountryModalOpen(false)}
                  >
                    <View style={styles.modalCard} onStartShouldSetResponder={() => true}>
                      <View style={styles.modalHeader}>
                        <Text style={styles.modalTitle}>{local('Select Country', 'Sélectionner un pays')}</Text>
                        <TouchableOpacity
                          onPress={() => setIsCountryModalOpen(false)}
                          accessibilityRole="button"
                          accessibilityLabel={local('Close country selection', 'Fermer la sélection du pays')}
                          style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
                          hitSlop={10}
                        >
                          <Ionicons name="close" size={22} color="#64748B" />
                        </TouchableOpacity>
                      </View>

                      <View style={styles.modalList}>
                        {COUNTRIES.map((c) => {
                          const isSelected = c.code === selectedCountryCode;
                          return (
                            <TouchableOpacity
                              key={c.code}
                              accessibilityRole="button"
                              accessibilityLabel={`${countryName(c)}, ${c.phoneCode}`}
                              accessibilityState={{ selected: isSelected }}
                              style={[
                                styles.countryModalItem,
                                isSelected && styles.countryModalItemActive,
                              ]}
                              onPress={() => {
                                setSelectedCountryCode(c.code as 'IN' | 'FR');
                                setIsCountryModalOpen(false);
                                setError(null);
                                triggerHaptic.selection();
                              }}
                              activeOpacity={0.7}
                            >
                              <Text style={styles.countryModalFlag}>{c.flag}</Text>
                              <Text
                                style={[
                                  styles.countryModalName,
                                  isSelected && styles.countryModalNameActive,
                                ]}
                              >
                                {countryName(c)} ({c.phoneCode})
                              </Text>
                              {isSelected && (
                                <Ionicons name="checkmark-circle" size={20} color="#10B981" />
                              )}
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  </TouchableOpacity>
                </Modal>

                {EMAIL_OTP_ENABLED && <View style={{ flexDirection: 'row', gap: 12, marginBottom: 12 }}>
                  {(['email', 'sms'] as const).map(method => <TouchableOpacity key={method} disabled={isLoading} accessibilityRole="button" accessibilityState={{ selected: channel === method }} onPress={() => { setChannel(method); setError(null); }} style={{ flex: 1, padding: 12, borderWidth: 1, borderColor: channel === method ? '#0284C7' : '#CBD5E1', borderRadius: 12 }}>
                    <Text style={{ color: '#0F172A', textAlign: 'center', fontWeight: channel === method ? '700' : '400' }}>{method === 'email' ? local('Email OTP', 'Code par e-mail') : local('Mobile OTP', 'Code par SMS')}</Text>
                  </TouchableOpacity>)}
                </View>}
                {channel === 'email' ? (
                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>{local('Email address *', 'Adresse e-mail *')}</Text>
                    <View testID="rounded-input-shell" style={[styles.inputWrapper, focusedField === 'email' && styles.inputWrapperFocused]}>
                      <TextInput style={styles.textInput} value={emailAddress} onChangeText={setEmailAddress} onFocus={() => setFocusedField('email')} onBlur={() => setFocusedField(null)} placeholder="you@example.com" placeholderTextColor="#526174" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={254} accessibilityLabel={local('Email address', 'Adresse e-mail')} />
                    </View>
                    <Text style={styles.privacyNote}>{local('Email verifies account access. Your mobile number is needed to coordinate confirmed rides; it is not SMS-verified. Drivers still need mobile verification.', 'L’e-mail vérifie l’accès au compte. Votre numéro sert à organiser les trajets confirmés. Il reste à vérifier par SMS pour les conducteurs.')}</Text>
                  </View>
                ) : null}
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>{local('Mobile number *', 'Numéro de mobile *')}</Text>
                  {channel === 'email' && <Text style={styles.privacyNote}>{local('Use your own reachable number. The driver can see it to coordinate a booked ride.', 'Utilisez un numéro où l’on peut vous joindre. Le conducteur y a accès pour organiser un trajet réservé.')}</Text>}
                  <View
                    testID="rounded-input-shell"
                    style={[
                      styles.phoneInputRow,
                      focusedField === 'phone' && styles.inputWrapperFocused,
                    ]}
                  >
                    <View style={styles.phoneCodeBoxFixed}>
                      <Text style={styles.phoneCodeText}>{selectedCountry.phoneCode}</Text>
                    </View>
                    <TextInput
                      style={styles.phoneTextInput}
                      placeholder={selectedCountryCode === 'FR' ? '6 12 34 56 78' : '98765 43210'}
                      placeholderTextColor="#526174"
                      value={phoneNumber}
                      onChangeText={handlePhoneChange}
                      onFocus={() => setFocusedField('phone')}
                      onBlur={() => setFocusedField(null)}
                      keyboardType="phone-pad"
                      accessibilityLabel={local('Mobile contact number', 'Numéro de mobile')}
                      maxLength={selectedCountryCode === 'FR' ? 12 : 10}
                    />
                  </View>
                </View>


                {inviteExpanded ? (
                <View style={styles.fieldGroup}>
                  <Text style={styles.fieldLabel}>{local('Invite code (optional)', 'Code d’invitation (facultatif)')}</Text>
                  <View
                    testID="rounded-input-shell"
                    style={[
                      styles.inputWrapper,
                      focusedField === 'invite' && styles.inputWrapperFocused,
                    ]}
                  >
                    <TextInput
                      style={styles.textInput}
                      placeholder={local('Enter invite code', 'Saisissez le code d’invitation')}
                      placeholderTextColor="#526174"
                      accessibilityLabel={local('Invite code (optional)', 'Code d’invitation (facultatif)')}
                      value={inviteCode}
                      onChangeText={setInviteCode}
                      onFocus={() => setFocusedField('invite')}
                      onBlur={() => setFocusedField(null)}
                      autoCapitalize="characters"
                    />
                  </View>
                </View>
                ) : (
                  <TouchableOpacity style={styles.inviteToggle} accessibilityRole="button" accessibilityLabel={local('Add invite code (optional)', 'Ajouter un code d’invitation (facultatif)')} accessibilityState={{ expanded: false }} onPress={() => setInviteExpanded(true)}>
                    <Ionicons name="add-circle-outline" size={18} color="#075D59" />
                    <Text style={styles.inviteToggleText}>{local('Add invite code (optional)', 'Ajouter un code d’invitation (facultatif)')}</Text>
                  </TouchableOpacity>
                )}

                {/* Save and Continue Button */}
                <TouchableOpacity
                  style={[styles.saveBtn, isLoading && styles.btnDisabled]}
                  onPress={handleSaveAndContinue}
                  accessibilityRole="button"
                  accessibilityLabel={isLoading ? local('Sending verification', 'Envoi du code') : local('Send verification code', 'Envoyer le code de vérification')}
                  accessibilityState={{ disabled: isLoading, busy: isLoading }}
                  disabled={isLoading}
                  activeOpacity={0.88}
                >
                  <Text style={styles.saveBtnText}>
                    {isLoading ? local('Sending verification...', 'Envoi du code…') : local('Send verification code', 'Envoyer le code de vérification')}
                  </Text>
                  {isLoading ? <LoadingRing color="#FFFFFF" size={18} /> : <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />}
                </TouchableOpacity>

                {/* Privacy Reassurance Note */}
                <Text style={styles.privacyNote}>
                  {channel === 'email' ? local('Your email is used to verify access to your account.', 'Votre adresse e-mail sert à vérifier l’accès à votre compte.') : local('Your number is used for verification.', 'Votre numéro sert à la vérification.')}
                </Text>

                {/* Explore Instead */}
                <TouchableOpacity
                  style={styles.signOutLink}
                  accessibilityRole="button"
                  onPress={handleQuickExplore}
                  activeOpacity={0.7}
                >
                  <Text style={styles.signOutLinkText}>{local('Explore as guest', 'Explorer en mode invité')}</Text>
                </TouchableOpacity>
              </>
            ) : (
              /* ─── Step 2: OTP Verification Screen ─── */
              <>
                <View style={styles.titleSection}>
                  <Text style={styles.headline} accessibilityRole="header">{local('Verify your account', 'Vérifiez votre compte')}</Text>
                  <Text style={styles.subheadline}>
                    {channel === 'email' ? `${local("Check your email", "Consultez votre boîte e-mail")}: ${emailAddress.trim()}` : `${local("Code sent via SMS to", "Code envoyé par SMS au")} ${selectedCountry.phoneCode} ${phoneNumber}`}
                  </Text>
                </View>

                {/* 6-box OTP row */}
                <View style={styles.otpRow}>
                  {otpDigits.map((digit, index) => (
                    <TextInput
                      key={index}
                      ref={(ref) => {
                        otpRefs.current[index] = ref;
                      }}
                      style={[
                        styles.otpBox,
                        digit ? styles.otpBoxFilled : null,
                        error ? styles.otpBoxError : null,
                      ]}
                      accessibilityLabel={`${local("Verification code digit", "Chiffre du code de vérification")} ${index + 1} / ${OTP_LENGTH}`}
                      value={digit}
                      onChangeText={(text) => handleOtpChange(text, index)}
                      onKeyPress={(e) => handleOtpKeyPress(e, index)}
                      keyboardType="number-pad"
                      maxLength={6}
                      textAlign="center"
                      selectTextOnFocus
                      caretHidden
                    />
                  ))}
                </View>

                {error ? <Text style={styles.otpError} accessibilityRole="alert">{error}</Text> : null}

                {/* Verify Button */}
                <TouchableOpacity
                  style={[styles.saveBtn, isLoading && styles.btnDisabled]}
                  onPress={handleVerifyOtp}
                  accessibilityRole="button"
                  accessibilityLabel={isLoading ? local('Verifying', 'Vérification') : local('Verify & Continue', 'Vérifier et continuer')}
                  accessibilityState={{ disabled: isLoading, busy: isLoading }}
                  disabled={isLoading}
                  activeOpacity={0.88}
                >
                  <Text style={styles.saveBtnText}>
                    {isLoading ? local('Verifying...', 'Vérification…') : local('Verify & Continue', 'Vérifier et continuer')}
                  </Text>
                  {isLoading ? <LoadingRing color="#FFFFFF" size={18} /> : <Ionicons name="checkmark-circle" size={18} color="#FFFFFF" />}
                </TouchableOpacity>

                {/* Resend row */}
                <View style={styles.resendRow}>
                  <TouchableOpacity
                    onPress={() => {
                      setStep('details');
                      setOtpDigits(Array(OTP_LENGTH).fill(''));
                      setError(null);
                    }}
                  >
                    <Text style={styles.resendLink}>{local('← Edit details', '← Modifier les informations')}</Text>
                  </TouchableOpacity>

                  {resendTimer > 0 ? (
                    <Text style={styles.resendTimer}>{local('Resend in', 'Renvoyer dans')} {formatTimer(resendTimer)}</Text>
                  ) : (
                    <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: isLoading }} disabled={isLoading} onPress={handleSaveAndContinue}>
                      <Text style={[styles.resendLink, { color: '#0284C7' }]}>{local('Resend OTP', 'Renvoyer le code')}</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {/* Direct Explore Link */}
                <TouchableOpacity
                  style={[styles.signOutLink, { marginTop: 24 }]}
                  accessibilityRole="button"
                  onPress={handleQuickExplore}
                  activeOpacity={0.7}
                >
                  <Text style={styles.signOutLinkText}>{local('Explore as guest', 'Explorer en mode invité')}</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F3F7F6',
  },
  keyboardContainer: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 24,
    alignItems: 'center',
  },
  brandHeader: { alignItems: 'center', marginBottom: 12 },
  inviteToggle: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, marginBottom: 4, alignSelf: 'flex-start' },
  inviteToggleText: { color: '#075D59', fontSize: 14, fontWeight: '600' },
  mainCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingHorizontal: 20,
    paddingVertical: 24,
    borderWidth: 1,
    borderColor: '#DCE6E3',
    shadowColor: '#102A3A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 2,
  },
  titleSection: {
    marginBottom: 22,
    alignItems: 'center',
  },
  headline: {
    fontSize: 28,
    fontWeight: '700',
    color: '#102A3A',
    letterSpacing: -0.6,
    textAlign: 'center',
  },
  subheadline: {
    fontSize: 15,
    color: '#526174',
    marginTop: 6,
    lineHeight: 21,
    textAlign: 'center',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FEE2E2',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 16,
  },
  errorBannerText: {
    fontSize: 12.5,
    color: '#DC2626',
    fontWeight: '500',
    flex: 1,
  },
  fieldGroup: {
    marginBottom: 16,
  },
  fieldLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#102A3A',
    marginBottom: 7,
  },
  inputWrapper: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#AABCBF',
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 50,
    justifyContent: 'center',
  },
  inputWrapperFocused: {
    borderColor: '#075D59',
    backgroundColor: '#FFFFFF',
  },
  textInput: {
    minHeight: 44,
    fontSize: 15,
    color: '#0F172A',
    padding: 0,
  },
  countryPickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#AABCBF',
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 50,
  },
  countryPickerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  countryPickerFlag: {
    fontSize: 20,
  },
  countryPickerName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#0F172A',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0F172A',
  },
  modalList: {
    gap: 8,
  },
  countryModalItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#AABCBF',
    gap: 12,
  },
  countryModalItemActive: {
    backgroundColor: '#F0FDF4',
    borderColor: '#075D59',
  },
  countryModalFlag: {
    fontSize: 22,
  },
  countryModalName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: '#334155',
  },
  countryModalNameActive: {
    color: '#0F172A',
    fontWeight: '700',
  },
  countryFlagText: {
    fontSize: 20,
    marginRight: 10,
  },
  countryNameText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#0F172A',
  },
  phoneInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#AABCBF',
    borderRadius: 12,
    height: 50,
    overflow: 'hidden',
  },
  phoneCodeBoxFixed: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    backgroundColor: '#F1F5F9',
    borderRightWidth: 1.5,
    borderRightColor: '#E2E8F0',
    height: '100%',
  },
  phoneCodeText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  phoneTextInput: {
    flex: 1,
    minHeight: 44,
    fontSize: 15,
    color: '#0F172A',
    paddingHorizontal: 12,
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#075D59',
    borderRadius: 12,
    minHeight: 52,
    paddingHorizontal: 12,
    marginTop: 4,
  },
  btnDisabled: {
    opacity: 0.6,
  },
  saveBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  privacyNote: {
    fontSize: 11.5,
    color: '#526174',
    textAlign: 'center',
    lineHeight: 16,
    marginTop: 14,
  },
  signOutLink: {
    marginTop: 6,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signOutLinkText: {
    fontSize: 14,
    color: '#075D59',
    fontWeight: '600',
  },
  fallbackOtpCard: {
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 14,
    padding: 12,
    marginTop: 12,
    marginBottom: 8,
  },
  fallbackOtpHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  fallbackOtpTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F766E',
    marginLeft: 6,
  },
  fallbackOtpSubtext: {
    fontSize: 12,
    color: '#475569',
    marginBottom: 8,
  },
  otpRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 6,
    marginVertical: 18,
  },
  otpBox: {
    flex: 1,
    minWidth: 0,
    maxWidth: 48,
    height: 52,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#AABCBF',
    backgroundColor: '#FFFFFF',
    fontSize: 22,
    fontWeight: '700',
    color: '#0F172A',
    textAlign: 'center',
    textAlignVertical: 'center',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 0,
    paddingHorizontal: 0,
    lineHeight: 52,
  },
  otpBoxFilled: {
    borderColor: '#075D59',
    backgroundColor: '#FFFFFF',
  },
  otpBoxError: {
    borderColor: '#DC2626',
    backgroundColor: '#FEF2F2',
  },
  otpError: {
    fontSize: 12.5,
    color: '#DC2626',
    textAlign: 'center',
    marginBottom: 12,
  },
  resendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
  },
  resendLink: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  resendTimer: {
    fontSize: 13,
    fontWeight: '600',
    color: '#526174',
  },
});
