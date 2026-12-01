import type { SavedActivityLocation } from "./breakLocation";

export type TimesheetBaseRole =
  | "Cleaner"
  | "Supervisor";


export type TimesheetProjectRole =
  | "Cleaner"
  | "Supervisor";


export type TimesheetStatus =
  | "Complete"
  | "Incomplete";


export type TimesheetStaff = {
  id: string;

  code: string | null;

  name: string;

  /*
    This is the normal/base role from team_members.

    DO NOT use this to decide project permissions.
  */
  role:
    TimesheetBaseRole;

  hourlyRate: number;
};


export type TimesheetProject = {
  id: string;

  code: string;

  title: string;

  type: string;

  address: string;

  remarks: string;

  supervisorId:
    | string
    | null;
};


export type TimesheetOccurrence = {
  id: string;

  date: string;

  startTime: string;

  endTime: string;
  isGpsOff: boolean;
};


export type TimesheetReview = {
  id: string;

  projectId: string;

  occurrenceId:
    | string
    | null;

  scheduledDate: string;

  status:
    TimesheetStatus;

  signInTime:
    | string
    | null;

  signOutTime:
    | string
    | null;

  workingHours: number;

  hourlyRate: number;

  amount: number;

  cleanerId:
    | string
    | null;

  supervisorId:
    | string
    | null;

  preInspectionPhotos:
    unknown[];

  postInspectionPhotos:
    unknown[];

  preInspectionRemarks:
    string;

  postInspectionRemarks:
    string;
};


export type TimesheetBreak = {
  id: string;

  jobReviewId: string;

  breakStartTime: string;

  breakEndTime:
    | string
    | null;
};


export type TimesheetActivityLog = SavedActivityLocation & {
  id: string;

  jobReviewId: string;

  staffId:
    | string
    | null;

  eventType: string;

  eventTime: string;

  latitude:
    | number
    | null;

  longitude:
    | number
    | null;

  insideZone:
    | boolean
    | null;

  note: string;
};


export type TimesheetRuntime = {
  review:
    TimesheetReview;

  breaks:
    TimesheetBreak[];

  activityLogs:
    TimesheetActivityLog[];
};


export type TimesheetData = {
  staff:
    TimesheetStaff;


  /*
    THIS decides the UI.

    It comes from:

    project_team.is_actual_supervisor
  */

  projectRole:
    TimesheetProjectRole;


  isProjectSupervisor:
    boolean;


  project:
    TimesheetProject;

  occurrence:
    TimesheetOccurrence;

  review:
    TimesheetReview;

  breaks:
    TimesheetBreak[];

  activityLogs:
    TimesheetActivityLog[];
};
