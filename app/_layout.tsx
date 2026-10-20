import { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

import {
  checkBackgroundGPS,
} from "../src/services/backgroundLocationService";

export default function RootLayout() {
  useEffect(() => {
    if (__DEV__) {
      void checkBackgroundGPS().catch((caught) => {
        console.error(
          "GPS DEBUG failed:",
          caught,
        );
      });
    }
  }, []);

  return (
    <>
      <Stack
        screenOptions={{
          animation:
            "fade",
          animationDuration:
            180,
          animationTypeForReplace:
            "pop",
          contentStyle: {
            backgroundColor:
              "#f5f8fc",
          },
          headerShown: false,
        }}
      />
      <StatusBar style="dark" />
    </>
  );
}
