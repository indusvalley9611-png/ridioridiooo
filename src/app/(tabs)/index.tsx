import { voiceSearchError } from '@/services/voiceSearch';
import { getCurrentPosition } from '@/services/locationPermission';
/** NEXORA RIDE — approved original homepage design. */

import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Keyboard,
  Platform,
  Modal,
  FlatList,
  Alert,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import Svg, { Path, Circle, Rect, Defs, LinearGradient, Stop } from 'react-native-svg';
import { BrandLogo } from '@/components/common/BrandLogo';
import { MotionFeedback } from '@/components/common/MotionFeedback';
import { LoadingRing } from '@/components/common/PremiumLoading';
import { homeHeroArtwork } from '@/components/common/homeHeroArtwork';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { colors, spacing, borderRadius, typography, shadows } from '@/theme/tokens';
import { triggerHaptic } from '@/utils/haptics';
import { RealGeocodingProvider, COMPREHENSIVE_CITIES } from '@/services/geocoding';
import { getRecentSearches, addRecentSearch } from '@/services/recentSearches';
import { useAuth } from '@/context/AuthContext';
import { useTrip } from '@/context/TripContext';
import { useLanguage } from '@/context/LanguageContext';
import type { PlaceSuggestion, RecentSearch, ResolvedLocation } from '@/models/types';
import { countryService, type CountryCode } from '@/services/countryService';

const geocoder = new RealGeocodingProvider();
const DEBOUNCE_MS = 450; // avoid flooding the shared provider with intermediate keystrokes

// ── Date Formatting Helpers & Constants ──
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
const DAY_SHORT_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoDate(iso: string): Date {
  const parts = iso.split('-').map(Number);
  if (parts.length >= 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }
  return new Date();
}

function formatDisplayDate(d: Date, showPrefix = true, french = false): string {
  const now = new Date();
  const todayIso = toIsoDate(now);
  const targetIso = toIsoDate(d);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const tomorrowIso = toIsoDate(tomorrow);

  const dayName = DAY_SHORT_NAMES[d.getDay()];
  const dayNum = d.getDate();
  const monthName = MONTH_NAMES[d.getMonth()];
  const year = d.getFullYear();
  const nowYear = now.getFullYear();
  const yearSuffix = year !== nowYear ? ` ${year}` : '';

  if (french) {
    const date = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
    if (showPrefix && targetIso === todayIso) return `Aujourd’hui ${date}`;
    if (showPrefix && targetIso === tomorrowIso) return `Demain ${date}`;
    const weekday = d.toLocaleDateString('fr-FR', { weekday: 'short' });
    return `${weekday} ${date}${yearSuffix}`;
  }

  if (targetIso === todayIso && showPrefix) {
    return `Today, ${dayNum} ${monthName}`;
  }
  if (targetIso === tomorrowIso && showPrefix) {
    return `Tomorrow, ${dayNum} ${monthName}`;
  }
  return `${dayName}, ${dayNum} ${monthName}${yearSuffix}`;
}

type SelectingField = 'from' | 'to' | null;

const INDIA_POPULAR_CITIES = [
  'Bengaluru',
  'Mumbai',
  'New Delhi',
  'Chennai',
  'Hyderabad',
  'Pune',
  'Ahmedabad',
  'Kolkata',
  'Mysuru',
  'Coimbatore',
  'Jaipur',
  'Chandigarh',
  'Kochi',
];

const FRANCE_POPULAR_CITIES = [
  'Paris',
  'Lyon',
  'Marseille',
  'Toulouse',
  'Nice',
  'Nantes',
  'Strasbourg',
  'Montpellier',
  'Bordeaux',
  'Lille',
  'Rennes',
  'Reims',
  'Saint-Étienne',
];

export default function HomeScreen() {
  const router = useRouter();
  const { trip, setPickup, setDestination } = useTrip();
  const { language, t } = useLanguage();
  const french = language === 'fr';

  const { isAuthenticated } = useAuth();
  const [countryInfoVisible, setCountryInfoVisible] = useState(false);
  const [locating, setLocating] = useState(false);
  const [swapMotion, setSwapMotion] = useState(0);
  const [locationError, setLocationError] = useState('');
  const locationRequest = useRef(0);

  // Search Card State (Exact Calendar Dates)
  const [fromLocation, setFromLocation] = useState<ResolvedLocation | null>(trip.pickup || null);
  const [toLocation, setToLocation] = useState<ResolvedLocation | null>(trip.destination || null);
  const [departureIso, setDepartureIso] = useState<string>(() => toIsoDate(new Date()));
  const [returnIso, setReturnIso] = useState<string | null>(null);
  const [passengerCount, setPassengerCount] = useState(1);

  // Search Modal
  const [searchModalVisible, setSearchModalVisible] = useState(false);
  const [activeSelectingField, setActiveSelectingField] = useState<SelectingField>(null);
  const [modalSearchQuery, setModalSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlaceSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const searchSequence = useRef(0);
  const [recentList, setRecentList] = useState<RecentSearch[]>([]);

  // Operating Country ('IN' | 'FR')
  const [activeCountry, setActiveCountry] = useState<CountryCode>(countryService.getActiveCountrySync());
  const countryName = activeCountry === 'FR' ? 'France' : t('home_india');

  // Interactive Date Picker Modal
  const [dateModalVisible, setDateModalVisible] = useState(false);
  const [dateModalTarget, setDateModalTarget] = useState<'departure' | 'return'>('departure');
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => new Date());

  // Passenger Modal
  const [passengerModalVisible, setPassengerModalVisible] = useState(false);

  // Voice Search (Speech Recognition)
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef<any>(null);

  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchInputRef = useRef<any>(null);

  useEffect(() => {
    countryService.getActiveCountry().then((c) => {
      setActiveCountry(c);
      getRecentSearches().then((allRecents) => {
        const filtered = allRecents.filter((r) => {
          if (r.location.countryCode) return r.location.countryCode === c;
          if (r.location.coordinates) return countryService.isCoordinatesInCountry(r.location.coordinates, c);
          return true;
        });
        setRecentList(filtered);
      });
    });

    const unsubscribe = countryService.subscribe((c) => {
      locationRequest.current++;
      setLocating(false);
      setLocationError('');
      setActiveCountry(c);
      setFromLocation(null);
      setToLocation(null);
      setPickup(null);
      setDestination(null);
    });

    return () => {
      locationRequest.current++;
      unsubscribe();
    };
  }, [setPickup, setDestination]);

  useFocusEffect(
    useCallback(() => {
      countryService.getActiveCountry().then(setActiveCountry);
    }, [])
  );

  // Sync with TripContext if populated
  useEffect(() => {
    void Promise.resolve().then(() => {
      if (trip.pickup) setFromLocation(trip.pickup);
      if (trip.destination) setToLocation(trip.destination);
    });
  }, [trip.pickup, trip.destination]);

  // Request foreground GPS once when pickup is empty; the OS still requires consent.
  const handleCurrentPickup = useCallback(async () => {
    const request = ++locationRequest.current;
    const market = activeCountry;
    setLocating(true);
    setLocationError('');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (request !== locationRequest.current) return;
      if (!permission.granted) {
        setLocationError('home_location_denied');
        return;
      }
      const position = await getCurrentPosition();
      if (request !== locationRequest.current) return;
      const coordinates = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      if (!countryService.isCoordinatesInCountry(coordinates, market)) {
        setLocationError('home_location_outside');
        return;
      }
      const address = await geocoder.reverseGeocode(coordinates, market).catch(() => null);
      if (request !== locationRequest.current) return;
      if (!address) {
        setLocationError('home_location_unverified');
        return;
      }
      const resolved: ResolvedLocation = {
        ...address,
        coordinates,
        countryCode: market,
        isDemo: false,
      };
      const currentMarket = await countryService.getActiveCountry();
      if (request !== locationRequest.current || currentMarket !== market) return;
      setFromLocation(resolved);
      setPickup(resolved);
    } catch {
      if (request === locationRequest.current) setLocationError('home_location_unavailable');
    } finally {
      if (request === locationRequest.current) setLocating(false);
    }
  }, [activeCountry, setPickup]);

  const requestedInitialLocation = useRef(false);
  useEffect(() => {
    if (requestedInitialLocation.current || trip.pickup) return;
    requestedInitialLocation.current = true;
    void handleCurrentPickup();
  }, [trip.pickup, handleCurrentPickup]);

  // Open Search Modal for From / To
  const openLocationPicker = (field: SelectingField) => {
    locationRequest.current++;
    setLocating(false);
    setLocationError('');
    triggerHaptic.selection();
    setActiveSelectingField(field);
    searchSequence.current++;
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    setIsSearching(false);
    setSearchError('');
    setModalSearchQuery('');
    const countryConfig = countryService.getCountryConfig(activeCountry);
    setSearchResults(countryConfig.defaultCities);
    setSearchModalVisible(true);
  };

  // Live Location Search
  const handleQueryChange = useCallback((text: string) => {
    const sequence = ++searchSequence.current;
    setModalSearchQuery(text);
    setSearchError('');
    setSearchResults([]);
    if (debounceTimer.current) clearTimeout(debounceTimer.current);

    if (!text.trim()) {
      const countryConfig = countryService.getCountryConfig(activeCountry);
      setSearchResults(countryConfig.defaultCities);
      setIsSearching(false);
      return;
    }

    const instant = activeCountry === 'IN' ? geocoder.getInstantMatches(text, activeCountry) : [];
    setSearchResults(instant);
    setIsSearching(true);
    debounceTimer.current = setTimeout(async () => {
      try {
        const results = await geocoder.searchPlaces(text, activeCountry);
        if (sequence === searchSequence.current) setSearchResults(results.length ? results : instant);
      } catch {
        if (sequence === searchSequence.current) setSearchError('Location search is temporarily unavailable. Please retry.');
      } finally {
        if (sequence === searchSequence.current) setIsSearching(false);
      }
    }, DEBOUNCE_MS);
  }, [activeCountry]);

  // ── Voice Search (Web Speech API) ──────────────────────────────────
  const stopVoiceSearch = useCallback(() => {
    const current = recognitionRef.current;
    recognitionRef.current = null;
    if (current) { try { current.abort(); } catch { /* already stopped */ } }
    setIsListening(false);
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active && !searchModalVisible) stopVoiceSearch(); });
    return () => {
      active = false;
      const current = recognitionRef.current;
      recognitionRef.current = null;
      if (current) { try { current.abort(); } catch { /* already stopped */ } }
    };
  }, [searchModalVisible, activeCountry, stopVoiceSearch]);

  const startVoiceSearch = useCallback(() => {
    setVoiceError('');
    if (recognitionRef.current) { stopVoiceSearch(); return; }
    const SpeechRecognition = typeof window !== 'undefined' && ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
    if (!SpeechRecognition) {
      setVoiceError(activeCountry === 'FR' ? 'Utilisez un navigateur compatible avec la recherche vocale.' : 'Voice search requires a supported browser, such as Chrome or Edge. You can still type your location.');
      return;
    }
    try {
      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
      recognition.lang = activeCountry === 'FR' ? 'fr-FR' : 'en-IN';
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      setIsListening(true);
      recognition.onresult = (event: any) => {
        if (recognitionRef.current !== recognition) return;
        const transcript = String(event.results?.[0]?.[0]?.transcript || '').trim();
        if (transcript) handleQueryChange(transcript);
        else setVoiceError(voiceSearchError('no-speech', activeCountry === 'FR'));
      };
      recognition.onerror = (event: any) => {
        if (recognitionRef.current !== recognition) return;
        recognitionRef.current = null;
        setIsListening(false);
        if (event.error !== 'aborted') setVoiceError(voiceSearchError(event.error, activeCountry === 'FR'));
      };
      recognition.onend = () => {
        if (recognitionRef.current !== recognition) return;
        recognitionRef.current = null;
        setIsListening(false);
      };
      recognition.start();
    } catch {
      stopVoiceSearch();
      setVoiceError(voiceSearchError('not-allowed', activeCountry === 'FR'));
    }
  }, [activeCountry, handleQueryChange, stopVoiceSearch]);

  // Selecting a location
  const handleSelectLocation = async (item: PlaceSuggestion | ResolvedLocation) => {
    triggerHaptic.selection();
    Keyboard.dismiss();

    let resolved: ResolvedLocation | null = null;
    if ('placeId' in item && item.coordinates) {
      resolved = {
        placeId: item.placeId,
        name: item.name,
        address: item.address,
        coordinates: item.coordinates,
        isDemo: false,
        countryCode: (item as any).countryCode || activeCountry,
        district: (item as any).district,
        state: (item as any).state,
        postcode: (item as any).postcode,
      };
    } else {
      resolved = await geocoder.getPlaceDetails((item as any).placeId || '', activeCountry);
      if (!resolved && 'coordinates' in item && item.coordinates) {
        resolved = item as ResolvedLocation;
      }
    }
    if (!resolved) return;

    // Strict country check
    if (resolved.coordinates && !countryService.isCoordinatesInCountry(resolved.coordinates, activeCountry)) {
      Alert.alert(
        activeCountry === 'FR' ? 'Lieu non autorisé' : 'Country Restriction',
        activeCountry === 'FR'
          ? 'Ce lieu est situé en dehors de la France. Seuls les lieux en France sont autorisés pour ce compte.'
          : 'This location is outside India. Only locations within India are permitted for your account.'
      );
      return;
    }

    resolved.countryCode = activeCountry;
    await addRecentSearch(resolved);
    const updated = await getRecentSearches();
    setRecentList(
      updated.filter(
        (r) =>
          !r.location.countryCode ||
          r.location.countryCode === activeCountry ||
          (r.location.coordinates &&
            countryService.isCoordinatesInCountry(r.location.coordinates, activeCountry))
      )
    );

    if (activeSelectingField === 'from') {
      setFromLocation(resolved);
      setPickup(resolved);
      setSearchModalVisible(false);

      // Auto-prompt 'To' location if empty
      if (!toLocation) {
        setTimeout(() => openLocationPicker('to'), 250);
      }
    } else {
      setToLocation(resolved);
      setDestination(resolved);
      setSearchModalVisible(false);
    }
  };

  // Swap From and To
  const handleSwap = () => {
    setSwapMotion(value => value + 1);
    locationRequest.current++;
    setLocating(false);
    setLocationError('');
    triggerHaptic.selection();
    const temp = fromLocation;
    setFromLocation(toLocation);
    setPickup(toLocation);
    setToLocation(temp);
    setDestination(temp);
  };

  // ── Date Options & Calendar Logic ──
  const currentSystemDate = useMemo(() => new Date(), []);
  const todayIso = useMemo(() => toIsoDate(currentSystemDate), [currentSystemDate]);

  // Quick date options (Today, Tomorrow, and upcoming exact dates)
  const quickDateOptions = useMemo(() => {
    const now = new Date();
    const list = [];
    const baseDate = dateModalTarget === 'return' && departureIso ? parseIsoDate(departureIso) : now;
    for (let i = 0; i < 7; i++) {
      const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + i);
      const iso = toIsoDate(d);
      list.push({
        iso,
        dateObj: d,
        shortDay:
          i === 0 && dateModalTarget === 'departure'
            ? (french ? 'Auj.' : 'Today')
            : i === 1 && dateModalTarget === 'departure'
            ? (french ? 'Demain' : 'Tmrw')
            : french ? d.toLocaleDateString('fr-FR', { weekday: 'short' }) : DAY_SHORT_NAMES[d.getDay()],
        dayNum: d.getDate(),
        month: french ? d.toLocaleDateString('fr-FR', { month: 'short' }) : MONTH_NAMES[d.getMonth()],
      });
    }
    return list;
  }, [dateModalTarget, departureIso, french]);

  const isPrevMonthDisabled = useMemo(() => {
    return (
      calendarMonth.getFullYear() === currentSystemDate.getFullYear() &&
      calendarMonth.getMonth() <= currentSystemDate.getMonth()
    );
  }, [calendarMonth, currentSystemDate]);

  const handlePrevMonth = () => {
    if (isPrevMonthDisabled) return;
    setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1));
  };

  const handleSelectDate = (dateObj: Date) => {
    triggerHaptic.selection();
    const iso = toIsoDate(dateObj);
    if (dateModalTarget === 'departure') {
      setDepartureIso(iso);
      if (returnIso && returnIso < iso) {
        setReturnIso(null);
      }
    } else {
      setReturnIso(iso);
    }
    setDateModalVisible(false);
  };

  const { startOffset, daysInMonth } = useMemo(() => {
    const yr = calendarMonth.getFullYear();
    const mo = calendarMonth.getMonth();
    const firstWeekday = new Date(yr, mo, 1).getDay(); // 0 is Sun, 1 is Mon...
    const offset = (firstWeekday + 6) % 7;
    const totalDays = new Date(yr, mo + 1, 0).getDate();
    return { startOffset: offset, daysInMonth: totalDays };
  }, [calendarMonth]);

  // Execute Search
  const handleSearch = () => {
    if (!fromLocation) {
      openLocationPicker('from');
      return;
    }
    if (!toLocation) {
      openLocationPicker('to');
      return;
    }

    triggerHaptic.impactMedium();
    router.push({
      pathname: '/carpool-results' as any,
      params: {
        origin: fromLocation.name,
        destination: toLocation.name,
        seats: String(passengerCount),
        date: departureIso,
        ...(returnIso ? { returnDate: returnIso } : {}),
      },
    });
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.hero}>
          <Image source={{ uri: homeHeroArtwork }} style={styles.heroPhoto} resizeMode="cover" accessible={false} />
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
            <Defs><LinearGradient id="heroFade" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor="#0C2C40" stopOpacity="1"/><Stop offset="0.48" stopColor="#0C2C40" stopOpacity="0.96"/><Stop offset="1" stopColor="#0C2C40" stopOpacity="0"/></LinearGradient></Defs>
            <Rect width="100%" height="100%" fill="url(#heroFade)" />
            <Path d="M0 170 Q80 210 180 230 L0 260 Z" fill="#07545A" opacity={0.65}/>
          </Svg>
          <View style={styles.greetingRow}>
            <BrandLogo variant="dark" size="sm" showTagline={false} />
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${t('home_operating_country')}, ${countryName}`}
              onPress={() => setCountryInfoVisible(true)} style={styles.countrySwitcherPill}>
              <Text style={styles.countrySwitcherText}>{activeCountry === 'FR' ? '🇫🇷' : '🇮🇳'} {countryName}</Text>
              <Ionicons name="chevron-down" size={14} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
          <View style={styles.headlineContainer}>
            <Text accessibilityRole="header" style={styles.mainHeadline}>{t('home_headline')}</Text>
            <Text style={styles.mainHeadline}>{t('home_headline_intro')} <Text style={styles.heroAccent}>{t(activeCountry === 'FR' ? 'home_connected_france' : 'home_connected_india')}</Text></Text>
            <View style={styles.heroTrust}>
              <Ionicons name="shield-checkmark-outline" size={17} color="#0C4050" />
              <Text style={styles.heroTrustText}>{t('home_verify_driver')}</Text>
            </View>
          </View>
        </View>

        <View style={styles.mainContent}>
          <View style={styles.searchCard}>
            <View style={styles.cardRow}>
              <TouchableOpacity style={styles.locationField} accessibilityRole="button" accessibilityLabel={t('home_pickup')} onPress={() => openLocationPicker('from')}>
                <View style={styles.rowTextCol}><Text style={styles.rowLabel}>{t('home_from')}</Text><Text style={styles.rowValue} numberOfLines={1}>{fromLocation?.name || t('home_city_place')}</Text></View>
              </TouchableOpacity>
              {fromLocation && <TouchableOpacity style={styles.iconAction} accessibilityRole="button" accessibilityLabel={t('home_clear_pickup')} onPress={() => { locationRequest.current++; setLocating(false); setFromLocation(null); setPickup(null); }}><Ionicons name="close-circle-outline" size={19} color="#687D85"/></TouchableOpacity>}
              <TouchableOpacity style={styles.iconAction} accessibilityRole="button" accessibilityLabel={t('home_use_location')} accessibilityState={{ busy: locating, disabled: locating }} disabled={locating} onPress={handleCurrentPickup}>
                {locating ? <LoadingRing size={22} /> : <MotionFeedback active={!!fromLocation} trigger={fromLocation?.placeId ?? ''} testID="motion-pickup"><MaterialCommunityIcons name="crosshairs-gps" size={22} color="#087D72" /></MotionFeedback>}
              </TouchableOpacity>
            </View>
            {!!locationError && <Text accessibilityRole="alert" style={styles.locationError}>{t(locationError)}</Text>}
            <View style={styles.cardDivider} />
            <View style={styles.cardRow}>
              <TouchableOpacity style={styles.locationField} accessibilityRole="button" accessibilityLabel={t('home_destination')} onPress={() => openLocationPicker('to')}>
                <View style={styles.rowTextCol}><Text style={styles.rowLabel}>{t('home_to')}</Text><Text style={styles.rowValue} numberOfLines={1}>{toLocation?.name || t('home_city_place')}</Text></View>
              </TouchableOpacity>
              {toLocation && <TouchableOpacity style={styles.iconAction} accessibilityRole="button" accessibilityLabel={t('home_clear_destination')} onPress={() => { setToLocation(null); setDestination(null); }}><Ionicons name="close-circle-outline" size={19} color="#687D85"/></TouchableOpacity>}
              <TouchableOpacity style={styles.iconAction} accessibilityRole="button" accessibilityLabel={t(fromLocation && toLocation ? 'home_swap' : 'home_open_destination')} onPress={fromLocation && toLocation ? handleSwap : () => openLocationPicker('to')}>
                <MotionFeedback kind={fromLocation && toLocation ? 'swap' : 'selection'} trigger={swapMotion} testID="motion-swap">
                  <MaterialCommunityIcons name={fromLocation && toLocation ? 'swap-vertical' : 'map-marker-outline'} size={22} color="#BD710B"/>
                </MotionFeedback>
              </TouchableOpacity>
            </View>
            <View style={styles.cardDivider} />
            <View style={styles.splitRow}>
              <TouchableOpacity style={styles.splitCol} accessibilityRole="button" accessibilityLabel={t('home_choose_date')}
                onPress={() => { triggerHaptic.selection(); setDateModalTarget('departure'); setCalendarMonth(parseIsoDate(departureIso)); setDateModalVisible(true); }}>
                <View style={styles.fieldIcon}><Ionicons name="calendar-outline" size={20} color="#075D59"/></View>
                <View style={styles.rowTextCol}><Text style={styles.rowLabel}>{t('home_departure')}</Text><Text style={styles.dateValue} numberOfLines={1}>{formatDisplayDate(parseIsoDate(departureIso), true, french)}</Text></View>
                <Ionicons name="chevron-down" size={15} color="#536870"/>
              </TouchableOpacity>
              <View style={styles.verticalDivider} />
              <TouchableOpacity style={styles.splitCol} accessibilityRole="button" accessibilityLabel={t('home_passenger_count')} onPress={() => { triggerHaptic.selection(); setPassengerModalVisible(true); }}>
                <View style={styles.fieldIcon}><Ionicons name="people-outline" size={20} color="#075D59"/></View>
                <View style={styles.rowTextCol}><Text style={styles.rowLabel}>{t('home_passengers')}</Text><Text style={styles.dateValue} numberOfLines={1}>{passengerCount} {t(passengerCount === 1 ? 'home_passenger' : 'home_passenger_plural')}</Text></View>
                <Ionicons name="chevron-down" size={15} color="#536870"/>
              </TouchableOpacity>
            </View>
            <View style={styles.cardDivider} />
            <TouchableOpacity style={styles.returnRow} accessibilityRole="button" accessibilityLabel={t('home_choose_return')} onPress={() => { triggerHaptic.selection(); setDateModalTarget('return'); setCalendarMonth(returnIso ? parseIsoDate(returnIso) : parseIsoDate(departureIso)); setDateModalVisible(true); }}>
              <Ionicons name="calendar-outline" size={17} color="#087D72"/><Text style={styles.returnText}>{returnIso ? formatDisplayDate(parseIsoDate(returnIso), false, french) : t('home_add_return')}</Text><Ionicons name="chevron-down" size={15} color="#536870"/>
            </TouchableOpacity>
            <TouchableOpacity style={styles.searchCtaBtn} accessibilityRole="button" accessibilityLabel={t('find_ride')} onPress={handleSearch} activeOpacity={0.88}>
              <Ionicons name="search" size={22} color="#FFFFFF" /><Text style={styles.searchCtaBtnText}>{t('find_ride')}</Text><Ionicons name="arrow-forward" size={20} color="#FFFFFF" style={styles.searchArrow}/>
            </TouchableOpacity>
          </View>

          <View style={styles.trustStrip}>
            <View style={styles.trustItem}><Ionicons name="shield-checkmark-outline" size={25} color="#087D72"/><Text style={styles.trustText}>{t('home_verified_drivers')}</Text></View>
            <View style={styles.trustDot}/>
            <View style={styles.trustItem}><Ionicons name="card-outline" size={25} color="#087D72"/><Text style={styles.trustText}>{t(activeCountry === 'FR' ? 'home_payment_terms' : 'home_zero_fee')}</Text></View>
            <View style={styles.trustDot}/>
            <View style={styles.trustItem}><MaterialCommunityIcons name="cash-multiple" size={25} color="#BD710B"/><Text style={styles.trustText}>{t('home_clear_prices')}</Text></View>
          </View>

          <TouchableOpacity style={styles.publishBanner} accessibilityRole="button" accessibilityLabel={t('publish_ride')} onPress={() => router.push('/(tabs)/publish' as any)} activeOpacity={0.85}>
            <Svg style={styles.bannerArt} width={145} height={110} viewBox="0 0 145 110" pointerEvents="none">
              <Path d="M0 110 L0 66 L40 40 L70 50 L100 18 L145 42 L145 110 Z" fill="#B4D6D3"/>
              <Path d="M0 110 L0 86 L60 64 L92 74 L145 54 L145 110 Z" fill="#87B8B4"/>
              <Path d="M74 110 C63 82 138 86 106 66 C93 58 55 58 35 54" fill="none" stroke="#E9F7F4" strokeWidth={9}/>
              <Path d="M109 20 C100 20 97 28 102 35 L109 44 L116 35 C121 28 118 20 109 20Z" fill="#D99A38"/><Circle cx={109} cy={28} r={3.5} fill="#FFF"/>
            </Svg>
            <View style={styles.publishIconCircle}><Ionicons name="car-sport-outline" size={30} color="#FFFFFF"/></View>
            <View style={styles.publishBannerCopy}>
              <Text style={styles.publishTitle}>{t('home_offer_ride')}</Text>
              <Text style={styles.publishSub}>{t('home_share_trip')}</Text>
              <View style={styles.publishAction}><Text style={styles.publishActionText}>{t('publish_ride')}</Text><Ionicons name="arrow-forward" size={17} color="#142D3D"/></View>
            </View>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <Modal visible={countryInfoVisible} transparent animationType={Platform.OS === 'web' ? 'none' : 'fade'} onRequestClose={() => setCountryInfoVisible(false)}>
        <SafeAreaView style={styles.modalBackdrop}><View style={styles.datePickerSheet}>
          <View style={styles.sheetHeader}><Text style={styles.sheetTitle}>{t('home_operating_country')}</Text><TouchableOpacity accessibilityRole="button" accessibilityLabel={t('home_close_market')} onPress={() => setCountryInfoVisible(false)}><Ionicons name="close" size={24} color="#0F172A"/></TouchableOpacity></View>
          <Text style={styles.countryInfoText}>{t(isAuthenticated ? 'home_market_account' : 'home_market_guest')}</Text>
          <TouchableOpacity style={styles.searchCtaBtn} accessibilityRole="button" onPress={() => { setCountryInfoVisible(false); router.push(isAuthenticated ? '/(tabs)/profile' : '/welcome'); }}><Text style={styles.searchCtaBtnText}>{t(isAuthenticated ? 'home_view_profile' : 'home_choose_country')}</Text></TouchableOpacity>
        </View></SafeAreaView>
      </Modal>

      {/* ─── Location Picker Modal (Exhaustive Cities + Live Search) ─── */}
      <Modal
        visible={searchModalVisible}
        animationType={Platform.OS === 'web' ? 'none' : 'slide'}
        transparent={false}
        onRequestClose={() => setSearchModalVisible(false)}
      >
        <SafeAreaView style={styles.fullModalContainer}>
          {/* Header */}
          <View style={styles.modalHeader}>
            <TouchableOpacity
              onPress={() => setSearchModalVisible(false)}
              accessibilityRole="button"
              accessibilityLabel="Close location search"
              hitSlop={12}
              style={styles.modalBackBtn}
            >
              <Ionicons name="arrow-back" size={24} color="#0F172A" />
            </TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>
              {activeSelectingField === 'from'
                ? activeCountry === 'FR' ? 'Lieu de départ' : 'Leaving from'
                : activeCountry === 'FR' ? 'Lieu d\'arrivée' : 'Going to'}
            </Text>
          </View>

          {/* Search Box */}
          <View testID="rounded-input-shell" style={styles.searchBarWrapper}>
            <Ionicons name="search" size={20} color="#64748B" style={{ marginRight: 8 }} />
            <TextInput
              ref={searchInputRef}
              accessibilityLabel={activeCountry === 'FR' ? 'Rechercher un lieu' : 'Search locations'}
              style={styles.modalSearchInput}
              placeholder={
                activeCountry === 'FR'
                  ? 'Rechercher commune, village, code postal (75001)...'
                  : 'Search street, college, hostel, building or PIN code...'
              }
              placeholderTextColor="#94A3B8"
              value={modalSearchQuery}
              onChangeText={handleQueryChange}
              autoFocus
              clearButtonMode="while-editing"
            />
            {isSearching && <LoadingRing size={20} />}
            <TouchableOpacity
              onPress={startVoiceSearch}
              hitSlop={8}
              style={{
                marginLeft: 6,
                padding: 4,
                borderRadius: 20,
                backgroundColor: isListening ? '#FEE2E2' : 'transparent',
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: isListening }}
              accessibilityLabel={isListening ? "Stop voice search" : "Voice search"}
            >
              <Ionicons
                name={isListening ? 'mic' : 'mic-outline'}
                size={22}
                color={isListening ? '#EF4444' : '#64748B'}
              />
            </TouchableOpacity>
          </View>

          {!!voiceError && <Text accessibilityRole="alert" style={{ color: '#9B2930', marginHorizontal: 16, marginTop: 8 }}>{voiceError}</Text>}
          {isListening && <Text accessibilityLiveRegion="polite" style={{ color: '#075D59', marginHorizontal: 16, marginTop: 8 }}>{activeCountry === 'FR' ? 'Écoute en cours…' : 'Listening… speak the location name.'}</Text>}

          {/* Quick Popular Cities Pills */}
          {!modalSearchQuery && (
            <View style={styles.quickPillsArea}>
              <Text style={styles.quickPillsLabel}>
                {activeCountry === 'FR' ? 'COMMUNES POPULAIRES' : 'POPULAR HUBS'}
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
                {(activeCountry === 'FR' ? FRANCE_POPULAR_CITIES : INDIA_POPULAR_CITIES).map((city, idx) => (
                  <TouchableOpacity
                    key={idx}
                    style={styles.quickCityPill}
                    onPress={() => handleQueryChange(city.split(' ')[0])}
                  >
                    <Ionicons name="location-sharp" size={13} color="#0284C7" />
                    <Text style={styles.quickCityPillText}>{city.split(' ')[0]}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {activeCountry === 'IN' && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Choose exact location on map"
              style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 48, gap: 8 }}
              onPress={() => {
                searchSequence.current++;
                if (debounceTimer.current) clearTimeout(debounceTimer.current);
                setSearchModalVisible(false);
                router.push({ pathname: '/location-search', params: { mode: activeSelectingField === 'from' ? 'pickup' : 'destination', map: '1' } });
              }}>
              <Ionicons name="map-outline" size={20} color="#075D59" />
              <Text style={{ color: '#075D59', fontSize: 15, fontWeight: '600' }}>Choose exact location on map</Text>
            </TouchableOpacity>
          )}
          {/* Results List */}
          <FlatList
            data={searchResults}
            keyExtractor={(item, index) => item.placeId || `loc-${index}`}
            keyboardShouldPersistTaps="always"
            renderItem={({ item }) => {
              const badge = item.district || item.state || item.postcode;
              return (
                <TouchableOpacity
                  style={styles.locationListItem}
                  accessibilityRole="button"
                  accessibilityLabel={'Select ' + item.name}
                  onPress={() => handleSelectLocation(item)}
                  activeOpacity={0.7}
                >
                  <View style={styles.locationListIcon}>
                    <Ionicons name="location-outline" size={20} color="#0284C7" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                      <Text style={styles.locationListTitle} numberOfLines={1}>{item.name}</Text>
                      {badge ? (
                        <View style={styles.locBadge}>
                          <Text style={styles.locBadgeText} numberOfLines={1}>{badge}</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.locationListSubtitle} numberOfLines={2}>{item.address}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color="#CBD5E1" />
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              !isSearching && modalSearchQuery ? (
                <View style={styles.emptyList}>
                  <Text style={styles.emptyListText}>
                    {searchError || (activeCountry === 'FR'
                      ? `Aucun lieu trouvé pour "${modalSearchQuery}"`
                      : `No locations found for "${modalSearchQuery}"`)}
                  </Text>
                  <Text style={styles.emptyListSub}>
                    {searchError ? 'The search service did not respond. This does not mean the place is missing.' : activeCountry === 'FR'
                      ? 'Vérifiez l\'orthographe ou tapez un code postal ou une commune voisine.'
                      : 'Check spelling or search for nearby district, town, or PIN code.'}
                  </Text>
                  {searchError ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Retry location search" onPress={() => handleQueryChange(modalSearchQuery)}><Text style={styles.emptyListText}>Retry search</Text></TouchableOpacity> : null}
                </View>
              ) : undefined
            }
          />
        </SafeAreaView>
      </Modal>

      {/* ─── BlaBlaCar Interactive Calendar Date Picker Modal ─── */}
      <Modal
        visible={dateModalVisible}
        animationType={Platform.OS === 'web' ? 'none' : 'slide'}
        transparent={true}
        onRequestClose={() => setDateModalVisible(false)}
      >
        <SafeAreaView style={styles.modalBackdrop}>
          <View style={styles.datePickerSheet}>
            {/* Sheet Header */}
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetTitle}>
                  {dateModalTarget === 'departure'
                    ? (french ? 'Date de départ' : 'Select Departure Date')
                    : (french ? 'Date de retour' : 'Select Return Date')}
                </Text>
                <Text style={styles.sheetSubtitle}>
                  {dateModalTarget === 'departure'
                    ? (french ? 'Choisissez le jour de votre départ' : 'Pick your exact travel date')
                    : (french ? 'Choisissez le jour de votre retour' : 'Choose your return trip date')}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setDateModalVisible(false)}
                accessibilityRole="button"
                accessibilityLabel={french ? "Fermer le calendrier" : "Close date picker"}
                hitSlop={8}
                style={styles.closeBtnCircle}
              >
                <Ionicons name="close" size={20} color="#0F172A" />
              </TouchableOpacity>
            </View>

            {/* Quick Date Chips Bar */}
            <Text style={styles.sectionMiniLabel}>{french ? 'Dates proposées' : 'Quick select'}</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.quickDateRow}
            >
              {quickDateOptions.map((opt) => {
                const isSelected =
                  (dateModalTarget === 'departure' ? departureIso : returnIso) === opt.iso;
                return (
                  <TouchableOpacity
                    key={opt.iso}
                    style={[styles.quickDateChip, isSelected && styles.quickDateChipActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => handleSelectDate(opt.dateObj)}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.quickDateChipSub,
                        isSelected && styles.quickDateChipSubActive,
                      ]}
                    >
                      {opt.shortDay}
                    </Text>
                    <Text
                      style={[
                        styles.quickDateChipMain,
                        isSelected && styles.quickDateChipMainActive,
                      ]}
                    >
                      {opt.dayNum} {opt.month}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* Month Navigation */}
            <View style={styles.calendarNavRow}>
              <TouchableOpacity
                onPress={handlePrevMonth}
                accessibilityRole="button"
                accessibilityLabel={french ? 'Mois précédent' : 'Previous month'}
                disabled={isPrevMonthDisabled}
                style={[styles.monthNavBtn, isPrevMonthDisabled && styles.monthNavBtnDisabled]}
                hitSlop={8}
              >
                <Ionicons
                  name="chevron-back"
                  size={20}
                  color={isPrevMonthDisabled ? '#CBD5E1' : '#0F172A'}
                />
              </TouchableOpacity>

              <Text style={styles.monthNavTitle}>
                {french
                  ? calendarMonth.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
                  : `${MONTH_FULL_NAMES[calendarMonth.getMonth()]} ${calendarMonth.getFullYear()}`}
              </Text>

              <TouchableOpacity
                onPress={handleNextMonth}
                accessibilityRole="button"
                accessibilityLabel={french ? 'Mois suivant' : 'Next month'}
                style={styles.monthNavBtn}
                hitSlop={8}
              >
                <Ionicons name="chevron-forward" size={20} color="#0F172A" />
              </TouchableOpacity>
            </View>

            {/* Weekday Column Headers (Mon - Sun) */}
            <View style={styles.weekdayHeaderRow}>
              {(french ? ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'] : WEEKDAY_HEADERS).map((day, idx) => (
                <View key={idx} style={styles.weekdayHeaderCol}>
                  <Text style={styles.weekdayHeaderText}>{day}</Text>
                </View>
              ))}
            </View>

            {/* Calendar Days Grid */}
            <View style={styles.calendarGrid}>
              {/* Empty leading cells */}
              {Array.from({ length: startOffset }).map((_, idx) => (
                <View key={`empty-${idx}`} style={styles.calendarDayCell} />
              ))}

              {/* Real month days */}
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
                const dayDate = new Date(
                  calendarMonth.getFullYear(),
                  calendarMonth.getMonth(),
                  day
                );
                const iso = toIsoDate(dayDate);
                const isPast = iso < todayIso;
                const isBeforeDeparture =
                  dateModalTarget === 'return' && iso < departureIso;
                const isDisabled = isPast || isBeforeDeparture;
                const isSelected =
                  (dateModalTarget === 'departure' ? departureIso : returnIso) === iso;
                const isToday = iso === todayIso;
                const isDepartureMark =
                  dateModalTarget === 'return' && iso === departureIso;

                return (
                  <TouchableOpacity
                    key={iso}
                    style={styles.calendarDayCell}
                    disabled={isDisabled}
                    accessibilityRole="button"
                    accessibilityLabel={dayDate.toLocaleDateString(french ? 'fr-FR' : 'en-IN', {
                      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
                    })}
                    accessibilityState={{ selected: isSelected, disabled: isDisabled }}
                    onPress={() => handleSelectDate(dayDate)}
                    activeOpacity={0.7}
                  >
                    <View
                      style={[
                        styles.calendarDayInner,
                        isSelected && styles.calendarDaySelected,
                        isToday && !isSelected && styles.calendarDayToday,
                        isDepartureMark && !isSelected && styles.calendarDayDepartureMark,
                      ]}
                    >
                      <Text
                        style={[
                          styles.calendarDayText,
                          isDisabled && styles.calendarDayTextDisabled,
                          isToday && !isSelected && styles.calendarDayTextToday,
                          isSelected && styles.calendarDayTextSelected,
                        ]}
                      >
                        {day}
                      </Text>
                      {isToday && !isSelected && (
                        <View style={styles.todayIndicatorDot} />
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Footer / Clear Return Option */}
            {dateModalTarget === 'return' && (
              <View style={styles.returnModalFooter}>
                <TouchableOpacity
                  style={styles.clearReturnBtn}
                  onPress={() => {
                    setReturnIso(null);
                    setDateModalVisible(false);
                  }}
                  activeOpacity={0.7}
                >
                  <Ionicons name="trash-outline" size={16} color="#64748B" style={{ marginRight: 6 }} />
                  <Text style={styles.clearReturnBtnText}>{french ? 'Aller simple' : 'No Return Trip (One-Way)'}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </SafeAreaView>
      </Modal>

      {/* ─── Passenger Count Modal ─── */}
      <Modal
        visible={passengerModalVisible}
        animationType={Platform.OS === 'web' ? 'none' : 'fade'}
        transparent={true}
        onRequestClose={() => setPassengerModalVisible(false)}
      >
        <SafeAreaView style={styles.modalBackdrop}>
          <View style={styles.datePickerSheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{french ? 'Nombre de passagers' : 'Number of Passengers'}</Text>
              <TouchableOpacity onPress={() => setPassengerModalVisible(false)} accessibilityRole="button" accessibilityLabel={french ? "Fermer le sélecteur de passagers" : "Close passenger picker"}>
                <Ionicons name="close" size={24} color="#0F172A" />
              </TouchableOpacity>
            </View>

            {[1, 2, 3, 4].map((count) => (
              <TouchableOpacity
                key={count}
                style={styles.dateOptionItem}
                onPress={() => {
                  triggerHaptic.selection();
                  setPassengerCount(count);
                  setPassengerModalVisible(false);
                }}
              >
                <Ionicons name="person" size={20} color="#0284C7" style={{ marginRight: 12 }} />
                <Text style={styles.dateOptionText}>
                  {count} {count === 1 ? t('home_passenger') : t('home_passenger_plural')}
                </Text>
                {passengerCount === count && (
                  <Ionicons name="checkmark-circle" size={22} color="#0284C7" />
                )}
              </TouchableOpacity>
            ))}
          </View>
        </SafeAreaView>
      </Modal>

      {/* Country switcher modal removed: country is enforced from verified profile phone number */}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0C2C40' },
  scrollContent: { paddingBottom: 22, backgroundColor: '#F7FAFA' },
  hero: { backgroundColor: '#0C2C40', minHeight: 218, paddingTop: 14, paddingHorizontal: 24, paddingBottom: 48, overflow: 'hidden' },
  heroPhoto: { position: 'absolute', right: 0, bottom: 0, width: '59%', height: '84%' },
  greetingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, maxWidth: 760, width: '100%', alignSelf: 'center' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  brandName: { fontSize: 17, fontWeight: '800', letterSpacing: 0.8, color: '#FFFFFF' },
  brandAccent: { color: '#22D8C2' },
  countrySwitcherPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, minHeight: 34, borderRadius: 24, borderWidth: 1, borderColor: '#AEC7D2' },
  countrySwitcherText: { fontSize: 12, fontWeight: '600', color: '#FFFFFF' },
  headlineContainer: { marginTop: 19, maxWidth: 760, width: '100%', alignSelf: 'center' },
  mainHeadline: { fontSize: 23, lineHeight: 28, fontWeight: '700', color: '#FFFFFF', letterSpacing: -0.45 },
  heroAccent: { color: '#F4D9AF' },
  heroTrust: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#D0ECEA', paddingHorizontal: 11, paddingVertical: 6, borderRadius: 22, marginTop: 12 },
  heroTrustText: { fontSize: 11, fontWeight: '600', color: '#123846' },
  mainContent: { width: '100%', maxWidth: 810, alignSelf: 'center', paddingHorizontal: 17, marginTop: -38 },
  searchCard: { backgroundColor: '#FFFFFF', borderRadius: 20, paddingHorizontal: 14, paddingTop: 7, paddingBottom: 12, ...shadows.md },
  cardRow: { flexDirection: 'row', alignItems: 'center', minHeight: 62 },
  locationField: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', minHeight: 54, paddingVertical: 7, paddingLeft: 8 },
  fieldIcon: { width: 32, height: 32, borderRadius: 9, backgroundColor: '#E5F4F0', alignItems: 'center', justifyContent: 'center' },
  destinationIcon: { backgroundColor: '#FFF4E4' },
  rowTextCol: { flex: 1, minWidth: 0 },
  rowLabel: { fontSize: 12, fontWeight: '500', color: '#55636B', marginBottom: 2 },
  rowValue: { fontSize: 16, fontWeight: '700', color: '#132A3B' },
  dateValue: { fontSize: 12.5, fontWeight: '700', color: '#132A3B' },
  iconAction: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  locationError: { color: '#A12925', fontSize: 12, paddingBottom: 8 },
  cardDivider: { height: 1, backgroundColor: '#DEE6E7' },
  splitRow: { flexDirection: 'row', alignItems: 'center' },
  splitCol: { flex: 1, flexDirection: 'row', gap: 6, minHeight: 62, paddingVertical: 10, alignItems: 'center', paddingHorizontal: 3 },
  verticalDivider: { width: 1, height: 36, backgroundColor: '#DEE6E7', marginHorizontal: 5 },
  returnRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 3 },
  returnText: { flex: 1, fontSize: 13, fontWeight: '600', color: '#415B62' },
  searchCtaBtn: { minHeight: 48, borderRadius: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#00665E', paddingHorizontal: 13, marginTop: 6 },
  searchCtaBtnText: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  searchArrow: { position: 'absolute', right: 16 },
  trustStrip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 20, gap: 6 },
  trustItem: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  trustText: { fontSize: 10.5, fontWeight: '600', color: '#172F3A', flexShrink: 1 },
  trustDot: { width: 1, height: 28, backgroundColor: '#D3DEDF' },
  publishBanner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 13, backgroundColor: '#E5F2F0', borderRadius: 17, minHeight: 112, overflow: 'hidden' },
  bannerArt: { position: 'absolute', right: 0, bottom: 0, opacity: 0.85 },
  publishIconCircle: { width: 47, height: 47, borderRadius: 13, backgroundColor: '#08766B', alignItems: 'center', justifyContent: 'center' },
  publishBannerCopy: { flex: 1, borderLeftWidth: 1, borderLeftColor: '#C9DEDC', paddingLeft: 12 },
  publishTitle: { fontSize: 19, fontWeight: '800', color: '#102B40' },
  publishSub: { fontSize: 12, color: '#344D57', lineHeight: 16, marginTop: 3, maxWidth: 260 },
  publishAction: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F9DEB5', borderRadius: 18, paddingHorizontal: 12, paddingVertical: 7, marginTop: 8 },
  publishActionText: { fontSize: 13, fontWeight: '700', color: '#142D3D' },
  countryInfoText: { fontSize: 14, color: '#415B62', paddingVertical: 18 },
  locBadge: { backgroundColor: '#E5F4F0', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  locBadgeText: { fontSize: 10, fontWeight: '600', color: '#087D72' },

  // Popular Routes Section
  popularSection: {
    marginTop: 8,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 12,
  },
  routePillCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingVertical: 12,
    minWidth: 160,
  },
  routePillName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 4,
  },
  routePillMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  routePillPrice: {
    fontSize: 12,
    fontWeight: '700',
    color: '#10B981',
  },
  routePillTime: {
    fontSize: 11,
    color: '#64748B',
  },

  // Modal Full Screen
  fullModalContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  modalBackBtn: {
    padding: 4,
  },
  modalHeaderTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
  },
  searchBarWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    marginHorizontal: 16,
    marginVertical: 12,
    paddingHorizontal: 14,
    height: 48,
  },
  modalSearchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    fontSize: 15,
    color: '#0F172A',
    fontWeight: '600',
    padding: 0,
  },

  quickPillsArea: {
    marginBottom: 10,
  },
  quickPillsLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#526174',
    letterSpacing: 0.8,
    marginHorizontal: 16,
    marginBottom: 8,
  },
  quickCityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: borderRadius.pill,
  },
  quickCityPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0284C7',
  },

  locationListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F8FAFC',
  },
  locationListIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F0F9FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  locationListTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 2,
  },
  locationListSubtitle: {
    fontSize: 12,
    color: '#64748B',
  },

  emptyList: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 24,
  },
  emptyListText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 4,
  },
  emptyListSub: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
  },

  // Bottom Sheets
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  datePickerSheet: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '100%',
    alignSelf: 'center',
    flexShrink: 1,
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 30,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    marginBottom: 4,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
  },
  sheetSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  closeBtnCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionMiniLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#526174',
    letterSpacing: 0.5,
    marginTop: 10,
    marginBottom: 8,
  },
  quickDateRow: {
    paddingBottom: 6,
    gap: 8,
  },
  quickDateChip: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
    minWidth: 78,
  },
  quickDateChipActive: {
    backgroundColor: '#0369A1',
    borderColor: '#0284C7',
  },
  quickDateChipSub: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  quickDateChipSubActive: {
    color: '#FFFFFF',
  },
  quickDateChipMain: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 2,
  },
  quickDateChipMainActive: {
    color: '#FFFFFF',
  },
  calendarNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    marginBottom: 10,
    paddingHorizontal: 4,
  },
  monthNavBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthNavBtnDisabled: {
    opacity: 0.3,
  },
  monthNavTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  weekdayHeaderRow: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  weekdayHeaderCol: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
  },
  weekdayHeaderText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#526174',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calendarDayCell: {
    width: '14.28%',
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 2,
  },
  calendarDayInner: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  calendarDaySelected: {
    backgroundColor: '#0369A1',
  },
  calendarDayToday: {
    borderWidth: 1.5,
    borderColor: '#0284C7',
  },
  calendarDayDepartureMark: {
    backgroundColor: '#E0F2FE',
  },
  calendarDayText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0F172A',
  },
  calendarDayTextDisabled: {
    color: '#CBD5E1',
  },
  calendarDayTextToday: {
    color: '#0284C7',
    fontWeight: '800',
  },
  calendarDayTextSelected: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  todayIndicatorDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#0284C7',
    position: 'absolute',
    bottom: 3,
  },
  returnModalFooter: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    alignItems: 'center',
  },
  clearReturnBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
  },
  clearReturnBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  dateOptionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F8FAFC',
  },
  dateOptionText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: '#0F172A',
  },
});
