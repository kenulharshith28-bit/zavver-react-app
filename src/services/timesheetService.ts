import {
  supabase,
} from "../lib/supabase";

import {
  clearCurrentSession,
  getCurrentStaff,
  getMobileSessionToken,
} from "../utils/currentUser";

import type {
  TimesheetData,
  TimesheetRuntime,
  TimesheetStatus,
} from "../types/timesheet";

import type {
  GeoPolygon,
} from "../types/geo";

import {
  validWorkZone,
  type WorkZone,
} from "./gpsService";


type RpcResponse<T> = {
  success: boolean;

  message?: string;

  data?: T;
};


/* =========================================================
   GET SECURE SESSION TOKEN
========================================================= */

async function requireToken() {
  const token =
    await getMobileSessionToken();


  if (!token) {
    throw new Error(
      "Your login session has expired. Please login again.",
    );
  }


  return token;
}


function numberOrNull(
  value:
    | number
    | null
    | undefined,
) {
  const numberValue =
    value == null
      ? null
      : Number(value);

  return numberValue != null &&
    Number.isFinite(numberValue)
    ? numberValue
    : null;
}


/* =========================================================
   RPC ERROR
========================================================= */

function handleRpcError(
  error: {
    message?: string;

    details?:
      | string
      | null;

    hint?:
      | string
      | null;

    code?: string;
  },
): never {
  console.error(
    "Secure Timesheet RPC error:",
    error,
  );


  const message =
    error.message ??
    "Unable to complete the request.";


  if (
    message
      .toLowerCase()
      .includes(
        "invalid or expired mobile session",
      )
  ) {
    void clearCurrentSession();


    throw new Error(
      "Your session has expired. Please login again.",
    );
  }


  throw new Error(
    message,
  );
}


/* =========================================================
   START / LOAD TIMESHEET
========================================================= */

export async function startOrLoadTimesheet(
  projectId: string,
  occurrenceId: string,
): Promise<TimesheetData> {
  const token =
    await requireToken();


  const {
    data,
    error,
  } = await supabase.rpc(
    "mobile_start_or_load_timesheet",
    {
      p_token:
        token,

      p_project_id:
        projectId,

      p_occurrence_id:
        occurrenceId,
    },
  );


  if (error) {
    handleRpcError(
      error,
    );
  }


  const response =
    data as RpcResponse<TimesheetData>;


  if (
    !response.success ||
    !response.data
  ) {
    throw new Error(
      response.message ??
      "Unable to load Timesheet.",
    );
  }


  return response.data;
}


/* =========================================================
   LOAD TIMESHEET WORK ZONE
========================================================= */

export async function loadTimesheetWorkZone(
  projectId: string,
): Promise<WorkZone | null> {
  const {
    data,
    error,
  } = await supabase
    .from(
      "projects",
    )
    .select(`
      latitude,
      longitude,
      zone_radius_m,
      zone_polygon
    `)
    .eq(
      "id",
      projectId,
    )
    .single();

  if (
    error ||
    !data
  ) {
    console.error(
      "Timesheet work-zone load error:",
      error,
    );

    throw new Error(
      "Unable to load work-zone details.",
    );
  }

  const candidate: WorkZone = {
    latitude:
      numberOrNull(
        data.latitude,
      ),
    longitude:
      numberOrNull(
        data.longitude,
      ),
    radiusMetres:
      numberOrNull(
        data.zone_radius_m,
      ),
    zonePolygon:
      data.zone_polygon as GeoPolygon | null,
  };

  return validWorkZone(
    candidate,
  )
    ? candidate
    : null;
}


/* =========================================================
   LOAD TIMESHEET BY REVIEW

   Read-only confirmation-page loader.
   mobile_refresh_timesheet validates the mobile session and
   review ownership before any project details are assembled.
========================================================= */

export async function loadTimesheetByReview(
  projectId: string,
  occurrenceId: string,
  reviewId: string,
): Promise<TimesheetData> {
  const runtime =
    await refreshTimesheetRuntime(
      reviewId,
    );


  if (
    runtime.review.id !==
      reviewId ||
    runtime.review.projectId !==
      projectId ||
    runtime.review.occurrenceId !==
      occurrenceId
  ) {
    throw new Error(
      "This completion page does not match your active Timesheet review.",
    );
  }


  const currentStaff =
    await getCurrentStaff();


  if (!currentStaff) {
    throw new Error(
      "Your login session has expired. Please login again.",
    );
  }


  const [
    projectResult,
    occurrenceResult,
    assignmentResult,
  ] = await Promise.all([
    supabase
      .from("projects")
      .select(`
        id,
        code,
        name,
        project_title,
        project_type,
        remarks,
        address,
        location
      `)
      .eq(
        "id",
        projectId,
      )
      .single(),

    supabase
      .from("project_occurrences")
      .select(`
        id,
        project_id,
        occurrence_date,
        start_time,
        end_time
      `)
      .eq(
        "id",
        occurrenceId,
      )
      .eq(
        "project_id",
        projectId,
      )
      .single(),

    supabase
      .from("project_team")
      .select("is_actual_supervisor")
      .eq(
        "project_id",
        projectId,
      )
      .eq(
        "team_member_id",
        currentStaff.id,
      )
      .maybeSingle(),
  ]);


  if (
    projectResult.error ||
    !projectResult.data
  ) {
    console.error(
      "Completion project load error:",
      projectResult.error,
    );

    throw new Error(
      "Unable to load project details.",
    );
  }


  if (
    occurrenceResult.error ||
    !occurrenceResult.data
  ) {
    console.error(
      "Completion occurrence load error:",
      occurrenceResult.error,
    );

    throw new Error(
      "Unable to load scheduled job details.",
    );
  }


  if (assignmentResult.error) {
    console.error(
      "Completion project role load error:",
      assignmentResult.error,
    );
  }


  const project =
    projectResult.data;

  const occurrence =
    occurrenceResult.data;

  const isProjectSupervisor =
    Boolean(
      assignmentResult.data
        ?.is_actual_supervisor,
    ) ||
    (
      runtime.review.cleanerId ===
        null &&
      runtime.review.supervisorId ===
        currentStaff.id
    );


  return {
    staff: {
      id: currentStaff.id,
      code: currentStaff.code,
      name: currentStaff.name,
      role: currentStaff.role,
      hourlyRate:
        currentStaff.hourlyRate,
    },
    projectRole:
      isProjectSupervisor
        ? "Supervisor"
        : "Cleaner",
    isProjectSupervisor,
    project: {
      id: project.id,
      code:
        project.code ??
        "JOB",
      title:
        project.project_title ??
        project.name ??
        "Cleaning Job",
      type:
        project.project_type ??
        "Cleaning",
      address:
        project.address ??
        project.location ??
        "Address unavailable",
      remarks:
        project.remarks ??
        "",
      supervisorId:
        runtime.review.supervisorId,
    },
    occurrence: {
      id: occurrence.id,
      date:
        occurrence.occurrence_date,
      startTime:
        occurrence.start_time,
      endTime:
        occurrence.end_time,
    },
    review:
      runtime.review,
    breaks:
      runtime.breaks,
    activityLogs:
      runtime.activityLogs,
  };
}


/* =========================================================
   START BREAK
========================================================= */

export async function startTimesheetBreak(
  reviewId: string,
): Promise<TimesheetRuntime> {
  const token =
    await requireToken();


  const {
    data,
    error,
  } = await supabase.rpc(
    "mobile_start_break",
    {
      p_token:
        token,

      p_review_id:
        reviewId,
    },
  );


  if (error) {
    handleRpcError(
      error,
    );
  }


  const response =
    data as RpcResponse<TimesheetRuntime>;


  if (
    !response.success ||
    !response.data
  ) {
    throw new Error(
      response.message ??
      "Unable to start break.",
    );
  }


  return response.data;
}


/* =========================================================
   END BREAK
========================================================= */

export async function endTimesheetBreak(
  reviewId: string,
): Promise<TimesheetRuntime> {
  const token =
    await requireToken();


  const {
    data,
    error,
  } = await supabase.rpc(
    "mobile_end_break",
    {
      p_token:
        token,

      p_review_id:
        reviewId,
    },
  );


  if (error) {
    handleRpcError(
      error,
    );
  }


  const response =
    data as RpcResponse<TimesheetRuntime>;


  if (
    !response.success ||
    !response.data
  ) {
    throw new Error(
      response.message ??
      "Unable to end break.",
    );
  }


  return response.data;
}


/* =========================================================
   FINISH TIMESHEET
========================================================= */

export async function finishTimesheet(
  reviewId: string,
  status: TimesheetStatus,
): Promise<TimesheetRuntime> {
  const token =
    await requireToken();


  const {
    data,
    error,
  } = await supabase.rpc(
    "mobile_finish_timesheet",
    {
      p_token:
        token,

      p_review_id:
        reviewId,

      p_status:
        status,
    },
  );


  if (error) {
    handleRpcError(
      error,
    );
  }


  const response =
    data as RpcResponse<TimesheetRuntime>;


  if (
    !response.success ||
    !response.data
  ) {
    throw new Error(
      response.message ??
      "Unable to finish the job.",
    );
  }


  return response.data;
}


/* =========================================================
   REFRESH
========================================================= */

export async function refreshTimesheetRuntime(
  reviewId: string,
): Promise<TimesheetRuntime> {
  const token =
    await requireToken();


  const {
    data,
    error,
  } = await supabase.rpc(
    "mobile_refresh_timesheet",
    {
      p_token:
        token,

      p_review_id:
        reviewId,
    },
  );


  if (error) {
    handleRpcError(
      error,
    );
  }


  const response =
    data as RpcResponse<TimesheetRuntime>;


  if (
    !response.success ||
    !response.data
  ) {
    throw new Error(
      response.message ??
      "Unable to refresh Timesheet.",
    );
  }


  return response.data;
}
