import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../storefront/App";
import { cleanBrand } from "../test/brands";

// Slice 10: the report form on the status page and the contact form with its Turnstile challenge.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const calls: { path: string; method: string; body: unknown }[] = [];
let handler: (path: string, body: unknown) => Response;

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "http://x.test");
      const raw = init?.body;
      const body = raw instanceof FormData ? raw : raw ? JSON.parse(String(raw)) : undefined;
      calls.push({ path: url.pathname, method: init?.method ?? "GET", body });
      return handler(url.pathname, body);
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as { turnstile?: unknown }).turnstile;
  document.head.querySelectorAll("script").forEach((s) => s.remove());
});

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App brand={cleanBrand} />
    </MemoryRouter>,
  );

const order = (status: string) => ({
  number: "TST-1001",
  status,
  placedAt: "2026-01-05T10:00:00Z",
  currency: "USD",
  items: [{ title: "Test lamp", variantTitle: "Warm", quantity: 1, unitPriceCents: 3999 }],
  subtotalCents: 3999,
  shippingCents: 0,
  discountCents: 0,
  totalCents: 3999,
  tracking: [],
  timeline: [{ at: "2026-01-05T10:00:00Z", text: "Order placed" }],
});

async function lookUp() {
  fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "me@example.test" } });
  fireEvent.change(screen.getByLabelText(/Order number/), { target: { value: "TST-1001" } });
  fireEvent.click(screen.getByRole("button", { name: "Look up order" }));
}

describe("report a problem (status page)", () => {
  it("is offered once the order has shipped, and sends the fields and the photo as a form", async () => {
    handler = (path) => (path === "/api/support/issue" ? json({ id: "i1", status: "open" }, 201) : json(order("shipped")));
    renderAt("/orders/lookup");
    await lookUp();
    expect(await screen.findByRole("heading", { name: "Something wrong with this order?" })).toBeInTheDocument();

    // Empty form: told what is missing, nothing sent.
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));
    expect(await screen.findByText("Choose what went wrong")).toBeInTheDocument();
    expect(screen.getByText("Tell us a little more (at least 10 characters)")).toBeInTheDocument();
    expect(calls.some((c) => c.path === "/api/support/issue")).toBe(false);

    fireEvent.mouseDown(screen.getByRole("combobox", { name: /What went wrong/ }));
    fireEvent.click(await screen.findByRole("option", { name: "It arrived damaged or broken" }));
    fireEvent.change(screen.getByLabelText(/Describe the problem/), { target: { value: "The arm of the lamp is cracked." } });
    const photo = new File([new Uint8Array([1, 2, 3])], "lamp.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("Photo of the problem"), { target: { files: [photo] } });
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));

    expect(await screen.findByText(/We have your report/)).toBeInTheDocument();
    const sent = calls.find((c) => c.path === "/api/support/issue")!;
    const form = sent.body as FormData;
    expect(sent.method).toBe("POST");
    expect(form.get("orderNumber")).toBe("TST-1001");
    expect(form.get("email")).toBe("me@example.test");
    expect(form.get("category")).toBe("damaged");
    expect((form.get("photo") as File).name).toBe("lamp.png");
  });

  it("is not offered before the order has shipped", async () => {
    handler = () => json(order("awaitingVendor"));
    renderAt("/orders/lookup");
    await lookUp();
    expect(await screen.findByText("Status: Being prepared")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Something wrong with this order?" })).toBeNull();
  });

  it("shows the server's reason when a report is refused", async () => {
    handler = (path) => (path === "/api/support/issue" ? json({ error: "already_open", message: "We already have a report open for this order." }, 409) : json(order("delivered")));
    renderAt("/orders/lookup");
    await lookUp();
    fireEvent.mouseDown(await screen.findByRole("combobox", { name: /What went wrong/ }));
    fireEvent.click(await screen.findByRole("option", { name: "It has not arrived" }));
    fireEvent.change(screen.getByLabelText(/Describe the problem/), { target: { value: "Still nothing after a month." } });
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We already have a report open for this order.");
  });
});

describe("contact form", () => {
  async function fill() {
    fireEvent.change(await screen.findByLabelText(/Your name/), { target: { value: "Sam Shopper" } });
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: "sam@example.test" } });
    fireEvent.change(screen.getByLabelText(/^Message/), { target: { value: "Where are the care instructions?" } });
  }

  it("is on the contact page and sends without a challenge when the server has no site key", async () => {
    handler = (path) => (path === "/api/support/contact/config" ? json({ siteKey: null }) : json({ received: true }, 201));
    renderAt("/policies/contact");
    await fill();
    await waitFor(() => expect(calls.some((c) => c.path === "/api/support/contact/config")).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByText(/We have your message/)).toBeInTheDocument();
    expect(calls.find((c) => c.path === "/api/support/contact")!.body).toEqual({ name: "Sam Shopper", email: "sam@example.test", message: "Where are the care instructions?" });
  });

  it("is not on the other policy pages", async () => {
    handler = () => json({ siteKey: null });
    renderAt("/policies/returns");
    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send message" })).toBeNull();
  });

  it("waits for the Turnstile challenge and sends its token", async () => {
    handler = (path) => (path === "/api/support/contact/config" ? json({ siteKey: "demo-site-key" }) : json({ received: true }, 201));
    const render_ = vi.fn((_el: HTMLElement, options: { callback: (token: string) => void }) => {
      (render_ as unknown as { solve: (t: string) => void }).solve = options.callback;
      return "widget-1";
    });
    (window as unknown as { turnstile: unknown }).turnstile = { render: render_, reset: vi.fn(), remove: vi.fn() };
    renderAt("/policies/contact");
    await fill();
    await waitFor(() => expect(render_).toHaveBeenCalled());
    expect(render_.mock.calls[0]![1]).toMatchObject({ sitekey: "demo-site-key" });

    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByText("Please complete the check below before you send.")).toBeInTheDocument();
    expect(calls.some((c) => c.path === "/api/support/contact")).toBe(false);

    act(() => (render_ as unknown as { solve: (t: string) => void }).solve("solved-token"));
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByText(/We have your message/)).toBeInTheDocument();
    expect((calls.find((c) => c.path === "/api/support/contact")!.body as { turnstileToken: string }).turnstileToken).toBe("solved-token");
  });

  it("explains a failed challenge and resets the widget", async () => {
    handler = (path) => (path === "/api/support/contact/config" ? json({ siteKey: "k" }) : json({ error: "challenge_failed", message: "We could not confirm you are not a robot. Please try the check again." }, 400));
    let solve: (t: string) => void = () => undefined;
    const reset = vi.fn();
    (window as unknown as { turnstile: unknown }).turnstile = { render: (_el: HTMLElement, o: { callback: (t: string) => void }) => ((solve = o.callback), "w"), reset, remove: vi.fn() };
    renderAt("/policies/contact");
    await fill();
    await waitFor(() => expect(calls.some((c) => c.path === "/api/support/contact/config")).toBe(true));
    await waitFor(() => expect(typeof solve).toBe("function"));
    act(() => solve("t"));
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not confirm you are not a robot");
    expect(reset).toHaveBeenCalled();
  });
});
