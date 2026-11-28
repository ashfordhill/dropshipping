import "../csp-safe";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AdminApp } from "./AdminApp";

const root = document.getElementById("root");
if (!root) throw new Error("Root element #root is missing");
createRoot(root).render(
  <StrictMode>
    <AdminApp />
  </StrictMode>,
);
