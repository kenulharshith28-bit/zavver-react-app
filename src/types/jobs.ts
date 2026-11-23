export type JobsStaff = {
  id: string;

  name: string;

  /*
    Base/default role from team_members.
    Do not use this to decide project permissions.
  */
  role:
    | "Cleaner"
    | "Supervisor";
};


export type JobsProjectRole =
  | "Cleaner"
  | "Supervisor";


export type DatabaseJob = {
  reviewId:
    | string
    | null;

  occurrenceId: string;

  projectId: string;

  code: string;

  type: string;

  title: string;

  date: string;

  startTime: string;

  endTime: string;

  isAnyTime: boolean;

  address: string;

  status:
    | "In Progress"
    | "Pending"
    | "Scheduled"
    | "Completed"
    | "Incomplete";


  /*
    Project-specific role from project_team.
  */

  projectRole:
    JobsProjectRole;

  isProjectSupervisor:
    boolean;
};


export type JobsPageData = {
  staff:
    JobsStaff;

  jobs:
    DatabaseJob[];
};
