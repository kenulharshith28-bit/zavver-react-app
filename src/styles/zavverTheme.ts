import { StyleSheet } from "react-native";

export const colors = {
  background: "#f4f8fc",
  dark: "#0b133a",
  muted: "#71809a",
  navy: "#253468",
  blue: "#315eb1",
  teal: "#00d0c4",
  tealDark: "#008f84",
  purple: "#4848aa",
  purpleSoft: "#eeeaff",
  surface: "#ffffff",
  border: "#dfe6ef",
  danger: "#c33d4a",
  warning: "#b66c00",
};

export const shadows = StyleSheet.create({
  card: {
    shadowColor: "#253468",
    shadowOpacity: 0.08,
    shadowRadius: 24,
    shadowOffset: {
      width: 0,
      height: 8,
    },
    elevation: 4,
  },
  deep: {
    shadowColor: "#0b133a",
    shadowOpacity: 0.18,
    shadowRadius: 32,
    shadowOffset: {
      width: 0,
      height: 14,
    },
    elevation: 7,
  },
});
