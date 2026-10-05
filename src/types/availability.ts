export type AvailabilityDay = {
  date: string;

  dayName: string;

  isAvailable: boolean;

  note:
    | string
    | null;
};

export type AvailabilityPeriod = {
  periodId:
    | string
    | null;

  periodStart: string;

  periodEnd: string;

  editable: boolean;

  submittedAt:
    | string
    | null;

  days: AvailabilityDay[];
};

export type SaveAvailabilityDay = {
  date: string;

  isAvailable: boolean;

  note:
    | string
    | null;
};
