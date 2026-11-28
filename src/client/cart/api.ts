import type { CartLine, CartQuote, FakeCheckoutView, FakeCompleteRequest, OrderLookupResult } from "../../shared/checkout/types.ts";

// Typed fetchers for the cart, checkout and order lookup. `brand` is sent so a `?brand=` preview asks for the
// brand it was rendered with; production ignores it (BT-02).

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly body: Record<string, unknown> = {},
  ) {
    super(`${status} ${code}`);
  }
}

async function request<T>(method: "GET" | "POST", path: string, brand: string, body?: unknown, signal?: AbortSignal, params: Record<string, string> = {}): Promise<T> {
  const query = new URLSearchParams({ ...params, brand });
  const response = await fetch(`${path}?${query}`, {
    method,
    signal,
    headers: { accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiError(response.status, typeof data.error === "string" ? data.error : "error", data);
  }
  return (await response.json()) as T;
}

export const cartApi = {
  quote: (brand: string, items: CartLine[], signal?: AbortSignal) => request<CartQuote>("POST", "/api/cart/quote", brand, { items }, signal),
  checkout: (brand: string, items: CartLine[]) => request<{ url: string }>("POST", "/api/checkout", brand, { items }),
  fakeSession: (brand: string, id: string, signal?: AbortSignal) => request<FakeCheckoutView>("GET", `/api/checkout/fake/${encodeURIComponent(id)}`, brand, undefined, signal),
  fakeComplete: (brand: string, id: string, details: FakeCompleteRequest) =>
    request<{ url: string }>("POST", `/api/checkout/fake/${encodeURIComponent(id)}/complete`, brand, details),
  orderBySession: (brand: string, sessionId: string, signal?: AbortSignal) =>
    request<{ number: string; maskedEmail: string }>("GET", "/api/orders/by-session", brand, undefined, signal, { session_id: sessionId }),
  lookup: (brand: string, orderNumber: string, email: string) => request<OrderLookupResult>("POST", "/api/orders/lookup", brand, { orderNumber, email }),
  orderAction: (brand: string, kind: "cancel" | "keep", orderNumber: string, token: string) =>
    request<{ result: "done" | "already" }>("POST", `/api/orders/${kind}`, brand, { orderNumber, token }),
  outbox: (signal?: AbortSignal) =>
    request<{ messages: { id: string; brand: string; to: string; from: string; subject: string; text: string; createdAt: string }[] }>("GET", "/api/dev/outbox", "", undefined, signal),
};

/** Full-page navigation, in one place so tests can replace it. */
export const navigation = {
  go: (url: string) => window.location.assign(url),
};
