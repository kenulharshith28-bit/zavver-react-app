import { StyleSheet } from "react-native";

import { colors, shadows } from "./zavverTheme";

export const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    zIndex: 10,
    overflow: "visible",
    paddingHorizontal: 18,
    paddingBottom: 20,
    paddingTop: 12,
  },
  headerDecoration: {
    position: "absolute",
    right: -86,
    top: 16,
    width: 220,
    height: 245,
    borderRadius: 120,
    backgroundColor: "rgba(0,208,196,0.08)",
    transform: [
      {
        rotate: "-8deg",
      },
    ],
  },
  topbar: {
    zIndex: 4,
    minHeight: 48,
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  backButton: {
    minWidth: 72,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  backText: {
    color: colors.navy,
    fontSize: 13,
    fontWeight: "800",
  },
  logoWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  headerRight: {
    minWidth: 72,
    alignItems: "flex-end",
  },
  circleButton: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 21,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  heading: {
    zIndex: 1,
    marginTop: 16,
  },
  // Opt-in History header variant; other screens keep their original heading.
  headingRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 8,
  },
  headingMain: { flex: 1, minWidth: 0 },
  headingStatus: { flexShrink: 0, alignItems: "flex-end", marginTop: 2 },
  headingTitleCompact: { fontSize: 23, lineHeight: 28 },
  headingSubtitlePill: {
    alignSelf: "flex-start",
    marginTop: 8,
    color: "#5d48d4",
    backgroundColor: "#eeeaff",
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 18,
    fontSize: 10,
    fontWeight: "800",
  },
  headingTitle: {
    color: colors.navy,
    fontSize: 30,
    fontWeight: "900",
    lineHeight: 34,
  },
  headingSubtitle: {
    marginTop: 7,
    color: "#75819a",
    fontSize: 8,
    fontWeight: "800",
    letterSpacing: 2.1,
    textTransform: "uppercase",
  },
  screenContent: {
    gap: 11,
    paddingHorizontal: 13,
    paddingTop: 12,
    paddingBottom: 28,
  },
  screenContentWithNav: {
    paddingBottom: 104,
  },
  card: {
    borderRadius: 18,
    backgroundColor: colors.surface,
    padding: 14,
    ...shadows.card,
  },
  bottomNav: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 8,
    flexDirection: "row",
    gap: 6,
    padding: 8,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.96)",
    borderWidth: 1,
    borderColor: "#e4ebf3",
    ...shadows.deep,
  },
  navItem: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    borderRadius: 16,
  },
  navItemActive: {
    backgroundColor: colors.navy,
  },
  navText: {
    color: colors.navy,
    fontSize: 8,
    fontWeight: "900",
  },
  navTextActive: {
    color: colors.surface,
  },
  gradientButtonWrap: {
    borderRadius: 14,
    overflow: "hidden",
    ...shadows.card,
  },
  gradientButton: {
    minHeight: 47,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 14,
  },
  gradientButtonText: {
    color: colors.surface,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  disabled: {
    opacity: 0.55,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 18,
    backgroundColor: "#dffaf6",
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  pillPurple: {
    backgroundColor: colors.purpleSoft,
  },
  pillWarning: {
    backgroundColor: "#fff0dc",
  },
  pillDanger: {
    backgroundColor: "#fff0f1",
  },
  pillNavy: {
    backgroundColor: "#eaf3ff",
  },
  pillDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.tealDark,
  },
  pillDotPurple: {
    backgroundColor: "#553bd7",
  },
  pillDotWarning: {
    backgroundColor: colors.warning,
  },
  pillDotDanger: {
    backgroundColor: colors.danger,
  },
  pillDotNavy: {
    backgroundColor: colors.navy,
  },
  pillText: {
    color: colors.tealDark,
    fontSize: 8,
    fontWeight: "900",
  },
  pillTextPurple: {
    color: "#553bd7",
  },
  pillTextWarning: {
    color: colors.warning,
  },
  pillTextDanger: {
    color: colors.danger,
  },
  pillTextNavy: {
    color: colors.navy,
  },
  stateBox: {
    minHeight: 110,
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  stateText: {
    color: colors.muted,
    fontSize: 10,
    lineHeight: 16,
    textAlign: "center",
  },
  emptyTitle: {
    color: colors.dark,
    fontSize: 14,
    fontWeight: "900",
  },
  errorCard: {
    backgroundColor: "#fff0f1",
    borderWidth: 1,
    borderColor: "rgba(215,55,67,0.18)",
  },
  errorText: {
    color: colors.danger,
    fontSize: 10,
    fontWeight: "800",
    lineHeight: 15,
  },
  retryButton: {
    alignSelf: "flex-start",
    marginTop: 8,
    minHeight: 32,
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: colors.navy,
    paddingHorizontal: 12,
  },
  retryText: {
    color: colors.surface,
    fontSize: 9,
    fontWeight: "900",
  },
});
