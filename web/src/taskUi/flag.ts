const FLAG_STORAGE_KEY = "valent_task_ui_v4";
export const DEFAULT_TASK_UI_V4 = true;

export function readTaskUiV4Flag(): boolean {
  const ssrFlag = (globalThis as Record<string, unknown>).__VALENT_SSR_TASK_UI_V4__;
  if (typeof ssrFlag === "boolean") {
    return ssrFlag;
  }
  if (typeof window === "undefined") {
    return DEFAULT_TASK_UI_V4;
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const param = params.get("taskUiV4");
    if (param === "0" || param === "false") return false;
    if (param === "1" || param === "true") return true;
  } catch {
    // ignore invalid URL
  }
  try {
    const saved = window.localStorage.getItem(FLAG_STORAGE_KEY);
    if (saved === "0" || saved === "false") return false;
    if (saved === "1" || saved === "true") return true;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_TASK_UI_V4;
}

export function writeTaskUiV4Flag(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(FLAG_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // ignore storage errors
  }
}

export function clearTaskUiV4Flag(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(FLAG_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function installTaskUiDebugHandle(
  getEnabled: () => boolean,
  setEnabled: (next: boolean) => void
): void {
  if (typeof window === "undefined") return;
  (window as unknown as Record<string, unknown>).__valentTaskUi = {
    isEnabled: getEnabled,
    setEnabled: (next: boolean) => {
      writeTaskUiV4Flag(next);
      setEnabled(next);
    },
    reset: () => {
      clearTaskUiV4Flag();
      setEnabled(DEFAULT_TASK_UI_V4);
    },
  };
}
