import AsyncStorage from "@react-native-async-storage/async-storage";

import type { InvoiceJobRecord } from "../types/invoice";

const INVOICE_RECORDS_KEY = "zavver_invoice_records";

export async function saveInvoiceRecords(records: InvoiceJobRecord[]) {
  await AsyncStorage.setItem(INVOICE_RECORDS_KEY, JSON.stringify(records));
}

export async function loadInvoiceRecords(): Promise<InvoiceJobRecord[]> {
  const saved = await AsyncStorage.getItem(INVOICE_RECORDS_KEY);

  if (!saved) {
    return [];
  }

  try {
    const parsed = JSON.parse(saved) as unknown;
    return Array.isArray(parsed) ? (parsed as InvoiceJobRecord[]) : [];
  } catch {
    return [];
  }
}

export async function clearInvoiceRecords() {
  await AsyncStorage.removeItem(INVOICE_RECORDS_KEY);
}
