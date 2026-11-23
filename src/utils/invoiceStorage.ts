import AsyncStorage from "@react-native-async-storage/async-storage";

import type { InvoiceJobRecord } from "../types/invoice";
import { validateInvoiceRecords } from "./invoiceDocument";

const INVOICE_RECORDS_KEY = "zavver_invoice_records";

export async function saveInvoiceRecords(records: InvoiceJobRecord[]) {
  if (records.length) validateInvoiceRecords(records);
  await AsyncStorage.setItem(INVOICE_RECORDS_KEY, JSON.stringify(records));
}

export async function loadInvoiceRecords(): Promise<InvoiceJobRecord[]> {
  const saved = await AsyncStorage.getItem(INVOICE_RECORDS_KEY);

  if (!saved) {
    return [];
  }

  let parsed: unknown;
  try { parsed = JSON.parse(saved); }
  catch { throw new Error("Saved invoice selection is invalid. Select the work records again."); }
  if (!Array.isArray(parsed) || parsed.some(item => !item || typeof item !== "object" ||
      ["id", "type", "date", "displayDate", "projectAddress", "workerId", "workerName", "clientId", "clientName", "clientAddress"].some(key => typeof item[key] !== "string") ||
      !["completed", "incomplete"].includes(item.status) || !["house", "building"].includes(item.icon))) {
    throw new Error("Saved invoice selection is incomplete. Select the work records again.");
  }
  const records = parsed as InvoiceJobRecord[];
  if (records.length) validateInvoiceRecords(records);
  return records;
}

export async function clearInvoiceRecords() {
  await AsyncStorage.removeItem(INVOICE_RECORDS_KEY);
}
