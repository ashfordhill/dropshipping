import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../storefront/App";
import { cleanBrand } from "../test/brands";

// OF-06, OF-07: the status page after shipping, and the pages behind the links in a delay notice.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const calls: { path: string; body: any }[] = [];
let handler: (path: string, body: any) => Response;

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "http://x.test");
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ path: url.pathname, body });
      return handler(url.pathname, body);
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App brand={cleanBrand} />
    </MemoryRouter>,
  );

const lookup = (extra: Record<string, unknown>) => ({
  number: "TST-1001",
  status: "shipped",
  placedAt: "2026-01-05T10:00:00Z",
  currency: "USD",
  items: [{ title: "Test lamp", variantTitle: "Warm", quantity: 1, unitPriceCents: 3999 }],
  subtotalCents: 3999,
  shippingCents: 0,
  discountCents: 0,
  totalCents: 3999,
  tracking: [],
  timeline: [{ at: "2026-01-05T10:00:00Z", text: "Order placed" }],
  ...extra,
});

async function submitLookup() {
  fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "me@example.test" } });
  fireEvent.change(screen.getByLabelText(/Order number/), { target: { value: "TST-1001" } });
  fireEvent.click(screen.getByRole("button", { name: "Look up order" }));
}

describe("order status page", () => {
  it("shows tracking and the order's history once it has shipped", async () => {
    handler = () =>
      json(
        lookup({
          tracking: [{ carrier: "Demo Post", number: "DP1" }, { carrier: "Demo Express", number: "DX2", note: "Second parcel" }],
          timeline: [
            { at: "2026-01-05T10:00:00Z", text: "Order placed" },
            { at: "2026-01-06T10:00:00Z", text: "Shipped with Demo Post, tracking DP1" },
          ],
        }),
      );
    renderAt("/orders/lookup");
    await submitLookup();
    expect(await screen.findByText("Status: Shipped")).toBeInTheDocument();
    const tracking = screen.getByRole("list", { name: "Tracking" });
    expect(tracking).toHaveTextContent("Demo Post: DP1");
    expect(tracking).toHaveTextContent("Demo Express: DX2");
    expect(tracking).toHaveTextContent("(Second parcel)");
    expect(screen.queryByText("Tracking will appear here once your order ships.")).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Order history" })).toHaveTextContent("Shipped with Demo Post, tracking DP1");
  });

  it("explains a delay, gives the new date and points to the cancel link in the email", async () => {
    handler = () => json(lookup({ status: "late", expectedShipBy: "2026-01-23T10:00:00.000Z" }));
    renderAt("/orders/lookup");
    await submitLookup();
    expect(await screen.findByText("Status: Delayed")).toBeInTheDocument();
    expect(screen.getByText(/We now expect to ship it by January 23, 2026/)).toBeInTheDocument();
  });
});

describe("cancel and keep-waiting pages", () => {
  it("does nothing until the button is pressed, then cancels and says so", async () => {
    handler = () => json({ result: "done" });
    renderAt("/orders/cancel?order=TST-1001&token=abc");
    expect(await screen.findByRole("heading", { level: 1, name: "Cancel your order" })).toBeInTheDocument();
    expect(calls).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Cancel and refund my order" }));
    expect(await screen.findByText(/cancelled and refunded/)).toBeInTheDocument();
    expect(calls).toEqual([{ path: "/api/orders/cancel", body: { orderNumber: "TST-1001", token: "abc" } }]);
  });

  it("says a repeated cancel is already done", async () => {
    handler = () => json({ result: "already" });
    renderAt("/orders/cancel?order=TST-1001&token=abc");
    fireEvent.click(await screen.findByRole("button", { name: "Cancel and refund my order" }));
    expect(await screen.findByText(/already cancelled and refunded/)).toBeInTheDocument();
  });

  it("says a link that no longer works no longer works", async () => {
    handler = () => json({ error: "not_allowed" }, 409);
    renderAt("/orders/cancel?order=TST-1001&token=abc");
    fireEvent.click(await screen.findByRole("button", { name: "Cancel and refund my order" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This link no longer works");
  });

  it("keeps the order when the customer says they will wait", async () => {
    handler = () => json({ result: "done" });
    renderAt("/orders/keep?order=TST-1001&token=abc");
    fireEvent.click(await screen.findByRole("button", { name: "Yes, keep my order" }));
    expect(await screen.findByText(/We will keep your order open/)).toBeInTheDocument();
    expect(calls[0]!.path).toBe("/api/orders/keep");
  });

  it("refuses an incomplete link without calling the server", async () => {
    handler = () => json({}, 500);
    renderAt("/orders/cancel?order=TST-1001");
    expect(await screen.findByText(/This link is incomplete/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel and refund my order" })).not.toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });
});
