import type {
  GeoPolygon,
} from "./geo";

export type JobDetailsStaff = {
  id: string;
  code: string | null;
  name: string;
  role: string;
};

export type JobDetailsProject = {
  id: string;
  code: string;
  name: string;
  title: string;
  type: string;
  remarks: string | null;

  address: string;
  postalCode: string | null;

  latitude: number | null;
  longitude: number | null;

  zoneRadius: number | null;
  zonePolygon: GeoPolygon | null;

  supervisorId: string | null;
};

export type JobDetailsOccurrence = {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  isAnyTime: boolean;
  isGpsOff: boolean;
};

export type JobDetailsData = {
  project: JobDetailsProject;

  occurrence: JobDetailsOccurrence;

  supervisor: JobDetailsStaff | null;

  cleaners: JobDetailsStaff[];
};
