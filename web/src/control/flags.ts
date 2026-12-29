export interface ControlFlags {
  cabinetV2: boolean;
  adminV2: boolean;
  analyticsV2: boolean;
  calendarV2: boolean;
}

const STORAGE_KEYS: Record<keyof ControlFlags, string> = {
  cabinetV2: "valent_cabinet_v2",
  adminV2: "valent_admin_v2",
  analyticsV2: "valent_analytics_v2",
  calendarV2: "valent_calendar_v2",
};

function readSingleFlag(name: keyof ControlFlags): boolean {
  if (typeof window === "undefined") return true;
  try {
    const sp = new URLSearchParams(window.location.search);
    const q = sp.get(name);
    if (q === "0" || q === "false") {
      localStorage.setItem(STORAGE_KEYS[name], "0");
      return false;
    }
    if (q === "1" || q === "true") {
      localStorage.setItem(STORAGE_KEYS[name], "1");
      return true;
    }
    const stored = localStorage.getItem(STORAGE_KEYS[name]);
    if (stored === "0") return false;
    if (stored === "1") return true;
  } catch {
    // ignore storage/query errors
  }
  return true;
}

let cachedFlags: ControlFlags | null = null;

export function getControlFlags(): ControlFlags {
  if (cachedFlags) return cachedFlags;
  cachedFlags = {
    cabinetV2: readSingleFlag("cabinetV2"),
    adminV2: readSingleFlag("adminV2"),
    analyticsV2: readSingleFlag("analyticsV2"),
    calendarV2: readSingleFlag("calendarV2"),
  };
  if (typeof window !== "undefined") {
    (window as unknown as { __valentControlFlags?: ControlFlags }).__valentControlFlags = cachedFlags;
  }
  return cachedFlags;
}

export function setControlFlag(name: keyof ControlFlags, value: boolean): ControlFlags {
  try {
    localStorage.setItem(STORAGE_KEYS[name], value ? "1" : "0");
  } catch {
    // ignore
  }
  cachedFlags = { ...getControlFlags(), [name]: value };
  if (typeof window !== "undefined") {
    (window as unknown as { __valentControlFlags?: ControlFlags }).__valentControlFlags = cachedFlags;
  }
  return cachedFlags;
}
