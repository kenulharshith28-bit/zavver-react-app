import { supabase } from "../lib/supabase";
import { clearCurrentSession, getMobileSessionToken } from "../utils/currentUser";
import type { HistoryActivity, HistoryDetail, HistoryJob } from "../types/history";
import { normalizeHistoryTeam } from "../utils/historyTeam";

export async function loadHistoryTeam(reviewId: string) {
  const { data, error } = await supabase.rpc("mobile_get_history_team", {
    p_review_id: reviewId, p_token: await requireToken(),
  });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") {
      throw new Error("Assigned team is unavailable until the history-team database migration is deployed.");
    }
    return fail(error);
  }
  if (data?.success !== true) throw new Error("Could not load the assigned team.");
  return normalizeHistoryTeam(data.data);
}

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

/** Read persisted activity for this completed review, independently of its summary. */
export async function loadHistoryActivity(reviewId: string): Promise<HistoryActivity[]> {
  const { data, error } = await supabase.rpc("mobile_get_history_activity", {
    p_review_id: reviewId,
    p_token: await requireToken(),
  });

  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") {
      throw new Error("Saved activity could not be refreshed. Please try again later.");
    }
    return fail(error);
  }

  const response = data as RpcResponse<HistoryActivity[]>;
  if (!response?.success || !Array.isArray(response.data)) {
    throw new Error(response?.message || "Could not load saved activity logs.");
  }
  return response.data;
}
