# Zavvers data dictionary amendment — worker invoice details

## team_members

Existing fields used by the employee/subcontractor register and invoice:
- `name` — worker full name
- `address` — residential/business address
- `phone` — phone number
- `email` — email address
- `bsb` — bank BSB
- `bank_account_number` — bank account number
- `abn` — subcontractor ABN (when applicable)

New field:
- `bank_account_name text NULL` — account holder name printed under Payment Details on worker-to-company invoices

Migration: `supabase/migrations/202611110001_invoice_worker_profile.sql`

The migration also creates `mobile_get_invoice_worker_profile(p_token text)`, which returns only the authenticated mobile worker's invoice/profile fields.

Apply the migration in the target Supabase SQL Editor before using the updated invoice screen. This repository change does not apply it to a live database.

The mobile preview and exported document load the current worker profile through this RPC. Output is unavailable while details are loading or if the request fails. Work-record worker IDs must match the session worker; they are never overwritten. Missing register values remain explicitly shown as `Not provided`.

The Admin/HR Employee Register is outside this mobile repository. Its owner must add an **Account Name** input that reads and writes `team_members.bank_account_name`. The other listed columns already exist; populate them through the employee register. ABN is displayed when supplied. Invoice numbers remain `Not issued`; this change does not introduce invoice issuance or numbering.

The profile is used in memory for preview and output; the mobile change does not persist bank details in saved invoice selections.
