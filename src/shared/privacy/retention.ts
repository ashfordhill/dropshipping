// Slice 11: how long personal data is kept. The daily cleanup job (src/worker/privacy/cleanup.ts) enforces
// these numbers and the privacy policy template (src/shared/brand/policy-templates.ts) states them, so the
// page and the job cannot drift apart.

export const RETENTION_DAYS = {
  /** A contact-form message, from the day it was sent. */
  contactMessage: 90,
  /** A customer's problem report and its photo, from the day it was settled. */
  issueReport: 180,
  /** The customer details copied into a finished operator task (ship-to, dispute evidence), from the day it was done. */
  finishedTask: 180,
  /** An order's name, email and delivery address, from the day it was placed. Totals and items stay for the accounts. */
  orderPersonalData: 730,
  /** Emails kept in the development outbox. Production sends them and keeps no copy. */
  devOutbox: 30,
} as const;

/** What replaces a deleted order's name, email and address. It can never equal a validated email. */
export const REDACTED = "redacted";

/** The cron expression (UTC) of the daily cleanup. wrangler.jsonc lists it; the Worker runs the cleanup when it fires. */
export const CLEANUP_CRON = "17 3 * * *";
