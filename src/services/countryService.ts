/**
 * NEXORA RIDE — Country Context & Geographical Boundary Service
 *
 * Manages:
 * 1. Active Operating Country ('IN' | 'FR')
 * 2. Strict country-specific map centers, zoom levels, and boundary boxes
 * 3. Country-specific default transit hubs
 * 4. Coordinate validation ensuring locations strictly belong to the account country
 * 5. Persistent storage across sessions with real-time change listener
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, isSupabaseConfigured } from './supabaseClient';
import { FRANCE_SMS_ENABLED } from './dbService';
import type { PlaceSuggestion } from '@/models/types';

export type CountryCode = 'IN' | 'FR';

export interface CountryBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export interface CountryConfig {
  code: CountryCode;
  name: string;
  nativeName: string;
  flag: string;
  currency: 'INR' | 'EUR';
  currencySymbol: '₹' | '€';
  phoneCode: '+91' | '+33';
  phoneLength: number;
  mapCenter: {
    latitude: number;
    longitude: number;
    zoom: number;
  };
  mapBounds: CountryBounds;
  // Bounding box for Leaflet iframe: [[minLat, minLng], [maxLat, maxLng]]
  leafletBounds: [[number, number], [number, number]];
  defaultCities: PlaceSuggestion[];
}

export const STORAGE_KEY_ACTIVE_COUNTRY = '@nexora_active_operating_country';
const STORAGE_KEY_USER_PROFILE = '@nexora_user_personal_profile_real';
const STORAGE_CURRENT_USER = '@nexora_auth_current_user';

export const INDIA_CONFIG: CountryConfig = {
  code: 'IN',
  name: 'India',
  nativeName: 'भारत',
  flag: '🇮🇳',
  currency: 'INR',
  currencySymbol: '₹',
  phoneCode: '+91',
  phoneLength: 10,
  mapCenter: {
    latitude: 20.5937,
    longitude: 78.9629,
    zoom: 5,
  },
  mapBounds: {
    minLat: 6.5,
    maxLat: 37.5,
    minLng: 68.0,
    maxLng: 97.5,
  },
  leafletBounds: [
    [6.5, 68.0],
    [37.5, 97.5],
  ],
  defaultCities: [
    { placeId: 'in-bengaluru', name: 'Bengaluru', address: 'Bengaluru Urban, Karnataka, India', coordinates: { latitude: 12.9716, longitude: 77.5946 }, isDemo: false, countryCode: 'IN', state: 'Karnataka' },
    { placeId: 'in-mumbai', name: 'Mumbai', address: 'Mumbai Suburban, Maharashtra, India', coordinates: { latitude: 19.0760, longitude: 72.8777 }, isDemo: false, countryCode: 'IN', state: 'Maharashtra' },
    { placeId: 'in-delhi', name: 'New Delhi', address: 'Central Delhi, Delhi NCR, India', coordinates: { latitude: 28.6139, longitude: 77.2090 }, isDemo: false, countryCode: 'IN', state: 'Delhi' },
    { placeId: 'in-chennai', name: 'Chennai', address: 'Chennai District, Tamil Nadu, India', coordinates: { latitude: 13.0827, longitude: 80.2707 }, isDemo: false, countryCode: 'IN', state: 'Tamil Nadu' },
    { placeId: 'in-hyderabad', name: 'Hyderabad', address: 'Hyderabad District, Telangana, India', coordinates: { latitude: 17.3850, longitude: 78.4867 }, isDemo: false, countryCode: 'IN', state: 'Telangana' },
    { placeId: 'in-pune', name: 'Pune', address: 'Pune District, Maharashtra, India', coordinates: { latitude: 18.5204, longitude: 73.8567 }, isDemo: false, countryCode: 'IN', state: 'Maharashtra' },
    { placeId: 'in-ahmedabad', name: 'Ahmedabad', address: 'Ahmedabad District, Gujarat, India', coordinates: { latitude: 23.0225, longitude: 72.5714 }, isDemo: false, countryCode: 'IN', state: 'Gujarat' },
    { placeId: 'in-kolkata', name: 'Kolkata', address: 'Kolkata District, West Bengal, India', coordinates: { latitude: 22.5726, longitude: 88.3639 }, isDemo: false, countryCode: 'IN', state: 'West Bengal' },
    { placeId: 'in-jaipur', name: 'Jaipur', address: 'Jaipur District, Rajasthan, India', coordinates: { latitude: 26.9124, longitude: 75.7873 }, isDemo: false, countryCode: 'IN', state: 'Rajasthan' },
    { placeId: 'in-chandigarh', name: 'Chandigarh', address: 'Chandigarh UT, India', coordinates: { latitude: 30.7333, longitude: 76.7794 }, isDemo: false, countryCode: 'IN', state: 'Chandigarh' },
    { placeId: 'in-kochi', name: 'Kochi (Cochin)', address: 'Ernakulam District, Kerala, India', coordinates: { latitude: 9.9312, longitude: 76.2673 }, isDemo: false, countryCode: 'IN', state: 'Kerala' },
    { placeId: 'in-lucknow', name: 'Lucknow', address: 'Lucknow District, Uttar Pradesh, India', coordinates: { latitude: 26.8467, longitude: 80.9462 }, isDemo: false, countryCode: 'IN', state: 'Uttar Pradesh' },
  ],
};

export const FRANCE_CONFIG: CountryConfig = {
  code: 'FR',
  name: 'France',
  nativeName: 'France',
  flag: '🇫🇷',
  currency: 'EUR',
  currencySymbol: '€',
  phoneCode: '+33',
  phoneLength: 9,
  mapCenter: {
    latitude: 46.603354,
    longitude: 1.888334,
    zoom: 6,
  },
  mapBounds: {
    // Metropolitan France + Overseas bounds envelope
    minLat: 41.0,
    maxLat: 51.5,
    minLng: -5.5,
    maxLng: 10.0,
  },
  leafletBounds: [
    [41.0, -5.5],
    [51.5, 10.0],
  ],
  defaultCities: [
    { placeId: 'fr-paris', name: 'Paris', address: '75000 Paris, Île-de-France, France', coordinates: { latitude: 48.8566, longitude: 2.3522 }, isDemo: false, countryCode: 'FR', state: 'Île-de-France' },
    { placeId: 'fr-lyon', name: 'Lyon', address: '69000 Lyon, Rhône, Auvergne-Rhône-Alpes, France', coordinates: { latitude: 45.7640, longitude: 4.8357 }, isDemo: false, countryCode: 'FR', state: 'Auvergne-Rhône-Alpes' },
    { placeId: 'fr-marseille', name: 'Marseille', address: '13000 Marseille, Bouches-du-Rhône, Provence-Alpes-Côte d\'Azur, France', coordinates: { latitude: 43.2965, longitude: 5.3698 }, isDemo: false, countryCode: 'FR', state: 'Provence-Alpes-Côte d\'Azur' },
    { placeId: 'fr-toulouse', name: 'Toulouse', address: '31000 Toulouse, Haute-Garonne, Occitanie, France', coordinates: { latitude: 43.6047, longitude: 1.4442 }, isDemo: false, countryCode: 'FR', state: 'Occitanie' },
    { placeId: 'fr-nice', name: 'Nice', address: '06000 Nice, Alpes-Maritimes, Provence-Alpes-Côte d\'Azur, France', coordinates: { latitude: 43.7102, longitude: 7.2620 }, isDemo: false, countryCode: 'FR', state: 'Provence-Alpes-Côte d\'Azur' },
    { placeId: 'fr-nantes', name: 'Nantes', address: '44000 Nantes, Loire-Atlantique, Pays de la Loire, France', coordinates: { latitude: 47.2184, longitude: -1.5536 }, isDemo: false, countryCode: 'FR', state: 'Pays de la Loire' },
    { placeId: 'fr-strasbourg', name: 'Strasbourg', address: '67000 Strasbourg, Bas-Rhin, Grand Est, France', coordinates: { latitude: 48.5734, longitude: 7.7521 }, isDemo: false, countryCode: 'FR', state: 'Grand Est' },
    { placeId: 'fr-montpellier', name: 'Montpellier', address: '34000 Montpellier, Hérault, Occitanie, France', coordinates: { latitude: 43.6108, longitude: 3.8767 }, isDemo: false, countryCode: 'FR', state: 'Occitanie' },
    { placeId: 'fr-bordeaux', name: 'Bordeaux', address: '33000 Bordeaux, Gironde, Nouvelle-Aquitaine, France', coordinates: { latitude: 44.8378, longitude: -0.5792 }, isDemo: false, countryCode: 'FR', state: 'Nouvelle-Aquitaine' },
    { placeId: 'fr-lille', name: 'Lille', address: '59000 Lille, Nord, Hauts-de-France, France', coordinates: { latitude: 50.6292, longitude: 3.0573 }, isDemo: false, countryCode: 'FR', state: 'Hauts-de-France' },
    { placeId: 'fr-rennes', name: 'Rennes', address: '35000 Rennes, Ille-et-Vilaine, Bretagne, France', coordinates: { latitude: 48.1173, longitude: -1.6778 }, isDemo: false, countryCode: 'FR', state: 'Bretagne' },
    { placeId: 'fr-reims', name: 'Reims', address: '51100 Reims, Marne, Grand Est, France', coordinates: { latitude: 49.2583, longitude: 4.0317 }, isDemo: false, countryCode: 'FR', state: 'Grand Est' },
  ],
};

// Coarse offline country outlines used as a safety boundary for map taps and
// reverse-geocoding fallbacks. Provider responses are still checked against
// their country code; these polygons prevent obvious neighboring-country
// leakage when a provider is unavailable. They intentionally err slightly
// inward at disputed/complex borders rather than accepting an entire bbox.
const INDIA_MAINLAND_OUTLINE: [number, number][] = [
  [35.0, 76.0], [34.0, 78.0], [32.0, 79.0], [30.0, 80.0],
  [29.0, 81.0], [28.0, 82.0], [27.5, 84.0], [27.0, 87.0],
  [27.8, 88.3], [27.0, 89.0], [26.0, 92.0], [24.0, 89.5],
  [22.0, 90.0], [20.0, 88.0], [18.0, 84.5], [16.0, 82.5],
  [13.0, 80.5], [11.0, 78.5], [8.0, 77.0], [7.2, 74.5],
  [9.0, 72.0], [15.0, 71.0], [20.0, 72.0], [24.0, 71.5],
  [27.0, 72.5], [29.0, 74.0], [32.0, 76.0],
];

const FRANCE_METROPOLITAN_OUTLINE: [number, number][] = [
  [51.1, 2.5], [50.7, 4.3], [49.5, 6.3], [48.8, 8.2],
  [47.3, 7.6], [46.8, 6.8], [46.4, 6.0], [46.0, 6.0],
  [44.9, 7.0], [43.0, 7.5],
  [42.3, 3.2], [43.0, -1.8], [44.8, -1.2], [47.0, -2.2],
  [48.7, -4.8], [49.8, -1.8], [50.6, 1.5],
];

function isInsidePolygon(
  coords: { latitude: number; longitude: number },
  polygon: [number, number][]
): boolean {
  const { latitude: y, longitude: x } = coords;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [yi, xi] = polygon[i];
    const [yj, xj] = polygon[j];
    const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

type CountryChangeListener = (country: CountryCode) => void;

class CountryService {
  private activeCountry: CountryCode | null = null;
  private listeners: Set<CountryChangeListener> = new Set();

  /**
   * Get the active operating country ('IN' or 'FR').
   * Checks explicit setting first, then user profile, then defaults to 'IN'.
   */
  async getActiveCountry(): Promise<CountryCode> {
    if (!FRANCE_SMS_ENABLED) { this.activeCountry = 'IN'; return 'IN'; }
    try {
      if (isSupabaseConfigured()) {
        const { data } = await supabase.auth.getSession();
        const user = data.session?.user;
        const phone = user?.phone_confirmed_at ? user.phone?.replace(/\D/g, '') || '' : '';
        if (phone.startsWith('33') || phone.startsWith('91')) {
          this.activeCountry = phone.startsWith('33') ? 'FR' : 'IN';
          return this.activeCountry;
        }
        if (user?.email_confirmed_at) {
          const { data: profile } = await supabase.from('profiles').select('country_code').eq('id', user.id).maybeSingle();
          if (profile?.country_code === 'IN' || profile?.country_code === 'FR') {
            const country: CountryCode = profile.country_code === 'FR' ? 'FR' : 'IN';
            this.activeCountry = country;
            return country;
          }
        }
      }

      // 3. Stored preference fallback
      const stored = await AsyncStorage.getItem(STORAGE_KEY_ACTIVE_COUNTRY);
      if (stored === 'IN' || stored === 'FR') {
        this.activeCountry = stored;
        return stored;
      }
    } catch {
      // Default fallback
    }

    this.activeCountry = 'IN';
    return 'IN';
  }

  /**
   * Synchronous cached lookup (falls back to 'IN' if async haven't resolved yet)
   */
  getActiveCountrySync(): CountryCode {
    return FRANCE_SMS_ENABLED ? this.activeCountry || 'IN' : 'IN';
  }

  /**
   * Update active operating country and persist across all storage layers
   */
  async setActiveCountry(country: CountryCode): Promise<void> {
    if (!FRANCE_SMS_ENABLED) country = 'IN';
    if (FRANCE_SMS_ENABLED && isSupabaseConfigured()) {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      const phone = user?.phone_confirmed_at ? user.phone?.replace(/\D/g, '') || '' : '';
      if (phone.startsWith('33')) country = 'FR';
      else if (phone.startsWith('91')) country = 'IN';
      else if (user?.email_confirmed_at) {
        const { data: profile } = await supabase.from('profiles').select('country_code').eq('id', user.id).maybeSingle();
        if (profile?.country_code === 'IN' || profile?.country_code === 'FR') country = profile.country_code;
      }
    }
    this.activeCountry = country;
    try {
      await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_COUNTRY, country);

      // Also update personal profile
      const profileJson = await AsyncStorage.getItem(STORAGE_KEY_USER_PROFILE);
      const profile = profileJson ? JSON.parse(profileJson) : {};
      profile.country = country;
      await AsyncStorage.setItem(STORAGE_KEY_USER_PROFILE, JSON.stringify(profile));

      // Also update current auth user
      const userJson = await AsyncStorage.getItem(STORAGE_CURRENT_USER);
      if (userJson) {
        const user = JSON.parse(userJson);
        user.country = country;
        await AsyncStorage.setItem(STORAGE_CURRENT_USER, JSON.stringify(user));
      }
    } catch {
      // Ignore
    }

    // Notify listeners
    this.listeners.forEach((listener) => {
      try {
        listener(country);
      } catch {
        // Safe dispatch
      }
    });
  }

  /**
   * Get static configuration (map center, bounds, default cities, currency)
   */
  getCountryConfig(country: CountryCode): CountryConfig {
    return country === 'FR' ? FRANCE_CONFIG : INDIA_CONFIG;
  }

  /**
   * Check whether a coordinate falls within the geographic bounds of a country.
   * Special handling for French DOM-TOM (Guadeloupe, Martinique, Guyane, Réunion, Mayotte).
   */
  isCoordinatesInCountry(coords: { latitude: number; longitude: number }, country: CountryCode): boolean {
    const { latitude, longitude } = coords;

    if (country === 'IN') {
      return isInsidePolygon(coords, INDIA_MAINLAND_OUTLINE);
    }

    if (country === 'FR') {
      // Metropolitan France
      const isMetropolitan = isInsidePolygon(coords, FRANCE_METROPOLITAN_OUTLINE);
      if (isMetropolitan) return true;

      // Guadeloupe & Martinique (Caribbean)
      const isCaribbean =
        latitude >= 14.0 && latitude <= 16.6 && longitude >= -61.9 && longitude <= -60.7;
      if (isCaribbean) return true;

      // Guyane (South America)
      const isGuyane =
        latitude >= 2.0 && latitude <= 6.0 && longitude >= -54.7 && longitude <= -51.5;
      if (isGuyane) return true;

      // La Réunion & Mayotte (Indian Ocean)
      const isIndianOcean =
        (latitude >= -21.5 && latitude <= -20.7 && longitude >= 55.1 && longitude <= 55.9) || // Réunion
        (latitude >= -13.1 && latitude <= -12.5 && longitude >= 44.9 && longitude <= 45.4); // Mayotte
      if (isIndianOcean) return true;

      return false;
    }

    return false;
  }

  /**
   * Subscribe to country changes across screens
   */
  subscribe(listener: CountryChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const countryService = new CountryService();
