export type BreakGPS = {
  latitude: number | null;
  longitude: number | null;
  accuracyMetres: number | null;
  observedAt: string | null;
};

export type BreakLocation = BreakGPS & {
  insideZone: boolean | null;
  status: "inside" | "outside" | "uncertain" | "unavailable";
};

/** Optional fields keep older activity RPC responses readable. */
export type SavedActivityLocation = {
  latitude?: number | null;
  longitude?: number | null;
  gpsAccuracyMetres?: number | null;
  gpsObservedAt?: string | null;
  gps_accuracy_metres?: number | null;
  gps_observed_at?: string | null;
  inside_zone?: boolean | null;
};
