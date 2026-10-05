import { supabase } from "../lib/supabase";
import { clearCurrentSession, getMobileSessionToken } from "../utils/currentUser";
import type { HistoryDetail, HistoryJob } from "../types/history";

type RpcResponse<T> = {
  success: boolean;
  message?: string;
  data?: T;
};

async function requireToken() {
  const token = await getMobileSessionToken();

  if (!token) {
    throw new Error("Your session has expired. Please log in again.");
  }

  return token;
}

function fail(error: { message?: string }): never {
  const message = error.message || "Could not retrieve your job history.";

  if (/invalid or expired mobile session/i.test(message)) {
    void clearCurrentSession();
    throw new Error("Your session has expired. Please log in again.");
  }

  throw new Error(message);
}

export async function loadJobHistory(): Promise<HistoryJob[]> {
  const { data, error } = await supabase.rpc("mobile_list_job_history", {
    p_token: await requireToken(),
  });

  if (error) {
    return fail(error);
  }

  const response = data as RpcResponse<HistoryJob[]>;

  if (!response?.success || !Array.isArray(response.data)) {
    throw new Error(response?.message || "Could not load job history.");
  }

  return response.data;
}

export async function loadJobHistoryDetail(
  reviewId: string,
): Promise<HistoryDetail> {
  const { data, error } = await supabase.rpc("mobile_get_job_history_detail", {
    p_review_id: reviewId,
    p_token: await requireToken(),
  });

  if (error) {
    return fail(error);
  }

  const response = data as RpcResponse<HistoryDetail>;

  if (!response?.success || !response.data) {
    throw new Error(response?.message || "Could not load completed job details.");
  }

  return response.data;
}
