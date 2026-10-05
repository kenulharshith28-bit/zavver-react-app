import * as Location from "expo-location";

export type StaffPosition = {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: number;
};

export async function getCurrentLocation(): Promise<StaffPosition> {
  const permission = await Location.requestForegroundPermissionsAsync();

  if (permission.status !== "granted") {
    throw new Error(
      "Location access is required to start this job. Enable location permission in your device settings.",
    );
  }

  const location = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.High,
  });

  return {
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
    accuracy: location.coords.accuracy ?? 0,
    timestamp: location.timestamp,
  };
}
