import { StyleSheet } from "react-native";

import { colors, shadows } from "./zavverTheme";

export const styles = StyleSheet.create({
  headerButton: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 21,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  periodCard: {
    gap: 10,
  },
  weekOverviewRow: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    borderRadius: 14,
    backgroundColor: "#f7fbff",
    padding: 11,
  },
  weekBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.navy,
    color: colors.surface,
    fontSize: 11,
    fontWeight: "900",
    lineHeight: 36,
    textAlign: "center",
  },
  weekBadgeTwo: {
    backgroundColor: colors.tealDark,
  },
  weekTitle: {
    color: colors.dark,
    fontSize: 13,
    fontWeight: "900",
  },
  weekRange: {
    marginTop: 2,
    color: colors.muted,
    fontSize: 10,
    fontWeight: "800",
  },
  statusCard: {
    flexDirection: "row",
    gap: 10,
    backgroundColor: "#f7fbff",
  },
  statusCopy: {
    flex: 1,
  },
  statusTitle: {
    color: colors.dark,
    fontSize: 13,
    fontWeight: "900",
  },
  statusText: {
    marginTop: 3,
    color: colors.muted,
    fontSize: 10,
    lineHeight: 15,
    fontWeight: "700",
  },
  successCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#e9fbf7",
    borderWidth: 1,
    borderColor: "#c4eee8",
  },
  successText: {
    color: colors.tealDark,
    fontSize: 11,
    fontWeight: "900",
  },
  weekHead: {
    marginBottom: 10,
  },
  weekHeadTitle: {
    color: colors.dark,
    fontSize: 14,
    fontWeight: "900",
  },
  rowList: {
    gap: 9,
  },
  dayRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderRadius: 14,
    backgroundColor: "#f7faff",
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
  },
  dayRowActive: {
    borderColor: "#bceee8",
    backgroundColor: "#f1fffc",
  },
  checkbox: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: "#e9eef7",
  },
  checkboxActive: {
    backgroundColor: colors.tealDark,
  },
  dayTitle: {
    width: 80,
  },
  dayName: {
    color: colors.dark,
    fontSize: 11,
    fontWeight: "900",
  },
  dayDate: {
    marginTop: 2,
    color: colors.muted,
    fontSize: 9,
    fontWeight: "800",
  },
  noteField: {
    flex: 1,
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 12,
    backgroundColor: colors.surface,
    paddingHorizontal: 8,
  },
  noteFieldDisabled: {
    backgroundColor: "#eef3f8",
  },
  noteInput: {
    flex: 1,
    color: colors.dark,
    fontSize: 10,
    fontWeight: "700",
    padding: 0,
  },
  repeatCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  repeatCopy: {
    flex: 1,
  },
  repeatTitle: {
    color: colors.dark,
    fontSize: 13,
    fontWeight: "900",
  },
  repeatText: {
    marginTop: 3,
    color: colors.muted,
    fontSize: 10,
    lineHeight: 15,
  },
  mirroredCard: {
    opacity: 0.82,
  },
  mirroredText: {
    marginTop: 4,
    color: colors.tealDark,
    fontSize: 9,
    fontWeight: "900",
    textTransform: "uppercase",
  },
  submitButton: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 16,
    backgroundColor: colors.navy,
    ...shadows.card,
  },
  submitButtonDisabled: {
    opacity: 0.55,
  },
  submitText: {
    color: colors.surface,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  submittedNote: {
    alignSelf: "center",
    color: colors.muted,
    fontSize: 10,
    fontWeight: "800",
  },
});
