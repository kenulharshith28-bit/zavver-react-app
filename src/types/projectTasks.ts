export type ProjectTaskStatus =
  | "pending"
  | "completed";

export type ProjectTaskCompletion = {
  staffId: string;
  username: string | null;
  name: string | null;
  completedAt: string;
};

export type ProjectTask = {
  id: string;
  projectId: string;
  taskId: string;
  name: string;
  description: string;
  status: ProjectTaskStatus;

  // Legacy summary fields kept for compatibility.
  completedBy: string | null;
  completedByUsername: string | null;
  completedByName: string | null;
  completedAt: string | null;

  // Multi-user completion state.
  completedByCurrentUser: boolean;
  completions: ProjectTaskCompletion[];
};

export type CompleteProjectTaskResult = {
  taskId: string;
  status: ProjectTaskStatus;
  completedBy: string;
  completedByUsername: string | null;
  completedByName: string | null;
  completedAt: string;
  completedByCurrentUser: boolean;
  completions: ProjectTaskCompletion[];
};

export type ProjectTaskUpdateResult = {
  taskId: string;
  status: ProjectTaskStatus;
  completedBy: string | null;
  completedByUsername: string | null;
  completedByName: string | null;
  completedAt: string | null;
  completedByCurrentUser: boolean;
  completions: ProjectTaskCompletion[];
};
