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

import {
  getVerifiedInsideGPSFix,
  validWorkZone,
  type WorkZone,
} from "./gpsService";
import { activateShiftTracking, finishTrackedShift, stopTrackingForReview } from "./backgroundLocationService";
import { measureTimesheetRequest } from "../utils/requestTiming";
import { breakLocationRpcFields, captureBreakLocation, captureVerifiedBreakEndLocation } from "./breakLocationService";
import { getScheduledJob, type ScheduledJob } from "./jobDetailsService";


type RpcResponse<T> = {
  success: boolean;

  message?: string;

  data?: T;
};


/* =========================================================
   GET SECURE SESSION TOKEN
========================================================= */

async function requireToken(tokenRequest?: Promise<string | null>) {
  const token =
    await (tokenRequest ?? getMobileSessionToken());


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
  options: {
    scheduledJob?: Promise<ScheduledJob>;
    sessionToken?: Promise<string | null>;
    reviewId?: string;
  } = {},
): Promise<TimesheetData> {
  const tokenRequest = (options.sessionToken ?? measureTimesheetRequest("session", getMobileSessionToken))
    .catch(() => null);
  const jobRequest = options.scheduledJob ?? measureTimesheetRequest("workZone", async () =>
    getScheduledJob(projectId, occurrenceId, await tokenRequest, options.reviewId)
  );
  const zoneResult = jobRequest.then(getTimesheetWorkZone).catch(() => null);
  let result: TimesheetData;
  let verifiedStartFix: Awaited<ReturnType<typeof getVerifiedInsideGPSFix>> | undefined;
  if (options.reviewId) {
    // Opening an existing shift must not create a sign-in or end a break.
    result = await loadTimesheetByReview(projectId, occurrenceId, options.reviewId, tokenRequest, jobRequest);
  } else {
    const [token, scheduledJob] = await Promise.all([requireToken(tokenRequest), jobRequest]);
    const isGpsOff = scheduledJob.occurrence.is_gps_off === true;
    if (!isGpsOff) {
      const zone = await zoneResult;
      verifiedStartFix = await measureTimesheetRequest("startGPS", () => getVerifiedInsideGPSFix(zone));
    }
    result = await startTimesheetRequest(projectId, occurrenceId, token, isGpsOff);
    if (result.review.projectId !== projectId || result.review.occurrenceId !== occurrenceId) {
      throw new Error("The returned Timesheet does not match the requested project and occurrence.");
    }

    if (verifiedStartFix) {
      // Attach the exact verified fix to Sign In and create the initial Zone Entry.
      const { error: signInGpsError } = await supabase.rpc(
        "mobile_confirm_sign_in_location",
        {
          p_token: token,
          p_review_id: result.review.id,
          p_latitude: verifiedStartFix.latitude,
          p_longitude: verifiedStartFix.longitude,
          p_gps_accuracy_metres: verifiedStartFix.accuracyMetres,
          p_gps_observed_at: new Date(verifiedStartFix.timestamp).toISOString(),
        },
      );

      if (signInGpsError) {
        console.error("Sign-in GPS audit error:", signInGpsError);
        throw new Error(
          "The shift started, but its verified GPS audit could not be saved. Reopen the job and retry before continuing.",
        );
      }

      // Refresh immediately so the saved GPS audit appears on the Timesheet.
      const refreshed = await refreshTimesheetRuntime(
        result.review.id,
        Promise.resolve(token),
      );
      result = {
        ...result,
        review: refreshed.review,
        breaks: refreshed.breaks,
        activityLogs: refreshed.activityLogs,
      };
    }
  }
  if (result.occurrence.isGpsOff) {
    await stopTrackingForReview(result.review.id).catch(() => {
      console.warn("Could not clear previous location tracking for this shift.");
    });
    return result;
  }
  const zone = await zoneResult;
  await measureTimesheetRequest("trackingActivation", () => activateShiftTracking(result, zone, verifiedStartFix)).catch(() => {
    console.warn("Active job loaded, but background tracking needs recovery. Reopen the job and retry tracking.");
  });
  return result;
}

async function startTimesheetRequest(
  projectId: string,
  occurrenceId: string,
  token: string,
  isGpsOff: boolean,
): Promise<TimesheetData> {


  const {
    data,
    error,
  } = await measureTimesheetRequest("startRPC", () => supabase.rpc(
    "mobile_start_or_load_timesheet",
    {
      p_token:
        token,

      p_project_id:
        projectId,

      p_occurrence_id:
        occurrenceId,
    },
  ));


  if (error) {
    handleRpcError(
      error,
    );
  }


  const response =
    data as RpcResponse<Omit<TimesheetData, "occurrence"> & {
      occurrence: Omit<TimesheetData["occurrence"], "isGpsOff">;
    }>;


  if (
    !response.success ||
    !response.data
  ) {
    throw new Error(
      response.message ??
      "Unable to load Timesheet.",
    );
  }


  return {
    ...response.data,
    occurrence: { ...response.data.occurrence, isGpsOff },
  };
}


/* =========================================================
   LOAD TIMESHEET WORK ZONE
========================================================= */

export function getTimesheetWorkZone({ project, occurrence }: ScheduledJob): WorkZone | null {
  if (occurrence.is_gps_off === true) return null;
  const candidate: WorkZone = {
    latitude: numberOrNull(project.latitude),
    longitude: numberOrNull(project.longitude),
    radiusMetres: numberOrNull(project.zone_radius_m),
    zonePolygon: project.zone_polygon,
  };

  return validWorkZone(candidate) ? candidate : null;
}


/* =========================================================
   LOAD TIMESHEET BY REVIEW

   Read-only resume / confirmation-page loader.
   mobile_refresh_timesheet validates the mobile session and
   review ownership before any project details are assembled.
========================================================= */

export async function loadTimesheetByReview(
  projectId: string,
  occurrenceId: string,
  reviewId: string,
  sessionToken?: Promise<string | null>,
  scheduledJob?: Promise<ScheduledJob>,
): Promise<TimesheetData> {
  const tokenRequest = sessionToken ?? getMobileSessionToken();
  const runtime =
    await refreshTimesheetRuntime(
      reviewId,
      tokenRequest,
    );


  if (
    runtime.review.id !==
      reviewId ||
    runtime.review.projectId !==
      projectId ||
    (runtime.review.occurrenceId !== null &&
      runtime.review.occurrenceId !== occurrenceId)
  ) {
    throw new Error(
      "This Timesheet does not match the selected scheduled job. Reopen it from Jobs.",
    );
  }


  const currentStaff =
    await getCurrentStaff();


  if (!currentStaff) {
    throw new Error(
      "Your login session has expired. Please login again.",
    );
  }


  const { project, occurrence, isProjectSupervisor } = await (
    scheduledJob ?? getScheduledJob(projectId, occurrenceId, await tokenRequest, reviewId)
  );

  if (runtime.review.occurrenceId === null && runtime.review.scheduledDate !== occurrence.occurrence_date) {
    throw new Error("This Timesheet does not match the selected scheduled job. Reopen it from Jobs.");
  }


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
      isGpsOff: occurrence.is_gps_off === true,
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
  zone: WorkZone | null = null,
  isGpsOff = false,
): Promise<TimesheetRuntime> {
  const token =
    await requireToken();
  const location = isGpsOff ? null : await captureBreakLocation(reviewId, zone);


  const {
    data,
    error,
  } = await supabase.rpc(
    "mobile_start_break_with_gps",
    {
      p_token:
        token,

      p_review_id:
        reviewId,
      ...breakLocationRpcFields(location),
    },
  );


  if (error?.code === "PGRST202") {
    throw new Error("The server does not support break location recording yet. The break change was not confirmed.");
  }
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
  zone: WorkZone | null,
  isGpsOff = false,
): Promise<TimesheetRuntime> {
  const token =
    await requireToken();
  const location = isGpsOff ? null : await captureVerifiedBreakEndLocation(reviewId, zone);


  const {
    data,
    error,
  } = await supabase.rpc(
    "mobile_end_break_with_gps",
    {
      p_token:
        token,

      p_review_id:
        reviewId,
      ...breakLocationRpcFields(location),
    },
  );


  if (error?.code === "PGRST202") {
    throw new Error("The server does not support break location recording yet. The break change was not confirmed.");
  }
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
  return finishTrackedShift(reviewId, () => finishTimesheetRequest(reviewId, status));
}

/** End a team member's own timesheet without exposing a job-status choice.
 * The existing RPC records ended cleaner reviews as Complete; it updates only
 * this review, never the project's status or the supervisor's review.
 */
export async function endTimesheet(reviewId: string): Promise<TimesheetRuntime> {
  return finishTimesheet(reviewId, "Complete");
}

async function finishTimesheetRequest(reviewId: string, status: TimesheetStatus): Promise<TimesheetRuntime> {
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
  sessionToken?: Promise<string | null>,
): Promise<TimesheetRuntime> {
  const token =
    await requireToken(sessionToken);


  const {
    data,
    error,
  } = await measureTimesheetRequest("refreshRPC", () => supabase.rpc(
    "mobile_refresh_timesheet",
    {
      p_token:
        token,

      p_review_id:
        reviewId,
    },
  ));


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
