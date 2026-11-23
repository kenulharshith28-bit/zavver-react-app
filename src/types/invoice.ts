export type HistoryStatusForInvoice =
  | "completed"
  | "incomplete";

export type InvoiceJobRecord = {
  reviewId?: string;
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
  workerAddress?: string;
  workerPhone?: string;
  workerEmail?: string;
  workerAbn?: string;
  workerBsb?: string;
  workerAccountNumber?: string;
  workerAccountName?: string;
  companyName?: string;
  companyAddress?: string;
  clientId: string;
  clientName: string;
  clientAddress: string;
  icon: "house" | "building";
};
