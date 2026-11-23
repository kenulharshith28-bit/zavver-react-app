export type HomeStaff = {
  id: string;

  code:
    | string
    | null;

  name: string;

  /*
    Base/default HR role.

    Do not use this to decide a person's
    role inside a specific project.
  */
  role:
    | "Cleaner"
    | "Supervisor";

  username:
    | string
    | null;
};


export type HomeProjectRole =
  | "Cleaner"
  | "Supervisor";


export type HomeJob = {
  reviewId:
    | string
    | null;

  occurrenceId: string;

  projectId: string;

  code: string;

  projectName: string;

  title: string;

  projectType: string;

  address: string;

  date: string;

  startTime: string;

  endTime: string;

  isAnyTime: boolean;

  status:
    | "pending"
    | "active"
    | "completed";


  /*
    Project-specific role coming from project_team.

    is_actual_supervisor = true  -> Supervisor
    is_actual_supervisor = false -> Cleaner
  */

  projectRole:
    HomeProjectRole;

  isProjectSupervisor:
    boolean;
};


export type HomeData = {
  staff: HomeStaff;

  todayJobs:
    HomeJob[];

  upcomingJobs:
    HomeJob[];
};
