import { Component, ErrorInfo, ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Capacitor } from "@capacitor/core";
import "katex/dist/katex.min.css";
import "./styles/tokens.css";
import "./styles/app.css";
import "./pathKit/themes.css";
import "./pathKit/scene.css";
import "./styles/path-v6.css";
import "./styles/bank-lab.css";
import "./styles/task-v4.css";
import "./styles/control-ui.css";
import { App } from "./App";
import { applyThemeMode, loadThemeMode } from "./theme";

interface ErrorBoundaryState {
  error: Error | null;
}

class RootErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[OlympChem RootErrorBoundary]", error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: "100vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
            background: "var(--bg, #f8fafc)",
            color: "var(--ink, #0f172a)",
            textAlign: "center",
          }}
        >
          <div style={{ maxWidth: 340 }}>
            <h2 style={{ margin: "0 0 8px", fontSize: 20 }}>Произошла ошибка</h2>
            <p style={{ margin: "0 0 12px", fontSize: 14, opacity: 0.75 }}>
              Попробуйте обновить страницу.
            </p>
            <p style={{ margin: "0 0 16px", fontSize: 12, opacity: 0.6, wordBreak: "break-word" }}>
              {this.state.error.message}
            </p>
            <button
              type="button"
              className="btn-3d"
              onClick={() => window.location.reload()}
            >
              Обновить страницу
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

applyThemeMode(loadThemeMode());

if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") {
  document.documentElement.classList.add("is-android-native");
}

(window as unknown as { __olympchemMounted?: boolean }).__olympchemMounted = true;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </StrictMode>
);
