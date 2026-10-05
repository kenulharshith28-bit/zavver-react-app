import { StyleSheet } from "react-native";

import { colors, shadows } from "./zavverTheme";

export const styles = StyleSheet.create({
  projectCard: {
    gap: 10,
  },
  projectTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  projectCode: {
    color: colors.navy,
    fontSize: 23,
    fontWeight: "900",
  },
  projectTitle: {
    marginTop: 2,
    color: colors.dark,
    fontSize: 13,
    fontWeight: "800",
  },
  projectMeta: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: "700",
    lineHeight: 16,
  },
  timerCard: {
    alignItems: "center",
    backgroundColor: colors.navy,
  },
  timerIcon: {
    width: 54,
    height: 54,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 27,
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  timerLabel: {
    marginTop: 10,
    color: "#dce8ff",
    fontSize: 10,
    fontWeight: "800",
    textTransform: "uppercase",
  },
  timerValue: {
    marginTop: 4,
    color: colors.surface,
    fontSize: 31,
    fontWeight: "900",
  },
  timeGrid: {
    width: "100%",
    flexDirection: "row",
    gap: 8,
    marginTop: 14,
  },
  timeCell: {
    flex: 1,
    minHeight: 62,
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.1)",
    padding: 9,
  },
  timeLabel: {
    color: "#c6d5fb",
    fontSize: 8,
    fontWeight: "900",
    textTransform: "uppercase",
  },
  timeValue: {
    marginTop: 5,
    color: colors.surface,
    fontSize: 12,
    fontWeight: "900",
  },
  actionRow: {
    gap: 9,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 10,
  },
  sectionTitle: {
    color: colors.dark,
    fontSize: 15,
    fontWeight: "900",
  },
  sectionHint: {
    color: colors.muted,
    fontSize: 9,
    fontWeight: "800",
  },
  inspectionGrid: {
    flexDirection: "row",
    gap: 9,
  },
  inspectionCard: {
    flex: 1,
    minHeight: 128,
    borderRadius: 15,
    backgroundColor: "#f6f9fe",
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
  },
  inspectionIcon: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 17,
    backgroundColor: "#e8f4ff",
  },
  inspectionTitle: {
    marginTop: 9,
    color: colors.dark,
    fontSize: 11,
    fontWeight: "900",
  },
  inspectionMeta: {
    marginTop: 4,
    color: colors.tealDark,
    fontSize: 10,
    fontWeight: "900",
  },
  inspectionRemarks: {
    marginTop: 7,
    color: colors.muted,
    fontSize: 9,
    lineHeight: 14,
  },
  logRow: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderBottomWidth: 1,
    borderBottomColor: "#edf2f8",
    paddingVertical: 8,
  },
  logTime: {
    width: 66,
    color: colors.navy,
    fontSize: 9,
    fontWeight: "900",
  },
  logDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.teal,
  },
  logDotBreak: {
    backgroundColor: colors.warning,
  },
  logDotOutside: {
    backgroundColor: colors.danger,
  },
  logCopy: {
    flex: 1,
  },
  logName: {
    color: colors.dark,
    fontSize: 11,
    fontWeight: "900",
  },
  logNote: {
    marginTop: 2,
    color: colors.muted,
    fontSize: 9,
    lineHeight: 13,
  },
  logZone: {
    color: colors.muted,
    fontSize: 8,
    fontWeight: "900",
  },
  reference: {
    color: colors.muted,
    fontSize: 11,
    lineHeight: 17,
  },
  floatingSummary: {
    borderRadius: 18,
    backgroundColor: colors.surface,
    padding: 12,
    ...shadows.card,
  },
});
