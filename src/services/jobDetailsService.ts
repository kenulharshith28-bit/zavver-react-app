import { supabase } from "../lib/supabase";
import { getMobileSessionToken } from "../utils/currentUser";

import type { JobDetailsData, JobDetailsStaff } from "../types/jobDetails";
import type { GeoPolygon } from "../types/geo";

type ProjectTeamMember = {
  id: string;
  name: string;
  role: "Supervisor" | "Cleaner";
  baseRole?: string | null;
};

export type ScheduledJob = {
  project: {
    id: string;
    code: string | null;
    name: string | null;
    project_title: string | null;
    project_type: string | null;
    remarks: string | null;
    address: string | null;
    location: string | null;
    postal_code: string | null;
    latitude: number | null;
    longitude: number | null;
    zone_radius_m: number | null;
    zone_polygon: GeoPolygon | null;
    project_coordinator_id: string | null;
  };
  occurrence: {
    id: string;
    occurrence_date: string;
    start_time: string;
    end_time: string;
    is_any_time: boolean;
    is_gps_off: boolean;
  };
  isProjectSupervisor: boolean;
  members: ProjectTeamMember[] | null;
};

export async function getScheduledJob(
  projectId: string,
  occurrenceId: string,
  token: string | null,
  reviewId?: string,
): Promise<ScheduledJob> {
  if (!token) throw new Error("Your session has expired. Please log in again.");

  const { data, error } = await supabase.rpc("mobile_get_scheduled_job", {
    p_project_id: projectId,
    p_occurrence_id: occurrenceId,
    p_review_id: reviewId ?? null,
    p_token: token,
  });

  if (error) {
    if (/invalid or expired mobile session/i.test(error.message)) {
      throw new Error("Your session has expired. Please log in again.");
    }
    if (error.code === "PGRST202") {
      throw new Error(
        "The scheduled job service requires the latest Supabase migration.",
      );
    }
    throw new Error(error.code === "P0001" ? error.message : "Unable to load the scheduled job.");
  }

  const job = data as ScheduledJob | null;
  if (job?.project?.id !== projectId || job?.occurrence?.id !== occurrenceId ||
      typeof job.isProjectSupervisor !== "boolean") {
    throw new Error("Unable to load the scheduled job.");
  }
  if (typeof job.occurrence.is_gps_off !== "boolean") {
    throw new Error("The scheduled job service is missing the GPS setting. Apply the latest Supabase migration.");
  }
  return job;
}

function getAssignedTeam(value: ScheduledJob["members"]): {
  supervisor: JobDetailsStaff | null;
  cleaners: JobDetailsStaff[];
} {
  const rawMembers = Array.isArray(value) ? value : [];
  const members = rawMembers.filter(
    (member): member is ProjectTeamMember => Boolean(
      member && typeof member.id === "string" && typeof member.name === "string" &&
      (member.role === "Supervisor" || member.role === "Cleaner"),
    ),
  );
  const supervisors = members.filter(member => member.role === "Supervisor");
  const cleaners = members.filter(member => member.role === "Cleaner");
  const toStaff = (member: ProjectTeamMember): JobDetailsStaff => ({
    id: member.id,
    code: null,
    name: member.name,
    role: member.baseRole ?? member.role,
  });

  return {
    supervisor: supervisors.length > 0 ? toStaff(supervisors[0]) : null,
    cleaners: cleaners.map(toStaff),
  };
}

export async function getJobDetails(
  projectId: string,
  occurrenceId: string,
): Promise<JobDetailsData> {
  const token = await getMobileSessionToken();
  const { project, occurrence, members } = await getScheduledJob(projectId, occurrenceId, token);
  const team = getAssignedTeam(members);

  return {
    project: {
      id: project.id,
      code: project.code ?? "JOB",
      name: project.name ?? "Cleaning Job",
      title: project.project_title ?? project.name ?? "Cleaning Job",
      type: project.project_type ?? "Cleaning",
      remarks: project.remarks ?? null,
      address: project.address ?? project.location ?? "Address unavailable",
      postalCode: project.postal_code,
      latitude: project.latitude,
      longitude: project.longitude,
      zoneRadius: project.zone_radius_m,
      zonePolygon: project.zone_polygon,
      supervisorId: team.supervisor?.id ?? project.project_coordinator_id ?? null,
    },
    occurrence: {
      id: occurrence.id,
      date: occurrence.occurrence_date,
      startTime: occurrence.start_time,
      endTime: occurrence.end_time,
      isAnyTime: occurrence.is_any_time === true,
      isGpsOff: occurrence.is_gps_off,
    },
    supervisor: team.supervisor,
    cleaners: team.cleaners,
  };
}
