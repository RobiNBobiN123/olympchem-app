import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Capacitor } from "@capacitor/core";
import "katex/dist/katex.min.css";
import "./styles/tokens.css";
import "./styles/app.css";
import { App } from "./App";
import { applyThemeMode, loadThemeMode } from "./theme";

applyThemeMode(loadThemeMode());

if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") {
  document.documentElement.classList.add("is-android-native");
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
