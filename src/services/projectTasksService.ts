import {
  supabase,
} from "../lib/supabase";

import {
  clearCurrentSession,
  getMobileSessionToken,
} from "../utils/currentUser";

import type {
  CompleteProjectTaskResult,
  ProjectTask,
  ProjectTaskStatus,
  ProjectTaskUpdateResult,
} from "../types/projectTasks";

type RpcResponse<T> = {
  success: boolean;
  message?: string;
  data?: T;
};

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
    "Secure project task RPC error:",
    { code: error.code },
  );

  const message =
    error.message ??
    "Unable to complete the task request.";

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

export async function loadProjectTasks(
  projectId: string,
  reviewId: string,
): Promise<ProjectTask[]> {
  const token =
    await requireToken();

  const {
    data,
    error,
  } = await supabase.rpc(
    "mobile_list_project_tasks",
    {
      p_token:
        token,
      p_project_id:
        projectId,
      p_job_review_id:
        reviewId,
    },
  );

  if (error) {
    console.error(
      "Failed to load project tasks:",
      error,
    );

    handleRpcError(
      error,
    );
  }

  const response =
    data as RpcResponse<ProjectTask[]>;

  if (
    !response.success ||
    !response.data
  ) {
    throw new Error(
      response.message ??
      "Unable to load project tasks.",
    );
  }

  return response.data;
}

export const getProjectTasks =
  loadProjectTasks;

export async function previewProjectTasks(
  projectId: string,
): Promise<ProjectTask[]> {
  const token =
    await requireToken();

  const {
    data,
    error,
  } = await supabase.rpc(
    "mobile_preview_project_tasks",
    {
      p_token:
        token,
      p_project_id:
        projectId,
    },
  );

  if (error) {
    console.error(
      "Failed to preview project tasks:",
      error,
    );

    handleRpcError(
      error,
    );
  }

  const response =
    data as RpcResponse<ProjectTask[]>;

  if (
    !response.success ||
    !response.data
  ) {
    throw new Error(
      response.message ??
      "Unable to preview project tasks.",
    );
  }

  return response.data;
}

export async function completeProjectTask(
  projectTaskId: string,
  reviewId: string,
): Promise<CompleteProjectTaskResult> {
  return await setProjectTaskStatus(projectTaskId, reviewId, "completed") as CompleteProjectTaskResult;
}

export async function setProjectTaskStatus(
  projectTaskId: string,
  reviewId: string,
  status: ProjectTaskStatus,
): Promise<ProjectTaskUpdateResult> {
  if (status !== "pending" && status !== "completed") throw new Error("Invalid task status.");
  const token =
    await requireToken();

  const {
    data,
    error,
  } = await supabase.rpc(
    status === "completed" ? "mobile_complete_project_task" : "mobile_uncomplete_project_task",
    {
      p_token:
        token,
      p_project_task_id:
        projectTaskId,
      p_job_review_id:
        reviewId,
    },
  );

  if (error) {
    handleRpcError(
      error,
    );
  }

  const response =
    data as RpcResponse<ProjectTaskUpdateResult>;

  if (
    !response?.success ||
    !response.data ||
    response.data.taskId !== projectTaskId ||
    response.data.completedByCurrentUser !== (status === "completed") ||
    !Array.isArray(response.data.completions) ||
    response.data.status !== (response.data.completions.length > 0 ? "completed" : "pending")
  ) {
    throw new Error(
      response?.message ??
      "Unable to update project task.",
    );
  }

  return response.data;
}
