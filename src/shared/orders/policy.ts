// BUSINESS_NOTES 2.6, the FTC Mail Order Rule. The dates the workflow works to, as pure functions so the
// simulator and the tests use the same numbers the workflow does.

export const DAY_MS = 86_400_000;

/** The workflow's own ship-by date is this many days before the promised ship date, so every notice arrives in time. */
export const SHIP_BY_BUFFER_DAYS = 2;
/** How long a vendor may take to confirm a placed order before an operator task is raised. */
export const VENDOR_CONFIRM_DAYS = 1;
/** A delay notice always carries a definite revised date this many days after the promised one (at most 30: silence is then consent). */
export const REVISED_DATE_DAYS = 14;
export const MAX_SILENT_EXTENSION_DAYS = 30;
/** How long a customer has to confirm they still want to wait before the order is cancelled and refunded. */
export const CONSENT_WAIT_DAYS = 7;
/** Delay rounds before the order is refunded without asking again. */
export const MAX_DELAY_ROUNDS = 3;
/** After shipping, how long to wait for a delivery confirmation. */
export const DELIVERY_WAIT_DAYS = 60;

export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * DAY_MS).toISOString();
}

export interface Deadlines {
  /** The date the product page promised the order would ship by (order date plus the slowest handling time). */
  promisedShipBy: string;
  /** The workflow's internal deadline, before the promised date. */
  shipBy: string;
}

export function planDeadlines(orderedAt: string, handlingDaysMax: number): Deadlines {
  const promisedDays = Math.max(1, handlingDaysMax);
  const shipByDays = Math.max(1, promisedDays - SHIP_BY_BUFFER_DAYS);
  return { promisedShipBy: addDays(orderedAt, promisedDays), shipBy: addDays(orderedAt, shipByDays) };
}

/** The revised ship date in a delay notice. The first delay is within 30 days, so silence counts as consent. */
export function revisedShipBy(previous: string): string {
  return addDays(previous, REVISED_DATE_DAYS);
}

/** First delay with a revised date within 30 days of the promise: silence is consent. Every later delay needs express consent. */
export function needsExpressConsent(round: number, promisedShipBy: string, revised: string): boolean {
  return round >= 2 || Date.parse(revised) - Date.parse(promisedShipBy) > MAX_SILENT_EXTENSION_DAYS * DAY_MS;
}

export function secondsBetween(fromIso: string, toIso: string, minimum = 1): number {
  return Math.max(minimum, Math.ceil((Date.parse(toIso) - Date.parse(fromIso)) / 1000));
}
