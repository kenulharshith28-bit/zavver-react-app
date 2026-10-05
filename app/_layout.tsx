import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

export default function RootLayout() {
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
