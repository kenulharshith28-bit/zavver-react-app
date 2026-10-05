export type HistoryStatusForInvoice =
  | "completed"
  | "incomplete";

export type InvoiceJobRecord = {
  id: string;
  type: string;
  status: HistoryStatusForInvoice;
  date: string;
  displayDate: string;
  projectAddress: string;
  scheduledHours: number;
  workedHours: number;
  approvedHours: number | null;
  hourlyRate: number;
  workerId: string;
  workerName: string;
  clientId: string;
  clientName: string;
  clientAddress: string;
  icon: "house" | "building";
};
