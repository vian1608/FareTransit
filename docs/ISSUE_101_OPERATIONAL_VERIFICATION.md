# Issue #101 operational verification

Production readiness checks email configuration, not receipt of a particular car authorization message.

## Controlled authorization email smoke

From `backend/` with dependencies installed, run `node scripts/smoke-car-authorization-email.mjs` (dry run). To validate live provider acceptance, use the authorized deployment's secure email configuration, set `CAR_AUTH_SMOKE_RECIPIENT` to an explicitly approved internal test mailbox, then run `node scripts/smoke-car-authorization-email.mjs --send`. Confirm actual receipt separately. Never paste credentials in an issue or use a real customer's address. The synthetic message has no real booking or valid token and cannot authorize payment. Reconcile uncertain sends before retrying.

## Historical dates and financial amounts

Do not restore invalid trashed records, invent supplier dates, or rewrite authorization evidence. Preserve historical amounts. Existing code defaults a blank selling-price override to customer total, permits explicit overrides (including zero), and calculates estimated margin as selling price minus supplier cost when cost is known. This is a description of existing behavior, not a business accounting decision. The business owner must confirm the intended meaning of selling price before any historical normalization.

The related code changes align blank/zero defaults across the reservation editors and require a provider acceptance receipt before a real send is reported successful. No database migration or historical rewrite is needed.
