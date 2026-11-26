import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Mission } from "./Mission";
import "./style.css";
import "./mission.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>{window.location.pathname === "/mission" ? <Mission /> : <App />}</StrictMode>,
);
