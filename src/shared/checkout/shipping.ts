// Shipping options offered at checkout. The server picks them; the client never sends a price (CT-02).
// Demo values: standard shipping is a flat rate, free once the items total passes the threshold.
// Duties are built into product prices (DDP lines), so customers are never billed at the door.

export const STANDARD_SHIPPING_CENTS = 499;
export const FREE_SHIPPING_THRESHOLD_CENTS = 5000;

export interface ShippingOption {
  id: string;
  label: string;
  amountCents: number;
}

export function shippingOptionFor(subtotalCents: number): ShippingOption {
  const free = subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS;
  return {
    id: "standard",
    label: free ? "Free standard shipping (duties included)" : "Standard shipping (duties included)",
    amountCents: free ? 0 : STANDARD_SHIPPING_CENTS,
  };
}
