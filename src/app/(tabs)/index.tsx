/**
 * NEXORA RIDE — Home Search Screen
 *
 * Exact match to BlaBlaCar mobile layout (User Reference):
 * 1. Top greeting: "Hello, [Name]!" with brand quote/chat icon
 * 2. Big bold heading:
 *      "Travel anywhere
 *       together. Spend
 *       smarter."
 * 3. Exact 4-Row Search Card:
 *      - Row 1: From → "City or place"
 *      - Row 2: To → "City or place"
 *      - Row 3: [ Departure: Today ] | [ Return: Date (optional) ] (Split columns with divider)
 *      - Row 4: Passengers → "1 passenger"
 *      - Full-width bold "Search" CTA button
 * 4. Instant City Search Modal:
 *      - Fast search over 250+ cities across India and worldwide
 *      - Popular transit cities quick pills (Bengaluru, Mumbai, Delhi, Chennai, Hyderabad, Pune, etc.)
 *      - 0ms instant matching
 * 5. Recent searches, popular intercity routes, and Driver publish banner
 */

import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Keyboard,
  Platform,
  Modal,
  FlatList,
  Alert,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { colors, spacing, borderRadius, typography, shadows } from '@/theme/tokens';
import { triggerHaptic } from '@/utils/haptics';
import { RealGeocodingProvider, COMPREHENSIVE_CITIES } from '@/services/geocoding';
import { getRecentSearches, addRecentSearch } from '@/services/recentSearches';
import { kycService } from '@/services/kycService';
import { useAuth } from '@/context/AuthContext';
import { useTrip } from '@/context/TripContext';
import type { PlaceSuggestion, RecentSearch, ResolvedLocation } from '@/models/types';
import { countryService, type CountryCode } from '@/services/countryService';

const geocoder = new RealGeocodingProvider();
const DEBOUNCE_MS = 150;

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

function formatDisplayDate(d: Date, showPrefix: boolean = true): string {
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

  const { user: authUser, isAuthenticated } = useAuth();
  // User Greeting
  const [userName, setUserName] = useState('');

  // Search Card State (Exact Calendar Dates)
  const [fromLocation, setFromLocation] = useState<ResolvedLocation | null>(trip.pickup || null);
  const [toLocation, setToLocation] = useState<ResolvedLocation | null>(trip.destination || null);
  const [departureIso, setDepartureIso] = useState<string>(() => toIsoDate(new Date()));
  const [departureDate, setDepartureDate] = useState<string>(() => formatDisplayDate(new Date(), true));
  const [returnIso, setReturnIso] = useState<string | null>(null);
  const [returnDate, setReturnDate] = useState<string | null>(null);
  const [passengerCount, setPassengerCount] = useState(1);

  // Search Modal
  const [searchModalVisible, setSearchModalVisible] = useState(false);
  const [activeSelectingField, setActiveSelectingField] = useState<SelectingField>(null);
  const [modalSearchQuery, setModalSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlaceSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [recentList, setRecentList] = useState<RecentSearch[]>([]);

  // Operating Country ('IN' | 'FR')
  const [activeCountry, setActiveCountry] = useState<CountryCode>(countryService.getActiveCountrySync());
  const [isCountrySwitchModalOpen, setIsCountrySwitchModalOpen] = useState(false);

  // Interactive Date Picker Modal
  const [dateModalVisible, setDateModalVisible] = useState(false);
  const [dateModalTarget, setDateModalTarget] = useState<'departure' | 'return'>('departure');
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => new Date());

  // Passenger Modal
  const [passengerModalVisible, setPassengerModalVisible] = useState(false);

  // Voice Search (Speech Recognition)
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);

  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchInputRef = useRef<any>(null);

  // Load user name on mount & whenever screen focuses
  const refreshUserName = useCallback(async () => {
    if (!authUser) {
      setUserName('');
      return;
    }
    if (authUser.fullName && authUser.fullName.trim()) {
      const first = authUser.fullName.trim().split(' ')[0];
      setUserName(first);
      return;
    }
    try {
      const user = await kycService.getUserProfile();
      if (
        user &&
        user.fullName &&
        user.fullName.trim() &&
        user.fullName.trim().toLowerCase() !== 'nexora member' &&
        user.fullName.trim().toLowerCase() !== 'nexora user' &&
        user.fullName.trim().toLowerCase() !== 'user'
      ) {
        const first = user.fullName.trim().split(' ')[0];
        setUserName(first);
      } else {
        setUserName('');
      }
    } catch {
      setUserName('');
    }
  }, [authUser]);

  useEffect(() => {
    refreshUserName();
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
      setActiveCountry(c);
      setFromLocation(null);
      setToLocation(null);
      setPickup(null);
      setDestination(null);
    });

    return () => {
      unsubscribe();
    };
  }, [refreshUserName, setPickup, setDestination]);

  useFocusEffect(
    useCallback(() => {
      refreshUserName();
      countryService.getActiveCountry().then(setActiveCountry);
    }, [refreshUserName])
  );

  // Sync with TripContext if populated
  useEffect(() => {
    if (trip.pickup) setFromLocation(trip.pickup);
    if (trip.destination) setToLocation(trip.destination);
  }, [trip.pickup, trip.destination]);

  // Open Search Modal for From / To
  const openLocationPicker = (field: SelectingField) => {
    triggerHaptic.selection();
    setActiveSelectingField(field);
    setModalSearchQuery('');
    const countryConfig = countryService.getCountryConfig(activeCountry);
    setSearchResults(countryConfig.defaultCities);
    setSearchModalVisible(true);
  };

  // Live Location Search
  const handleQueryChange = useCallback((text: string) => {
    setModalSearchQuery(text);
    if (debounceTimer.current) clearTimeout(debounceTimer.current);

    if (!text.trim()) {
      const countryConfig = countryService.getCountryConfig(activeCountry);
      setSearchResults(countryConfig.defaultCities);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    debounceTimer.current = setTimeout(async () => {
      try {
        const results = await geocoder.searchPlaces(text, activeCountry);
        setSearchResults(results);
      } catch {
        // Fallback
      } finally {
        setIsSearching(false);
      }
    }, DEBOUNCE_MS);
  }, [activeCountry]);

  // ── Voice Search (Web Speech API) ──────────────────────────────────
  const startVoiceSearch = useCallback(() => {
    const SpeechRecognition =
      (typeof window !== 'undefined' &&
        ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)) ||
      null;

    if (!SpeechRecognition) {
      Alert.alert(
        'Voice Search Unavailable',
        'Voice search is not supported in this browser. Please use Chrome or Edge, or type your location.',
        [{ text: 'OK' }]
      );
      return;
    }

    // Stop any active session first
    if (recognitionRef.current) {
      recognitionRef.current.abort();
      recognitionRef.current = null;
    }

    if (isListening) {
      setIsListening(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = activeCountry === 'FR' ? 'fr-FR' : 'en-IN';
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;

    recognition.onstart = () => {
      setIsListening(true);
    };

    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setIsListening(false);
      setModalSearchQuery(transcript);
      handleQueryChange(transcript);
    };

    recognition.onerror = () => {
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
      recognitionRef.current = null;
    };

    recognition.start();
  }, [activeCountry, isListening, handleQueryChange]);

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
        display: formatDisplayDate(d, true),
        shortDay:
          i === 0 && dateModalTarget === 'departure'
            ? 'Today'
            : i === 1 && dateModalTarget === 'departure'
            ? 'Tmrw'
            : DAY_SHORT_NAMES[d.getDay()],
        dayNum: d.getDate(),
        month: MONTH_NAMES[d.getMonth()],
      });
    }
    return list;
  }, [dateModalTarget, departureIso]);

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
      setDepartureDate(formatDisplayDate(dateObj, true));
      if (returnIso && returnIso < iso) {
        setReturnIso(null);
        setReturnDate(null);
      }
    } else {
      setReturnIso(iso);
      setReturnDate(formatDisplayDate(dateObj, false));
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
      },
    });
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ─── Top Greeting: Speech bubble + User Name + Country Switcher ─── */}
        <View style={styles.greetingRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
            <View style={styles.quoteIconBadge}>
              <Ionicons name="chatbubbles" size={24} color="#0284C7" />
            </View>
            <Text style={styles.greetingText}>
              {userName ? `Hello, ${userName}!` : 'Hello, User!'}
            </Text>
          </View>

          {/* Active Operating Country Pill */}
          <TouchableOpacity
            style={styles.countrySwitcherPill}
            onPress={() => setIsCountrySwitchModalOpen(true)}
            activeOpacity={0.8}
          >
            <Text style={styles.countrySwitcherText}>
              {activeCountry === 'FR' ? '🇫🇷 France' : '🇮🇳 India'}
            </Text>
            <Ionicons name="chevron-down" size={12} color="#0284C7" />
          </TouchableOpacity>
        </View>

        {/* ─── Punchy Hero Headline (Exact Reference) ─── */}
        <View style={styles.headlineContainer}>
          <Text style={styles.mainHeadline}>Travel anywhere</Text>
          <Text style={styles.mainHeadline}>together. Spend</Text>
          <Text style={styles.mainHeadline}>smarter.</Text>
        </View>

        {/* ─── Exact BlaBlaCar Search Card (4 Rows with Dividers) ─── */}
        <View style={styles.searchCard}>
          {/* Row 1: From */}
          <TouchableOpacity
            style={styles.cardRow}
            onPress={() => openLocationPicker('from')}
            activeOpacity={0.7}
          >
            <View style={styles.rowTextCol}>
              <Text style={styles.rowLabel}>From</Text>
              <Text
                style={[styles.rowValue, !fromLocation ? styles.rowValuePlaceholder : null]}
                numberOfLines={1}
              >
                {fromLocation?.name || 'City or place'}
              </Text>
            </View>
            {fromLocation && (
              <TouchableOpacity
                onPress={() => {
                  setFromLocation(null);
                  setPickup(null);
                }}
                hitSlop={8}
              >
                <Ionicons name="close-circle" size={18} color="#94A3B8" />
              </TouchableOpacity>
            )}
          </TouchableOpacity>

          <View style={styles.cardDivider} />

          {/* Row 2: To */}
          <View style={styles.toRowWrapper}>
            <TouchableOpacity
              style={styles.cardRow}
              onPress={() => openLocationPicker('to')}
              activeOpacity={0.7}
            >
              <View style={styles.rowTextCol}>
                <Text style={styles.rowLabel}>To</Text>
                <Text
                  style={[styles.rowValue, !toLocation ? styles.rowValuePlaceholder : null]}
                  numberOfLines={1}
                >
                  {toLocation?.name || 'City or place'}
                </Text>
              </View>
              {toLocation && (
                <TouchableOpacity
                  onPress={() => {
                    setToLocation(null);
                    setDestination(null);
                  }}
                  hitSlop={8}
                >
                  <Ionicons name="close-circle" size={18} color="#94A3B8" />
                </TouchableOpacity>
              )}
            </TouchableOpacity>

            {/* Quick Swap button on right */}
            {fromLocation && toLocation && (
              <TouchableOpacity style={styles.swapBtn} onPress={handleSwap} hitSlop={8}>
                <MaterialCommunityIcons name="swap-vertical" size={20} color="#0284C7" />
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.cardDivider} />

          {/* Row 3: Split Two Columns -> Departure | Return */}
          <View style={styles.splitRow}>
            {/* Left: Departure */}
            <TouchableOpacity
              style={styles.splitCol}
              onPress={() => {
                triggerHaptic.selection();
                setDateModalTarget('departure');
                setCalendarMonth(parseIsoDate(departureIso));
                setDateModalVisible(true);
              }}
              activeOpacity={0.7}
            >
              <Text style={styles.rowLabel}>Departure</Text>
              <Text style={styles.rowValue} numberOfLines={1}>
                {departureDate}
              </Text>
            </TouchableOpacity>

            {/* Vertical Divider */}
            <View style={styles.verticalDivider} />

            {/* Right: Return (Optional) */}
            <TouchableOpacity
              style={styles.splitCol}
              onPress={() => {
                triggerHaptic.selection();
                setDateModalTarget('return');
                setCalendarMonth(returnIso ? parseIsoDate(returnIso) : parseIsoDate(departureIso));
                setDateModalVisible(true);
              }}
              activeOpacity={0.7}
            >
              <View style={styles.returnHeaderRow}>
                <Text style={styles.rowLabel}>Return</Text>
                {returnDate && (
                  <TouchableOpacity
                    onPress={() => {
                      setReturnDate(null);
                      setReturnIso(null);
                    }}
                    hitSlop={6}
                  >
                    <Ionicons name="close" size={14} color="#94A3B8" />
                  </TouchableOpacity>
                )}
              </View>
              <Text
                style={[styles.rowValue, !returnDate ? styles.rowValuePlaceholder : null]}
                numberOfLines={1}
              >
                {returnDate || 'Date'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.cardDivider} />

          {/* Row 4: Passengers */}
          <TouchableOpacity
            style={styles.cardRow}
            onPress={() => {
              triggerHaptic.selection();
              setPassengerModalVisible(true);
            }}
            activeOpacity={0.7}
          >
            <View style={styles.rowTextCol}>
              <Text style={styles.rowLabel}>Passengers</Text>
              <Text style={styles.rowValue}>
                {passengerCount} {passengerCount === 1 ? 'passenger' : 'passengers'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
          </TouchableOpacity>

          {/* Row 5: Search Button (Exact BlaBlaCar Solid Vibrant CTA) */}
          <TouchableOpacity
            style={styles.searchCtaBtn}
            onPress={handleSearch}
            activeOpacity={0.88}
          >
            <Ionicons name="search" size={20} color="#FFFFFF" style={{ marginRight: 6 }} />
            <Text style={styles.searchCtaBtnText}>Search</Text>
          </TouchableOpacity>
        </View>

        {/* ─── Trust Strip ─── */}
        <View style={styles.trustStrip}>
          <View style={styles.trustItem}>
            <Ionicons name="shield-checkmark" size={15} color="#10B981" />
            <Text style={styles.trustText}>ID Verified Members</Text>
          </View>
          <View style={styles.trustDot} />
          <View style={styles.trustItem}>
            <Ionicons name="flash" size={15} color="#0284C7" />
            <Text style={styles.trustText}>Instant Booking</Text>
          </View>
          <View style={styles.trustDot} />
          <View style={styles.trustItem}>
            <Ionicons name="wallet-outline" size={15} color="#10B981" />
            <Text style={styles.trustText}>Zero Surge Fare</Text>
          </View>
        </View>

        {/* ─── Driving Somewhere Banner ─── */}
        <TouchableOpacity
          style={styles.publishBanner}
          onPress={() => router.push('/(tabs)/publish' as any)}
          activeOpacity={0.85}
        >
          <View style={styles.publishBannerLeft}>
            <View style={styles.publishIconCircle}>
              <MaterialCommunityIcons name="steering" size={22} color="#0284C7" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.publishTitle}>Driving somewhere?</Text>
              <Text style={styles.publishSub}>Share your ride and split fuel costs easily.</Text>
            </View>
          </View>
          <Ionicons name="arrow-forward-circle" size={26} color="#0284C7" />
        </TouchableOpacity>

        <View style={{ height: 60 }} />
      </ScrollView>

      {/* ─── Location Picker Modal (Exhaustive Cities + Live Search) ─── */}
      <Modal
        visible={searchModalVisible}
        animationType="slide"
        transparent={false}
        onRequestClose={() => setSearchModalVisible(false)}
      >
        <SafeAreaView style={styles.fullModalContainer}>
          {/* Header */}
          <View style={styles.modalHeader}>
            <TouchableOpacity
              onPress={() => setSearchModalVisible(false)}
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
          <View style={styles.searchBarWrapper}>
            <Ionicons name="search" size={20} color="#64748B" style={{ marginRight: 8 }} />
            <TextInput
              ref={searchInputRef}
              style={styles.modalSearchInput}
              placeholder={
                activeCountry === 'FR'
                  ? 'Rechercher commune, village, code postal (75001)...'
                  : 'Search any city, town, village or PIN code...'
              }
              placeholderTextColor="#94A3B8"
              value={modalSearchQuery}
              onChangeText={handleQueryChange}
              autoFocus
              clearButtonMode="while-editing"
            />
            {isSearching && <ActivityIndicator size="small" color="#0284C7" />}
            <TouchableOpacity
              onPress={startVoiceSearch}
              hitSlop={8}
              style={{
                marginLeft: 6,
                padding: 4,
                borderRadius: 20,
                backgroundColor: isListening ? '#FEE2E2' : 'transparent',
              }}
              accessibilityLabel="Voice search"
            >
              <Ionicons
                name={isListening ? 'mic' : 'mic-outline'}
                size={22}
                color={isListening ? '#EF4444' : '#64748B'}
              />
            </TouchableOpacity>
          </View>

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
                    {activeCountry === 'FR'
                      ? `Aucun lieu trouvé pour "${modalSearchQuery}"`
                      : `No locations found for "${modalSearchQuery}"`}
                  </Text>
                  <Text style={styles.emptyListSub}>
                    {activeCountry === 'FR'
                      ? 'Vérifiez l\'orthographe ou tapez un code postal ou une commune voisine.'
                      : 'Check spelling or search for nearby district, town, or PIN code.'}
                  </Text>
                </View>
              ) : undefined
            }
          />
        </SafeAreaView>
      </Modal>

      {/* ─── BlaBlaCar Interactive Calendar Date Picker Modal ─── */}
      <Modal
        visible={dateModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setDateModalVisible(false)}
      >
        <SafeAreaView style={styles.modalBackdrop}>
          <View style={styles.datePickerSheet}>
            {/* Sheet Header */}
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetTitle}>
                  {dateModalTarget === 'departure' ? 'Select Departure Date' : 'Select Return Date'}
                </Text>
                <Text style={styles.sheetSubtitle}>
                  {dateModalTarget === 'departure'
                    ? 'Pick your exact travel date'
                    : 'Choose your return trip date'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setDateModalVisible(false)}
                hitSlop={8}
                style={styles.closeBtnCircle}
              >
                <Ionicons name="close" size={20} color="#0F172A" />
              </TouchableOpacity>
            </View>

            {/* Quick Date Chips Bar */}
            <Text style={styles.sectionMiniLabel}>QUICK SELECT</Text>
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
                {MONTH_FULL_NAMES[calendarMonth.getMonth()]} {calendarMonth.getFullYear()}
              </Text>

              <TouchableOpacity
                onPress={handleNextMonth}
                style={styles.monthNavBtn}
                hitSlop={8}
              >
                <Ionicons name="chevron-forward" size={20} color="#0F172A" />
              </TouchableOpacity>
            </View>

            {/* Weekday Column Headers (Mon - Sun) */}
            <View style={styles.weekdayHeaderRow}>
              {WEEKDAY_HEADERS.map((day, idx) => (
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
                    setReturnDate(null);
                    setDateModalVisible(false);
                  }}
                  activeOpacity={0.7}
                >
                  <Ionicons name="trash-outline" size={16} color="#64748B" style={{ marginRight: 6 }} />
                  <Text style={styles.clearReturnBtnText}>No Return Trip (One-Way)</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </SafeAreaView>
      </Modal>

      {/* ─── Passenger Count Modal ─── */}
      <Modal
        visible={passengerModalVisible}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setPassengerModalVisible(false)}
      >
        <SafeAreaView style={styles.modalBackdrop}>
          <View style={styles.datePickerSheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Number of Passengers</Text>
              <TouchableOpacity onPress={() => setPassengerModalVisible(false)}>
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
                  {count} {count === 1 ? 'passenger' : 'passengers'}
                </Text>
                {passengerCount === count && (
                  <Ionicons name="checkmark-circle" size={22} color="#0284C7" />
                )}
              </TouchableOpacity>
            ))}
          </View>
        </SafeAreaView>
      </Modal>

      {/* ─── Country Switcher Modal ─── */}
      <Modal
        visible={isCountrySwitchModalOpen}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setIsCountrySwitchModalOpen(false)}
      >
        <SafeAreaView style={styles.modalBackdrop}>
          <View style={styles.datePickerSheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Operating Country / Marché</Text>
              <TouchableOpacity onPress={() => setIsCountrySwitchModalOpen(false)}>
                <Ionicons name="close" size={24} color="#0F172A" />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[styles.dateOptionItem, activeCountry === 'IN' && { backgroundColor: '#F0F9FF' }]}
              onPress={async () => {
                triggerHaptic.selection();
                await countryService.setActiveCountry('IN');
                setIsCountrySwitchModalOpen(false);
              }}
            >
              <Text style={{ fontSize: 24, marginRight: 12 }}>🇮🇳</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.dateOptionText}>India</Text>
                <Text style={{ fontSize: 12, color: '#64748B' }}>100% Free Community • ₹ INR</Text>
              </View>
              {activeCountry === 'IN' && (
                <Ionicons name="checkmark-circle" size={22} color="#0284C7" />
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.dateOptionItem, activeCountry === 'FR' && { backgroundColor: '#F0F9FF' }]}
              onPress={async () => {
                triggerHaptic.selection();
                await countryService.setActiveCountry('FR');
                setIsCountrySwitchModalOpen(false);
              }}
            >
              <Text style={{ fontSize: 24, marginRight: 12 }}>🇫🇷</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.dateOptionText}>France</Text>
                <Text style={{ fontSize: 12, color: '#64748B' }}>10% Advance & Commission • € EUR</Text>
              </View>
              {activeCountry === 'FR' && (
                <Ionicons name="checkmark-circle" size={22} color="#0284C7" />
              )}
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 40,
  },

  // Greeting
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 16,
  },
  quoteIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  greetingText: {
    fontSize: 22,
    fontWeight: '800',
    color: '#0F172A',
  },
  countrySwitcherPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F0F9FF',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: borderRadius.pill,
    borderWidth: 1,
    borderColor: '#BAE6FD',
  },
  countrySwitcherText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0284C7',
  },
  locBadge: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  locBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#2563EB',
  },

  // Headline
  headlineContainer: {
    marginBottom: 24,
  },
  mainHeadline: {
    fontSize: 32,
    fontWeight: '900',
    color: '#0F172A',
    lineHeight: 38,
    letterSpacing: -0.5,
  },

  // Search Card (Exact Reference)
  searchCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#0284C7', // Signature Blue outline from screenshot
    overflow: 'hidden',
    ...shadows.md,
    marginBottom: 20,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  rowTextCol: {
    flex: 1,
  },
  rowLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
    marginBottom: 3,
  },
  rowValue: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  rowValuePlaceholder: {
    color: '#94A3B8',
    fontWeight: '500',
  },
  cardDivider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginHorizontal: 16,
  },

  toRowWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  swapBtn: {
    padding: 10,
    marginRight: 12,
    backgroundColor: '#F0F9FF',
    borderRadius: 16,
  },

  // Split Row (Departure | Return)
  splitRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  splitCol: {
    flex: 1,
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  verticalDivider: {
    width: 1,
    height: '70%',
    backgroundColor: '#E2E8F0',
  },
  returnHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 3,
  },

  // Search CTA Button (Solid Vibrant Blue from screenshot)
  searchCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0284C7',
    paddingVertical: 16,
  },
  searchCtaBtnText: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },

  // Trust Strip
  trustStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    marginBottom: 16,
  },
  trustItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  trustText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  trustDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: '#CBD5E1',
  },

  // Publish Banner
  publishBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 16,
    padding: 16,
    marginBottom: 24,
  },
  publishBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  publishIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.sm,
  },
  publishTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0369A1',
    marginBottom: 2,
  },
  publishSub: {
    fontSize: 12,
    color: '#475569',
  },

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
    color: '#94A3B8',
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
    color: '#94A3B8',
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
    backgroundColor: '#0284C7',
    borderColor: '#0284C7',
  },
  quickDateChipSub: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  quickDateChipSubActive: {
    color: '#E0F2FE',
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
    color: '#94A3B8',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calendarDayCell: {
    width: '14.28%',
    aspectRatio: 1,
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
    backgroundColor: '#0284C7',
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
