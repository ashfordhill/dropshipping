import "../csp-safe";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { loadInlinedBrand } from "../brand/BrandContext";
import { App } from "./App";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Root element #root is missing");
}

// The Worker inlines the active brand into the page (BT-02); read it before first render.
const brand = loadInlinedBrand();

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <App brand={brand} />
    </BrowserRouter>
  </StrictMode>,
);
