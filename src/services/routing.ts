/**
 * NEXORA RIDE — Real Road Routing Service (OSRM + Real Roads)
 *
 * Fetches road geometry and provider-estimated distance/duration from OSRM.
 * OSRM profile durations are not live-traffic ETAs. The Haversine fallback is
 * visibly marked approximate and must not be used for final fare settlement.
 */

import type { RoutingProvider, RouteInfo, LatLng } from '@/models/types';

/** Average city speeds in km/h for Indian peak conditions */
const AVG_SPEED_KMH = 24;
const OSRM_BASE_URL = (process.env.EXPO_PUBLIC_OSRM_BASE_URL?.trim() || 'https://router.project-osrm.org').replace(/\/+$/, '');

export class RealRoadRoutingProvider implements RoutingProvider {
  readonly isDemo = false;

  async getRoute(origin: LatLng, destination: LatLng): Promise<RouteInfo> {
    try {
      // Query real road network from OSRM
      const url = `${OSRM_BASE_URL}/route/v1/driving/${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}?overview=full&geometries=geojson`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);

      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'NexoraRideMobileApp/1.0' },
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const json = await res.json();
        if (json.routes && json.routes.length > 0) {
          const route = json.routes[0];
          const distanceKm = Math.round((route.distance / 1000) * 10) / 10;
          // OSRM returns a profile estimate, not live traffic data.
          const estimatedDurationMinutes = Math.max(1, Math.round(route.duration / 60));

          // Convert GeoJSON [lon, lat] coordinates into LatLng[]
          const rawCoords = route.geometry.coordinates as [number, number][];
          // Sample coordinates to avoid UI overload (keep up to 100 smooth points)
          const step = Math.max(1, Math.floor(rawCoords.length / 100));
          const polylinePoints: LatLng[] = [];

          for (let i = 0; i < rawCoords.length; i += step) {
            polylinePoints.push({
              latitude: rawCoords[i][1],
              longitude: rawCoords[i][0],
            });
          }
          // Ensure exact destination is included
          polylinePoints.push({
            latitude: destination.latitude,
            longitude: destination.longitude,
          });

          return {
            distanceKm,
            durationMinutes: estimatedDurationMinutes,
            polylinePoints,
            isEstimated: false,
          };
        }
      }
    } catch {
      // Offline fallback
    }

    // Approximate straight-line distance with a road factor when routing is unavailable.
    return this.fallbackCalculatedRoute(origin, destination);
  }

  private fallbackCalculatedRoute(origin: LatLng, destination: LatLng): RouteInfo {
    const straightKm = haversineKm(origin, destination);
    const estimatedKm = Math.round(Math.max(0.5, straightKm * 1.38) * 10) / 10;
    const durationMinutes = Math.max(3, Math.round((estimatedKm / AVG_SPEED_KMH) * 60));

    // Generate smooth curve points
    const steps = 12;
    const polylinePoints: LatLng[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const arc = Math.sin(t * Math.PI) * 0.003;
      polylinePoints.push({
        latitude: origin.latitude + (destination.latitude - origin.latitude) * t + arc,
        longitude: origin.longitude + (destination.longitude - origin.longitude) * t,
      });
    }

    return {
      distanceKm: estimatedKm,
      durationMinutes,
      polylinePoints,
      isEstimated: true,
    };
  }
}

export const DemoRoutingProvider = RealRoadRoutingProvider;

function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLon = ((b.longitude - a.longitude) * Math.PI) / 180;
  const lat1 = (a.latitude * Math.PI) / 180;
  const lat2 = (b.latitude * Math.PI) / 180;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}
