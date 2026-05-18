import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { useUiStore } from "./store/uiStore";
import "./index.css";
import { App } from "./App";

const dark = useUiStore.getState().dark;
if (dark) document.documentElement.classList.add("dark");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
