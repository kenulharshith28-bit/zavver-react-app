import { StyleSheet } from "react-native";

import { colors, shadows } from "./zavverTheme";

export const styles = StyleSheet.create({
  printTop: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 21,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  printDisabled: {
    opacity: 0.45,
  },
  warningCard: {
    flexDirection: "row",
    gap: 10,
    backgroundColor: "#fff8eb",
    borderWidth: 1,
    borderColor: "#f3dfbd",
  },
  warningCopy: {
    flex: 1,
  },
  warningTitle: {
    color: colors.dark,
    fontSize: 12,
    fontWeight: "900",
  },
  warningText: {
    marginTop: 3,
    color: colors.muted,
    fontSize: 10,
    lineHeight: 15,
  },
  paper: {
    gap: 16,
  },
  documentHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  brandBlock: {
    gap: 4,
  },
  brandSub: {
    color: colors.muted,
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 1.4,
  },
  titleBlock: {
    alignItems: "flex-start",
  },
  invoiceTitle: {
    color: colors.navy,
    fontSize: 26,
    fontWeight: "900",
  },
  invoiceNumber: {
    color: colors.tealDark,
    fontSize: 11,
    fontWeight: "900",
  },
  metaRow: {
    flexDirection: "row",
    gap: 9,
  },
  metaBox: {
    flex: 1,
    minHeight: 78,
    borderRadius: 14,
    backgroundColor: "#f7fbff",
    padding: 10,
  },
  metaLabel: {
    marginTop: 5,
    color: colors.muted,
    fontSize: 8,
    fontWeight: "900",
    textTransform: "uppercase",
  },
  metaValue: {
    marginTop: 4,
    color: colors.dark,
    fontSize: 11,
    fontWeight: "900",
  },
  parties: {
    gap: 10,
  },
  party: {
    borderRadius: 14,
    backgroundColor: "#fbfcff",
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
  },
  smallLabel: {
    color: colors.tealDark,
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 1,
  },
  partyName: {
    marginTop: 5,
    color: colors.dark,
    fontSize: 15,
    fontWeight: "900",
  },
  partyText: {
    marginTop: 3,
    color: colors.muted,
    fontSize: 10,
    lineHeight: 15,
  },
  itemsHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  sectionTitle: {
    color: colors.dark,
    fontSize: 15,
    fontWeight: "900",
  },
  recordCount: {
    color: colors.muted,
    fontSize: 9,
    fontWeight: "900",
  },
  recordList: {
    gap: 9,
  },
  recordRow: {
    flexDirection: "row",
    gap: 10,
    borderRadius: 14,
    backgroundColor: "#f7fbff",
    padding: 11,
  },
  recordMain: {
    flex: 1,
  },
  recordCode: {
    color: colors.navy,
    fontSize: 13,
    fontWeight: "900",
  },
  recordAddress: {
    marginTop: 3,
    color: colors.muted,
    fontSize: 9,
    lineHeight: 14,
  },
  recordDate: {
    marginTop: 5,
    color: colors.dark,
    fontSize: 9,
    fontWeight: "900",
  },
  recordAmount: {
    alignItems: "flex-end",
    minWidth: 94,
  },
  recordHours: {
    color: colors.dark,
    fontSize: 11,
    fontWeight: "900",
  },
  approved: {
    marginTop: 2,
    color: colors.tealDark,
    fontSize: 8,
    fontWeight: "900",
  },
  recordRate: {
    marginTop: 5,
    color: colors.muted,
    fontSize: 8,
    fontWeight: "800",
  },
  amount: {
    marginTop: 4,
    color: colors.navy,
    fontSize: 13,
    fontWeight: "900",
  },
  totalSection: {
    alignItems: "flex-end",
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 14,
  },
  totalLabel: {
    color: colors.muted,
    fontSize: 9,
    fontWeight: "900",
  },
  totalValue: {
    marginTop: 3,
    color: colors.navy,
    fontSize: 24,
    fontWeight: "900",
  },
  totalCurrency: {
    color: colors.tealDark,
    fontSize: 9,
    fontWeight: "900",
  },
  payment: {
    gap: 9,
    borderRadius: 16,
    backgroundColor: "#eefcff",
    borderWidth: 1,
    borderColor: "#cdeff0",
    padding: 12,
  },
  paymentIcon: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: colors.navy,
  },
  paymentCopy: {
    gap: 2,
  },
  paymentTitle: {
    color: colors.dark,
    fontSize: 14,
    fontWeight: "900",
  },
  bankField: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 10,
  },
  bankLabel: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: "800",
  },
  bankValue: {
    color: colors.dark,
    fontSize: 10,
    fontWeight: "900",
  },
  actions: {
    flexDirection: "row",
    gap: 10,
  },
  changeButton: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
    backgroundColor: "#edf2f7",
  },
  changeText: {
    color: colors.navy,
    fontSize: 10,
    fontWeight: "900",
  },
  printButton: {
    flex: 1,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderRadius: 15,
    backgroundColor: colors.navy,
  },
  printText: {
    color: colors.surface,
    fontSize: 10,
    fontWeight: "900",
  },
});
