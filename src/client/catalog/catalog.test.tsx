import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CollectionView, ProductDetail, ProductSummary } from "../../shared/catalog/types.ts";
import { App } from "../storefront/App";
import { cleanBrand, playfulBrand } from "../test/brands";

const lamp: ProductSummary = {
  slug: "test-lamp",
  title: "Test lamp",
  priceCents: 3999,
  currency: "USD",
  priceVaries: true,
  image: { url: "/api/media/products/test-lamp/test-lamp-1.png", alt: "Test lamp, lit" },
};

const lampDetail: ProductDetail = {
  ...lamp,
  description: "A made-up lamp.",
  variantLabel: "Light",
  variants: [
    { id: "L-1", title: "Warm", priceCents: 3999, currency: "USD" },
    { id: "L-2", title: "Cool", priceCents: 4499, currency: "USD" },
  ],
  images: [lamp.image!, { url: "/api/media/products/test-lamp/test-lamp-2.png", alt: "Test lamp, folded" }],
  badges: [
    { id: "age", label: "Ages 14+" },
    { id: "batteries", label: "Batteries included" },
  ],
  delivery: { profileName: "Tracked, duties paid", minDays: 9, maxDays: 19, earliest: "2026-12-01", latest: "2026-12-11" },
  collections: [{ slug: "lighting", title: "Lighting" }],
};

const collection: CollectionView = { slug: "lighting", title: "Lighting", description: "Lamps for desks.", products: [lamp] };

const requests: string[] = [];

function respond(url: string): Response {
  requests.push(url);
  const path = new URL(url, "http://x.test").pathname;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  if (path === "/api/catalog/products/test-lamp") return json(lampDetail);
  if (path === "/api/catalog/collections/lighting") return json(collection);
  if (path === "/api/catalog/products") return json({ products: [lamp] });
  if (path === "/api/catalog/search") return json({ query: "lamp", products: new URL(url, "http://x.test").searchParams.get("q") === "lamp" ? [lamp] : [] });
  if (path === "/api/catalog/boom") return json({}, 500);
  return json({ error: "not_found" }, 404);
}

beforeEach(() => {
  requests.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => respond(String(input))));
});
afterEach(() => vi.unstubAllGlobals());

function renderAt(path: string, brand = cleanBrand) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App brand={brand} />
    </MemoryRouter>,
  );
}

describe("product page", () => {
  it("shows price, variants, delivery window, compliance badges and a gallery", async () => {
    renderAt("/products/test-lamp");
    expect(await screen.findByRole("heading", { level: 1, name: "Test lamp" })).toBeInTheDocument();
    expect(requests[0]).toContain("brand=test-clean");

    expect(screen.getByText("$39.99")).toBeInTheDocument();
    expect(screen.getByText("Estimated delivery Dec 1 to Dec 11")).toBeInTheDocument();
    expect(screen.getByText(/usually 9 to 19 days/)).toBeInTheDocument();
    const facts = screen.getByRole("list", { name: "Product facts" });
    expect(within(facts).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Ages 14+", "Batteries included"]);

    fireEvent.click(screen.getByRole("radio", { name: "Cool" }));
    expect(screen.getByText("$44.99")).toBeInTheDocument();

    expect(screen.getByRole("img", { name: "Test lamp, lit" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show image 2 of 2" }));
    expect(screen.getByRole("img", { name: "Test lamp, folded" })).toBeInTheDocument();
    expect(document.title).toBe("Test lamp | Clean Test Studio");
    expect(screen.getByRole("button", { name: "Add to cart" })).toBeEnabled();
  });

  it("shows the not-found page for an unknown product", async () => {
    renderAt("/products/nope");
    expect(await screen.findByRole("heading", { level: 1, name: "Page not found" })).toBeInTheDocument();
  });
});

describe("collection page", () => {
  it("lists the collection's products as links", async () => {
    renderAt("/collections/lighting");
    expect(await screen.findByRole("heading", { level: 1, name: "Lighting" })).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /Test lamp/ });
    expect(link).toHaveAttribute("href", "/products/test-lamp");
    expect(link).toHaveTextContent("From $39.99");
  });

  it("shows the not-found page for an unknown collection", async () => {
    renderAt("/collections/nope");
    expect(await screen.findByRole("heading", { level: 1, name: "Page not found" })).toBeInTheDocument();
  });
});

describe("search page", () => {
  it("shows results for a query", async () => {
    renderAt("/search?q=lamp");
    expect(await screen.findByText("1 product found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Test lamp/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Search results for “lamp”");
  });

  it("says so when nothing matches", async () => {
    renderAt("/search?q=zzz");
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent('No products match "zzz"'));
  });
});

describe("home sections", () => {
  it("links collection tiles to their pages", () => {
    renderAt("/", playfulBrand);
    expect(screen.getByRole("link", { name: /Tile one/ })).toHaveAttribute("href", "/collections/one");
  });

  it("loads the product grid's products from the catalog", async () => {
    const brand = {
      ...playfulBrand,
      home: playfulBrand.home.map((s) => (s.type === "productGrid" ? { ...s, productSlugs: ["test-lamp"] } : s)),
    };
    renderAt("/", brand);
    expect(await screen.findByRole("link", { name: /Test lamp/ })).toHaveAttribute("href", "/products/test-lamp");
    expect(requests.some((r) => r.includes("slugs=test-lamp"))).toBe(true);
  });
});
