import { supabase } from "../lib/supabase";
import type { InvoiceJobRecord } from "../types/invoice";
import { clearCurrentSession, getMobileSessionToken } from "../utils/currentUser";
import { validateInvoiceRecords } from "../utils/invoiceDocument";

export type InvoiceWorkerProfile = {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  abn: string | null;
  accountName: string | null;
  bsb: string | null;
  accountNumber: string | null;
};

type RpcResponse = {
  success?: boolean;
  message?: string;
  data?: {
    id?: string;
    name?: string;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    abn?: string | null;
    accountName?: string | null;
    bsb?: string | null;
    accountNumber?: string | null;
  };
};

export async function loadInvoiceWorkerProfile(): Promise<InvoiceWorkerProfile> {
  const token = await getMobileSessionToken();
  if (!token) throw new Error("Your session has expired. Please log in again.");

  const { data, error } = await supabase.rpc("mobile_get_invoice_worker_profile", {
    p_token: token,
  });

  if (await getMobileSessionToken() !== token) {
    throw new Error("Your session has changed. Please reopen the invoice from History.");
  }

  if (error) {
    if (/invalid or expired mobile session/i.test(error.message || "")) {
      await clearCurrentSession();
      throw new Error("Your session has expired. Please log in again.");
    }
    if (error.code === "PGRST202" || error.code === "42883") {
      throw new Error("Invoice worker details are unavailable until the invoice-profile database migration is deployed.");
    }
    throw new Error(error.message || "Could not load worker invoice details.");
  }

  const response = data as RpcResponse;
  if (response?.success !== true ||
      typeof response.data?.id !== "string" || !response.data.id.trim() ||
      typeof response.data.name !== "string" || !response.data.name.trim()) {
    throw new Error(response?.message || "Could not load worker invoice details.");
  }

  const optionalFields = ["address", "phone", "email", "abn", "accountName", "bsb", "accountNumber"] as const;
  for (const key of optionalFields) {
    if (response.data[key] != null && typeof response.data[key] !== "string") {
      throw new Error("Worker invoice details contain an invalid field. Please contact your administrator.");
    }
  }

  return {
    id: response.data.id,
    name: response.data.name.trim(),
    address: response.data.address?.trim() || null,
    phone: response.data.phone?.trim() || null,
    email: response.data.email?.trim() || null,
    abn: response.data.abn?.trim() || null,
    accountName: response.data.accountName?.trim() || null,
    bsb: response.data.bsb?.trim() || null,
    accountNumber: response.data.accountNumber?.trim() || null,
  };
}

/** Attach current employee-register details without changing work-record ownership. */
export function applyInvoiceWorkerProfile(
  records: InvoiceJobRecord[],
  profile: InvoiceWorkerProfile,
): InvoiceJobRecord[] {
  if (!records.length) return [];
  validateInvoiceRecords(records);
  if (records.some(record => record.workerId !== profile.id)) {
    throw new Error("These work records belong to another worker. Please select your jobs again from History.");
  }
  return records.map(record => ({
    ...record,
    workerName: profile.name,
    workerAddress: profile.address ?? undefined,
    workerPhone: profile.phone ?? undefined,
    workerEmail: profile.email ?? undefined,
    workerAbn: profile.abn ?? undefined,
    workerAccountName: profile.accountName ?? undefined,
    workerBsb: profile.bsb ?? undefined,
    workerAccountNumber: profile.accountNumber ?? undefined,
  }));
}
