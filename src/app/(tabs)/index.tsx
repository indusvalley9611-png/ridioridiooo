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

import React, { useEffect, useState, useRef, useCallback } from 'react';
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
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { colors, spacing, borderRadius, typography, shadows } from '@/theme/tokens';
import { triggerHaptic } from '@/utils/haptics';
import { RealGeocodingProvider, COMPREHENSIVE_CITIES } from '@/services/geocoding';
import { getRecentSearches, addRecentSearch } from '@/services/recentSearches';
import { kycService } from '@/services/kycService';
import { useTrip } from '@/context/TripContext';
import type { PlaceSuggestion, RecentSearch, ResolvedLocation } from '@/models/types';

const geocoder = new RealGeocodingProvider();
const DEBOUNCE_MS = 120;

type SelectingField = 'from' | 'to' | null;

const QUICK_POPULAR_CITIES = [
  'Bengaluru (Bangalore)',
  'Mumbai',
  'Delhi NCR',
  'Chennai',
  'Hyderabad',
  'Pune',
  'Mysuru (Mysore)',
  'Coimbatore',
  'Ahmedabad',
  'Kochi (Cochin)',
  'Jaipur',
  'Chandigarh',
  'Goa',
];

export default function HomeScreen() {
  const router = useRouter();
  const { trip, setPickup, setDestination } = useTrip();

  // User Greeting
  const [userName, setUserName] = useState('Shivam');

  // Search Card State
  const [fromLocation, setFromLocation] = useState<ResolvedLocation | null>(trip.pickup || null);
  const [toLocation, setToLocation] = useState<ResolvedLocation | null>(trip.destination || null);
  const [departureDate, setDepartureDate] = useState('Today');
  const [returnDate, setReturnDate] = useState<string | null>(null);
  const [passengerCount, setPassengerCount] = useState(1);

  // Search Modal
  const [searchModalVisible, setSearchModalVisible] = useState(false);
  const [activeSelectingField, setActiveSelectingField] = useState<SelectingField>(null);
  const [modalSearchQuery, setModalSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlaceSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [recentList, setRecentList] = useState<RecentSearch[]>([]);

  // Date Picker Modal
  const [dateModalVisible, setDateModalVisible] = useState(false);
  const [dateModalTarget, setDateModalTarget] = useState<'departure' | 'return'>('departure');

  // Passenger Modal
  const [passengerModalVisible, setPassengerModalVisible] = useState(false);

  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchInputRef = useRef<any>(null);

  // Load user name & recents on mount
  useEffect(() => {
    (async () => {
      try {
        const user = await kycService.getUserProfile();
        if (user && user.fullName) {
          const first = user.fullName.split(' ')[0];
          setUserName(first);
        }
      } catch {
        // Fallback
      }
      const recents = await getRecentSearches();
      setRecentList(recents);
    })();
  }, []);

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
    setSearchResults(COMPREHENSIVE_CITIES.slice(0, 15));
    setSearchModalVisible(true);
  };

  // Live Location Search
  const handleQueryChange = useCallback((text: string) => {
    setModalSearchQuery(text);
    if (debounceTimer.current) clearTimeout(debounceTimer.current);

    if (!text.trim()) {
      setSearchResults(COMPREHENSIVE_CITIES.slice(0, 15));
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    debounceTimer.current = setTimeout(async () => {
      try {
        const results = await geocoder.searchPlaces(text);
        setSearchResults(results);
      } catch {
        // Fallback
      } finally {
        setIsSearching(false);
      }
    }, DEBOUNCE_MS);
  }, []);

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
      };
    } else {
      resolved = await geocoder.getPlaceDetails((item as any).placeId || '');
      if (!resolved && 'coordinates' in item && item.coordinates) {
        resolved = item as ResolvedLocation;
      }
    }
    if (!resolved) return;

    await addRecentSearch(resolved);
    const updated = await getRecentSearches();
    setRecentList(updated);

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
        date: departureDate,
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
        {/* ─── Top Greeting: Speech bubble + "Hello, Shivam!" (Exact Reference) ─── */}
        <View style={styles.greetingRow}>
          <View style={styles.quoteIconBadge}>
            <Ionicons name="chatbubbles" size={24} color="#0284C7" />
          </View>
          <Text style={styles.greetingText}>Hello, {userName}!</Text>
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
                setDateModalVisible(true);
              }}
              activeOpacity={0.7}
            >
              <View style={styles.returnHeaderRow}>
                <Text style={styles.rowLabel}>Return</Text>
                {returnDate && (
                  <TouchableOpacity
                    onPress={() => setReturnDate(null)}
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

        {/* ─── Popular Intercity Routes ─── */}
        <View style={styles.popularSection}>
          <Text style={styles.sectionTitle}>Popular Intercity Carpools</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {[
              { from: 'Bengaluru', to: 'Chennai', price: '₹450', time: '5h 30m' },
              { from: 'Bengaluru', to: 'Mysuru', price: '₹220', time: '2h 15m' },
              { from: 'Mumbai', to: 'Pune', price: '₹280', time: '2h 45m' },
              { from: 'Delhi', to: 'Jaipur', price: '₹380', time: '4h 30m' },
              { from: 'Hyderabad', to: 'Vijayawada', price: '₹350', time: '4h' },
            ].map((route, i) => (
              <TouchableOpacity
                key={i}
                style={styles.routePillCard}
                onPress={() => {
                  setFromLocation({
                    placeId: `pop-from-${i}`,
                    name: route.from,
                    address: `${route.from}, India`,
                    coordinates: { latitude: 12.9716, longitude: 77.5946 },
                    isDemo: false,
                  });
                  setToLocation({
                    placeId: `pop-to-${i}`,
                    name: route.to,
                    address: `${route.to}, India`,
                    coordinates: { latitude: 13.0827, longitude: 80.2707 },
                    isDemo: false,
                  });
                  triggerHaptic.selection();
                }}
              >
                <Text style={styles.routePillName}>
                  {route.from} → {route.to}
                </Text>
                <View style={styles.routePillMeta}>
                  <Text style={styles.routePillPrice}>from {route.price}</Text>
                  <Text style={styles.routePillTime}>⏱ {route.time}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        <View style={{ height: 40 }} />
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
              {activeSelectingField === 'from' ? 'Leaving from' : 'Going to'}
            </Text>
          </View>

          {/* Search Box */}
          <View style={styles.searchBarWrapper}>
            <Ionicons name="search" size={20} color="#64748B" style={{ marginRight: 8 }} />
            <TextInput
              ref={searchInputRef}
              style={styles.modalSearchInput}
              placeholder="Search any city, station, or address..."
              placeholderTextColor="#94A3B8"
              value={modalSearchQuery}
              onChangeText={handleQueryChange}
              autoFocus
              clearButtonMode="while-editing"
            />
            {isSearching && <ActivityIndicator size="small" color="#0284C7" />}
          </View>

          {/* Quick Popular Cities Pills */}
          {!modalSearchQuery && (
            <View style={styles.quickPillsArea}>
              <Text style={styles.quickPillsLabel}>POPULAR CITIES</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
                {QUICK_POPULAR_CITIES.map((city, idx) => (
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
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.locationListItem}
                onPress={() => handleSelectLocation(item)}
                activeOpacity={0.7}
              >
                <View style={styles.locationListIcon}>
                  <Ionicons name="location-outline" size={20} color="#0284C7" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.locationListTitle} numberOfLines={1}>{item.name}</Text>
                  <Text style={styles.locationListSubtitle} numberOfLines={1}>{item.address}</Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color="#CBD5E1" />
              </TouchableOpacity>
            )}
            ListEmptyComponent={
              !isSearching && modalSearchQuery ? (
                <View style={styles.emptyList}>
                  <Text style={styles.emptyListText}>No cities found for "{modalSearchQuery}"</Text>
                  <Text style={styles.emptyListSub}>Check spelling or search for nearby district/state</Text>
                </View>
              ) : undefined
            }
          />
        </SafeAreaView>
      </Modal>

      {/* ─── Departure / Return Date Modal ─── */}
      <Modal
        visible={dateModalVisible}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setDateModalVisible(false)}
      >
        <SafeAreaView style={styles.modalBackdrop}>
          <View style={styles.datePickerSheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>
                {dateModalTarget === 'departure' ? 'Select Departure Date' : 'Select Return Date'}
              </Text>
              <TouchableOpacity onPress={() => setDateModalVisible(false)}>
                <Ionicons name="close" size={24} color="#0F172A" />
              </TouchableOpacity>
            </View>

            {['Today', 'Tomorrow', 'This Friday', 'This Saturday', 'This Sunday', 'Next Week'].map((option, i) => (
              <TouchableOpacity
                key={i}
                style={styles.dateOptionItem}
                onPress={() => {
                  triggerHaptic.selection();
                  if (dateModalTarget === 'departure') {
                    setDepartureDate(option);
                  } else {
                    setReturnDate(option);
                  }
                  setDateModalVisible(false);
                }}
              >
                <Ionicons name="calendar-outline" size={20} color="#0284C7" style={{ marginRight: 12 }} />
                <Text style={styles.dateOptionText}>{option}</Text>
                {(dateModalTarget === 'departure' ? departureDate : returnDate) === option && (
                  <Ionicons name="checkmark-circle" size={22} color="#0284C7" />
                )}
              </TouchableOpacity>
            ))}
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
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    marginBottom: 8,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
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
