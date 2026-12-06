import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./sidepanel.css";
import { SidePanelApp } from "./SidePanelApp";

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <SidePanelApp />
    </StrictMode>,
  );
}
