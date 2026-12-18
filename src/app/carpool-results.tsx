/**
 * NEXORA RIDE — BlaBlaCar-level Carpool Search Results
 *
 * Features:
 * - Shimmer skeleton loaders (Animated, no 3rd-party)
 * - Rich RideCards with avatar, rating, verified badge, amenity chips, etc.
 * - Sticky filter tab bar (All | Earliest | Cheapest | Top Rated | Instant)
 * - Horizontal date strip
 * - Pull-to-refresh
 * - Empty state with Change Date CTA
 * - Back button with safe navigation
 */

import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LoadingPlaceholderGroup, LoadingRing } from '@/components/common/PremiumLoading';
import { colors, spacing, borderRadius, typography, shadows } from '@/theme/tokens';
import { CarpoolService } from '@/services/carpoolService';
import { countryService } from '@/services/countryService';
import type { CarpoolRide } from '@/models/carpool';

// ─── Avatar colour palette (derived from name) ───────────────────────────────
const AVATAR_COLORS = [
  '#0284C7', '#059669', '#7C3AED', '#DB2777', '#D97706',
  '#0891B2', '#16A34A', '#6D28D9', '#BE185D', '#B45309',
];
function getAvatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}
function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

// ─── Skeleton Loader ─────────────────────────────────────────────────────────
function RideCardSkeleton() {
  return (
    <View style={skStyles.card}>
      <View style={skStyles.topRow}>
        <View style={skStyles.avatar} />
        <View style={skStyles.nameBlock}>
          <View style={skStyles.lineWide} />
          <View style={skStyles.lineNarrow} />
        </View>
        <View style={skStyles.pricePlaceholder} />
      </View>
      <View style={skStyles.divider} />
      <View style={skStyles.routeRow}>
        <View style={skStyles.cityBlock}>
          <View style={[skStyles.lineWide, { width: 70 }]} />
          <View style={[skStyles.lineNarrow, { width: 50 }]} />
        </View>
        <View style={skStyles.arrowPlaceholder} />
        <View style={skStyles.cityBlock}>
          <View style={[skStyles.lineWide, { width: 70 }]} />
          <View style={[skStyles.lineNarrow, { width: 50 }]} />
        </View>
      </View>
      <View style={skStyles.chipsRow}>
        <View style={skStyles.chip} />
        <View style={skStyles.chip} />
        <View style={skStyles.chip} />
      </View>
    </View>
  );
}

const skStyles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.xl,
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.sm,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceMuted },
  nameBlock: { flex: 1, marginLeft: spacing.md, gap: 6 },
  lineWide: { height: 12, borderRadius: 6, backgroundColor: colors.surfaceMuted, width: 110 },
  lineNarrow: { height: 10, borderRadius: 5, backgroundColor: colors.surfaceMuted, width: 80 },
  pricePlaceholder: { width: 55, height: 28, borderRadius: borderRadius.md, backgroundColor: colors.surfaceMuted },
  divider: { height: 1, backgroundColor: colors.border, marginBottom: spacing.md },
  routeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md },
  cityBlock: { gap: 6 },
  arrowPlaceholder: { width: 24, height: 12, borderRadius: 6, backgroundColor: colors.surfaceMuted },
  chipsRow: { flexDirection: 'row', gap: spacing.xs },
  chip: { width: 56, height: 22, borderRadius: borderRadius.pill, backgroundColor: colors.surfaceMuted },
});

// ─── Rich Ride Card ───────────────────────────────────────────────────────────
interface RideCardProps {
  ride: CarpoolRide;
  onPress: () => void;
}

function RideCard({ ride, onPress }: RideCardProps) {
  const avatarColor = getAvatarColor(ride.driver.name);
  const initials = getInitials(ride.driver.name);
  const seatsLeft = ride.availableSeats;
  const lowSeats = seatsLeft <= 2;

  const amenities: Array<{ icon: string; label: string }> = [
    ride.amenities.ac && { icon: '❄️', label: 'AC' },
    ride.amenities.musicAllowed && { icon: '🎵', label: 'Music' },
    (ride.amenities.luggageSize === 'large' || ride.amenities.luggageSize === 'medium') && { icon: '🧳', label: 'Luggage' },
    ride.amenities.ladiesOnly && { icon: '👩', label: 'Ladies Only' },
    ride.isInstantBooking && { icon: '⚡', label: 'Instant' },
  ].filter(Boolean) as Array<{ icon: string; label: string }>;

  return (
    <TouchableOpacity style={cardStyles.card} onPress={onPress} activeOpacity={0.88} accessibilityRole="button" accessibilityLabel={`${ride.origin.city} to ${ride.destination.city}, ${ride.departureTime}, ${ride.availableSeats} seats available`}>
      {/* Route Timeline */}
      <View style={cardStyles.routeRow}>
        <View style={cardStyles.routeEndpoint}>
          <Text style={cardStyles.routeTime}>{ride.departureTime}</Text>
          <Text style={cardStyles.routeCity}>{ride.origin.city}</Text>
          {!!ride.origin.spot && <Text style={cardStyles.routeSpot}>{ride.origin.spot}</Text>}
        </View>

        <View style={cardStyles.routeMiddle}>
          <View style={cardStyles.routeLineLeft} />
          <View style={cardStyles.durationChip}>
            <Ionicons name="time-outline" size={10} color={colors.textSecondary} />
            <Text style={cardStyles.durationText}>{ride.duration}</Text>
          </View>
          <View style={cardStyles.routeLineRight} />
          <Ionicons name="arrow-forward" size={14} color={colors.textTertiary} style={cardStyles.arrowIcon} />
        </View>

        <View style={[cardStyles.routeEndpoint, { alignItems: 'flex-end' }]}>
          <Text style={cardStyles.routeTime}>{ride.arrivalTime}</Text>
          <Text style={[cardStyles.routeCity, { textAlign: 'right' }]}>{ride.destination.city}</Text>
          {!!ride.destination.spot && <Text style={[cardStyles.routeSpot, { textAlign: 'right' }]}>{ride.destination.spot}</Text>}
        </View>
      </View>

      <View style={cardStyles.divider} />
      {/* Top Row: Avatar + Driver Info + Price */}
      <View style={cardStyles.topRow}>
        <View style={[cardStyles.avatarCircle, { backgroundColor: avatarColor }]}>
          <Text style={cardStyles.avatarText}>{initials}</Text>
        </View>

        <View style={cardStyles.driverInfo}>
          <View style={cardStyles.driverNameRow}>
            <Text style={cardStyles.driverName} numberOfLines={1}>{ride.driver.name}</Text>
            {ride.driver.isIdVerified && (
              <View style={cardStyles.verifiedBadge}>
                <Ionicons name="checkmark-circle" size={11} color="#059669" />
                <Text style={cardStyles.verifiedText}>Verified</Text>
              </View>
            )}
          </View>
          <View style={cardStyles.ratingRow}>
            <Ionicons name="star" size={12} color="#F59E0B" />
            <Text style={cardStyles.ratingText}>{ride.driver.rating !== null ? ride.driver.rating.toFixed(1) : 'New'}</Text>
            <Text style={cardStyles.tripCount}>• {ride.driver.tripsCompleted} trips</Text>
          </View>
        </View>

        <View style={cardStyles.priceBlock}>
          <Text style={cardStyles.price}>
            {ride.currency === 'EUR' || ride.country === 'FR' ? '€' : '₹'}{ride.pricePerSeat}
          </Text>
          <Text style={cardStyles.perSeat}>per seat</Text>
          {(ride.currency === 'EUR' || ride.country === 'FR') && (
            <View style={{ backgroundColor: '#FEF3C7', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, marginTop: 2 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#B45309' }}>Paiement indisponible</Text>
            </View>
          )}
        </View>
      </View>

      {/* Bottom Row: Seats + Amenity Chips */}
      <View style={cardStyles.bottomRow}>
        <View style={[cardStyles.seatsBadge, lowSeats && cardStyles.seatsBadgeLow]}>
          <Ionicons name="people" size={12} color={lowSeats ? '#D97706' : colors.textSecondary} />
          <Text style={[cardStyles.seatsText, lowSeats && cardStyles.seatsTextLow]}>
            {seatsLeft} {seatsLeft === 1 ? 'seat' : 'seats'} left
          </Text>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={cardStyles.amenityScroll}>
          {amenities.map((a) => (
            <View key={a.label} style={cardStyles.amenityChip}>
              <Text style={cardStyles.amenityEmoji}>{a.icon}</Text>
              <Text style={cardStyles.amenityLabel}>{a.label}</Text>
            </View>
          ))}
        </ScrollView>
      </View>
    </TouchableOpacity>
  );
}

const cardStyles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.xl,
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.sm,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md },
  avatarCircle: {
    width: 44, height: 44, borderRadius: 22,
    alignItems: 'center', justifyContent: 'center',
    marginRight: spacing.md,
  },
  avatarText: {
    color: '#FFFFFF',
    fontWeight: typography.fontWeights.heavy,
    fontSize: typography.fontSizes.sm,
  },
  driverInfo: { flex: 1 },
  driverNameRow: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  driverName: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
    color: colors.textPrimary,
  },
  verifiedBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 2,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 5, paddingVertical: 2,
    borderRadius: borderRadius.pill,
  },
  verifiedText: { fontSize: 12, fontWeight: typography.fontWeights.semibold, color: '#059669' },
  ratingRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 3, marginTop: 2 },
  ratingText: { fontSize: typography.fontSizes.xs, fontWeight: typography.fontWeights.bold, color: colors.textPrimary },
  tripCount: { fontSize: typography.fontSizes.xs, color: colors.textTertiary },
  priceBlock: { alignItems: 'flex-end' },
  price: {
    fontSize: typography.fontSizes.xl,
    fontWeight: typography.fontWeights.semibold,
    color: '#0369A1',
    backgroundColor: '#F0F9FF',
    paddingHorizontal: 8, paddingVertical: 2,
    borderRadius: borderRadius.sm,
    overflow: 'hidden',
  },
  perSeat: { fontSize: 12, color: colors.textTertiary, marginTop: 2 },
  divider: { height: 1, backgroundColor: colors.border, marginBottom: spacing.md },
  routeRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md },
  routeEndpoint: { flex: 2, minWidth: 0 },
  routeTime: {
    fontSize: 19,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textPrimary,
  },
  routeCity: { fontSize: 15, fontWeight: '600', color: colors.textPrimary, marginTop: 4 },
  routeSpot: { fontSize: 13, color: colors.textSecondary, marginTop: 3 },
  routeMiddle: {
    flex: 3,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  routeLineLeft: { flex: 1, height: 1, backgroundColor: colors.borderStrong },
  routeLineRight: { flex: 1, height: 1, backgroundColor: colors.borderStrong },
  arrowIcon: { marginLeft: 2 },
  durationChip: {
    flexDirection: 'row', alignItems: 'center', gap: 2,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 6, paddingVertical: 3,
    borderRadius: borderRadius.pill,
    marginHorizontal: 4,
  },
  durationText: { fontSize: 12, color: colors.textSecondary, fontWeight: typography.fontWeights.medium },
  bottomRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  seatsBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 8, paddingVertical: 4,
    borderRadius: borderRadius.pill,
  },
  seatsBadgeLow: { backgroundColor: '#FFFBEB' },
  seatsText: { fontSize: 12, fontWeight: typography.fontWeights.semibold, color: colors.textSecondary },
  seatsTextLow: { color: '#D97706' },
  amenityScroll: { flex: 1, minWidth: 100 },
  amenityChip: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 7, paddingVertical: 3,
    borderRadius: borderRadius.pill,
    marginRight: 4,
  },
  amenityEmoji: { fontSize: 10 },
  amenityLabel: { fontSize: 12, color: colors.textSecondary, fontWeight: typography.fontWeights.medium },
});

// ─── Filter Tab definitions ───────────────────────────────────────────────────
type SortFilter = 'all' | 'earliest' | 'cheapest' | 'toprated' | 'instant';
const FILTER_TABS: Array<{ key: SortFilter; label: string; french: string }> = [
  { key: 'all', label: 'All', french: 'Tous' },
  { key: 'earliest', label: '🕐 Earliest', french: '🕐 Départ au plus tôt' },
  { key: 'cheapest', label: '💰 Cheapest', french: '💰 Prix le plus bas' },
  { key: 'toprated', label: '⭐ Top Rated', french: '⭐ Mieux notés' },
  { key: 'instant', label: '⚡ Instant', french: '⚡ Réservation immédiate' },
];

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// ─── Main Screen ──────────────────────────────────────────────────────────────
export default function CarpoolResultsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    origin?: string;
    destination?: string;
    date?: string;
    returnDate?: string;
    seats?: string;
    filter?: 'all' | 'instant' | 'max2' | 'ladies';
  }>();

  const originQuery = typeof params.origin === 'string' ? params.origin.trim() : '';
  const destinationQuery = typeof params.destination === 'string' ? params.destination.trim() : '';
  const hasRoute = Boolean(originQuery && destinationQuery);
  const french = countryService.getActiveCountrySync() === 'FR';
  const requestedSeats = Number(params.seats || '1');
  const seatsCount = Number.isSafeInteger(requestedSeats) && requestedSeats > 0 ? requestedSeats : 1;

  // ── Date options (next 14 days + dynamic selected date) ──
  const dateOptions = useMemo(() => {
    const locale = french ? 'fr-FR' : 'en-IN';
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
    const shortDate = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
    const list = [];
    const now = new Date();
    for (let i = 0; i < 14; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, 12);
      list.push({
        shortDay: i === 0 ? (french ? 'Auj.' : 'Today') : i === 1 ? (french ? 'Demain' : 'Tmrw') : weekday.format(d),
        shortDate: shortDate.format(d),
        iso: [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'),
      });
    }
    // If params.date is provided and outside the default 14 days, add it
    if (isCalendarDate(params.date) && !list.some((o) => o.iso === params.date)) {
      const parsed = new Date(`${params.date}T12:00:00`);
      if (params.date >= list[0].iso) {
        list.push({
          shortDay: weekday.format(parsed),
          shortDate: shortDate.format(parsed),
          iso: params.date,
        });
      }
    }
    return list;
  }, [french, params.date]);

  const selectedDate = dateOptions.some((option) => option.iso === params.date) ? params.date! : dateOptions[0].iso;
  const returnDate = isCalendarDate(params.returnDate) && params.returnDate >= selectedDate ? params.returnDate : undefined;
  const [sortFilter, setSortFilter] = useState<SortFilter>('all');
  const [rides, setRides] = useState<CarpoolRide[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [loadError, setLoadError] = useState(false);
  const requestSeq = useRef(0);

  const fetchRides = useCallback(
    async (refreshing = false) => {
      const seq = ++requestSeq.current;
      setIsRefreshing(refreshing);
      setIsLoading(!refreshing);
      setLoadError(false);
      try {
        if (!hasRoute) return;
        await CarpoolService.init();
        const results = await CarpoolService.searchRides(
          originQuery,
          destinationQuery,
          selectedDate,
          seatsCount,
          'all'
        );
        if (seq === requestSeq.current) setRides(results);
      } catch {
        if (seq === requestSeq.current) {
          setRides([]);
          setLoadError(true);
        }
      } finally {
        if (seq === requestSeq.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [hasRoute, originQuery, destinationQuery, selectedDate, seatsCount]
  );

  useEffect(() => {
    // Schedule the external request after the effect, not a synchronous state update.
    const timer = setTimeout(() => { void fetchRides(); }, 0);
    return () => {
      clearTimeout(timer);
      requestSeq.current += 1;
    };
  }, [fetchRides]);

  const filteredAndSortedRides = useMemo(() => {
    let list = [...rides];
    if (sortFilter === 'instant') {
      list = list.filter((r) => r.isInstantBooking);
    } else if (sortFilter === 'cheapest') {
      list.sort((a, b) => a.pricePerSeat - b.pricePerSeat);
    } else if (sortFilter === 'toprated') {
      list.sort((a, b) => (b.driver.rating ?? 0) - (a.driver.rating ?? 0));
    } else if (sortFilter === 'earliest') {
      list.sort((a, b) => a.departureTime.localeCompare(b.departureTime));
    }
    return list;
  }, [rides, sortFilter]);

  const handleSelectRide = (ride: CarpoolRide) => {
    router.push({
      pathname: '/carpool-detail' as any,
      params: { rideId: ride.id, seats: seatsCount.toString() },
    });
  };

  const handleBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  };

  const editSearch = () => router.replace('/(tabs)');
  if (!hasRoute) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyTitle}>{french ? 'Choisissez un départ et une destination' : 'Choose a pickup and destination'}</Text>
          <TouchableOpacity style={styles.changeDateBtn} onPress={editSearch} accessibilityRole="button">
            <Text style={styles.changeDateText}>{french ? 'Rechercher un trajet' : 'Search rides'}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      {/* ── Header ── */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={handleBack} accessibilityRole="button" accessibilityLabel={french ? "Retour" : "Go back"}>
          <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <View style={styles.headerTitleContainer}>
          <Text style={styles.headerRoute} numberOfLines={1}>
            {originQuery} → {destinationQuery}
          </Text>
          <Text style={styles.headerDate}>
            {seatsCount} {french
              ? (seatsCount === 1 ? 'passager' : 'passagers')
              : (seatsCount === 1 ? 'passenger' : 'passengers')} •{' '}
            {isLoading ? (french ? 'Chargement…' : 'Loading…')
              : loadError ? (french ? 'Recherche indisponible' : 'Search unavailable')
              : `${filteredAndSortedRides.length} ${french ? 'trajets' : 'rides'}`}
          </Text>
        </View>
        <TouchableOpacity style={styles.searchEditBtn} onPress={editSearch} accessibilityRole="button" accessibilityLabel={french ? "Modifier la recherche" : "Edit search"}>
          <Ionicons name="options-outline" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>

      {returnDate !== undefined && (
        <TouchableOpacity
          style={styles.changeDateBtn}
          accessibilityRole="button"
          onPress={() => router.push({
            pathname: '/carpool-results',
            params: { origin: destinationQuery, destination: originQuery, date: returnDate, seats: String(seatsCount) },
          })}
        >
          <Text style={styles.changeDateText}>{french ? 'Rechercher le retour' : 'Find return rides'}</Text>
        </TouchableOpacity>
      )}

      {/* ── Date Strip ── */}
      <View style={styles.dateStripContainer}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dateStripContent}>
          {dateOptions.map((opt) => {
            const isSelected = selectedDate === opt.iso;
            return (
              <TouchableOpacity
                key={opt.iso}
                style={[styles.dateChip, isSelected && styles.dateChipActive]}
                accessibilityRole="button" accessibilityState={{ selected: isSelected }}
                onPress={() => router.setParams({ date: opt.iso })}
              >
                <Text style={[styles.dateChipDay, isSelected && styles.dateChipDayActive]}>
                  {opt.shortDay}
                </Text>
                <Text style={[styles.dateChipNum, isSelected && styles.dateChipNumActive]}>
                  {opt.shortDate}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* ── Sticky Filter Tab Bar ── */}
      <View style={styles.filterTabBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterTabContent}>
          {FILTER_TABS.map((tab) => {
            const isActive = sortFilter === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[styles.filterTab, isActive && styles.filterTabActive]}
                accessibilityRole="button" accessibilityState={{ selected: isActive }}
                onPress={() => setSortFilter(tab.key)}
              >
                <Text style={[styles.filterTabText, isActive && styles.filterTabTextActive]}>
                  {french ? tab.french : tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* ── Safety Pill ── */}
      <View style={styles.safetyPill}>
        <Ionicons name="shield-checkmark" size={13} color="#059669" />
        <Text style={styles.safetyText}>
          {french ? 'Conducteur approuvé requis · Vérifiez les détails du trajet' : 'Driver approval required · Check ride details before booking'}
        </Text>
      </View>

      {/* ── Main Content ── */}
      {isLoading ? (
        <ScrollView contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
          <View accessibilityRole="progressbar" accessibilityLabel={french ? "Recherche de trajets" : "Finding available rides"} accessibilityState={{ busy: true }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 }}>
            <LoadingRing size={20} />
            <Text style={{ color: '#526174', fontSize: 14 }}>{french ? 'Recherche de trajets' : 'Finding available rides'}</Text>
          </View>
          <LoadingPlaceholderGroup>
            <RideCardSkeleton />
            <RideCardSkeleton />
            <RideCardSkeleton />
          </LoadingPlaceholderGroup>
        </ScrollView>
      ) : loadError ? (
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyTitle} accessibilityRole="alert">{french ? 'Impossible de charger les trajets.' : 'Unable to load rides.'}</Text>
          <Text style={styles.emptySub}>{french ? 'Vérifiez votre connexion et réessayez.' : 'Check your connection and try again.'}</Text>
          <TouchableOpacity style={styles.changeDateBtn} onPress={() => void fetchRides()} accessibilityRole="button">
            <Text style={styles.changeDateText}>{french ? 'Réessayer' : 'Try again'}</Text>
          </TouchableOpacity>
        </View>
      ) : filteredAndSortedRides.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyIcon}>🚗</Text>
          <Text style={styles.emptyTitle}>{french ? 'Aucun trajet trouvé sur cet itinéraire.' : 'No rides found on this route.'}</Text>
          <Text style={styles.emptySub}>{french ? 'Essayez une autre date ou modifiez votre recherche.' : 'Try a nearby date or change your search.'}</Text>
          <TouchableOpacity
            style={styles.changeDateBtn}
            onPress={editSearch}
            accessibilityRole="button"
          >
            <Text style={styles.changeDateText}>{french ? 'Modifier la recherche' : 'Change search'}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={filteredAndSortedRides}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => fetchRides(true)}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
          renderItem={({ item }) => (
            <RideCard ride={item} onPress={() => handleSelectRide(item)} />
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    maxWidth: 900,
    alignSelf: 'center',
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center', justifyContent: 'center',
  },
  headerTitleContainer: { flex: 1, marginHorizontal: spacing.md },
  headerRoute: {
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.heavy,
    color: colors.textPrimary,
  },
  headerDate: { fontSize: typography.fontSizes.xs, color: colors.textSecondary, marginTop: 2 },
  searchEditBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center', justifyContent: 'center',
  },
  dateStripContainer: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: spacing.xs,
  },
  dateStripContent: { paddingHorizontal: spacing.lg, gap: spacing.xs },
  dateChip: {
    minHeight: 48, paddingHorizontal: 14, paddingVertical: 6,
    borderRadius: borderRadius.lg, alignItems: 'center',
    backgroundColor: colors.surfaceMuted,
  },
  dateChipActive: { backgroundColor: '#0369A1' },
  dateChipDay: { fontSize: 12, fontWeight: typography.fontWeights.semibold, color: colors.textTertiary },
  dateChipDayActive: { color: colors.accent },
  dateChipNum: {
    fontSize: typography.fontSizes.xs, fontWeight: typography.fontWeights.heavy,
    color: colors.textPrimary, marginTop: 1,
  },
  dateChipNumActive: { color: '#FFFFFF' },
  filterTabBar: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: spacing.xs,
  },
  filterTabContent: { paddingHorizontal: spacing.lg, gap: spacing.xs },
  filterTab: {
    minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 7,
    borderRadius: borderRadius.pill,
    backgroundColor: colors.surfaceMuted,
  },
  filterTabActive: { backgroundColor: colors.accent },
  filterTabText: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textSecondary,
  },
  filterTabTextActive: { color: colors.accentText, fontWeight: typography.fontWeights.bold },
  safetyPill: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: '#ECFDF5',
    marginHorizontal: spacing.lg, marginTop: spacing.sm,
    paddingHorizontal: spacing.md, paddingVertical: 5,
    borderRadius: borderRadius.pill,
  },
  safetyText: { fontSize: 12, color: '#065F46', fontWeight: typography.fontWeights.medium, flex: 1 },
  listContent: { width: '100%', maxWidth: 850, alignSelf: 'center', padding: spacing.lg, paddingBottom: spacing.huge },
  emptyContainer: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: spacing.xxl,
  },
  emptyIcon: { fontSize: 54, marginBottom: spacing.md },
  emptyTitle: {
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.bold,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: typography.fontSizes.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.xl,
  },
  changeDateBtn: {
    backgroundColor: '#0369A1',
    minHeight: 50, justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.pill,
    ...shadows.sm,
  },
  changeDateText: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
    color: '#FFFFFF',
  },
});
