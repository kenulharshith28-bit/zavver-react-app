import Constants from "expo-constants";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";

export const BACKGROUND_LOCATION_TASK =
  "zevvers-active-shift-location";

let backgroundUnsupportedNoticeShown =
  false;

function notifyBackgroundUnsupported(message: string) {
  if (backgroundUnsupportedNoticeShown) {
    return;
  }

  backgroundUnsupportedNoticeShown =
    true;

  console.info(message);
}

TaskManager.defineTask(
  BACKGROUND_LOCATION_TASK,
  async ({
    data,
    error,
  }) => {
    if (error) {
      console.error(
        "Background GPS task:",
        error.message,
      );
      return;
    }

    const locations =
      (data as {
        locations?: Location.LocationObject[];
      })?.locations;

    if (!locations?.length) {
      return;
    }

    for (const location of locations) {
      console.log("Background GPS observation:", {
        latitude:
          location.coords.latitude,
        longitude:
          location.coords.longitude,
        accuracy:
          location.coords.accuracy,
        timestamp:
          location.timestamp,
      });

      // TODO:
      // Load the securely stored active job context.
      // Evaluate GPS quality and geofence state.
      // Queue observations and send them to the
      // session-validated Supabase backend.
    }
  },
);

export async function startBackgroundTracking() {
  if (
    Platform.OS === "web" ||
    Constants.appOwnership === "expo"
  ) {
    notifyBackgroundUnsupported(
      "Background GPS is disabled in Expo Go/web. Use a development or standalone build to test locked-phone tracking.",
    );
    return;
  }

  const servicesEnabled =
    await Location.hasServicesEnabledAsync();

  if (!servicesEnabled) {
    throw new Error(
      "Location Services are disabled on this phone.",
    );
  }

  const foreground =
    await Location.requestForegroundPermissionsAsync();

  if (!foreground.granted) {
    throw new Error(
      "Foreground location permission is required.",
    );
  }

  let background:
    Location.PermissionResponse;

  try {
    background =
      await Location.requestBackgroundPermissionsAsync();
  } catch (caught) {
    if (
      caught instanceof Error &&
      caught.message.includes("ERR_LOCATION_INFO_PLIST")
    ) {
      notifyBackgroundUnsupported(
        "Background GPS is disabled because this native build is missing iOS background location permission strings. Rebuild the dev/standalone app after the app.json changes.",
      );
      return;
    }

    throw caught;
  }

  if (!background.granted) {
    throw new Error(
      "Allow Always location permission in phone settings.",
    );
  }

  const running =
    await Location.hasStartedLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK,
    );

  if (running) {
    console.log("Background GPS already active");
    return;
  }

  await Location.startLocationUpdatesAsync(
    BACKGROUND_LOCATION_TASK,
    {
      accuracy:
        Location.Accuracy.BestForNavigation,
      timeInterval:
        5000,
      distanceInterval:
        5,
      deferredUpdatesInterval:
        0,
      pausesUpdatesAutomatically:
        false,
      showsBackgroundLocationIndicator:
        true,
      foregroundService: {
        notificationTitle:
          "Zevvers - Active Job",
        notificationBody:
          "Location is being monitored during your active shift.",
        notificationColor:
          "#263875",
      },
    },
  );

  console.log("Background GPS started");
}

export async function stopBackgroundTracking() {
  if (
    Platform.OS === "web" ||
    Constants.appOwnership === "expo"
  ) {
    return;
  }

  const started =
    await Location.hasStartedLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK,
    );

  if (started) {
    await Location.stopLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK,
    );
  }

  console.log("Background GPS stopped");
}

export const startBackgroundGPS =
  startBackgroundTracking;

export const stopBackgroundGPS =
  stopBackgroundTracking;

export async function checkBackgroundGPS() {
  const taskManagerSupported =
    await TaskManager.isAvailableAsync();

  const foregroundPermission =
    await Location.getForegroundPermissionsAsync();

  const backgroundPermission =
    await Location.getBackgroundPermissionsAsync();

  console.log("GPS DEBUG:", {
    taskManagerSupported,
    foregroundPermission:
      foregroundPermission.status,
    backgroundPermission:
      backgroundPermission.status,
  });
}
