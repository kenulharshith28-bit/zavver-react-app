import {
  Platform,
  StyleSheet,
} from "react-native";

export const styles = StyleSheet.create({
  page: {
    flex: 1,
  },
  decorationLayer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: "hidden",
    pointerEvents: "none",
  },
  decoration: {
    position: "absolute",
    borderRadius: 999,
  },
  decorationOne: {
    width: 280,
    height: 280,
    top: -125,
    right: -110,
  },
  decorationTwo: {
    width: 240,
    height: 240,
    left: -150,
    bottom: 40,
  },
  decorationThree: {
    width: 90,
    height: 90,
    right: -35,
    bottom: 125,
    borderWidth: 18,
    borderColor: "rgba(0,208,196,0.06)",
  },
  safeArea: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  container: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 430,
    alignSelf: "center",
    paddingTop: 48,
    paddingHorizontal: 22,
    paddingBottom: 22,
  },
  brandSection: {
    alignItems: "center",
    marginBottom: 34,
  },
  logoWrapper: {
    minHeight: 76,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.58)",
  },
  logo: {
    width: 216,
    height: 56,
  },
  brandMessage: {
    marginTop: 11,
    color: "#64728e",
    fontSize: 7,
    fontWeight: "800",
    letterSpacing: 2.2,
  },
  card: {
    width: "100%",
    paddingTop: 26,
    paddingHorizontal: 20,
    paddingBottom: 21,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.8)",
    borderRadius: 24,
    backgroundColor: "rgba(255,255,255,0.94)",
    ...Platform.select({
      web: {
        boxShadow: "0px 14px 28px rgba(37, 52, 104, 0.12)",
      },
      default: {
        shadowColor: "#253468",
        shadowOpacity: 0.12,
        shadowRadius: 28,
        shadowOffset: {
          width: 0,
          height: 14,
        },
        elevation: 6,
      },
    }),
  },
  heading: {
    alignItems: "center",
    marginBottom: 24,
  },
  title: {
    color: "#0b133a",
    fontSize: 27,
    fontWeight: "900",
    letterSpacing: 0,
  },
  subtitle: {
    maxWidth: 255,
    marginTop: 7,
    color: "#74809a",
    fontSize: 11,
    lineHeight: 17,
    textAlign: "center",
  },
  form: {
    gap: 17,
  },
  fieldGroup: {
    gap: 7,
  },
  label: {
    paddingLeft: 2,
    color: "#253468",
    fontSize: 10,
    fontWeight: "800",
  },
  inputWrapper: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 13,
    borderWidth: 1.5,
    borderColor: "#dbe5f0",
    borderRadius: 14,
    backgroundColor: "#f9fbfd",
  },
  inputWrapperFocused: {
    borderColor: "#00bdb2",
    backgroundColor: "#ffffff",
    // Native shadows change Fabric's stacking context and reparent the input
    // during focus, which closes Android's keyboard. Keep this visual web-only.
    ...Platform.select({
      web: {
        boxShadow: "0px 0px 10px rgba(0, 208, 196, 0.08)",
      },
    }),
  },
  inputWrapperError: {
    borderColor: "#e65a66",
    backgroundColor: "#fffafa",
  },
  input: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 14,
    color: "#0b133a",
    fontSize: 12,
    fontWeight: "600",
  },
  passwordToggle: {
    width: 30,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
  },
  passwordTogglePressed: {
    backgroundColor: "#eef3f8",
  },
  passwordToggleDisabled: {
    opacity: 0.5,
  },
  errorBox: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: "rgba(224,68,80,0.2)",
    borderRadius: 11,
    backgroundColor: "#fff0f1",
  },
  errorIcon: {
    width: 26,
    height: 26,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: "#ffe1e4",
  },
  errorText: {
    flex: 1,
    color: "#c83743",
    fontSize: 10,
    lineHeight: 14,
  },
  submitWrapper: {
    marginTop: 3,
    borderRadius: 14,
    overflow: "hidden",
    ...Platform.select({
      web: {
        boxShadow: "0px 7px 12px rgba(37, 52, 104, 0.22)",
      },
      default: {
        shadowColor: "#253468",
        shadowOpacity: 0.22,
        shadowRadius: 12,
        shadowOffset: {
          width: 0,
          height: 7,
        },
        elevation: 4,
      },
    }),
  },
  submit: {
    height: 49,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    paddingHorizontal: 15,
  },
  submitText: {
    color: "#ffffff",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  submitPressed: {
    transform: [
      {
        scale: 0.985,
      },
    ],
  },
  submitDisabled: {
    opacity: 0.72,
    ...Platform.select({
      web: {
        boxShadow: "none",
      },
      default: {
        shadowOpacity: 0,
        elevation: 0,
      },
    }),
  },
  footer: {
    marginTop: "auto",
    paddingTop: 35,
    alignItems: "center",
  },
  footerTitle: {
    color: "#78859e",
    fontSize: 8,
    fontWeight: "700",
  },
  footerText: {
    marginTop: 4,
    color: "#929daf",
    fontSize: 7,
  },
});
