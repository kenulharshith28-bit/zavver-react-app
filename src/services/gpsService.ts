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
  const ring = polygon?.coordinates?.[0];

  return Boolean(
    polygon?.type === "Polygon" &&
      ring &&
      ring.length >= 4 &&
      ring.every(
        (coordinate) =>
          Array.isArray(coordinate) &&
          coordinate.length >= 2 &&
          Number.isFinite(coordinate[0]) &&
          Math.abs(coordinate[0]) <= 180 &&
          Number.isFinite(coordinate[1]) &&
          Math.abs(coordinate[1]) <= 90,
      ),
  );
}

export function isPointInsidePolygon(
  latitude: number,
  longitude: number,
  polygon: GeoPolygon,
): boolean {
  const ring = polygon.coordinates?.[0];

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

export function assessWorkZone(
  zone: WorkZone | null | undefined,
  fix: GPSFix | null,
  now = Date.now(),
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
    !Number.isFinite(fix.latitude) || Math.abs(fix.latitude) > 90 ||
    !Number.isFinite(fix.longitude) || Math.abs(fix.longitude) > 180 ||
    !Number.isFinite(fix.timestamp) ||
    now - fix.timestamp > MAX_FIX_AGE_MS ||
    fix.timestamp > now + 5000
  ) {
    return {
      state: "unavailable",
      distanceMetres: null,
      accuracyMetres: fix?.accuracyMetres ?? null,
      message: "A fresh GPS reading is required.",
    };
  }

  const accuracy = fix.accuracyMetres;

  if (!Number.isFinite(accuracy) || accuracy < 0) {
    return {
      state: "uncertain",
      distanceMetres: null,
      accuracyMetres: accuracy,
      message: "GPS accuracy is too low. Move outdoors and retry.",
    };
  }

  if (validGeoPolygon(zone.zonePolygon)) {
    if (accuracy > MAX_ACCEPTABLE_ACCURACY_M) {
      return {
        state: "uncertain",
        distanceMetres: null,
        accuracyMetres: accuracy,
        message: "GPS accuracy is too low. Move outdoors and retry.",
      };
    }

    const inside = isPointInsidePolygon(
      fix.latitude,
      fix.longitude,
      zone.zonePolygon,
    );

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

  if (
    !Number.isFinite(distance) ||
    accuracy > MAX_ACCEPTABLE_ACCURACY_M
  ) {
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

  if (distance - accuracy > radiusMetres) {
    return {
      state: "outside",
      distanceMetres: distance,
      accuracyMetres: accuracy,
      message: "You are outside the permitted work zone.",
    };
  }

  return {
    state: "uncertain",
    distanceMetres: distance,
    accuracyMetres: accuracy,
    message: "You are near the work-zone boundary. Wait for a more accurate GPS reading.",
  };
}

function positionToGPSFix(location: LocationObject): GPSFix {
  return {
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
    accuracyMetres: location.coords.accuracy ?? Number.POSITIVE_INFINITY,
    timestamp: location.timestamp,
  };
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
