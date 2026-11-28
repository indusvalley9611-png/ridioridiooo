import { voiceSearchError } from '@/services/voiceSearch';
import { LoadingRing } from '@/components/common/PremiumLoading';
/**
 * NEXORA RIDE — Comprehensive Country-Isolated Location Search Screen
 *
 * Implements full country-specific search for India and France:
 * - Dual Route Inputs: [🟢 Pickup location] and [🟠 Drop location] with connecting line
 * - Dynamic Autocomplete for all cities, towns, villages, hamlets, PIN/postal codes, streets
 * - Strictly country-isolated: Indian accounts see ONLY India; French accounts see ONLY France
 * - Disambiguates duplicate place names by displaying Department/District & State badges
 * - Accurate coordinate resolution and instant handoff to Home / Publish Carpool
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  FlatList,
  TouchableOpacity,
  Keyboard,
  Alert,
  Modal,
  Platform,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { colors, spacing, borderRadius, typography, shadows } from '@/theme/tokens';
import type { PlaceSuggestion, RecentSearch, ResolvedLocation } from '@/models/types';
import { RealGeocodingProvider } from '@/services/geocoding';
import { getRecentSearches, addRecentSearch } from '@/services/recentSearches';
import { useTrip } from '@/context/TripContext';
import { countryService, type CountryCode } from '@/services/countryService';
import { triggerHaptic } from '@/utils/haptics';
import { SmartMap } from '@/components/map/SmartMap';

const geocoder = new RealGeocodingProvider();
const DEBOUNCE_MS = 450; // reduce shared-provider load

type ActiveField = 'pickup' | 'destination';

interface LocationRowItem {
  id: string;
  name: string;
  address: string;
  coordinates?: { latitude: number; longitude: number };
  isRecent: boolean;
  district?: string;
  state?: string;
  postcode?: string;
  category?: string;
  raw: PlaceSuggestion | ResolvedLocation;
}

export default function LocationSearchScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mode: string; map?: string }>();
  const initialMode: ActiveField = params.mode === 'destination' ? 'destination' : 'pickup';

  const { trip, setPickup, setDestination } = useTrip();

  // Active Operating Country ('IN' | 'FR')
  const [activeCountry, setActiveCountry] = useState<CountryCode>(countryService.getActiveCountrySync());

  // Active focused field
  const [activeField, setActiveField] = useState<ActiveField>(initialMode);

  // Input values for both Pickup and Drop
  const [pickupText, setPickupText] = useState(trip.pickup?.name || '');
  const [dropText, setDropText] = useState(trip.destination?.name || '');

  // Search query bound to active field
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PlaceSuggestion[]>([]);
  const [recents, setRecents] = useState<RecentSearch[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [showMapPicker, setShowMapPicker] = useState(params.map === '1');
  const [mapPin, setMapPin] = useState<{ latitude: number; longitude: number } | null>(null);
  const [isResolvingPin, setIsResolvingPin] = useState(false);

  // Input refs for automatic focus switching
  const pickupInputRef = useRef<any>(null);
  const dropInputRef = useRef<any>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSeqRef = useRef(0);

  // ── Voice Search State ─────────────────────────────────────────────────────
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [listeningFor, setListeningFor] = useState<ActiveField | null>(null);
  const recognitionRef = useRef<any>(null);
  // Stable ref to handleQuerySearch so startVoiceSearch can call it without circular dep
  const handleQuerySearchRef = useRef<(text: string, country: CountryCode) => void>(() => {});

  const startVoiceSearch = useCallback((field: ActiveField) => {
    setVoiceError('');
    // Web Speech API — works in supported browsers
    const SpeechRecognition =
      (typeof window !== 'undefined' &&
        ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)) ||
      null;

    if (!SpeechRecognition) {
      setVoiceError(activeCountry === 'FR' ? 'Utilisez un navigateur compatible.' : 'Voice search requires a supported browser. You can still type your location.');
      return;
    }

    // Stop any active session first
    if (recognitionRef.current) {
      const current = recognitionRef.current;
      recognitionRef.current = null;
      try { current.abort(); } catch { /* already stopped */ }
    }

    if (isListening && listeningFor === field) {
      setIsListening(false);
      setListeningFor(null);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = activeCountry === 'FR' ? 'fr-FR' : 'en-IN';
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;
    setIsListening(true);
    setListeningFor(field);

    recognition.onstart = () => {
      if (recognitionRef.current !== recognition) return;
      setIsListening(true);
      setListeningFor(field);
    };

    recognition.onresult = (event: any) => {
      if (recognitionRef.current !== recognition) return;
      const transcript = String(event.results?.[0]?.[0]?.transcript || '').trim();
      if (!transcript) { setVoiceError(voiceSearchError('no-speech', activeCountry === 'FR')); return; }
      setIsListening(false);
      setListeningFor(null);
      if (field === 'pickup') {
        setPickupText(transcript);
        setPickup(null);
        setActiveField('pickup');
        handleQuerySearchRef.current(transcript, activeCountry);
      } else {
        setDropText(transcript);
        setDestination(null);
        setActiveField('destination');
        handleQuerySearchRef.current(transcript, activeCountry);
      }
    };

    recognition.onerror = (event: any) => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      setIsListening(false);
      setListeningFor(null);
      if (event.error !== 'aborted') setVoiceError(voiceSearchError(event.error, activeCountry === 'FR'));
    };

    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      setIsListening(false);
      setListeningFor(null);
    };

    try { recognition.start(); } catch {
      recognitionRef.current = null;
      setIsListening(false);
      setListeningFor(null);
      setVoiceError(voiceSearchError('not-allowed', activeCountry === 'FR'));
    }
  }, [isListening, listeningFor, activeCountry, setPickup, setDestination]);

  // Safe Back Navigation
  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  };

  // Load country and recents on launch
  useEffect(() => {
    countryService.getActiveCountry().then((c) => {
      setActiveCountry(c);
      getRecentSearches().then((allRecents) => {
        // Filter recents strictly to current country
        const filtered = allRecents.filter((r) => {
          if (r.location.countryCode) {
            return r.location.countryCode === c;
          }
          if (r.location.coordinates) {
            return countryService.isCoordinatesInCountry(r.location.coordinates, c);
          }
          return true;
        });
        setRecents(filtered);
      });
    });

    const unsubscribe = countryService.subscribe((country) => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      searchSeqRef.current += 1;
      setActiveCountry(country);
      setResults([]);
      setRecents([]);
      setQuery('');
      setIsSearching(false);
    });

    // Initial focus on requested field
    const timer = setTimeout(() => {
      if (initialMode === 'destination') {
        dropInputRef.current?.focus?.();
      } else {
        pickupInputRef.current?.focus?.();
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      searchSeqRef.current += 1;
      recognitionRef.current?.abort?.();
      unsubscribe();
    };
  }, [initialMode]);

  // Debounced search when query changes
  const handleQuerySearch = useCallback((text: string, country: CountryCode) => {
    setQuery(text);

    if (debounceTimer.current) clearTimeout(debounceTimer.current);

    // Invalidate any in-flight request before handling the new text. This
    // prevents a slower response for the previous query from repopulating the
    // list after the user has cleared or replaced it.
    const seq = ++searchSeqRef.current;

    if (!text.trim()) {
      setResults([]);
      setIsSearching(false);
      return;
    }

    // Show local matches for this exact query without waiting for the remote provider.
    const instant = country === 'IN' ? geocoder.getInstantMatches(text, country) : [];
    setResults(instant);
    setIsSearching(true);

    debounceTimer.current = setTimeout(async () => {
      try {
        const suggestions = await geocoder.searchPlaces(text, country);
        if (seq === searchSeqRef.current) {
          setResults(suggestions.length ? suggestions : instant);
        }
      } catch {
        // Retain only matches for the current query when the provider fails.
        if (seq === searchSeqRef.current) {
          setResults(instant);
        }
      } finally {
        if (seq === searchSeqRef.current) {
          setIsSearching(false);
        }
      }
    }, DEBOUNCE_MS);
  }, []);

  // Keep ref in sync so voice search can call the latest callback.
  useEffect(() => {
    handleQuerySearchRef.current = handleQuerySearch;
  }, [handleQuerySearch]);

  // Handle typing in Pickup field
  const handlePickupChange = (text: string) => {
    setPickupText(text);
    setPickup(null);
    setActiveField('pickup');
    handleQuerySearch(text, activeCountry);
  };

  // Handle typing in Drop field
  const handleDropChange = (text: string) => {
    setDropText(text);
    setDestination(null);
    setActiveField('destination');
    handleQuerySearch(text, activeCountry);
  };

  // Toggle favorite heart
  const toggleFavorite = (id: string) => {
    triggerHaptic.selection();
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Select a suggestion or recent location
  const handleSelectLocation = async (item: PlaceSuggestion | ResolvedLocation) => {
    triggerHaptic.selection();
    Keyboard.dismiss();
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    const selectionSeq = ++searchSeqRef.current;
    setIsSearching(false);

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

    if (selectionSeq !== searchSeqRef.current) return;
    if (!resolved) {
      Alert.alert(
        activeCountry === 'FR' ? 'Erreur de localisation' : 'Location Notice',
        activeCountry === 'FR'
          ? 'Impossible de récupérer les coordonnées exactes de ce lieu. Veuillez réessayer.'
          : 'Unable to retrieve precise coordinates for this location. Please try again.'
      );
      return;
    }

    // Strict country validation check
    if (resolved.coordinates && !countryService.isCoordinatesInCountry(resolved.coordinates, activeCountry)) {
      Alert.alert(
        activeCountry === 'FR' ? 'Emplacement non autorisé' : 'Country Restriction',
        activeCountry === 'FR'
          ? 'Ce lieu est situé en dehors de la France. Seuls les lieux en France sont autorisés pour ce compte.'
          : 'This location is outside India. Only locations within India are permitted for your account.'
      );
      return;
    }

    resolved.countryCode = activeCountry;

    // Save to recents
    await addRecentSearch(resolved);
    const updatedRecents = await getRecentSearches();
    if (selectionSeq !== searchSeqRef.current) return;
    setRecents(
      updatedRecents.filter(
        (r) =>
          !r.location.countryCode ||
          r.location.countryCode === activeCountry ||
          (r.location.coordinates &&
            countryService.isCoordinatesInCountry(r.location.coordinates, activeCountry))
      )
    );

    if (activeField === 'pickup') {
      setPickup(resolved);
      setPickupText(resolved.name);
      setQuery('');
      setResults([]);

      // If drop is still empty, automatically shift focus to Drop location
      if (!dropText.trim()) {
        setActiveField('destination');
        setTimeout(() => {
          dropInputRef.current?.focus?.();
        }, 150);
      } else {
        // Both are set — return to home map
        handleBack();
      }
    } else {
      // Setting Drop location
      setDestination(resolved);
      setDropText(resolved.name);
      setQuery('');
      setResults([]);
      handleBack();
    }
  };

  const confirmMapPin = async () => {
    if (!mapPin || isResolvingPin) return;
    setIsResolvingPin(true);
    const pin = mapPin;
    const market = activeCountry;
    const selection = ++searchSeqRef.current;
    try {
      const resolved = await geocoder.reverseGeocode(pin, market);
      if (selection !== searchSeqRef.current || (await countryService.getActiveCountry()) !== market) return;
      if (!resolved || !countryService.isCoordinatesInCountry(mapPin, activeCountry)) {
        Alert.alert(
          activeCountry === 'FR' ? 'Lieu hors de France' : 'Location outside India',
          activeCountry === 'FR' ? 'Choisissez un point situé en France.' : 'Choose a point inside India.'
        );
        return;
      }
      setShowMapPicker(false);
      await handleSelectLocation({ ...resolved, coordinates: pin });
    } finally {
      setIsResolvingPin(false);
    }
  };

  // Compute unified display items for FlatList
  const displayItems: LocationRowItem[] = useMemo(() => {
    if (query.trim().length > 0) {
      return results.map((item) => ({
        id: item.placeId,
        name: item.name,
        address: item.address,
        coordinates: item.coordinates,
        isRecent: false,
        district: item.district,
        state: item.state,
        postcode: item.postcode,
        category: item.category,
        raw: item,
      }));
    }
    return recents.map((r) => ({
      id: r.location.placeId || r.location.name,
      name: r.location.name,
      address: r.location.address,
      coordinates: r.location.coordinates,
      isRecent: true,
      district: (r.location as any).district,
      state: (r.location as any).state,
      postcode: (r.location as any).postcode,
      raw: r.location,
    }));
  }, [query, results, recents]);

  const isFrance = activeCountry === 'FR';

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <StatusBar style="dark" />

      {/* ─── Top Header with Country Flag Pill ─── */}
      <View style={styles.topHeader}>
        <TouchableOpacity onPress={handleBack} style={styles.backBtn} accessibilityRole="button" accessibilityLabel={isFrance ? "Retour" : "Back"}>
          <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>

        <View style={styles.countryPillBadge}>
          <Text style={styles.countryPillText}>
            {isFrance ? '🇫🇷 France' : '🇮🇳 India'}
          </Text>
        </View>

        <View style={styles.forMeDropdown}>
          <Text style={styles.forMeText}>{isFrance ? 'Pour moi' : 'For me'}</Text>
        </View>
      </View>

      {/* ─── Alert Banner (If no pickup set) ─── */}
      {!pickupText.trim() && (
        <View style={styles.alertBanner}>
          <View style={styles.alertIconCircle}>
            <Ionicons name="information-circle" size={18} color="#475569" />
          </View>
          <Text style={styles.alertBannerText}>
            {isFrance
              ? 'Indiquez votre lieu de départ (commune, village, code postal ou rue).'
              : "Enter your pickup location, village or PIN code for a smooth ride."}
          </Text>
        </View>
      )}

      {/* ─── Dual Route Input Container ─── */}
      <View style={styles.routeCard}>
        {/* Left Side: Route Line Indicator */}
        <View style={styles.routeIndicatorCol}>
          <View style={styles.pickupGreenRing}>
            <View style={styles.pickupGreenDot} />
          </View>
          <View style={styles.dottedConnectorLine} />
          <View style={styles.dropOrangeCircle}>
            <Ionicons name="arrow-down" size={9} color="#FFFFFF" />
          </View>
        </View>

        {/* Right Side: Inputs */}
        <View style={styles.inputsCol}>
          {/* Pickup Input */}
          <View testID="rounded-input-shell" style={[styles.inputRow, activeField === 'pickup' && styles.inputRowFocused]}>
            <TextInput
              ref={pickupInputRef as any}
              accessibilityLabel={isFrance ? "Lieu de départ" : "Pickup location"}
              style={styles.textInputField}
              placeholder={
                isFrance
                  ? 'Départ (ex. Paris, Lyon, 05350 Saint-Véran...)'
                  : 'Pickup location (city, village, street or PIN)'
              }
              placeholderTextColor="#64748B"
              value={pickupText}
              onChangeText={handlePickupChange}
              onFocus={() => {
                setActiveField('pickup');
                handleQuerySearch(pickupText, activeCountry);
              }}
              returnKeyType="next"
              autoCorrect={false}
            />
            {pickupText.length > 0 ? (
              <TouchableOpacity
                onPress={() => {
                  setPickupText('');
                  setPickup(null);
                  setActiveField('pickup');
                  handleQuerySearch('', activeCountry);
                }}
                accessibilityRole="button"
                accessibilityLabel={isFrance ? "Effacer le départ" : "Clear pickup location"}
                hitSlop={8}
              >
                <Ionicons name="close-circle" size={18} color="#94A3B8" />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={() => dropInputRef.current?.focus?.()}
                accessibilityRole="button"
                accessibilityLabel={isFrance ? "Saisir la destination" : "Enter destination"}
                hitSlop={8}
                style={styles.plusBtn}
              >
                <Ionicons name="add" size={20} color="#64748B" />
              </TouchableOpacity>
            )}
            {/* 🎤 Voice Search — Pickup */}
            <TouchableOpacity
              onPress={() => startVoiceSearch('pickup')}
              hitSlop={8}
              style={[
                styles.micBtn,
                isListening && listeningFor === 'pickup' && styles.micBtnActive,
              ]}
              accessibilityRole="button"
              accessibilityLabel={isFrance ? "Recherche vocale du départ" : "Voice search pickup"}
              accessibilityState={{ selected: isListening && listeningFor === "pickup" }}
            >
              <Ionicons
                name={isListening && listeningFor === 'pickup' ? 'mic' : 'mic-outline'}
                size={20}
                color={isListening && listeningFor === 'pickup' ? '#EF4444' : '#64748B'}
              />
            </TouchableOpacity>
          </View>

          {/* Divider */}
          <View style={styles.routeDivider} />

          {/* Drop Location Input */}
          <View testID="rounded-input-shell" style={[styles.inputRow, activeField === 'destination' && styles.inputRowFocused]}>
            <TextInput
              ref={dropInputRef as any}
              accessibilityLabel={isFrance ? "Destination" : "Drop location"}
              style={styles.textInputField}
              placeholder={
                isFrance
                  ? 'Destination (ex. Marseille, Nice, Chamonix...)'
                  : 'Drop location (city, village, street or PIN)'
              }
              placeholderTextColor="#64748B"
              value={dropText}
              onChangeText={handleDropChange}
              onFocus={() => {
                setActiveField('destination');
                handleQuerySearch(dropText, activeCountry);
              }}
              returnKeyType="search"
              autoCorrect={false}
            />
            {dropText.length > 0 && (
              <TouchableOpacity
                onPress={() => {
                  setDropText('');
                  setDestination(null);
                  setActiveField('destination');
                  handleQuerySearch('', activeCountry);
                }}
                accessibilityRole="button"
                accessibilityLabel={isFrance ? "Effacer la destination" : "Clear drop location"}
                hitSlop={8}
              >
                <Ionicons name="close-circle" size={18} color="#94A3B8" />
              </TouchableOpacity>
            )}
            {/* 🎤 Voice Search — Drop */}
            <TouchableOpacity
              onPress={() => startVoiceSearch('destination')}
              hitSlop={8}
              style={[
                styles.micBtn,
                isListening && listeningFor === 'destination' && styles.micBtnActive,
              ]}
              accessibilityRole="button"
              accessibilityLabel={isFrance ? "Recherche vocale de destination" : "Voice search destination"}
              accessibilityState={{ selected: isListening && listeningFor === "destination" }}
            >
              <Ionicons
                name={isListening && listeningFor === 'destination' ? 'mic' : 'mic-outline'}
                size={20}
                color={isListening && listeningFor === 'destination' ? '#EF4444' : '#64748B'}
              />
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* ─── Map Pill Button ─── */}
      <View style={styles.mapPillContainer}>
        <TouchableOpacity
          style={styles.mapPillBtn}
          accessibilityRole="button"
          accessibilityLabel={isFrance ? 'Choisir un point sur la carte' : 'Choose a precise point on the map'}
          onPress={() => { Keyboard.dismiss(); setMapPin(null); setShowMapPicker(true); }}
          activeOpacity={0.8}
        >
          <Ionicons name="location-sharp" size={14} color="#0F172A" />
          <Text style={styles.mapPillText}>{isFrance ? 'Choisir sur la carte' : 'Choose on map'}</Text>
        </TouchableOpacity>
      </View>

      {/* ─── Listening Banner ─── */}
      {!!voiceError && <Text accessibilityRole="alert" style={{ color: '#9B2930', marginHorizontal: 16, marginVertical: 8 }}>{voiceError}</Text>}
      {isListening && (
        <View style={styles.listeningBanner}>
          <Ionicons name="mic" size={18} color="#EF4444" />
          <Text style={styles.listeningText}>
            {isFrance ? '🎤 Écoute en cours...' : '🎤 Listening... Speak your location'}
          </Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={isFrance ? "Arrêter la recherche vocale" : "Stop voice search"} hitSlop={8} onPress={() => { recognitionRef.current?.abort?.(); setIsListening(false); setListeningFor(null); }}>
            <Ionicons name="stop-circle-outline" size={20} color="#EF4444" />
          </TouchableOpacity>
        </View>
      )}

      {/* ─── Search Loading Indicator ─── */}
      {isSearching && (
        <View style={styles.searchingRow}>
          <LoadingRing size={20} />
          <Text style={styles.searchingText}>
            {isFrance
              ? 'Recherche sur toute la France (communes, villages, codes postaux)...'
              : 'Searching across all India (districts, villages, PIN codes)...'}
          </Text>
        </View>
      )}

      {/* ─── Locations List (Instant Autocomplete & Recents) ─── */}
      <FlatList
        data={displayItems}
        keyExtractor={(item) => item.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="always"
        renderItem={({ item }) => {
          const isFav = favorites.has(item.id);
          const badgeText = item.district || item.state || item.postcode;

          return (
            <View
              style={styles.locationListItem}>
              <TouchableOpacity
                style={styles.locationSelectArea}
                accessibilityRole="button"
                accessibilityLabel={`${item.name}, ${item.address}`}
                onPress={() => handleSelectLocation(item.raw)}
                activeOpacity={0.7}
              >
              {/* Left Icon */}
              <View style={styles.itemIconCol}>
                {item.isRecent ? (
                  <MaterialCommunityIcons name="history" size={24} color="#475569" />
                ) : item.category === 'village' ? (
                  <MaterialCommunityIcons name="home-outline" size={22} color="#0D9488" />
                ) : item.category === 'station' ? (
                  <Ionicons name="train-outline" size={22} color="#4F46E5" />
                ) : (
                  <Ionicons name="location-outline" size={22} color={colors.primary} />
                )}
              </View>

              {/* Title, Disambiguation Badge & Subtitle */}
              <View style={styles.itemTextCol}>
                <View style={styles.titleRow}>
                  <Text style={styles.itemTitle} numberOfLines={1}>
                    {item.name}
                  </Text>
                  {badgeText ? (
                    <View style={styles.districtBadge}>
                      <Text style={styles.districtBadgeText} numberOfLines={1}>
                        {badgeText}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.itemSubtitle} numberOfLines={2}>
                  {item.address}
                </Text>
              </View>

              </TouchableOpacity>
              {/* Right Favorite Heart Icon */}
              <TouchableOpacity
                style={styles.heartBtn}
                accessibilityRole="button"
                accessibilityLabel={isFav ? (isFrance ? "Retirer des favoris" : "Remove from favorites") : (isFrance ? "Ajouter aux favoris" : "Add to favorites")}
                accessibilityState={{ selected: isFav }}
                onPress={() => toggleFavorite(item.id)}
                hitSlop={8}
              >
                <MaterialCommunityIcons
                  name={isFav ? 'heart' : 'heart-outline'}
                  size={22}
                  color={isFav ? '#E11D48' : '#94A3B8'}
                />
              </TouchableOpacity>
            </View>
          );
        }}
        ListEmptyComponent={
          !isSearching ? (
            <View style={styles.emptyContainer}>
              <Ionicons name="location-outline" size={36} color="#CBD5E1" />
              <Text style={styles.emptyTitle}>
                {query.trim() ? (isFrance ? 'Aucun lieu trouvé' : 'No exact location found') : (isFrance ? 'Recherchez un lieu' : 'Search for a location')}
              </Text>
              <Text style={styles.emptySubtitle}>
                {isFrance
                  ? 'Essayez un nom plus court, une rue ou un code postal. Vous pouvez aussi placer un point exact sur la carte.'
                  : 'Try a shorter place name, road or PIN code. You can also choose an exact point on the map.'}
              </Text>
            </View>
          ) : undefined
        }
      />
      <Modal visible={showMapPicker} animationType="slide" onRequestClose={() =>  { searchSeqRef.current++; setShowMapPicker(false); }}>
        <SafeAreaView style={styles.mapPicker} edges={['top', 'bottom', 'left', 'right']}>
          <View style={styles.mapPickerHeader}>
            <Text style={styles.mapPickerTitle}>
              {isFrance ? 'Placer le point exact' : 'Place the exact pin'}
            </Text>
            <TouchableOpacity onPress={() =>  { searchSeqRef.current++; setShowMapPicker(false); }} accessibilityLabel={isFrance ? 'Fermer la carte' : 'Close map'}>
              <Ionicons name="close" size={26} color="#0F172A" />
            </TouchableOpacity>
          </View>
          <Text style={styles.mapPickerHint}>
            {isFrance
              ? 'Touchez la route ou l’entrée exacte. Zoomez avant de confirmer.'
              : 'Tap the exact road or entrance. Zoom in before confirming.'}
          </Text>
          <SmartMap
            countryCode={activeCountry}
            pickup={mapPin || (activeField === 'pickup' ? trip.pickup?.coordinates : trip.destination?.coordinates) || results[0]?.coordinates}
            pickupLabel={activeCountry === 'FR' ? 'Point choisi' : mapPin ? 'Chosen pin' : (activeField === 'pickup' ? trip.pickup?.name : trip.destination?.name) || 'Chosen pin'}
            onMapPress={(point) => { if (!isResolvingPin && countryService.isCoordinatesInCountry(point, activeCountry)) setMapPin(point); }}
            height={430}
          />
          <Text style={styles.mapPickerHint}>
            {mapPin
              ? `${mapPin.latitude.toFixed(6)}, ${mapPin.longitude.toFixed(6)}`
              : activeCountry === 'FR' ? 'Touchez la carte pour choisir un point.' : 'Tap the map to choose a point.'}
          </Text>
          <TouchableOpacity
            style={[styles.mapConfirmButton, (!mapPin || isResolvingPin) && styles.mapConfirmDisabled]}
            onPress={confirmMapPin}
            disabled={!mapPin || isResolvingPin}
            accessibilityLabel={activeCountry === 'FR' ? 'Confirmer le point' : 'Confirm map pin'}
          >
            <Text style={styles.mapConfirmText}>
              {isResolvingPin ? '...' : activeCountry === 'FR' ? 'Confirmer ce point' : 'Confirm this pin'}
            </Text>
          </TouchableOpacity>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    backgroundColor: '#FFFFFF',
  },

  /* Top Header */
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  backBtn: {
    padding: spacing.xs,
  },
  countryPillBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: borderRadius.pill,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  countryPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  forMeDropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: borderRadius.pill,
  },
  forMeText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
  },

  /* Alert Banner */
  alertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    marginHorizontal: spacing.lg,
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: spacing.sm,
  },
  alertIconCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#E2E8F0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  alertBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
    color: '#334155',
    lineHeight: 16,
  },

  /* Dual Route Input Container */
  routeCard: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    marginHorizontal: spacing.lg,
    marginTop: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.xl,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...shadows.sm,
  },
  routeIndicatorCol: {
    width: 20,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    marginRight: spacing.sm,
  },
  pickupGreenRing: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: '#10B981',
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pickupGreenDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981',
  },
  dottedConnectorLine: {
    flex: 1,
    width: 2,
    marginVertical: 4,
    backgroundColor: '#CBD5E1',
    borderRadius: 1,
  },
  dropOrangeCircle: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#F97316',
    justifyContent: 'center',
    alignItems: 'center',
  },

  inputsCol: {
    flex: 1,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.xs,
    borderRadius: borderRadius.md,
  },
  inputRowFocused: {
    backgroundColor: '#F8FAFC',
  },
  textInputField: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
    color: '#0F172A',
    paddingVertical: 0,
  },
  plusBtn: {
    padding: 4,
  },
  micBtn: {
    padding: 6,
    marginLeft: 2,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtnActive: {
    backgroundColor: '#FEF2F2',
  },
  listeningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderLeftWidth: 3,
    borderLeftColor: '#EF4444',
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    marginHorizontal: spacing.lg,
    marginBottom: 4,
    borderRadius: borderRadius.md,
  },
  listeningText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#EF4444',
  },
  routeDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 4,
  },

  /* Map Pill Button */
  mapPillContainer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  mapPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: borderRadius.pill,
    ...shadows.sm,
  },
  mapPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0F172A',
  },

  /* Search Loading */
  searchingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  searchingText: {
    fontSize: 12,
    color: '#64748B',
  },

  /* Location FlatList */
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  locationListItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  locationSelectArea: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
  },
  itemIconCol: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F8FAFC',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: spacing.md,
  },
  itemTextCol: {
    flex: 1,
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 2,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0F172A',
    flexShrink: 1,
  },
  districtBadge: {
    flexShrink: 1,
    maxWidth: '55%',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  districtBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#2563EB',
  },
  itemSubtitle: {
    fontSize: 12,
    fontWeight: '400',
    color: '#64748B',
    lineHeight: 16,
  },
  heartBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xs,
    marginLeft: spacing.sm,
  },

  /* Empty State */
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.xl,
    gap: spacing.xs,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#334155',
    marginTop: spacing.sm,
  },
  emptySubtitle: {
    fontSize: 13,
    fontWeight: '400',
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 18,
  },
  mapPicker: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    paddingVertical: spacing.md,
  },
  mapPickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
  },
  mapPickerTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: '#0F172A',
  },
  mapPickerHint: {
    color: '#475569',
    fontSize: 13,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    textAlign: 'center',
  },
  mapConfirmButton: {
    marginHorizontal: spacing.lg,
    borderRadius: 14,
    backgroundColor: '#116B60',
    paddingVertical: 15,
    alignItems: 'center',
  },
  mapConfirmDisabled: {
    opacity: 0.45,
  },
  mapConfirmText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
