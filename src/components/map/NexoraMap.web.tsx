/**
 * NEXORA RIDE — Country-Specific Interactive Web Map (OpenStreetMap + Leaflet Engine)
 *
 * Implements strict country-isolated map views:
 * - India: Centered on India (Nagpur reference), bound strictly to Indian national borders (6.5°-37.5°N, 68.0°-97.5°E)
 * - France: Centered on France, bound strictly to French territory (41.0°-51.5°N, -5.5°-10.0°E)
 * - Users only see their operating country map; panning to outside countries is constrained by maxBounds
 * - Interactive touch/mouse pan & zoom with Pickup & Destination markers and dashed polyline
 */

import React, { useMemo, useState, useEffect } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, borderRadius, shadows } from '@/theme/tokens';
import type { LatLng, RouteInfo } from '@/models/types';
import { countryService, type CountryCode, INDIA_CONFIG, FRANCE_CONFIG } from '@/services/countryService';

export interface NexoraMapProps {
  pickup?: LatLng | null;
  destination?: LatLng | null;
  routeInfo?: RouteInfo | null;
  pickupLabel?: string;
  destinationLabel?: string;
  onMapPress?: (coords: LatLng) => void;
  showCenterButton?: boolean;
  height?: number;
  loading?: boolean;
  countryCode?: CountryCode;
}

function safePopupLabel(str: string): string {
  const html = str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  return JSON.stringify('<b>' + html + '</b>').replace(/</g, '\\u003c');
}

export const NexoraMap: React.FC<NexoraMapProps> = ({
  pickup,
  destination,
  routeInfo,
  pickupLabel = 'Pickup',
  destinationLabel = 'Destination',
  onMapPress,
  height = 240,
  loading = false,
  countryCode: propCountryCode,
}) => {
  const [resolvedCountry, setResolvedCountry] = useState<CountryCode>(
    propCountryCode || countryService.getActiveCountrySync()
  );

  useEffect(() => {
    if (propCountryCode) return;
    // Resolve dynamically
    countryService.getActiveCountry().then(setResolvedCountry);
    return countryService.subscribe(setResolvedCountry);
  }, [propCountryCode]);

  const activeCountry = propCountryCode || resolvedCountry;
  const countryConfig = activeCountry === 'FR' ? FRANCE_CONFIG : INDIA_CONFIG;

  useEffect(() => {
    if (!onMapPress || typeof window === 'undefined') return;
    const handleMapMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.type !== 'nexora-map-press') return;
      const coords = { latitude: Number(data.latitude), longitude: Number(data.longitude) };
      if (!Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude)) return;
      if (countryService.isCoordinatesInCountry(coords, activeCountry)) {
        onMapPress(coords);
      }
    };
    window.addEventListener('message', handleMapMessage);
    return () => window.removeEventListener('message', handleMapMessage);
  }, [activeCountry, onMapPress]);

  const safePickup = pickup && countryService.isCoordinatesInCountry(pickup, activeCountry) ? pickup : null;
  const safeDestination = destination && countryService.isCoordinatesInCountry(destination, activeCountry)
    ? destination
    : null;

  // Generate Leaflet HTML for web iframe
  const mapHtml = useMemo(() => {
    const defaultCenter = countryConfig.mapCenter;
    const centerLat = safePickup ? safePickup.latitude : safeDestination ? safeDestination.latitude : defaultCenter.latitude;
    const centerLng = safePickup ? safePickup.longitude : safeDestination ? safeDestination.longitude : defaultCenter.longitude;
    const zoom = safePickup && safeDestination ? 8 : safePickup || safeDestination ? (activeCountry === 'IN' && onMapPress ? 17 : 13) : defaultCenter.zoom;

    const bounds = countryConfig.leafletBounds;
    const boundsJson = JSON.stringify(bounds);

    const markersCode: string[] = [];
    const latLngs: [number, number][] = [];

    if (safePickup) {
      latLngs.push([safePickup.latitude, safePickup.longitude]);
      markersCode.push(`
        var pickupIcon = L.divIcon({
          className: 'custom-pin',
          html: '<div style="background-color: #10B981; width: 16px; height: 16px; border-radius: 50%; border: 3px solid #fff; box-shadow: 0 2px 6px rgba(0,0,0,0.3);"></div>',
          iconSize: [16, 16],
          iconAnchor: [8, 8]
        });
        L.marker([${safePickup.latitude}, ${safePickup.longitude}], { icon: pickupIcon })
          .addTo(map)
          .bindPopup(${safePopupLabel(pickupLabel)});
      `);
    }

    if (safeDestination) {
      latLngs.push([safeDestination.latitude, safeDestination.longitude]);
      markersCode.push(`
        var destIcon = L.divIcon({
          className: 'custom-pin',
          html: '<div style="background-color: #4F46E5; width: 16px; height: 16px; border-radius: 50%; border: 3px solid #fff; box-shadow: 0 2px 6px rgba(0,0,0,0.3);"></div>',
          iconSize: [16, 16],
          iconAnchor: [8, 8]
        });
        L.marker([${safeDestination.latitude}, ${safeDestination.longitude}], { icon: destIcon })
          .addTo(map)
          .bindPopup(${safePopupLabel(destinationLabel)});
      `);
    }

    let polylineCode = '';
    if (latLngs.length === 2) {
      polylineCode = `
        var routePoints = ${JSON.stringify(latLngs)};
        var polyline = L.polyline(routePoints, {
          color: '#4F46E5',
          weight: 4,
          opacity: 0.85,
          dashArray: '8, 6'
        }).addTo(map);
        map.fitBounds(polyline.getBounds(), { padding: [40, 40] });
      `;
    }

    const minZoom = activeCountry === 'FR' ? 5 : 4;

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #0f172a; overflow: hidden; }
    .leaflet-control-zoom { border: none !important; box-shadow: 0 2px 6px rgba(0,0,0,0.2) !important; border-radius: 8px !important; overflow: hidden; }
    .leaflet-control-zoom a { background: #1e293b !important; color: #fff !important; border-bottom: 1px solid #334155 !important; }
    .leaflet-popup-content-wrapper { background: #1e293b; color: #fff; font-family: sans-serif; font-size: 12px; border-radius: 8px; }
    .leaflet-popup-tip { background: #1e293b; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var countryBounds = L.latLngBounds(${boundsJson});
    var map = L.map('map', {
      zoomControl: false,
      attributionControl: true,
      minZoom: ${minZoom},
      maxBounds: countryBounds,
      maxBoundsViscosity: 0.8
    }).setView([${centerLat}, ${centerLng}], ${zoom});

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    map.on('click', function (event) {
      window.parent.postMessage({
        type: 'nexora-map-press',
        latitude: event.latlng.lat,
        longitude: event.latlng.lng
      }, '*');
    });

    L.control.zoom({ position: 'topright' }).addTo(map);

    ${markersCode.join('\n')}
    ${polylineCode}
  </script>
</body>
</html>`;
  }, [safePickup, safeDestination, pickupLabel, destinationLabel, activeCountry, countryConfig, onMapPress]);

  if (loading) {
    return (
      <View style={[styles.container, { height }, styles.loadingContainer]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>
          {activeCountry === 'FR' ? 'Chargement de la carte de France...' : 'Loading road map of India...'}
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, { height }]}>
      <iframe
        srcDoc={mapHtml}
        style={{
          width: '100%',
          height: '100%',
          border: 'none',
        } as any}
        title={activeCountry === 'FR' ? 'Interactive Map of France' : 'Interactive Map of India'}
      />

      {routeInfo ? (
        <View style={styles.routeBadge}>
          <Ionicons name="navigate" size={12} color="#FFFFFF" />
          <Text style={styles.routeBadgeText}>
            {routeInfo.distanceKm} km • ~{routeInfo.durationMinutes} min
          </Text>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderRadius: borderRadius.xxl,
    overflow: 'hidden',
    marginHorizontal: spacing.lg,
    marginVertical: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.sm,
    backgroundColor: '#0F172A',
  },
  loadingContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.sm,
  },
  loadingText: {
    fontSize: 13,
    color: '#94A3B8',
  },
  routeBadge: {
    position: 'absolute',
    bottom: spacing.md,
    left: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    borderRadius: borderRadius.pill,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  routeBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
