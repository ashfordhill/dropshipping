import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { ConsentBanner, ConsentGate, ConsentProvider, consentStorageKey } from "./consent";

// Slice 11: the consent gate. Nothing optional runs until the visitor says yes.

afterEach(() => window.localStorage.clear());

function page(slug = "demo", withGate = true) {
  return render(
    <MemoryRouter>
      <ConsentProvider brandSlug={slug}>
        <ConsentBanner />
        {withGate ? (
          <ConsentGate category="analytics">
            <p>tracker is running</p>
          </ConsentGate>
        ) : null}
      </ConsentProvider>
    </MemoryRouter>,
  );
}

describe("consent gate", () => {
  it("shows no notice while nothing optional is waiting for an answer", () => {
    page("demo", false);
    expect(screen.queryByRole("region", { name: "Privacy choices" })).toBeNull();
  });

  it("holds its children back and asks, with a no that is as easy as the yes", () => {
    page();
    expect(screen.queryByText("tracker is running")).toBeNull();
    expect(screen.getByRole("region", { name: "Privacy choices" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "No thanks" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "privacy page" }).getAttribute("href")).toBe("/policies/privacy");
  });

  it("runs the children after yes, and remembers the answer for this brand only", () => {
    const first = page();
    fireEvent.click(screen.getByRole("button", { name: "Yes, that is fine" }));
    expect(screen.getByText("tracker is running")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Privacy choices" })).toBeNull();
    expect(window.localStorage.getItem(consentStorageKey("demo"))).toBe("granted");
    first.unmount();
    const second = page();
    expect(screen.getByText("tracker is running")).toBeTruthy();
    second.unmount();
    page("demo-alt");
    expect(screen.queryByText("tracker is running")).toBeNull();
  });

  it("never runs the children after no, and does not ask again", () => {
    const first = page();
    fireEvent.click(screen.getByRole("button", { name: "No thanks" }));
    expect(screen.queryByText("tracker is running")).toBeNull();
    expect(window.localStorage.getItem(consentStorageKey("demo"))).toBe("declined");
    first.unmount();
    page();
    expect(screen.queryByText("tracker is running")).toBeNull();
    expect(screen.queryByRole("region", { name: "Privacy choices" })).toBeNull();
  });
});
