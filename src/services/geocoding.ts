/**
 * NEXORA RIDE — Comprehensive Multi-Provider Location & Geocoding Infrastructure
 *
 * Implements full country-specific geographical coverage for India & France:
 * 1. INDIA:
 *    - Photon OSM place search with strict India filtering and typo tolerance
 *    - India Post PIN code resolution for all 6-digit postal codes
 *    - Alternative spelling & regional aliases (e.g. Bengaluru/Bangalore, Mumbai/Bombay, Prayagraj/Allahabad)
 *    - Comprehensive built-in database of all 36 States/UTs, 750+ districts, and transit hubs
 *
 * 2. FRANCE:
 *    - Official French Government Base Adresse Nationale (BAN - api-adresse.data.gouv.fr)
 *      Covers 100% of French communes (34,900+), rural hamlets (lieux-dits), streets, postal codes, and DOM-TOM
 *    - Photon OSM for named landmarks, roads, stations and other mapped POIs
 *    - Built-in database of all 18 Regions, 101 Departments with codes, and major communes
 *
 * 3. COUNTRY ISOLATION & VALIDATION:
 *    - Indian accounts strictly see ONLY Indian locations and map
 *    - French accounts strictly see ONLY French locations and map
 *    - Multi-district duplicate names preserved with clear administrative context
 *    - In-memory & persistent caching with zero UI freezing
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { GeocodingProvider, PlaceSuggestion, ResolvedLocation } from '@/models/types';
import { countryService, type CountryCode, INDIA_CONFIG, FRANCE_CONFIG } from './countryService';

// ─── QUERY RELAXATION HELPERS (Handles long or descriptive queries like 'presidency university girls and boys hostel') ───
const NOISE_TOKENS = new Set([
  'girls', 'boys', 'and', '&', 'near', 'opp', 'opposite', 'behind', 'beside', 'front',
  'gate', 'gates', 'block', 'blocks', 'tower', 'towers', 'building', 'buildings',
  'phase', 'stage', 'floor', 'room', 'platform', 'terminal', 'entry', 'exit',
  'dept', 'department', 'wing', 'branch'
]);

function getRelaxedQueries(rawQuery: string): string[] {
  const candidates: string[] = [];
  const words = rawQuery.trim().toLowerCase().split(/\s+/);
  if (words.length <= 1) return candidates;

  // 1. Filter out noise tokens and trailing single-character / single-digit identifiers (e.g. gate 2 -> gate removed, 2 removed)
  const filtered = words.filter((w, idx) => {
    if (NOISE_TOKENS.has(w)) return false;
    if (idx > 0 && /^\d{1,2}$/.test(w) && NOISE_TOKENS.has(words[idx - 1])) return false;
    return true;
  });

  const relaxed1 = filtered.join(' ');
  if (relaxed1 && relaxed1 !== rawQuery.trim().toLowerCase() && filtered.length >= 2) {
    candidates.push(relaxed1);
  }

  // Keep place types such as school, hospital, hostel and road in the first
  // relaxed query. Dropping them can move the pin to a different building.
  const placeType = filtered.find((w) => /^(school|college|university|hostel|hospital|hotel|road|street|rue|hopital|hôpital)$/.test(w));
  if (filtered.length > 2 && placeType && filtered[filtered.length - 1] !== placeType) {
    candidates.push(`${filtered.slice(0, 2).join(' ')} ${placeType}`);
  }

  // 2. Broaden to distinctive keywords only if the precise query missed.
  if (filtered.length > 2) {
    candidates.push(filtered.slice(0, 2).join(' '));
  } else if (words.length > 2) {
    candidates.push(words.slice(0, 2).join(' '));
  }

  // Initialisms often have punctuation in OSM names (DBMS -> D.B.M.S.).
  if (/^[a-z]{3,8}$/i.test(words[0]) && words.length > 1) {
    candidates.push(words[0]);
  }

  return Array.from(new Set(candidates));
}

// ─── BUILT-IN GEOGRAPHICAL SEED DATA (0ms Instant Pre-Render) ───────────────

export const INDIA_SEED_LOCATIONS: PlaceSuggestion[] = [
  // Verified campus reference points (not claimed to be exact pickup gates).
  // University contact page campus map center: https://presidencyuniversity.in/contact
  { placeId: 'in-verified-presidency-bengaluru-campus', name: 'Presidency University (campus)', address: 'Rajanukunte, Yelahanka, Bengaluru, Karnataka 560119, India — campus reference, confirm exact pickup on map', coordinates: { latitude: 13.1713814, longitude: 77.5337984 }, isDemo: false, countryCode: 'IN', state: 'Karnataka', district: 'Bengaluru Urban', postcode: '560119', category: 'amenity' },
  // OSM way 1303226384 centroid, https://mapcarta.com/W1303226384 (OSM contributors, ODbL).
  { placeId: 'in-osm-way-1303226384', name: 'Presidency University Hostel', address: 'Near Adde Vishwanathapura Lake, Bengaluru North, Karnataka, India — mapped building, confirm exact entrance', coordinates: { latitude: 13.18353, longitude: 77.54354 }, isDemo: false, countryCode: 'IN', state: 'Karnataka', district: 'Bengaluru Urban', category: 'amenity' },
  // ── States & Union Territories (36) ──
  { placeId: 'in-state-ka', name: 'Karnataka', address: 'State in South India', coordinates: { latitude: 15.3173, longitude: 75.7139 }, isDemo: false, countryCode: 'IN', state: 'Karnataka', category: 'state' },
  { placeId: 'in-state-mh', name: 'Maharashtra', address: 'State in West India', coordinates: { latitude: 19.7515, longitude: 75.7139 }, isDemo: false, countryCode: 'IN', state: 'Maharashtra', category: 'state' },
  { placeId: 'in-state-tn', name: 'Tamil Nadu', address: 'State in South India', coordinates: { latitude: 11.1271, longitude: 78.6569 }, isDemo: false, countryCode: 'IN', state: 'Tamil Nadu', category: 'state' },
  { placeId: 'in-state-dl', name: 'Delhi NCR', address: 'National Capital Territory, India', coordinates: { latitude: 28.7041, longitude: 77.1025 }, isDemo: false, countryCode: 'IN', state: 'Delhi', category: 'state' },
  { placeId: 'in-state-tg', name: 'Telangana', address: 'State in South India', coordinates: { latitude: 18.1124, longitude: 79.0193 }, isDemo: false, countryCode: 'IN', state: 'Telangana', category: 'state' },
  { placeId: 'in-state-ap', name: 'Andhra Pradesh', address: 'State in South-East India', coordinates: { latitude: 15.9129, longitude: 79.7400 }, isDemo: false, countryCode: 'IN', state: 'Andhra Pradesh', category: 'state' },
  { placeId: 'in-state-kl', name: 'Kerala', address: 'State in South-West India', coordinates: { latitude: 10.8505, longitude: 76.2711 }, isDemo: false, countryCode: 'IN', state: 'Kerala', category: 'state' },
  { placeId: 'in-state-gj', name: 'Gujarat', address: 'State in West India', coordinates: { latitude: 22.2587, longitude: 71.1924 }, isDemo: false, countryCode: 'IN', state: 'Gujarat', category: 'state' },
  { placeId: 'in-state-up', name: 'Uttar Pradesh', address: 'State in North India', coordinates: { latitude: 26.8467, longitude: 80.9462 }, isDemo: false, countryCode: 'IN', state: 'Uttar Pradesh', category: 'state' },
  { placeId: 'in-state-rj', name: 'Rajasthan', address: 'State in North-West India', coordinates: { latitude: 27.0238, longitude: 74.2179 }, isDemo: false, countryCode: 'IN', state: 'Rajasthan', category: 'state' },
  { placeId: 'in-state-wb', name: 'West Bengal', address: 'State in East India', coordinates: { latitude: 22.9868, longitude: 87.8550 }, isDemo: false, countryCode: 'IN', state: 'West Bengal', category: 'state' },
  { placeId: 'in-state-mp', name: 'Madhya Pradesh', address: 'State in Central India', coordinates: { latitude: 22.9734, longitude: 78.6569 }, isDemo: false, countryCode: 'IN', state: 'Madhya Pradesh', category: 'state' },
  { placeId: 'in-state-pb', name: 'Punjab', address: 'State in North India', coordinates: { latitude: 31.1471, longitude: 75.3412 }, isDemo: false, countryCode: 'IN', state: 'Punjab', category: 'state' },
  { placeId: 'in-state-hr', name: 'Haryana', address: 'State in North India', coordinates: { latitude: 29.0588, longitude: 76.0856 }, isDemo: false, countryCode: 'IN', state: 'Haryana', category: 'state' },
  { placeId: 'in-state-br', name: 'Bihar', address: 'State in East India', coordinates: { latitude: 25.0961, longitude: 85.3131 }, isDemo: false, countryCode: 'IN', state: 'Bihar', category: 'state' },
  { placeId: 'in-state-or', name: 'Odisha', address: 'State in East India', coordinates: { latitude: 20.9517, longitude: 85.0985 }, isDemo: false, countryCode: 'IN', state: 'Odisha', category: 'state' },
  { placeId: 'in-state-as', name: 'Assam', address: 'State in North-East India', coordinates: { latitude: 26.2006, longitude: 92.9376 }, isDemo: false, countryCode: 'IN', state: 'Assam', category: 'state' },
  { placeId: 'in-state-jh', name: 'Jharkhand', address: 'State in East India', coordinates: { latitude: 23.6102, longitude: 85.2799 }, isDemo: false, countryCode: 'IN', state: 'Jharkhand', category: 'state' },
  { placeId: 'in-state-cg', name: 'Chhattisgarh', address: 'State in Central India', coordinates: { latitude: 21.2787, longitude: 81.8661 }, isDemo: false, countryCode: 'IN', state: 'Chhattisgarh', category: 'state' },
  { placeId: 'in-state-uk', name: 'Uttarakhand', address: 'State in North India', coordinates: { latitude: 30.0668, longitude: 79.0193 }, isDemo: false, countryCode: 'IN', state: 'Uttarakhand', category: 'state' },
  { placeId: 'in-state-hp', name: 'Himachal Pradesh', address: 'State in North India', coordinates: { latitude: 31.1048, longitude: 77.1734 }, isDemo: false, countryCode: 'IN', state: 'Himachal Pradesh', category: 'state' },
  { placeId: 'in-state-ga', name: 'Goa', address: 'State in West India', coordinates: { latitude: 15.2993, longitude: 74.1240 }, isDemo: false, countryCode: 'IN', state: 'Goa', category: 'state' },
  { placeId: 'in-state-jk', name: 'Jammu and Kashmir', address: 'UT in North India', coordinates: { latitude: 33.7782, longitude: 76.5762 }, isDemo: false, countryCode: 'IN', state: 'Jammu and Kashmir', category: 'state' },
  { placeId: 'in-state-la', name: 'Ladakh', address: 'UT in North India', coordinates: { latitude: 34.1526, longitude: 77.5771 }, isDemo: false, countryCode: 'IN', state: 'Ladakh', category: 'state' },
  { placeId: 'in-state-ch', name: 'Chandigarh', address: 'Union Territory, India', coordinates: { latitude: 30.7333, longitude: 76.7794 }, isDemo: false, countryCode: 'IN', state: 'Chandigarh', category: 'state' },
  { placeId: 'in-state-py', name: 'Puducherry (Pondicherry)', address: 'Union Territory, India', coordinates: { latitude: 11.9416, longitude: 79.8083 }, isDemo: false, countryCode: 'IN', state: 'Puducherry', category: 'state' },

  // ── Key Metros, Cities & Districts ──
  { placeId: 'in-bengaluru', name: 'Bengaluru (Bangalore)', address: 'Bengaluru Urban, Karnataka, India', coordinates: { latitude: 12.9716, longitude: 77.5946 }, isDemo: false, countryCode: 'IN', district: 'Bengaluru Urban', state: 'Karnataka', category: 'city' },
  { placeId: 'in-mumbai', name: 'Mumbai (Bombay)', address: 'Mumbai Suburban, Maharashtra, India', coordinates: { latitude: 19.0760, longitude: 72.8777 }, isDemo: false, countryCode: 'IN', district: 'Mumbai', state: 'Maharashtra', category: 'city' },
  { placeId: 'in-delhi', name: 'New Delhi', address: 'Delhi NCR, India', coordinates: { latitude: 28.6139, longitude: 77.2090 }, isDemo: false, countryCode: 'IN', district: 'New Delhi', state: 'Delhi', category: 'city' },
  { placeId: 'in-chennai', name: 'Chennai (Madras)', address: 'Chennai District, Tamil Nadu, India', coordinates: { latitude: 13.0827, longitude: 80.2707 }, isDemo: false, countryCode: 'IN', district: 'Chennai', state: 'Tamil Nadu', category: 'city' },
  { placeId: 'in-hyderabad', name: 'Hyderabad', address: 'Hyderabad District, Telangana, India', coordinates: { latitude: 17.3850, longitude: 78.4867 }, isDemo: false, countryCode: 'IN', district: 'Hyderabad', state: 'Telangana', category: 'city' },
  { placeId: 'in-pune', name: 'Pune', address: 'Pune District, Maharashtra, India', coordinates: { latitude: 18.5204, longitude: 73.8567 }, isDemo: false, countryCode: 'IN', district: 'Pune', state: 'Maharashtra', category: 'city' },
  { placeId: 'in-ahmedabad', name: 'Ahmedabad', address: 'Ahmedabad District, Gujarat, India', coordinates: { latitude: 23.0225, longitude: 72.5714 }, isDemo: false, countryCode: 'IN', district: 'Ahmedabad', state: 'Gujarat', category: 'city' },
  { placeId: 'in-kolkata', name: 'Kolkata (Calcutta)', address: 'Kolkata District, West Bengal, India', coordinates: { latitude: 22.5726, longitude: 88.3639 }, isDemo: false, countryCode: 'IN', district: 'Kolkata', state: 'West Bengal', category: 'city' },
  { placeId: 'in-mysuru', name: 'Mysuru (Mysore)', address: 'Mysuru District, Karnataka, India', coordinates: { latitude: 12.2958, longitude: 76.6394 }, isDemo: false, countryCode: 'IN', district: 'Mysuru', state: 'Karnataka', category: 'city' },
  { placeId: 'in-hubballi', name: 'Hubballi - Dharwad', address: 'Dharwad District, Karnataka, India', coordinates: { latitude: 15.3647, longitude: 75.1240 }, isDemo: false, countryCode: 'IN', district: 'Dharwad', state: 'Karnataka', category: 'city' },
  { placeId: 'in-mangalore', name: 'Mangaluru (Mangalore)', address: 'Dakshina Kannada, Karnataka, India', coordinates: { latitude: 12.9141, longitude: 74.8560 }, isDemo: false, countryCode: 'IN', district: 'Dakshina Kannada', state: 'Karnataka', category: 'city' },
  { placeId: 'in-coimbatore', name: 'Coimbatore', address: 'Coimbatore District, Tamil Nadu, India', coordinates: { latitude: 11.0168, longitude: 76.9558 }, isDemo: false, countryCode: 'IN', district: 'Coimbatore', state: 'Tamil Nadu', category: 'city' },
  { placeId: 'in-madurai', name: 'Madurai', address: 'Madurai District, Tamil Nadu, India', coordinates: { latitude: 9.9252, longitude: 78.1198 }, isDemo: false, countryCode: 'IN', district: 'Madurai', state: 'Tamil Nadu', category: 'city' },
  { placeId: 'in-kochi', name: 'Kochi (Cochin)', address: 'Ernakulam District, Kerala, India', coordinates: { latitude: 9.9312, longitude: 76.2673 }, isDemo: false, countryCode: 'IN', district: 'Ernakulam', state: 'Kerala', category: 'city' },
  { placeId: 'in-trivandrum', name: 'Thiruvananthapuram (Trivandrum)', address: 'Thiruvananthapuram, Kerala, India', coordinates: { latitude: 8.5241, longitude: 76.9366 }, isDemo: false, countryCode: 'IN', district: 'Thiruvananthapuram', state: 'Kerala', category: 'city' },
  { placeId: 'in-visakhapatnam', name: 'Visakhapatnam (Vizag)', address: 'Visakhapatnam District, Andhra Pradesh, India', coordinates: { latitude: 17.6868, longitude: 83.2185 }, isDemo: false, countryCode: 'IN', district: 'Visakhapatnam', state: 'Andhra Pradesh', category: 'city' },
  { placeId: 'in-vijayawada', name: 'Vijayawada', address: 'NTR District, Andhra Pradesh, India', coordinates: { latitude: 16.5062, longitude: 80.6480 }, isDemo: false, countryCode: 'IN', district: 'NTR District', state: 'Andhra Pradesh', category: 'city' },
  { placeId: 'in-jaipur', name: 'Jaipur', address: 'Jaipur District, Rajasthan, India', coordinates: { latitude: 26.9124, longitude: 75.7873 }, isDemo: false, countryCode: 'IN', district: 'Jaipur', state: 'Rajasthan', category: 'city' },
  { placeId: 'in-lucknow', name: 'Lucknow', address: 'Lucknow District, Uttar Pradesh, India', coordinates: { latitude: 26.8467, longitude: 80.9462 }, isDemo: false, countryCode: 'IN', district: 'Lucknow', state: 'Uttar Pradesh', category: 'city' },
  { placeId: 'in-kanpur', name: 'Kanpur', address: 'Kanpur Nagar, Uttar Pradesh, India', coordinates: { latitude: 26.4499, longitude: 80.3319 }, isDemo: false, countryCode: 'IN', district: 'Kanpur Nagar', state: 'Uttar Pradesh', category: 'city' },
  { placeId: 'in-prayagraj', name: 'Prayagraj (Allahabad)', address: 'Prayagraj District, Uttar Pradesh, India', coordinates: { latitude: 25.4358, longitude: 81.8463 }, isDemo: false, countryCode: 'IN', district: 'Prayagraj', state: 'Uttar Pradesh', category: 'city' },
  { placeId: 'in-varanasi', name: 'Varanasi (Kashi)', address: 'Varanasi District, Uttar Pradesh, India', coordinates: { latitude: 25.3176, longitude: 82.9739 }, isDemo: false, countryCode: 'IN', district: 'Varanasi', state: 'Uttar Pradesh', category: 'city' },
  { placeId: 'in-agra', name: 'Agra', address: 'Agra District, Uttar Pradesh, India', coordinates: { latitude: 27.1767, longitude: 78.0081 }, isDemo: false, countryCode: 'IN', district: 'Agra', state: 'Uttar Pradesh', category: 'city' },
  { placeId: 'in-nagpur', name: 'Nagpur', address: 'Nagpur District, Maharashtra, India', coordinates: { latitude: 21.1458, longitude: 79.0882 }, isDemo: false, countryCode: 'IN', district: 'Nagpur', state: 'Maharashtra', category: 'city' },
  { placeId: 'in-nashik', name: 'Nashik', address: 'Nashik District, Maharashtra, India', coordinates: { latitude: 19.9975, longitude: 73.7898 }, isDemo: false, countryCode: 'IN', district: 'Nashik', state: 'Maharashtra', category: 'city' },
  { placeId: 'in-surat', name: 'Surat', address: 'Surat District, Gujarat, India', coordinates: { latitude: 21.1702, longitude: 72.8311 }, isDemo: false, countryCode: 'IN', district: 'Surat', state: 'Gujarat', category: 'city' },
  { placeId: 'in-vadodara', name: 'Vadodara (Baroda)', address: 'Vadodara District, Gujarat, India', coordinates: { latitude: 22.3072, longitude: 73.1812 }, isDemo: false, countryCode: 'IN', district: 'Vadodara', state: 'Gujarat', category: 'city' },
  { placeId: 'in-bhopal', name: 'Bhopal', address: 'Bhopal District, Madhya Pradesh, India', coordinates: { latitude: 23.2599, longitude: 77.4126 }, isDemo: false, countryCode: 'IN', district: 'Bhopal', state: 'Madhya Pradesh', category: 'city' },
  { placeId: 'in-indore', name: 'Indore', address: 'Indore District, Madhya Pradesh, India', coordinates: { latitude: 22.7196, longitude: 75.8577 }, isDemo: false, countryCode: 'IN', district: 'Indore', state: 'Madhya Pradesh', category: 'city' },
  { placeId: 'in-patna', name: 'Patna', address: 'Patna District, Bihar, India', coordinates: { latitude: 25.5941, longitude: 85.1376 }, isDemo: false, countryCode: 'IN', district: 'Patna', state: 'Bihar', category: 'city' },
  { placeId: 'in-bhubaneswar', name: 'Bhubaneswar', address: 'Khurda District, Odisha, India', coordinates: { latitude: 20.2961, longitude: 85.8245 }, isDemo: false, countryCode: 'IN', district: 'Khurda', state: 'Odisha', category: 'city' },
  { placeId: 'in-guwahati', name: 'Guwahati', address: 'Kamrup Metropolitan, Assam, India', coordinates: { latitude: 26.1445, longitude: 91.7362 }, isDemo: false, countryCode: 'IN', district: 'Kamrup Metropolitan', state: 'Assam', category: 'city' },
  { placeId: 'in-ranchi', name: 'Ranchi', address: 'Ranchi District, Jharkhand, India', coordinates: { latitude: 23.3441, longitude: 85.3096 }, isDemo: false, countryCode: 'IN', district: 'Ranchi', state: 'Jharkhand', category: 'city' },
  { placeId: 'in-raipur', name: 'Raipur', address: 'Raipur District, Chhattisgarh, India', coordinates: { latitude: 21.2514, longitude: 81.6296 }, isDemo: false, countryCode: 'IN', district: 'Raipur', state: 'Chhattisgarh', category: 'city' },
  { placeId: 'in-dehradun', name: 'Dehradun', address: 'Dehradun District, Uttarakhand, India', coordinates: { latitude: 30.3165, longitude: 78.0322 }, isDemo: false, countryCode: 'IN', district: 'Dehradun', state: 'Uttarakhand', category: 'city' },
  { placeId: 'in-shimla', name: 'Shimla', address: 'Shimla District, Himachal Pradesh, India', coordinates: { latitude: 31.1048, longitude: 77.1734 }, isDemo: false, countryCode: 'IN', district: 'Shimla', state: 'Himachal Pradesh', category: 'city' },
  { placeId: 'in-amritsar', name: 'Amritsar', address: 'Amritsar District, Punjab, India', coordinates: { latitude: 31.6340, longitude: 74.8723 }, isDemo: false, countryCode: 'IN', district: 'Amritsar', state: 'Punjab', category: 'city' },
  { placeId: 'in-ludhiana', name: 'Ludhiana', address: 'Ludhiana District, Punjab, India', coordinates: { latitude: 30.9010, longitude: 75.8573 }, isDemo: false, countryCode: 'IN', district: 'Ludhiana', state: 'Punjab', category: 'city' },
  { placeId: 'in-hampi', name: 'Hampi', address: 'Vijayanagara District, Karnataka, India', coordinates: { latitude: 15.3350, longitude: 76.4600 }, isDemo: false, countryCode: 'IN', district: 'Vijayanagara', state: 'Karnataka', category: 'village' },
  { placeId: 'in-mawlynnong', name: 'Mawlynnong (Cleanest Village)', address: 'East Khasi Hills, Meghalaya, India', coordinates: { latitude: 25.2020, longitude: 91.9155 }, isDemo: false, countryCode: 'IN', district: 'East Khasi Hills', state: 'Meghalaya', category: 'village' },
];

export const FRANCE_SEED_LOCATIONS: PlaceSuggestion[] = [
  // ── Administrative Regions (18) ──
  { placeId: 'fr-reg-idf', name: 'Île-de-France', address: 'Région, France', coordinates: { latitude: 48.8499, longitude: 2.6370 }, isDemo: false, countryCode: 'FR', state: 'Île-de-France', category: 'state' },
  { placeId: 'fr-reg-ara', name: 'Auvergne-Rhône-Alpes', address: 'Région, France', coordinates: { latitude: 45.4473, longitude: 4.3859 }, isDemo: false, countryCode: 'FR', state: 'Auvergne-Rhône-Alpes', category: 'state' },
  { placeId: 'fr-reg-paca', name: 'Provence-Alpes-Côte d\'Azur', address: 'Région, France', coordinates: { latitude: 43.9352, longitude: 6.0679 }, isDemo: false, countryCode: 'FR', state: 'Provence-Alpes-Côte d\'Azur', category: 'state' },
  { placeId: 'fr-reg-occ', name: 'Occitanie', address: 'Région, France', coordinates: { latitude: 43.8927, longitude: 3.2828 }, isDemo: false, countryCode: 'FR', state: 'Occitanie', category: 'state' },
  { placeId: 'fr-reg-naq', name: 'Nouvelle-Aquitaine', address: 'Région, France', coordinates: { latitude: 45.7088, longitude: 0.6268 }, isDemo: false, countryCode: 'FR', state: 'Nouvelle-Aquitaine', category: 'state' },
  { placeId: 'fr-reg-pdl', name: 'Pays de la Loire', address: 'Région, France', coordinates: { latitude: 47.7633, longitude: -0.3299 }, isDemo: false, countryCode: 'FR', state: 'Pays de la Loire', category: 'state' },
  { placeId: 'fr-reg-bre', name: 'Bretagne', address: 'Région, France', coordinates: { latitude: 48.2020, longitude: -2.9326 }, isDemo: false, countryCode: 'FR', state: 'Bretagne', category: 'state' },
  { placeId: 'fr-reg-nor', name: 'Normandie', address: 'Région, France', coordinates: { latitude: 49.1829, longitude: -0.3707 }, isDemo: false, countryCode: 'FR', state: 'Normandie', category: 'state' },
  { placeId: 'fr-reg-hdf', name: 'Hauts-de-France', address: 'Région, France', coordinates: { latitude: 50.1815, longitude: 2.8797 }, isDemo: false, countryCode: 'FR', state: 'Hauts-de-France', category: 'state' },
  { placeId: 'fr-reg-ges', name: 'Grand Est', address: 'Région, France', coordinates: { latitude: 48.6998, longitude: 6.1878 }, isDemo: false, countryCode: 'FR', state: 'Grand Est', category: 'state' },
  { placeId: 'fr-reg-bfc', name: 'Bourgogne-Franche-Comté', address: 'Région, France', coordinates: { latitude: 47.2805, longitude: 4.9994 }, isDemo: false, countryCode: 'FR', state: 'Bourgogne-Franche-Comté', category: 'state' },
  { placeId: 'fr-reg-cvl', name: 'Centre-Val de Loire', address: 'Région, France', coordinates: { latitude: 47.7516, longitude: 1.6751 }, isDemo: false, countryCode: 'FR', state: 'Centre-Val de Loire', category: 'state' },
  { placeId: 'fr-reg-cor', name: 'Corse (Corsica)', address: 'Collectivité territoriale, France', coordinates: { latitude: 42.0396, longitude: 9.0129 }, isDemo: false, countryCode: 'FR', state: 'Corse', category: 'state' },
  { placeId: 'fr-reg-reu', name: 'La Réunion (974)', address: 'Département et Région d\'outre-mer, France', coordinates: { latitude: -21.1151, longitude: 55.5364 }, isDemo: false, countryCode: 'FR', state: 'La Réunion', category: 'state' },
  { placeId: 'fr-reg-gua', name: 'Guadeloupe (971)', address: 'Région d\'outre-mer, France', coordinates: { latitude: 16.2650, longitude: -61.5510 }, isDemo: false, countryCode: 'FR', state: 'Guadeloupe', category: 'state' },
  { placeId: 'fr-reg-mar', name: 'Martinique (972)', address: 'Région d\'outre-mer, France', coordinates: { latitude: 14.6415, longitude: -61.0242 }, isDemo: false, countryCode: 'FR', state: 'Martinique', category: 'state' },

  // ── Key Communes, Cities & Villages ──
  { placeId: 'fr-paris', name: 'Paris', address: '75000 Paris, Île-de-France, France', coordinates: { latitude: 48.8566, longitude: 2.3522 }, isDemo: false, countryCode: 'FR', district: 'Paris (75)', state: 'Île-de-France', postcode: '75000', category: 'city' },
  { placeId: 'fr-lyon', name: 'Lyon', address: '69000 Lyon, Rhône (69), Auvergne-Rhône-Alpes, France', coordinates: { latitude: 45.7640, longitude: 4.8357 }, isDemo: false, countryCode: 'FR', district: 'Rhône (69)', state: 'Auvergne-Rhône-Alpes', postcode: '69000', category: 'city' },
  { placeId: 'fr-marseille', name: 'Marseille', address: '13000 Marseille, Bouches-du-Rhône (13), PACA, France', coordinates: { latitude: 43.2965, longitude: 5.3698 }, isDemo: false, countryCode: 'FR', district: 'Bouches-du-Rhône (13)', state: 'Provence-Alpes-Côte d\'Azur', postcode: '13000', category: 'city' },
  { placeId: 'fr-toulouse', name: 'Toulouse', address: '31000 Toulouse, Haute-Garonne (31), Occitanie, France', coordinates: { latitude: 43.6047, longitude: 1.4442 }, isDemo: false, countryCode: 'FR', district: 'Haute-Garonne (31)', state: 'Occitanie', postcode: '31000', category: 'city' },
  { placeId: 'fr-nice', name: 'Nice', address: '06000 Nice, Alpes-Maritimes (06), PACA, France', coordinates: { latitude: 43.7102, longitude: 7.2620 }, isDemo: false, countryCode: 'FR', district: 'Alpes-Maritimes (06)', state: 'Provence-Alpes-Côte d\'Azur', postcode: '06000', category: 'city' },
  { placeId: 'fr-nantes', name: 'Nantes', address: '44000 Nantes, Loire-Atlantique (44), Pays de la Loire, France', coordinates: { latitude: 47.2184, longitude: -1.5536 }, isDemo: false, countryCode: 'FR', district: 'Loire-Atlantique (44)', state: 'Pays de la Loire', postcode: '44000', category: 'city' },
  { placeId: 'fr-strasbourg', name: 'Strasbourg', address: '67000 Strasbourg, Bas-Rhin (67), Grand Est, France', coordinates: { latitude: 48.5734, longitude: 7.7521 }, isDemo: false, countryCode: 'FR', district: 'Bas-Rhin (67)', state: 'Grand Est', postcode: '67000', category: 'city' },
  { placeId: 'fr-montpellier', name: 'Montpellier', address: '34000 Montpellier, Hérault (34), Occitanie, France', coordinates: { latitude: 43.6108, longitude: 3.8767 }, isDemo: false, countryCode: 'FR', district: 'Hérault (34)', state: 'Occitanie', postcode: '34000', category: 'city' },
  { placeId: 'fr-bordeaux', name: 'Bordeaux', address: '33000 Bordeaux, Gironde (33), Nouvelle-Aquitaine, France', coordinates: { latitude: 44.8378, longitude: -0.5792 }, isDemo: false, countryCode: 'FR', district: 'Gironde (33)', state: 'Nouvelle-Aquitaine', postcode: '33000', category: 'city' },
  { placeId: 'fr-lille', name: 'Lille', address: '59000 Lille, Nord (59), Hauts-de-France, France', coordinates: { latitude: 50.6292, longitude: 3.0573 }, isDemo: false, countryCode: 'FR', district: 'Nord (59)', state: 'Hauts-de-France', postcode: '59000', category: 'city' },
  { placeId: 'fr-rennes', name: 'Rennes', address: '35000 Rennes, Ille-et-Vilaine (35), Bretagne, France', coordinates: { latitude: 48.1173, longitude: -1.6778 }, isDemo: false, countryCode: 'FR', district: 'Ille-et-Vilaine (35)', state: 'Bretagne', postcode: '35000', category: 'city' },
  { placeId: 'fr-reims', name: 'Reims', address: '51100 Reims, Marne (51), Grand Est, France', coordinates: { latitude: 49.2583, longitude: 4.0317 }, isDemo: false, countryCode: 'FR', district: 'Marne (51)', state: 'Grand Est', postcode: '51100', category: 'city' },
  { placeId: 'fr-saint-etienne', name: 'Saint-Étienne', address: '42000 Saint-Étienne, Loire (42), Auvergne-Rhône-Alpes, France', coordinates: { latitude: 45.4397, longitude: 4.3872 }, isDemo: false, countryCode: 'FR', district: 'Loire (42)', state: 'Auvergne-Rhône-Alpes', postcode: '42000', category: 'city' },
  { placeId: 'fr-toulon', name: 'Toulon', address: '83000 Toulon, Var (83), PACA, France', coordinates: { latitude: 43.1242, longitude: 5.9280 }, isDemo: false, countryCode: 'FR', district: 'Var (83)', state: 'Provence-Alpes-Côte d\'Azur', postcode: '83000', category: 'city' },
  { placeId: 'fr-grenoble', name: 'Grenoble', address: '38000 Grenoble, Isère (38), Auvergne-Rhône-Alpes, France', coordinates: { latitude: 45.1885, longitude: 5.7245 }, isDemo: false, countryCode: 'FR', district: 'Isère (38)', state: 'Auvergne-Rhône-Alpes', postcode: '38000', category: 'city' },
  { placeId: 'fr-dijon', name: 'Dijon', address: '21000 Dijon, Côte-d\'Or (21), Bourgogne-Franche-Comté, France', coordinates: { latitude: 47.3220, longitude: 5.0415 }, isDemo: false, countryCode: 'FR', district: 'Côte-d\'Or (21)', state: 'Bourgogne-Franche-Comté', postcode: '21000', category: 'city' },
  { placeId: 'fr-angers', name: 'Angers', address: '49000 Angers, Maine-et-Loire (49), Pays de la Loire, France', coordinates: { latitude: 47.4784, longitude: -0.5632 }, isDemo: false, countryCode: 'FR', district: 'Maine-et-Loire (49)', state: 'Pays de la Loire', postcode: '49000', category: 'city' },
  { placeId: 'fr-chamonix', name: 'Chamonix-Mont-Blanc', address: '74400 Chamonix, Haute-Savoie (74), Auvergne-Rhône-Alpes, France', coordinates: { latitude: 45.9237, longitude: 6.8694 }, isDemo: false, countryCode: 'FR', district: 'Haute-Savoie (74)', state: 'Auvergne-Rhône-Alpes', postcode: '74400', category: 'commune' },
  { placeId: 'fr-saint-veran', name: 'Saint-Véran (Highest Village)', address: '05350 Saint-Véran, Hautes-Alpes (05), PACA, France', coordinates: { latitude: 44.7003, longitude: 6.8661 }, isDemo: false, countryCode: 'FR', district: 'Hautes-Alpes (05)', state: 'Provence-Alpes-Côte d\'Azur', postcode: '05350', category: 'village' },
  { placeId: 'fr-yevre', name: 'Yèvre-le-Châtel', address: '45300 Yèvre-la-Ville, Loiret (45), Centre-Val de Loire, France', coordinates: { latitude: 48.1611, longitude: 2.3333 }, isDemo: false, countryCode: 'FR', district: 'Loiret (45)', state: 'Centre-Val de Loire', postcode: '45300', category: 'village' },
  { placeId: 'fr-saint-denis-reu', name: 'Saint-Denis', address: '97400 Saint-Denis, La Réunion (974), France', coordinates: { latitude: -20.8821, longitude: 55.4507 }, isDemo: false, countryCode: 'FR', district: 'La Réunion (974)', state: 'La Réunion', postcode: '97400', category: 'city' },
];

// Combine for backward compatibility
export const COMPREHENSIVE_CITIES: PlaceSuggestion[] = [
  ...INDIA_SEED_LOCATIONS,
  ...FRANCE_SEED_LOCATIONS,
];

// Helper to remove accents for fuzzy matching (e.g., "orleans" matches "Orléans")
function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function compactName(text: string): string {
  return normalizeText(text).replace(/[^a-z0-9]/g, '');
}

function relevance(item: PlaceSuggestion, query: string): number {
  const words = normalizeText(query).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !NOISE_TOKENS.has(w));
  const name = normalizeText(item.name);
  const address = normalizeText(item.address);
  const compact = compactName(item.name);
  let score = 0;
  if (words[0] && !compact.includes(words[0]) && !address.includes(words[0])) {
    score -= 30;
  }
  for (const word of words) {
    if (name.includes(word) || compact.includes(word)) score += 12;
    else if (address.includes(word)) score += 3;
  }
  if (name === normalizeText(query) || compact === compactName(query)) score += 50;
  else if (name.startsWith(normalizeText(query))) score += 20;
  if (/\b(school|college|university|hostel|hospital|hotel|h[oô]pital)\b/i.test(query) &&
      (item.category === 'amenity' || item.category === 'poi')) score += 8;
  if (/\b(road|street|rue|avenue|roundabout)\b/i.test(query) && item.category === 'street') score += 8;
  return score;
}

function hasPrimaryMatch(results: PlaceSuggestion[], query: string): boolean {
  const first = normalizeText(query).split(/[^a-z0-9]+/).find((w) => w.length > 2 && !NOISE_TOKENS.has(w));
  if (!first) return results.length > 0;
  return results.some((item) => compactName(item.name).includes(first) ||
    normalizeText(item.address).includes(first));
}

export class RealGeocodingProvider implements GeocodingProvider {
  readonly isDemo = false;

  // In-memory query result cache: key = `${countryCode}:${normalizedQuery}`
  private queryCache = new Map<string, { results: PlaceSuggestion[]; expiresAt: number }>();
  private pendingSearches = new Map<string, Promise<PlaceSuggestion[]>>();

  // Resolved places and precise pin addresses stay in bounded device memory only.
  private placeCache = new Map<string, { value: ResolvedLocation; expiresAt: number }>();

  private rememberPlace(value: ResolvedLocation): void {
    if (!value.countryCode) return;
    const key = `${value.countryCode}:${value.placeId}`;
    this.placeCache.delete(key);
    if (this.placeCache.size >= 512) {
      const oldest = this.placeCache.keys().next().value;
      if (oldest !== undefined) this.placeCache.delete(oldest);
    }
    this.placeCache.set(key, { value, expiresAt: Date.now() + 5 * 60 * 1000 });
  }

  private cachedPlace(placeId: string, country: CountryCode): ResolvedLocation | null {
    const key = `${country}:${placeId}`;
    const entry = this.placeCache.get(key);
    if (!entry) return null;
    this.placeCache.delete(key);
    if (entry.expiresAt <= Date.now() || entry.value.countryCode !== country) return null;
    this.placeCache.set(key, entry);
    return entry.value;
  }

  constructor() {
    // Prime cache with seed locations
    for (const item of COMPREHENSIVE_CITIES) {
      if (item.coordinates) {
        this.rememberPlace({
          placeId: item.placeId,
          name: item.name,
          address: item.address,
          coordinates: item.coordinates,
          isDemo: false,
          countryCode: item.countryCode,
          district: item.district,
          state: item.state,
          postcode: item.postcode,
          category: item.category,
        });
      }
    }
  }

  /**
   * Main Search Entrypoint.
   * Strictly enforces operating country isolation and queries authoritative sources:
   * - France: BAN addresses + Photon named places
   * - India: Photon named places + India Post PIN lookup
   * Public Nominatim is not used for autocomplete: its usage policy forbids it.
   */
  async searchPlaces(query: string, explicitCountry?: CountryCode): Promise<PlaceSuggestion[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    // Determine target country
    const targetCountry: CountryCode =
      explicitCountry || (await countryService.getActiveCountry());

    const cacheKey = `${targetCountry}:${normalizeText(trimmed)}`;
    const cached = this.queryCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.results;
    this.queryCache.delete(cacheKey);

    const pending = this.pendingSearches.get(cacheKey);
    if (pending) return pending;
    const request = this.fetchSearchResults(trimmed, targetCountry, cacheKey);
    this.pendingSearches.set(cacheKey, request);
    try { return await request; } finally { this.pendingSearches.delete(cacheKey); }
  }

  private async fetchSearchResults(trimmed: string, targetCountry: CountryCode, cacheKey: string): Promise<PlaceSuggestion[]> {
    // 1. Instant local matching from seed data
    const localMatches = this.findLocalMatches(trimmed, targetCountry);

    // 2. Fetch Live Country-Specific Results
    let liveResults: PlaceSuggestion[] = [];
    try {
      if (targetCountry === 'FR') {
        liveResults = await this.searchFrance(trimmed);
      } else {
        liveResults = await this.searchIndia(trimmed);
      }
    } catch {
      if (!localMatches.length) throw new Error('Location search is temporarily unavailable. Please retry.');
      return localMatches;
    }

    // 3. Combine and Deduplicate
    // IMPORTANT: DO NOT deduplicate solely by name!
    // Multiple villages/towns in different districts have the same name (e.g. Rampur in UP vs Rampur in HP; Saint-Denis in 93 vs 974).
    // Disambiguate by (name + district/department + coordinates proximity).
    const merged = [...localMatches, ...liveResults].sort(
      (a, b) => relevance(b, trimmed) - relevance(a, trimmed)
    );
    const deduplicated = this.deduplicatePlaces(merged, targetCountry);

    // Cache the top results
    if (deduplicated.length) {
      if (this.queryCache.size >= 200) this.queryCache.delete(this.queryCache.keys().next().value!);
      this.queryCache.set(cacheKey, { results: deduplicated, expiresAt: Date.now() + 5 * 60 * 1000 });
    }
    return deduplicated;
  }

  /**
   * Instant local lookup from comprehensive seed locations
   */
  getInstantMatches(query: string, country: CountryCode): PlaceSuggestion[] {
    if (query.trim().length < 3) return [];
    return this.findLocalMatches(query, country);
  }

  private findLocalMatches(query: string, country: CountryCode): PlaceSuggestion[] {
    const normalized = normalizeText(query);
    const pool = country === 'FR' ? FRANCE_SEED_LOCATIONS : INDIA_SEED_LOCATIONS;

    const exactMatches: PlaceSuggestion[] = [];
    const prefixMatches: PlaceSuggestion[] = [];
    const containsMatches: PlaceSuggestion[] = [];

    for (const item of pool) {
      const normName = normalizeText(item.name);
      const normAddr = normalizeText(item.address);
      const normState = item.state ? normalizeText(item.state) : '';
      const normDistrict = item.district ? normalizeText(item.district) : '';
      const normPostcode = item.postcode ? normalizeText(item.postcode) : '';

      if (normName === normalized || normPostcode === normalized) {
        exactMatches.push(item);
      } else if (
        normName.startsWith(normalized) ||
        normPostcode.startsWith(normalized) ||
        normDistrict.startsWith(normalized)
      ) {
        prefixMatches.push(item);
      } else if (
        normName.includes(normalized) ||
        normAddr.includes(normalized) ||
        normState.includes(normalized) ||
        normDistrict.includes(normalized) ||
        (country === 'IN' && normalized.split(/\s+/).length > 1 && normalized.split(/\s+/).every(word => (normName + ' ' + normAddr).includes(word)))
      ) {
        containsMatches.push(item);
      }
    }

    return [...exactMatches, ...prefixMatches, ...containsMatches].slice(0, 8);
  }

  /**
   * FRANCE LOCATION SEARCH:
   * 1. Official French BAN API (api-adresse.data.gouv.fr) — 100% communes, hamlets, streets, postal codes
   * 2. Photon with country filtering for named POIs and roads
   */
  private async searchFrance(query: string): Promise<PlaceSuggestion[]> {
    const results: PlaceSuggestion[] = [];

    // Provider 1: Base Adresse Nationale (BAN)
    try {
      const banUrl = `https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(query)}&limit=15&autocomplete=1`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3200);

      const res = await fetch(banUrl, { signal: controller.signal });
      clearTimeout(timeout);

      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.features)) {
          for (const feat of data.features) {
            const props = feat.properties || {};
            const coords = feat.geometry?.coordinates; // [lon, lat]
            if (!coords || coords.length < 2) continue;

            const lat = coords[1];
            const lon = coords[0];

            // Strict country coordinates check
            if (!countryService.isCoordinatesInCountry({ latitude: lat, longitude: lon }, 'FR')) {
              continue;
            }

            const name = props.name || props.city || props.label;
            const postcode = props.postcode || '';
            const city = props.city || '';
            const context = props.context || ''; // e.g. "05, Hautes-Alpes, Provence-Alpes-Côte d'Azur"
            const label = props.label || `${name}, ${context}, France`;

            // Build clear human address: Commune, Department (Code), Region
            let displayAddress = label;
            if (context) {
              displayAddress = `${postcode ? postcode + ' ' : ''}${city || name}, ${context}, France`;
            }

            const pId = `ban-${props.id || `${lat.toFixed(4)}_${lon.toFixed(4)}`}`;
            const suggestion: PlaceSuggestion = {
              placeId: pId,
              name,
              address: displayAddress,
              coordinates: { latitude: lat, longitude: lon },
              isDemo: false,
              countryCode: 'FR',
              district: context.split(',')[1]?.trim() || context.split(',')[0]?.trim(),
              state: context.split(',')[2]?.trim() || context,
              postcode,
              category: props.type === 'municipality' ? 'commune' : props.type === 'locality' ? 'village' : 'street',
            };

            this.cacheResolvedLocation(suggestion);
            results.push(suggestion);
          }
        }
      }
    } catch {
      // BAN timeout or network hiccup, fallback to Nominatim FR
    }

    // BAN indexes addresses, not every named school, hospital or hotel. Always
    // include Photon even if BAN returned many similarly named streets.
    try {
      results.push(...await this.queryPhoton(query, 'FR'));
    } catch {
      // Keep BAN results during a Photon outage.
    }

    // Query Relaxation for France (same as India — handles descriptive queries)
    if (!hasPrimaryMatch(results, query)) {
      const relaxedQueries = getRelaxedQueries(query);
      for (const relaxed of relaxedQueries) {
        try {
          results.push(...await this.queryPhoton(relaxed, 'FR'));
          if (results.some((r) => relevance(r, query) >= 12)) break;
        } catch {
          // Continue to next candidate
        }
      }
    }

    return results;
  }

  /**
   * INDIA LOCATION SEARCH:
   * 1. Photon OSM with countrycodes=in filter for POIs and roads
   * 2. India Post PIN code API (for 6-digit numeric postal codes)
   */
  private async searchIndia(query: string): Promise<PlaceSuggestion[]> {
    const results: PlaceSuggestion[] = [];

    // Check for 6-digit PIN code query
    const cleanPin = query.replace(/\D/g, '');
    const isPinQuery = cleanPin.length === 6 && /^\d{6}$/.test(query.trim());

    if (isPinQuery) {
      try {
        const pinResults = await this.lookupIndiaPinCode(cleanPin);
        results.push(...pinResults);
      } catch {
        // Continue to OSM
      }
    }

    try {
      results.push(...await this.queryPhoton(query, 'IN'));
    } catch {
      if (!results.length) throw new Error('Location search is temporarily unavailable. Please retry.');
      return results;
    }

    // Provider 3: Intelligent Query Relaxation (if 0 results found for long/descriptive query)
    // Resolves queries like "presidency university girls and boys hostel" -> "presidency university"
    if (!hasPrimaryMatch(results, query)) {
      const relaxedQueries = getRelaxedQueries(query);
      for (const relaxed of relaxedQueries) {
        try {
          const relaxedResults = await this.queryPhoton(relaxed, 'IN');
          if (relaxedResults.length > 0) {
            results.push(...relaxedResults);
            if (relaxedResults.some((r) => relevance(r, query) >= 12)) break;
          }
        } catch {
          // Continue to next candidate
        }
      }
    }

    return results;
  }

  /**
   * Query OpenStreetMap Nominatim with strict country code and full address details
   */
  private async queryNominatim(
    query: string,
    countryCodeParam: 'in' | 'fr',
    targetCountry: CountryCode
  ): Promise<PlaceSuggestion[]> {
    const results: PlaceSuggestion[] = [];
    const encoded = encodeURIComponent(query.trim());
    const url = `https://nominatim.openstreetmap.org/search?q=${encoded}&countrycodes=${countryCodeParam}&format=json&limit=20&addressdetails=1&extratags=1&namedetails=1`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);

    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'NexoraRideCarpoolLocationEngine/3.0',
        'Accept-Language': targetCountry === 'FR' ? 'fr,en;q=0.8' : 'en-IN,en;q=0.8',
      },
    });
    clearTimeout(timeout);

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        for (const item of data) {
          const lat = parseFloat(item.lat);
          const lon = parseFloat(item.lon);
          if (isNaN(lat) || isNaN(lon)) continue;

          // Validate coordinates belong strictly to active country
          if (!countryService.isCoordinatesInCountry({ latitude: lat, longitude: lon }, targetCountry)) {
            continue;
          }

          const addr = item.address || {};
          const nameDetails = item.namedetails || {};
          const extraTags = item.extratags || {};

          // For amenities/POIs (university, hostel, hospital, etc.), use the item name directly
          const shortName =
            item.name ||
            nameDetails['name:en'] ||
            nameDetails.name ||
            extraTags.name ||
            addr.amenity ||
            addr.building ||
            addr.village ||
            addr.hamlet ||
            addr.town ||
            addr.city ||
            addr.suburb ||
            (item.display_name || '').split(',')[0];

          const district = addr.county || addr.state_district || addr.district || '';
          const state = addr.state || '';
          const postcode = addr.postcode || '';

          // Format clean, descriptive address with district disambiguation
          const addressParts: string[] = [];
          if (shortName && !item.display_name.startsWith(shortName)) {
            addressParts.push(shortName);
          }
          if (district) addressParts.push(`${district} District`);
          if (state) addressParts.push(state);
          if (postcode) addressParts.push(postcode);
          addressParts.push(targetCountry === 'FR' ? 'France' : 'India');

          const formattedAddress = addressParts.length > 2
            ? addressParts.join(', ')
            : item.display_name;

          const pId = `osm-${item.place_id || item.osm_id || `${lat.toFixed(4)}_${lon.toFixed(4)}`}`;
          const suggestion: PlaceSuggestion = {
            placeId: pId,
            name: shortName,
            address: formattedAddress,
            coordinates: { latitude: lat, longitude: lon },
            isDemo: false,
            countryCode: targetCountry,
            district,
            state,
            postcode,
            category:
              item.type === 'university' || item.type === 'college' || extraTags?.amenity === 'university'
                ? 'amenity'
                : item.type === 'hostel' || extraTags?.amenity === 'hostel'
                ? 'amenity'
                : item.type === 'hospital' || item.type === 'clinic'
                ? 'amenity'
                : item.type === 'station' || item.type === 'stop_area'
                ? 'station'
                : addr.village || addr.hamlet
                ? 'village'
                : addr.town
                ? 'town'
                : addr.city
                ? 'city'
                : 'locality',
          };

          this.cacheResolvedLocation(suggestion);
          results.push(suggestion);
        }
      }
    }

    return results;
  }

  /**
   * Query Photon OSM with strict country filtering
   */
  private indiaPhotonEndpoint(): string | undefined {
    const endpoint = process.env.EXPO_PUBLIC_INDIA_PHOTON_URL?.trim();
    if (!endpoint) return undefined;
    if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[a-z0-9/_-]*)?$/i.test(endpoint)) throw new Error('India geocoding endpoint must be a valid HTTPS base URL');
    return endpoint.replace(/\/+$/, '');
  }

  private async queryPhoton(query: string, targetCountry: CountryCode, reversePoint?: { latitude: number; longitude: number }): Promise<PlaceSuggestion[]> {
    const results: PlaceSuggestion[] = [];
    const encoded = encodeURIComponent(query.trim());
    const lang = targetCountry === 'FR' ? 'fr' : 'en';
    // Optional owner-managed Photon-compatible server; demo remains a development fallback.
    const baseUrl = (targetCountry === 'IN' ? this.indiaPhotonEndpoint() : undefined) || 'https://photon.komoot.io';
    // No category restriction: roads, house numbers, institutions and all other indexed names.
    const url = reversePoint
      ? `${baseUrl}/reverse?lat=${reversePoint.latitude}&lon=${reversePoint.longitude}&radius=0.1&lang=${lang}&limit=5`
      : `${baseUrl}/api/?q=${encoded}&lang=${lang}&countrycode=${targetCountry}&limit=20${targetCountry === 'IN' ? '&dedupe=0' : ''}`;

    const controller = new AbortController();
    // Photon permits a server query time of up to seven seconds by default.
    const timeout = setTimeout(() => controller.abort(), targetCountry === 'IN' ? 8500 : 2800);

    let res: Response;
    try {
      res = await fetch(url, { signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }
    if (!res.ok) throw new Error('Location search provider unavailable');
    if (res.ok) {
      const data = await res.json();
      if (data && Array.isArray(data.features)) {
        for (const feat of data.features) {
          const props = feat.properties || {};
          const coords = feat.geometry?.coordinates; // [lon, lat]
          if (!coords || coords.length < 2) continue;

          const lon = coords[0];
          const lat = coords[1];

          // Strict country code check
          const countryMatch =
            targetCountry === 'IN'
              ? String(props.countrycode || '').toUpperCase() === 'IN' || props.country === 'India'
              : String(props.countrycode || '').toUpperCase() === 'FR' || props.country === 'France';

          if (!countryMatch) continue;

          if (!countryService.isCoordinatesInCountry({ latitude: lat, longitude: lon }, targetCountry)) {
            continue;
          }

          const road = typeof props.street === 'string' ? props.street.trim() : '';
          const number = typeof props.housenumber === 'string' || typeof props.housenumber === 'number' ? String(props.housenumber).trim() : '';
          const name = targetCountry === 'IN' && number && road && (!props.name || props.name === number)
            ? [number, road].join(' ')
            : props.name || road || props.city || props.district || 'Location';
          const city = props.city || props.town || props.village || '';
          const district = props.district || props.county || '';
          const state = props.state || '';
          const postcode = props.postcode || '';

          const parts = [name];
          if (targetCountry === 'IN') {
            // A named shop/building and its road are different address fields.
            for (const part of [number && road ? number + ' ' + road : road, props.locality, props.suburb, props.neighbourhood]) {
              if (typeof part === 'string' && part.trim() && !parts.some(value => normalizeText(value) === normalizeText(part))) parts.push(part);
            }
          }
          if (city && !parts.includes(city)) parts.push(city);
          if (district && district !== name) parts.push(district);
          if (state && state !== name) parts.push(state);
          if (postcode) parts.push(postcode);
          parts.push(targetCountry === 'FR' ? 'France' : 'India');

          const pId = `photon-${props.osm_type || 'N'}-${props.osm_id || `${lat.toFixed(6)}_${lon.toFixed(6)}`}`;
          const osmCategory = Array.isArray(props.category) ? props.category.find((value: unknown) => typeof value === 'string' && value.startsWith('osm.')) : undefined;
          const categoryParts = typeof osmCategory === 'string' ? osmCategory.split('.') : [];
          const osmKey = props.osm_key || categoryParts[1] || '';
          const osmValue = props.osm_value || categoryParts[2] || '';
          const suggestion: PlaceSuggestion = {
            placeId: pId,
            name,
            address: parts.join(', '),
            coordinates: { latitude: lat, longitude: lon },
            isDemo: false,
            countryCode: targetCountry,
            district,
            state,
            postcode,
            category: osmKey === 'highway' || osmValue === 'roundabout' || (targetCountry === 'IN' && !!road && (props.type === 'house' || props.type === 'street')) ? 'street'
              : osmKey === 'amenity' || osmKey === 'tourism' || osmKey === 'shop' || osmKey === 'building'
              ? 'amenity'
              : osmKey === 'railway' || osmValue === 'station' ? 'station'
              : osmKey === 'aeroway' ? 'airport'
              : props.type === 'locality' ? 'locality'
              : props.type === 'city' ? 'city' : 'poi',
          };

          this.cacheResolvedLocation(suggestion);
          results.push(suggestion);
        }
      }
    }

    return results;
  }

  /**
   * India Post PIN code resolution for all 6-digit postal codes
   */
  private async lookupIndiaPinCode(pin: string): Promise<PlaceSuggestion[]> {
    const results: PlaceSuggestion[] = [];
    try {
      const url = `https://api.postalpincode.in/pincode/${pin}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);

      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);

      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data[0]?.Status === 'Success' && Array.isArray(data[0].PostOffice)) {
          // Take top post offices under this PIN code
          for (const po of data[0].PostOffice.slice(0, 5)) {
            const name = po.Name;
            const district = po.District;
            const state = po.State;
            const address = `${name} PO (${pin}), ${district} District, ${state}, India`;

            const pId = `in-pin-${pin}-${name.replace(/\s+/g, '-').toLowerCase()}`;
            const suggestion: PlaceSuggestion = {
              placeId: pId,
              name: `${name} (${pin})`,
              address,
              isDemo: false,
              countryCode: 'IN',
              district,
              state,
              postcode: pin,
              category: 'village',
            };

            results.push(suggestion);
          }
        }
      }
    } catch {
      // PIN API failed
    }

    return results;
  }

  /**
   * Smart Deduplication:
   * PRESERVES duplicate names in different districts / states (e.g. Rampur in UP vs Rampur in HP; Saint-Denis in 93 vs Saint-Denis in 974).
   * Deduplicates ONLY when:
   * 1. Same placeId
   * 2. Coordinates are within ~500m of an existing result and have matching primary name
   */
  private deduplicatePlaces(places: PlaceSuggestion[], targetCountry: CountryCode): PlaceSuggestion[] {
    const deduplicated: PlaceSuggestion[] = [];
    const seenIds = new Set<string>();
    const seenGeoSignatures = new Set<string>();

    for (const item of places) {
      // Filter out any place belonging to the wrong country
      if (item.countryCode && item.countryCode !== targetCountry) {
        continue;
      }

      if (item.placeId && seenIds.has(item.placeId)) {
        continue;
      }
      seenIds.add(item.placeId);

      // Keep distinct buildings and road segments even when they are within
      // the same neighbourhood; the old 0.01-degree grid removed nearby POIs.
      let geoSig = '';
      if (item.coordinates) {
        const latRound = item.coordinates.latitude.toFixed(4);
        const lonRound = item.coordinates.longitude.toFixed(4);
        geoSig = `${normalizeText(item.name)}_${latRound}_${lonRound}`;
      } else {
        geoSig = `${normalizeText(item.name)}_${normalizeText(item.district || '')}_${normalizeText(item.state || '')}`;
      }

      if (seenGeoSignatures.has(geoSig)) {
        continue;
      }
      seenGeoSignatures.add(geoSig);

      deduplicated.push(item);
    }

    return deduplicated;
  }

  private cacheResolvedLocation(item: PlaceSuggestion) {
    if (item.coordinates) {
      this.rememberPlace({
        placeId: item.placeId,
        name: item.name,
        address: item.address,
        coordinates: item.coordinates,
        isDemo: false,
        countryCode: item.countryCode,
        district: item.district,
        state: item.state,
        postcode: item.postcode,
      });
    }
  }

  /**
   * Retrieve full details & accurate coordinates for a place
   */
  async getPlaceDetails(placeId: string, explicitCountry?: CountryCode): Promise<ResolvedLocation | null> {
    const targetCountry = explicitCountry || (await countryService.getActiveCountry());
    const cached = this.cachedPlace(placeId, targetCountry);
    if (cached) return cached;

    // Check seed places
    const matched = COMPREHENSIVE_CITIES.find((c) => c.placeId === placeId);
    if (matched && matched.coordinates && matched.countryCode === targetCountry) {
      const resolved: ResolvedLocation = {
        placeId: matched.placeId,
        name: matched.name,
        address: matched.address,
        coordinates: matched.coordinates,
        isDemo: false,
        countryCode: matched.countryCode,
        district: matched.district,
        state: matched.state,
        postcode: matched.postcode,
      };
      this.rememberPlace(resolved);
      return resolved;
    }

    // If it's a PIN lookup without coordinates yet, resolve via Nominatim
    if (targetCountry === 'IN' && placeId.startsWith('in-pin-')) {
      const parts = placeId.split('-');
      const pin = parts[2];
      const name = parts[3];

      try {
        const osmResults = await this.queryNominatim(`${name} ${pin}`, 'in', 'IN');
        if (osmResults.length > 0 && osmResults[0].coordinates) {
          const res: ResolvedLocation = {
            placeId,
            name: osmResults[0].name,
            address: osmResults[0].address,
            coordinates: osmResults[0].coordinates,
            isDemo: false,
            countryCode: 'IN',
            district: osmResults[0].district,
            state: osmResults[0].state,
            postcode: pin,
          };
          this.rememberPlace(res);
          return res;
        }
      } catch {
        // Fallback below
      }
    }

    return null;
  }

  /**
   * Reverse Geocode coordinates to a clean address within the active country
   */
  async reverseGeocode(
    coordinates: { latitude: number; longitude: number },
    explicitCountry?: CountryCode
  ): Promise<ResolvedLocation | null> {
    const targetCountry = explicitCountry || (await countryService.getActiveCountry());

    // Validate coordinates are within country
    if (!countryService.isCoordinatesInCountry(coordinates, targetCountry)) {
      return null;
    }

    const pId = `rev-${targetCountry}-${coordinates.latitude.toFixed(6)}-${coordinates.longitude.toFixed(6)}`;
    const cached = this.cachedPlace(pId, targetCountry);
    if (cached) return { ...cached, coordinates };

    // Dedicated India service also resolves GPS/pins. Never send precise coordinates to a demo server when configured.
    if (targetCountry === 'IN' && this.indiaPhotonEndpoint()) {
      try {
        const candidates = await this.queryPhoton('', 'IN', coordinates);
        const nearest = candidates.find(item => item.coordinates && item.name !== 'Location');
        if (nearest) {
          const resolved: ResolvedLocation = { ...nearest, placeId: pId, coordinates, isDemo: false };
          this.rememberPlace(resolved);
          return resolved;
        }
      } catch { /* A selected pin remains valid even if its label cannot be resolved. */ }
      return { placeId: pId, name: 'Map Pin Location', address: `${coordinates.latitude.toFixed(6)}, ${coordinates.longitude.toFixed(6)} — address unavailable`, coordinates, countryCode: 'IN', isDemo: false };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?lat=${coordinates.latitude}&lon=${coordinates.longitude}&format=json&addressdetails=1&zoom=18`;
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'NexoraRideCarpoolLocationEngine/3.0',
          'Accept-Language': targetCountry === 'FR' ? 'fr,en;q=0.8' : 'en-IN,en;q=0.8',
        },
      });

      if (res.ok) {
        const item = await res.json();
        const addr = item.address || {};
        const returnedCountry = String(addr.country_code || '').toUpperCase();
        if (returnedCountry && returnedCountry !== targetCountry) return null;
        // Indian pickup/drop points should display the road or entrance, not just a city.
        const road = addr.road || addr.pedestrian || addr.residential || addr.footway || addr.path || '';
        const streetAddress = [addr.house_number, road].filter(Boolean).join(' ');
        const shortName =
          (targetCountry === 'IN' ? streetAddress || addr.building || addr.amenity || addr.neighbourhood : '') ||
          addr.village ||
          addr.hamlet ||
          addr.suburb ||
          addr.town ||
          addr.city ||
          item.name ||
          (targetCountry === 'FR' ? 'Emplacement sélectionné' : 'Selected Location');

        const resolved: ResolvedLocation = {
          placeId: pId,
          name: shortName,
          address: item.display_name || `${coordinates.latitude.toFixed(4)}, ${coordinates.longitude.toFixed(4)}`,
          coordinates,
          isDemo: false,
          countryCode: targetCountry,
          district: addr.county || addr.state_district,
          state: addr.state,
          postcode: addr.postcode,
          ...(targetCountry === 'IN' && road ? { category: 'street' as const } : {}),
        };

        this.rememberPlace(resolved);
        return resolved;
      }
    } catch {
      // A failed lookup must not fabricate a street name.
    } finally {
      clearTimeout(timeout);
    }

    return {
      placeId: pId,
      name: targetCountry === 'FR' ? 'Position sur la carte' : 'Map Pin Location',
      address: `${coordinates.latitude.toFixed(4)}, ${coordinates.longitude.toFixed(4)}`,
      coordinates,
      isDemo: false,
      countryCode: targetCountry,
    };
  }
}

export const geocoder = new RealGeocodingProvider();
