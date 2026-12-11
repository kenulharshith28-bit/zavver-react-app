import { supabase } from "../lib/supabase";
import type { HomeStaff } from "../types/home";
import { normalizeMobileRole } from "../utils/mobileRole";

type ScheduledJob = {
  occurrenceId: string;
  projectId: string;
  code: string | null;
  name: string | null;
  title: string | null;
  type: string | null;
  address: string | null;
  location: string | null;
  date: string;
  startTime: string;
  endTime: string;
  isAnyTime: boolean;
  isProjectSupervisor: boolean;
  completedReviewId: string | null;
  activeReviewId: string | null;
  incompleteReviewId: string | null;
  anyReviewId: string | null;
};

type AssignedSchedule = {
  staff: HomeStaff;
  jobs: ScheduledJob[];
};

export async function getAssignedSchedule(token: string, fromDate?: string): Promise<AssignedSchedule> {
  const { data, error } = await supabase.rpc("mobile_get_assigned_schedule", {
    p_token: token,
    p_from_date: fromDate ?? null,
  });

  if (error?.message === "Invalid or expired mobile session.") {
    throw new Error("Your session has expired. Please sign in again.");
  }
  if (error || !data?.staff || !Array.isArray(data.jobs)) {
    throw new Error("Unable to load your assigned schedule.");
  }

  // Normalize only the base profile role. Do not change job assignment flags.
  return {
    ...data,
    staff: { ...data.staff, role: normalizeMobileRole(data.staff.role) },
  };
}
