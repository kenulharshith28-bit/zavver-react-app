import * as Location from "expo-location";
import type {
  LocationObject,
  LocationSubscription,
} from "expo-location";

import type {
  GeoPolygon,
} from "../types/geo";

export type GPSFix = {
  latitude: number;
  longitude: number;
  accuracyMetres: number;
  timestamp: number;
};

export type WorkZone = {
  latitude: number | null;
  longitude: number | null;
  radiusMetres: number | null;
  zonePolygon: GeoPolygon | null;
};

export type LiveGPSDetails = {
  latitude: number | null;
  longitude: number | null;
  siteLatitude: number | null;
  siteLongitude: number | null;
  distanceMetres: number | null;
  accuracyMetres: number | null;
  allowedRadiusMetres: number | null;
  updatedAt: number | null;
  tracking: "idle" | "requesting" | "live" | "error";
  insideZone: true | false | null;
};

export type ZoneAssessment = {
  state: "inside" | "outside" | "uncertain" | "unavailable";
  distanceMetres: number | null;
  accuracyMetres: number | null;
  message: string;
};

export const MAX_FIX_AGE_MS = 30_000;
export const MAX_ACCEPTABLE_ACCURACY_M = 25;
// Coarser observations can prove a radius-zone exit, never entry or polygon state.
export const MAX_OUTSIDE_EVENT_ACCURACY_M = 75;
export const MAX_START_FIX_AGE_MS = 10_000;
let latestGPSFix: GPSFix | null = null;

function hasValidPositionAndTime(latitude: number, longitude: number, timestamp: number, now: number): boolean {
  return Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) && Math.abs(longitude) <= 180 &&
    Number.isFinite(timestamp) && timestamp > 0 && timestamp <= Number.MAX_SAFE_INTEGER &&
    timestamp <= now + 5000 && now - timestamp <= MAX_FIX_AGE_MS;
}

export function isUsableGPS(
  latitude: number,
  longitude: number,
  accuracy: number,
  timestamp: number,
  now = Date.now(),
): boolean {
  return hasValidPositionAndTime(latitude, longitude, timestamp, now) &&
    // Movement baselines share the outside classifier's ceiling. Authorization
    // still requires assessWorkZone's stricter inside accuracy and envelope.
    Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= MAX_OUTSIDE_EVENT_ACCURACY_M;
}

// Reject only clear teleports: over 100 m beyond both accuracy envelopes AND
// over 100 m/s. This is not a walking-speed limit or smoothing across a crossing.
export function isPlausibleGPSMovement(previous: GPSFix | null | undefined, fix: GPSFix): boolean {
  if (!previous || fix.timestamp <= previous.timestamp) return true;
  const minimumMovement = distanceMetres(previous.latitude, previous.longitude, fix.latitude, fix.longitude) -
    previous.accuracyMetres - fix.accuracyMetres;
  return minimumMovement <= Math.max(100, (fix.timestamp - previous.timestamp) / 1000 * 100);
}

const LIVE_LOCATION_OPTIONS: Location.LocationOptions = {
  accuracy: Location.Accuracy.BestForNavigation,
  mayShowUserSettingsDialog: true,
  timeInterval: 2000,
  distanceInterval: 1,
};

export function validWorkZone(zone: WorkZone | null | undefined): zone is WorkZone {
  if (!zone) {
    return false;
  }

  if (validGeoPolygon(zone.zonePolygon)) {
    return true;
  }

  return validRadiusZone(zone);
}

export function distanceMetres(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const deltaLatitude = radians(lat2 - lat1);
  const deltaLongitude = radians(lon2 - lon1);
  const h =
    Math.sin(deltaLatitude / 2) ** 2 +
    Math.cos(radians(lat1)) *
      Math.cos(radians(lat2)) *
      Math.sin(deltaLongitude / 2) ** 2;

  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function validRadiusZone(zone: WorkZone): boolean {
  return (
    Number.isFinite(zone.latitude) &&
    Math.abs(Number(zone.latitude)) <= 90 &&
    Number.isFinite(zone.longitude) &&
    Math.abs(Number(zone.longitude)) <= 180 &&
    Number.isFinite(zone.radiusMetres) &&
    Number(zone.radiusMetres) > 0
  );
}

function validGeoPolygon(
  polygon: GeoPolygon | null | undefined,
): polygon is GeoPolygon {
  return Boolean(
    polygon?.type === "Polygon" &&
      Array.isArray(polygon.coordinates) && polygon.coordinates.length > 0 &&
      polygon.coordinates.every(ring => Array.isArray(ring) && ring.length >= 4 &&
      ring[0]?.[0] === ring[ring.length-1]?.[0] && ring[0]?.[1] === ring[ring.length-1]?.[1] && ring.every(
        (coordinate) =>
          Array.isArray(coordinate) &&
          coordinate.length >= 2 &&
          Number.isFinite(coordinate[0]) &&
          Math.abs(coordinate[0]) <= 180 &&
          Number.isFinite(coordinate[1]) &&
          Math.abs(coordinate[1]) <= 90,
      )),
  );
}

export function isPointInsidePolygon(
  latitude: number,
  longitude: number,
  polygon: GeoPolygon,
): boolean {
  const rings = polygon.coordinates;
  return pointInsideRing(latitude, longitude, rings[0]) && !rings.slice(1).some(ring => pointInsideRing(latitude, longitude, ring));
}

function pointInsideRing(latitude: number, longitude: number, ring: number[][] | undefined): boolean {

  if (!ring || ring.length < 4) {
    return false;
  }

  const x = longitude;
  const y = latitude;
  let inside = false;

  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];

    const intersects =
      yi > y !== yj > y &&
      x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;

    if (intersects) {
      inside = !inside;
    }
  }

  return inside;
}

function polygonBoundaryDistance(fix: GPSFix, polygon: GeoPolygon) {
  const scaleY = Math.PI * 6371000 / 180;
  const scaleX = scaleY * Math.cos(fix.latitude * Math.PI / 180);
  let nearest = Infinity;
  for (const ring of polygon.coordinates) {
    for (let i = 1; i < ring.length; i++) {
      const ax = (ring[i-1][0]-fix.longitude)*scaleX, ay = (ring[i-1][1]-fix.latitude)*scaleY;
      const bx = (ring[i][0]-fix.longitude)*scaleX, by = (ring[i][1]-fix.latitude)*scaleY;
      const dx = bx-ax, dy = by-ay;
      const denominator = dx*dx+dy*dy;
      const fraction = denominator ? Math.max(0, Math.min(1, -(ax*dx+ay*dy)/denominator)) : 0;
      nearest = Math.min(nearest, Math.hypot(ax+fraction*dx, ay+fraction*dy));
    }
  }
  return nearest;
}

export function assessWorkZone(
  zone: WorkZone | null | undefined,
  fix: GPSFix | null,
  now = Date.now(),
  previousFix?: GPSFix | null,
): ZoneAssessment {
  if (!validWorkZone(zone)) {
    return {
      state: "unavailable",
      distanceMetres: null,
      accuracyMetres: null,
      message: "Admin has not configured valid work-zone coordinates and radius.",
    };
  }

  if (
    !fix ||
    !hasValidPositionAndTime(fix.latitude, fix.longitude, fix.timestamp, now)
  ) {
    return {
      state: "unavailable",
      distanceMetres: null,
      accuracyMetres: fix?.accuracyMetres ?? null,
      message: "A fresh GPS reading is required.",
    };
  }

  const accuracy = fix.accuracyMetres;

  if (!Number.isFinite(accuracy) || accuracy < 0 ||
      accuracy > MAX_OUTSIDE_EVENT_ACCURACY_M ||
      (validGeoPolygon(zone.zonePolygon) && accuracy > MAX_ACCEPTABLE_ACCURACY_M)) {
    return {
      state: "uncertain",
      distanceMetres: null,
      accuracyMetres: accuracy,
      message: "GPS accuracy is too low. Move outdoors and retry.",
    };
  }

  if (!isPlausibleGPSMovement(previousFix, fix)) {
    return { state: "uncertain", distanceMetres: null, accuracyMetres: accuracy,
      message: "GPS position jumped unexpectedly. Wait for another reliable reading." };
  }

  if (validGeoPolygon(zone.zonePolygon)) {
    const inside = isPointInsidePolygon(
      fix.latitude,
      fix.longitude,
      zone.zonePolygon,
    );

    if (polygonBoundaryDistance(fix, zone.zonePolygon) <= accuracy) {
      return { state: "uncertain", distanceMetres: null, accuracyMetres: accuracy,
        message: "You are near the polygon work-zone boundary. Wait for a more accurate GPS reading." };
    }

    return {
      state: inside ? "inside" : "outside",
      distanceMetres: null,
      accuracyMetres: accuracy,
      message: inside
        ? "Your current GPS reading is inside the polygon work zone."
        : "You are outside the permitted polygon work zone.",
    };
  }

  if (!validRadiusZone(zone)) {
    return {
      state: "unavailable",
      distanceMetres: null,
      accuracyMetres: accuracy,
      message: "Admin has not configured valid work-zone coordinates and radius.",
    };
  }

  const distance = distanceMetres(
    Number(zone.latitude),
    Number(zone.longitude),
    fix.latitude,
    fix.longitude,
  );
  const radiusMetres = Number(zone.radiusMetres);

  if (!Number.isFinite(distance)) {
    return {
      state: "uncertain",
      distanceMetres: distance,
      accuracyMetres: accuracy,
      message: "GPS accuracy is too low. Move outdoors and retry.",
    };
  }

  if (distance - accuracy > radiusMetres) {
    return {
      state: "outside",
      distanceMetres: distance,
      accuracyMetres: accuracy,
      message: "You are outside the permitted work zone.",
    };
  }

  if (accuracy > MAX_ACCEPTABLE_ACCURACY_M) {
    return {
      state: "uncertain",
      distanceMetres: distance,
      accuracyMetres: accuracy,
      message: "GPS accuracy is too low. Move outdoors and retry.",
    };
  }

  if (distance + accuracy <= radiusMetres) {
    return {
      state: "inside",
      distanceMetres: distance,
      accuracyMetres: accuracy,
      message: "Your current GPS reading is inside the work zone.",
    };
  }

  return {
    state: "uncertain",
    distanceMetres: distance,
    accuracyMetres: accuracy,
    message: "You are near the work-zone boundary. Wait for a more accurate GPS reading.",
  };
}

/** Native task batches are historical observations, not proof of current position.
 * Keep the same geometry/accuracy rules, but accept delayed samples from this
 * shift. Foreground actions must continue to use assessWorkZone's freshness rule.
 */
export function assessRecordedWorkZone(
  zone: WorkZone | null,
  fix: GPSFix,
  startedAt: number,
  receivedAt = Date.now(),
  previousFix?: GPSFix | null,
): ZoneAssessment {
  if (fix.timestamp < startedAt || fix.timestamp > receivedAt + 5000) {
    return assessWorkZone(zone, null, receivedAt);
  }
  return assessWorkZone(zone, fix, fix.timestamp, previousFix);
}

function positionToGPSFix(location: LocationObject): GPSFix {
  const fix = {
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
    accuracyMetres: location.coords.accuracy ?? Number.POSITIVE_INFINITY,
    timestamp: location.timestamp,
  };
  // Retain the latest observation, including uncertain/outside fixes, so an old
  // Inside reading cannot survive a newer contradictory observation.
  if (!latestGPSFix || fix.timestamp >= latestGPSFix.timestamp) latestGPSFix = fix;
  return fix;
}

async function assertLocationReady(): Promise<void> {
  const servicesEnabled = await Location.hasServicesEnabledAsync();

  if (!servicesEnabled) {
    throw new Error(
      "Location Services are disabled. Enable location on your device.",
    );
  }

  let permission = await Location.getForegroundPermissionsAsync();

  if (!permission.granted && permission.canAskAgain) {
    permission = await Location.requestForegroundPermissionsAsync();
  }

  if (!permission.granted) {
    throw new Error(
      "Location permission denied. Allow location for Zevvers in your browser or device settings.",
    );
  }

  await Location.enableNetworkProviderAsync().catch(() => undefined);
}

export async function getFreshGPSFix(): Promise<GPSFix> {
  await assertLocationReady();

  const location = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.BestForNavigation,
    mayShowUserSettingsDialog: true,
  });

  return positionToGPSFix(location);
}

export async function watchGPSFixes(
  onFix: (fix: GPSFix) => void,
  onError: (message: string) => void,
): Promise<LocationSubscription> {
  await assertLocationReady();

  return Location.watchPositionAsync(
    LIVE_LOCATION_OPTIONS,
    (location) => {
      console.log("[GPS FIX RECEIVED]", {
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
        accuracy: location.coords.accuracy,
        timestamp: location.timestamp,
      });

      onFix(positionToGPSFix(location));
    },
    (error) => {
      latestGPSFix = null;
      onError(error || "Live GPS tracking stopped. Check location settings and retry.");
    },
  );
}

export async function verifyCurrentPosition(zone: WorkZone): Promise<GPSFix> {
  if (!validWorkZone(zone)) {
    throw new Error(
      "Admin must configure valid work-site coordinates and radius.",
    );
  }

  const fix = await getFreshGPSFix();
  const verdict = assessWorkZone(zone, fix);

  if (verdict.state !== "inside") {
    throw new Error(verdict.message);
  }

  return fix;
}

/** Reassess against the current zone; cached geometry decisions are never reused. */
export async function getVerifiedInsideGPSFix(zone: WorkZone | null): Promise<GPSFix> {
  if (!validWorkZone(zone)) {
    throw new Error("Admin must configure valid work-site coordinates and radius.");
  }
  try {
    await assertLocationReady();
    const now = Date.now();
    const cached = latestGPSFix;
    if (cached && now >= cached.timestamp && now - cached.timestamp < MAX_START_FIX_AGE_MS &&
        assessWorkZone(zone, cached, now).state === "inside") return cached;
    return await verifyCurrentPosition(zone);
  } catch (error) {
    latestGPSFix = null;
    throw error;
  }
}
