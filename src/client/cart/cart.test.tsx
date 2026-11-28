import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CartQuote } from "../../shared/checkout/types.ts";
import { App } from "../storefront/App";
import { cleanBrand, playfulBrand } from "../test/brands";
import { navigation } from "./api";
import { useCartStore } from "./store";

function lampQuote(quantity: number, extra: Partial<CartQuote> = {}): CartQuote {
  const unit = 3999;
  return {
    currency: "USD",
    lines: [{ variantId: "L-1", productSlug: "test-lamp", title: "Test lamp", variantTitle: "Warm", quantity, unitPriceCents: unit, lineTotalCents: unit * quantity, image: { url: "/api/media/products/test-lamp/a.png", alt: "Test lamp, lit" } }],
    unavailable: [],
    subtotalCents: unit * quantity,
    shipping: { label: "Free standard shipping (duties included)", amountCents: 0 },
    totalCents: unit * quantity,
    deliveryDays: { min: 9, max: 19 },
    ...extra,
  };
}

const calls: { url: string; method: string; body?: any }[] = [];
let handler: (path: string, body: any) => Response;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  calls.length = 0;
  window.localStorage.clear();
  useCartStore.setState({ carts: {} });
  handler = (path, body) => {
    if (path === "/api/cart/quote") return json(lampQuote(body.items[0].quantity));
    return json({ error: "not_found" }, 404);
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "http://x.test");
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url: String(input), method: init?.method ?? "GET", body });
      return handler(url.pathname, body);
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderAt(path: string, brand = cleanBrand) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App brand={brand} />
    </MemoryRouter>,
  );
}

describe("cart store", () => {
  it("keeps a separate cart per brand", () => {
    const s = useCartStore.getState();
    s.add("brand-a", "v1", 2);
    s.add("brand-b", "v1", 1);
    expect(useCartStore.getState().carts).toEqual({ "brand-a": [{ variantId: "v1", quantity: 2 }], "brand-b": [{ variantId: "v1", quantity: 1 }] });
    useCartStore.getState().clear("brand-a");
    expect(useCartStore.getState().carts).toEqual({ "brand-b": [{ variantId: "v1", quantity: 1 }] });
  });

  it("merges repeated adds, clamps quantities, and drops lines at removal", () => {
    const s = useCartStore.getState();
    s.add("b", "v1");
    s.add("b", "v1", 20);
    expect(useCartStore.getState().carts.b).toEqual([{ variantId: "v1", quantity: 10 }]);
    useCartStore.getState().setQuantity("b", "v1", 0);
    expect(useCartStore.getState().carts.b).toEqual([{ variantId: "v1", quantity: 1 }]);
    useCartStore.getState().remove("b", "v1");
    expect(useCartStore.getState().carts).toEqual({});
  });

  it("is saved in the browser and holds only ids and quantities, never prices", () => {
    useCartStore.getState().add("b", "v1", 3);
    const saved = window.localStorage.getItem("storefront-cart-v1") ?? "";
    expect(JSON.parse(saved).state.carts).toEqual({ b: [{ variantId: "v1", quantity: 3 }] });
    expect(saved).not.toMatch(/price|cents/i);
  });
});

describe("add to cart", () => {
  it("adds the chosen variant to the active brand's cart", async () => {
    handler = (path) =>
      path === "/api/catalog/products/test-lamp"
        ? json({
            slug: "test-lamp", title: "Test lamp", priceCents: 3999, currency: "USD", priceVaries: true, image: null, description: "A lamp.", variantLabel: "Light",
            variants: [{ id: "L-1", title: "Warm", priceCents: 3999, currency: "USD" }, { id: "L-2", title: "Cool", priceCents: 4499, currency: "USD" }],
            images: [], badges: [], delivery: { profileName: "Tracked", minDays: 9, maxDays: 19, earliest: "2026-12-01", latest: "2026-12-11" }, collections: [],
          })
        : json({}, 404);
    renderAt("/products/test-lamp");
    fireEvent.click(await screen.findByRole("radio", { name: "Cool" }));
    fireEvent.click(screen.getByRole("button", { name: "Add to cart" }));
    expect(await screen.findByText(/Added to your cart/)).toBeInTheDocument();
    expect(useCartStore.getState().carts).toEqual({ [cleanBrand.slug]: [{ variantId: "L-2", quantity: 1 }] });
    expect(screen.getByRole("link", { name: "Cart, 1 item" })).toBeInTheDocument();
  });
});

describe("cart page", () => {
  it("says the cart is empty without asking the server", () => {
    renderAt("/cart");
    expect(screen.getByText("Your cart is empty.")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("shows server prices, updates quantity, and removes lines", async () => {
    useCartStore.getState().add(cleanBrand.slug, "L-1", 1);
    renderAt("/cart");
    expect(await screen.findByRole("heading", { level: 1, name: "Your cart" })).toBeInTheDocument();
    expect(calls[0]).toMatchObject({ method: "POST", body: { items: [{ variantId: "L-1", quantity: 1 }] } });
    expect(calls[0]!.url).toContain(`brand=${cleanBrand.slug}`);
    expect(await screen.findByText("Test lamp")).toBeInTheDocument();
    expect(screen.getByText("$39.99 each, $39.99 total")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Increase quantity of Test lamp" }));
    expect(await screen.findByText("$39.99 each, $79.98 total")).toBeInTheDocument();
    expect(useCartStore.getState().carts[cleanBrand.slug]).toEqual([{ variantId: "L-1", quantity: 2 }]);

    fireEvent.click(screen.getByRole("button", { name: "Remove Test lamp" }));
    expect(await screen.findByText("Your cart is empty.")).toBeInTheDocument();
  });

  it("opens checkout with ids and quantities only, then goes to the hosted page", async () => {
    const go = vi.spyOn(navigation, "go").mockImplementation(() => {});
    handler = (path, body) => (path === "/api/checkout" ? json({ url: "https://checkout.stripe.test/c/pay/cs_1" }) : json(lampQuote(body.items[0].quantity)));
    useCartStore.getState().add(cleanBrand.slug, "L-1", 2);
    renderAt("/cart");
    fireEvent.click(await screen.findByRole("button", { name: "Checkout" }));
    await waitFor(() => expect(go).toHaveBeenCalledWith("https://checkout.stripe.test/c/pay/cs_1"));
    const checkoutCall = calls.find((c) => c.url.startsWith("/api/checkout"))!;
    expect(checkoutCall.body).toEqual({ items: [{ variantId: "L-1", quantity: 2 }] });
  });

  it("drops items that are no longer sold and says so", async () => {
    useCartStore.getState().add(cleanBrand.slug, "L-1", 1);
    useCartStore.getState().add(cleanBrand.slug, "GONE", 1);
    handler = (_path, _body) => json(lampQuote(1, { unavailable: ["GONE"] }));
    renderAt("/cart");
    expect(await screen.findByText(/no longer available/)).toBeInTheDocument();
    expect(useCartStore.getState().carts[cleanBrand.slug]).toEqual([{ variantId: "L-1", quantity: 1 }]);
  });

  it("shows a message when checkout cannot start", async () => {
    vi.spyOn(navigation, "go").mockImplementation(() => {});
    handler = (path, body) => (path === "/api/checkout" ? json({ error: "payments_unavailable" }, 502) : json(lampQuote(body.items[0].quantity)));
    useCartStore.getState().add(cleanBrand.slug, "L-1", 1);
    renderAt("/cart");
    fireEvent.click(await screen.findByRole("button", { name: "Checkout" }));
    expect(await screen.findByText(/could not start checkout/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Checkout" })).toBeEnabled();
  });

  it("shows the cart count in the header for the active brand only", async () => {
    useCartStore.getState().add(cleanBrand.slug, "L-1", 3);
    useCartStore.getState().add(playfulBrand.slug, "L-1", 1);
    renderAt("/");
    expect(within(screen.getByRole("banner")).getByRole("link", { name: "Cart, 3 items" })).toBeInTheDocument();
  });
});

describe("success and lookup pages", () => {
  it("clears the cart and shows the order number once the webhook has made the order", async () => {
    useCartStore.getState().add(cleanBrand.slug, "L-1", 1);
    handler = (path) => (path === "/api/orders/by-session" ? json({ number: "TST-1001", maskedEmail: "s***@example.test" }) : json({}, 404));
    renderAt("/checkout/success?session_id=cs_test_12345678");
    expect(await screen.findByText("Order number TST-1001")).toBeInTheDocument();
    expect(screen.getByText(/s\*\*\*@example\.test/)).toBeInTheDocument();
    expect(useCartStore.getState().carts).toEqual({});
    expect(screen.getByRole("link", { name: "Check order status" })).toHaveAttribute("href", "/orders/lookup?number=TST-1001");
  });

  it("looks up an order and shows its status", async () => {
    handler = (path, body) =>
      path === "/api/orders/lookup" && body.email === "me@example.test"
        ? json({ number: "TST-1001", status: "paid", placedAt: "2026-11-22T10:00:00Z", currency: "USD", items: [{ title: "Test lamp", variantTitle: "Warm", quantity: 2, unitPriceCents: 3999 }], subtotalCents: 7998, shippingCents: 0, discountCents: 0, totalCents: 7998, tracking: [], timeline: [{ at: "2026-11-22T10:00:00Z", text: "Order placed" }] })
        : json({ error: "not_found" }, 404);
    renderAt("/orders/lookup?number=TST-1001");
    expect(screen.getByLabelText(/Order number/)).toHaveValue("TST-1001");
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "wrong@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up order" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("could not find an order");

    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "me@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up order" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Order TST-1001" })).toBeInTheDocument();
    expect(screen.getByText("Status: Order received")).toBeInTheDocument();
    expect(screen.getByText("Tracking will appear here once your order ships.")).toBeInTheDocument();
  });

  it("tells the shopper when the lookup is rate-limited", async () => {
    handler = () => json({ error: "rate_limited" }, 429);
    renderAt("/orders/lookup");
    fireEvent.change(screen.getByLabelText(/Order number/), { target: { value: "TST-1" } });
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "me@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up order" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many attempts");
  });

  it("runs the fake checkout form and goes on to the success page", async () => {
    const go = vi.spyOn(navigation, "go").mockImplementation(() => {});
    handler = (path) =>
      path === "/api/checkout/fake/abc"
        ? json({ id: "abc", status: "open", brandName: "Clean Test Studio", currency: "USD", lines: [{ title: "Test lamp", variantTitle: "Warm", quantity: 1, lineTotalCents: 3999 }], subtotalCents: 3999, shippingCents: 499, totalCents: 4498 })
        : path === "/api/checkout/fake/abc/complete"
          ? json({ url: "/checkout/success?session_id=fake_cs_abc" })
          : json({}, 404);
    renderAt("/checkout/fake/abc");
    expect(await screen.findByText(/Test checkout. No payment is taken/)).toBeInTheDocument();
    for (const [label, value] of [["Email", "fan@example.test"], ["Full name", "Fan Demo"], ["Address", "2 Demo Way"], ["City", "Springfield"], ["State", "IL"], ["ZIP code", "62701"]] as const) {
      fireEvent.change(screen.getByLabelText(new RegExp(label)), { target: { value } });
    }
    fireEvent.click(screen.getByRole("button", { name: "Pay $44.98" }));
    await waitFor(() => expect(go).toHaveBeenCalledWith("/checkout/success?session_id=fake_cs_abc"));
  });
});
