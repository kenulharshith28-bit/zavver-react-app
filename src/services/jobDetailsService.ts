import { supabase } from "../lib/supabase";

import type {
  JobDetailsData,
  JobDetailsStaff,
} from "../types/jobDetails";

import type {
  GeoPolygon,
} from "../types/geo";

/* =========================================================
   JOB DETAILS
========================================================= */

export async function getJobDetails(
  projectId: string,
  occurrenceId: string,
): Promise<JobDetailsData> {
  /* =======================================================
     1. PROJECT
  ======================================================= */

  const {
    data: project,
    error: projectError,
  } = await supabase
    .from("projects")
    .select(`
      id,
      code,
      name,
      project_title,
      project_type,
      remarks,
      address,
      location,
      postal_code,
      latitude,
      longitude,
      zone_radius_m,
      zone_polygon,
      project_coordinator_id
    `)
    .eq("id", projectId)
    .single();

  if (projectError || !project) {
    console.error(
      "Project loading error:",
      projectError,
    );

    throw new Error(
      "Unable to load project details.",
    );
  }

  /* =======================================================
     2. EXACT PROJECT OCCURRENCE
  ======================================================= */

  const {
    data: occurrence,
    error: occurrenceError,
  } = await supabase
    .from("project_occurrences")
    .select(`
      id,
      project_id,
      occurrence_date,
      start_time,
      end_time
    `)
    .eq("id", occurrenceId)
    .eq("project_id", projectId)
    .single();

  if (
    occurrenceError ||
    !occurrence
  ) {
    console.error(
      "Occurrence loading error:",
      occurrenceError,
    );

    throw new Error(
      "Unable to load the scheduled job.",
    );
  }

  /* =======================================================
     3. SUPERVISOR
     
     Confirmed:
     project_coordinator_id = Supervisor
  ======================================================= */

  let supervisor:
    | JobDetailsStaff
    | null = null;

  if (
    project.project_coordinator_id
  ) {
    const {
      data:
        supervisorData,
      error:
        supervisorError,
    } = await supabase
      .from("team_members")
      .select(`
        id,
        code,
        name,
        role
      `)
      .eq(
        "id",
        project.project_coordinator_id,
      )
      .maybeSingle();

    if (
      supervisorError
    ) {
      console.warn(
        "Supervisor loading error:",
        supervisorError,
      );
    }

    if (
      supervisorData
    ) {
      supervisor =
        supervisorData as JobDetailsStaff;
    }
  }

  /* =======================================================
     4. PROJECT CLEANER ASSIGNMENTS
  ======================================================= */

  const {
    data:
      assignments,
    error:
      assignmentError,
  } = await supabase
    .from("project_cleaners")
    .select(`
      cleaner_id
    `)
    .eq(
      "project_id",
      projectId,
    );

  if (
    assignmentError
  ) {
    console.error(
      "Cleaner assignment error:",
      assignmentError,
    );

    throw new Error(
      "Unable to load assigned cleaning staff.",
    );
  }

  const cleanerIds =
    (
      assignments ?? []
    )
      .map(
        (assignment) =>
          assignment.cleaner_id,
      )
      .filter(
        (
          id,
        ): id is string =>
          Boolean(id),
      );

  /* =======================================================
     5. CLEANER DETAILS
  ======================================================= */

  let cleaners:
    JobDetailsStaff[] = [];

  if (
    cleanerIds.length > 0
  ) {
    const {
      data:
        cleanerData,
      error:
        cleanerError,
    } = await supabase
      .from("team_members")
      .select(`
        id,
        code,
        name,
        role
      `)
      .in(
        "id",
        cleanerIds,
      );

    if (
      cleanerError
    ) {
      console.error(
        "Cleaner loading error:",
        cleanerError,
      );

      throw new Error(
        "Unable to load cleaning team.",
      );
    }

    cleaners =
      (
        cleanerData ??
        []
      ) as JobDetailsStaff[];
  }

  /* =======================================================
     6. RETURN DATA
  ======================================================= */

  return {
    project: {
      id:
        project.id,

      code:
        project.code ??
        "JOB",

      name:
        project.name ??
        "Cleaning Job",

      title:
        project.project_title ??
        project.name ??
        "Cleaning Job",

      type:
        project.project_type ??
        "Cleaning",

      remarks:
        project.remarks ?? null,

      address:
        project.address ??
        project.location ??
        "Address unavailable",

      postalCode:
        project.postal_code,

      latitude:
        project.latitude,

      longitude:
        project.longitude,

      zoneRadius:
        project.zone_radius_m,

      zonePolygon:
        project.zone_polygon as GeoPolygon | null,

      supervisorId:
        project.project_coordinator_id,
    },

    occurrence: {
      id:
        occurrence.id,

      date:
        occurrence.occurrence_date,

      startTime:
        occurrence.start_time,

      endTime:
        occurrence.end_time,
    },

    supervisor,

    cleaners,
  };
}
