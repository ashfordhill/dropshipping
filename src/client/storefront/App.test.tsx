import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { BrandConfig } from "../../shared/brand/schema.ts";
import { cleanBrand, playfulBrand } from "../test/brands";
import { App } from "./App";

function renderAt(path: string, brand: BrandConfig) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App brand={brand} />
    </MemoryRouter>,
  );
}

describe("storefront shell", () => {
  it("renders the header, the home sections in order, and the footer", () => {
    renderAt("/", playfulBrand);

    const header = screen.getByRole("banner");
    const logo = within(header).getByRole("img", { name: "Playful Test Shop" });
    expect(logo).toHaveAttribute("src", "/api/media/brands/test-playful/logo.svg");
    expect(within(header).getByRole("search")).toBeInTheDocument();
    expect(within(header).getByRole("link", { name: "Cart" })).toHaveAttribute("href", "/cart");

    expect(screen.getByRole("heading", { level: 1, name: "Playful headline" })).toBeInTheDocument();
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["Collections", "New arrivals", "Our story", "Stay in touch"]);
    expect(screen.getByText("Tile one")).toBeInTheDocument();
    expect(screen.getByText("Products are on their way.")).toBeInTheDocument();

    const footer = screen.getByRole("contentinfo");
    for (const title of ["Terms", "Privacy", "Shipping", "Returns", "Contact"]) {
      expect(within(footer).getByRole("link", { name: title })).toHaveAttribute("href", `/policies/${title.toLowerCase()}`);
    }
    expect(within(footer).getByRole("link", { name: "instagram" })).toHaveAttribute("href", "https://www.instagram.com/test.example");
    expect(within(footer).getByText("Fictional brand.")).toBeInTheDocument();
  });

  it("shows the brand name as text when the brand has no logo", () => {
    renderAt("/", cleanBrand);
    expect(within(screen.getByRole("banner")).getByText("Clean Test Studio")).toBeInTheDocument();
    expect(within(screen.getByRole("banner")).queryByRole("img")).toBeNull();
  });

  it("serves the same pages in a different brand", () => {
    renderAt("/policies/returns", cleanBrand);
    expect(screen.getByRole("heading", { level: 1, name: "Returns" })).toBeInTheDocument();
    expect(screen.getByText("This page is not available yet.")).toBeInTheDocument();
    expect(document.title).toBe("Returns | Clean Test Studio");
  });

  it("renders a policy page from the brand's markdown with one h1", () => {
    const brand: BrandConfig = {
      ...playfulBrand,
      policies: {
        ...playfulBrand.policies,
        returns: { title: "Returns", markdown: "# Returns\n\nSend it back within **30 days**.\n\n## Steps\n\n- Pack it\n- Post it" },
      },
    };
    renderAt("/policies/returns", brand);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 2, name: "Steps" })).toBeInTheDocument();
    expect(screen.getByText("30 days").tagName).toBe("STRONG");
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(expect.arrayContaining(["Pack it", "Post it"]));
  });

  it("shows page-not-found for an unknown policy or route", () => {
    renderAt("/policies/nope", cleanBrand);
    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeInTheDocument();
  });

  it("asks for a search term when the search page has none", () => {
    renderAt("/search", cleanBrand);
    expect(screen.getByRole("heading", { level: 1, name: "Search" })).toBeInTheDocument();
    expect(screen.getByText(/Type a word in the search box/)).toBeInTheDocument();
  });

  it("says so when the newsletter form is submitted, because nothing is connected yet", async () => {
    renderAt("/", playfulBrand);
    fireEvent.change(screen.getByLabelText(/Email address/), { target: { value: "a@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Nothing was sent.");
  });
});
