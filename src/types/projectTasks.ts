export type ProjectTaskStatus =
  | "pending"
  | "completed";

export type ProjectTask = {
  id: string;

  projectId: string;

  taskId: string;

  name: string;

  description: string;

  status: ProjectTaskStatus;

  completedBy:
    | string
    | null;

  completedByUsername:
    | string
    | null;

  completedByName:
    | string
    | null;

  completedAt:
    | string
    | null;
};

export type CompleteProjectTaskResult = {
  taskId: string;

  status: ProjectTaskStatus;

  completedBy: string;

  completedByUsername: string;

  completedByName:
    | string
    | null;

  completedAt: string;
};
