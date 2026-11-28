// CT-04: the delivery window comes from the product's shipping profile. Days are
// calendar days from the order date: handling plus transit, earliest and latest.

export interface ShippingProfile {
  name: string;
  handlingDaysMin: number;
  handlingDaysMax: number;
  transitDaysMin: number;
  transitDaysMax: number;
}

export interface DeliveryWindow {
  profileName: string;
  minDays: number;
  maxDays: number;
  /** YYYY-MM-DD, UTC. */
  earliest: string;
  latest: string;
}

function addDays(from: Date, days: number): string {
  const date = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + days));
  return date.toISOString().slice(0, 10);
}

export function deliveryWindow(profile: ShippingProfile, orderDate: Date): DeliveryWindow {
  const minDays = profile.handlingDaysMin + profile.transitDaysMin;
  const maxDays = profile.handlingDaysMax + profile.transitDaysMax;
  return {
    profileName: profile.name,
    minDays,
    maxDays,
    earliest: addDays(orderDate, minDays),
    latest: addDays(orderDate, maxDays),
  };
}

/** "Dec 3 to Dec 10" (or one date when both ends match). Dates are UTC calendar dates. */
export function formatDeliveryRange(window: Pick<DeliveryWindow, "earliest" | "latest">, locale = "en-US"): string {
  const format = (iso: string) =>
    new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
  return window.earliest === window.latest ? format(window.earliest) : `${format(window.earliest)} to ${format(window.latest)}`;
}
