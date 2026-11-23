import type { SavedActivityLocation } from "./breakLocation";

export type HistoryStatus = "Complete" | "Incomplete";

export type HistoryJob = {
  reviewId: string;
  projectId: string;
  occurrenceId: string | null;
  projectCode: string;
  projectTitle: string;
  projectType: string;
  address: string;
  scheduledDate: string;
  status: HistoryStatus;
  signInTime: string | null;
  signOutTime: string;
  workingHours: number;
  hourlyRate: number;
  amount: number;
  staffId: string;
  staffName: string;
  staffUsername: string | null;
  prePhotoCount: number;
  postPhotoCount: number;
  preRemarks: string | null;
  postRemarks: string | null;
};

export type HistoryBreak = {
  id: string;
  startTime: string;
  endTime: string | null;
};

export type HistoryActivity = SavedActivityLocation & {
  id: string;
  eventType: string;
  eventTime: string;
  note: string | null;
  insideZone: boolean | null;
};

export type HistoryTask = {
  id: string;
  name: string;
  description: string | null;
  status: "pending" | "completed";
  completedByUsername: string | null;
  completedAt: string | null;
};

export type HistoryDetail = {
  job: HistoryJob;
  breaks: HistoryBreak[];
  activityLogs: HistoryActivity[];
  tasks: HistoryTask[];
};
