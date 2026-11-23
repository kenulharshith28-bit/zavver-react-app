import type { InvoiceJobRecord } from "../types/invoice";

export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

export const invoiceMoney = (value: number) =>
  new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(value);

const provided = (value: string | undefined) => value?.trim() || "Not provided";

const ZAVVERS_COMPANY = {
  name: "Zavvers",
  addressLine1: "14A Newbury Street Balga",
  addressLine2: "WA 6061",
  email: "connect@zavvers.com.au",
  phone: "1800 957 229",
};

let lastReferenceTimestamp = 0;

function createReferenceNumber(generatedAt: Date): string {
  if (!Number.isFinite(generatedAt.getTime())) throw new Error("The invoice date must be valid.");
  const yyyy = generatedAt.getFullYear();
  const mm = String(generatedAt.getMonth() + 1).padStart(2, "0");
  const dd = String(generatedAt.getDate()).padStart(2, "0");
  // Keep separate previews distinct even when created in the same millisecond.
  lastReferenceTimestamp = Math.max(generatedAt.getTime(), lastReferenceTimestamp + 1);
  const uniquePart = lastReferenceTimestamp.toString(36).toUpperCase();
  return `ZAV-REF-${yyyy}${mm}${dd}-${uniquePart}`;
}

export function validateInvoiceRecords(records: InvoiceJobRecord[]) {
  if (!records.length) throw new Error("Select at least one work record from Job History.");
  const workerId = records[0].workerId;
  if (!workerId || records.some(row => row.workerId !== workerId)) {
    throw new Error("An invoice can contain records for only one worker.");
  }

  const keys = new Set<string>();
  for (const row of records) {
    if (row.status !== "completed") {
      throw new Error("Only completed jobs can be invoiced. Select completed jobs from History.");
    }

    if (!row.workerName?.trim() || !row.id || !/^\d{4}-\d{2}-\d{2}/.test(row.date) || !Number.isFinite(Date.parse(row.date))) {
      throw new Error("A work record is missing its worker, job reference or date.");
    }

    const values = [row.workedHours, row.hourlyRate, row.scheduledHours];
    if (row.approvedHours != null) values.push(row.approvedHours);
    if (values.some(value => !Number.isFinite(value) || value < 0)) {
      throw new Error("Work hours and hourly rates must be valid non-negative numbers.");
    }

    const key = row.reviewId || `${row.id}:${row.date}`;
    if (keys.has(key)) throw new Error("The invoice selection contains a duplicate work record.");
    keys.add(key);
  }
}

export function createInvoiceDocument(records: InvoiceJobRecord[], generatedAt = new Date()) {
  validateInvoiceRecords(records);

  const first = records[0];
  const worker = {
    id: first.workerId,
    name: first.workerName,
    address: provided(first.workerAddress),
    phone: provided(first.workerPhone),
    email: provided(first.workerEmail),
    abn: provided(first.workerAbn),
    bsb: provided(first.workerBsb),
    accountNumber: provided(first.workerAccountNumber),
  };

  const company = { ...ZAVVERS_COMPANY };

  // Keep the existing billable-hours rule: use approved hours when present,
  // otherwise use recorded worked hours. The separate Approved Hours column
  // has been removed from the invoice.
  const rows = records.map(record => {
    const hours = record.approvedHours ?? record.workedHours;
    const cents = Math.round((hours * record.hourlyRate + Number.EPSILON) * 100);
    if (!Number.isSafeInteger(cents)) {
      throw new Error("An invoice amount exceeds the supported range.");
    }
    return { ...record, hours, cents };
  });

  const totalCents = rows.reduce((sum, row) => sum + row.cents, 0);
  if (!Number.isSafeInteger(totalCents)) {
    throw new Error("The invoice total exceeds the supported range.");
  }

  const invoiceDate = generatedAt.toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const period = sorted.length === 1
    ? sorted[0].displayDate
    : `${sorted[0].displayDate} to ${sorted[sorted.length - 1].displayDate}`;

  const referenceNumber = createReferenceNumber(generatedAt);

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Invoice ${escapeHtml(referenceNumber)}</title><style>
@page{size:A4;margin:18mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#17264b;font-size:11px;line-height:1.5}
h1{font-size:27px;margin:0}h2{font-size:13px}header,.parties,.meta{display:flex;justify-content:space-between;gap:22px;margin-bottom:24px}.muted{color:#64748b}.party{width:48%}table{width:100%;border-collapse:collapse}thead{display:table-header-group}th,td{padding:10px 7px;border-bottom:1px solid #e2e8f0;text-align:left;vertical-align:top}tr{break-inside:avoid}.number{text-align:right}.total{text-align:right;font-size:20px;font-weight:bold;margin:24px 0}.payment{padding:14px;background:#f7fbff;break-inside:avoid}footer{margin-top:18px;color:#64748b;font-size:10px}
</style></head><body>
<header><div><h1>INVOICE</h1><div class="muted">Reference: ${escapeHtml(referenceNumber)}</div></div></header>
<div class="meta"><div>Generated: ${escapeHtml(invoiceDate)}</div><div>Work period: ${escapeHtml(period)}</div></div>
<div class="parties">
  <div class="party"><h2>FROM</h2><strong>${escapeHtml(worker.name)}</strong><br>${escapeHtml(worker.address)}<br>${escapeHtml(worker.phone)}<br>${escapeHtml(worker.email)}<br>ABN: ${escapeHtml(worker.abn)}</div>
  <div class="party"><h2>BILL TO</h2><strong>${escapeHtml(company.name)}</strong><br>${escapeHtml(company.addressLine1)}<br>${escapeHtml(company.addressLine2)}<br>${escapeHtml(company.email)}<br>${escapeHtml(company.phone)}</div>
</div>
<h2>WORK RECORDS</h2>
<table><thead><tr><th>Job / site</th><th>Date</th><th class="number">Billable hours</th><th class="number">Rate (AUD)</th><th class="number">Amount (AUD)</th></tr></thead><tbody>
${rows.map(row => `<tr><td><strong>${escapeHtml(row.id)}</strong><br>${escapeHtml(row.projectAddress)}<br><span class="muted">${escapeHtml(row.type)}</span></td><td>${escapeHtml(row.displayDate)}</td><td class="number">${row.hours.toFixed(2)}</td><td class="number">${invoiceMoney(row.hourlyRate)}</td><td class="number">${invoiceMoney(row.cents / 100)}</td></tr>`).join("")}
</tbody></table>
<div class="total">TOTAL ${invoiceMoney(totalCents / 100)} AUD</div>
<div class="payment"><h2>PAYMENT DETAILS</h2>BSB: ${escapeHtml(worker.bsb)}<br>Account number: ${escapeHtml(worker.accountNumber)}</div>
<footer>Generated from the selected saved work records. Amounts use the billable hours recorded for each job. No GST has been added or inferred.</footer>
</body></html>`;

  return {
    worker,
    company,
    rows,
    total: totalCents / 100,
    invoiceDate,
    referenceNumber,
    period,
    html,
  };
}
