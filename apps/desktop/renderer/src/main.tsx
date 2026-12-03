import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./styles.css";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("No se encontró el punto de montaje de React.");

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
