export interface SerializedRational {
  p: string;
  q: string;
}

export interface CalcHistoryEntry {
  id: string;
  exprText: string;
  resultText: string;
  exact: SerializedRational | null;
  approx: number | null;
  isApprox: boolean;
  degMode: boolean;
  showAsDecimal: boolean;
  savedAt: string;
}

export interface PeriodicTablePrefs {
  short: boolean;
  color: boolean;
  weight: boolean;
  round: boolean;
}

export const DEFAULT_TABLE_PREFS: PeriodicTablePrefs = {
  short: false,
  color: true,
  weight: true,
  round: true,
};

const memFallback = new Map<string, string>();

function scopedKey(userCode: string | undefined, suffix: string): string {
  const safeUser = (userCode || "anon").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
  return `valent_tools_v1:${safeUser}:${suffix}`;
}

function readRaw(key: string): string | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // fallback below
  }
  return memFallback.get(key) ?? null;
}

function writeRaw(key: string, value: string): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(key, value);
      return;
    }
  } catch {
    // fallback below
  }
  memFallback.set(key, value);
}

export function loadCalcSkin(userCode?: string): number {
  try {
    const raw = readRaw(scopedKey(userCode, "calc_skin"));
    const n = raw !== null ? Number(raw) : 0;
    return Number.isInteger(n) && n >= 0 && n <= 3 ? n : 0;
  } catch {
    return 0;
  }
}

export function saveCalcSkin(userCode: string | undefined, skin: number): void {
  const safe = Number.isInteger(skin) && skin >= 0 && skin <= 3 ? skin : 0;
  writeRaw(scopedKey(userCode, "calc_skin"), String(safe));
}

export function loadCalcHistory(userCode?: string): CalcHistoryEntry[] {
  try {
    const raw = readRaw(scopedKey(userCode, "calc_history"));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 20).filter((item) => item && typeof item.exprText === "string");
  } catch {
    return [];
  }
}

export function saveCalcHistory(userCode: string | undefined, items: CalcHistoryEntry[]): void {
  try {
    writeRaw(scopedKey(userCode, "calc_history"), JSON.stringify(items.slice(0, 20)));
  } catch {
    // ignore quota
  }
}

export function loadTablePrefs(userCode?: string): PeriodicTablePrefs {
  try {
    const raw = readRaw(scopedKey(userCode, "table_prefs"));
    if (!raw) return { ...DEFAULT_TABLE_PREFS };
    const parsed = JSON.parse(raw) as Partial<PeriodicTablePrefs>;
    return {
      short: typeof parsed.short === "boolean" ? parsed.short : DEFAULT_TABLE_PREFS.short,
      color: typeof parsed.color === "boolean" ? parsed.color : DEFAULT_TABLE_PREFS.color,
      weight: typeof parsed.weight === "boolean" ? parsed.weight : DEFAULT_TABLE_PREFS.weight,
      round: typeof parsed.round === "boolean" ? parsed.round : DEFAULT_TABLE_PREFS.round,
    };
  } catch {
    return { ...DEFAULT_TABLE_PREFS };
  }
}

export function saveTablePrefs(userCode: string | undefined, prefs: PeriodicTablePrefs): void {
  try {
    writeRaw(scopedKey(userCode, "table_prefs"), JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function loadRecentElements(userCode?: string): number[] {
  try {
    const raw = readRaw(scopedKey(userCode, "table_recent"));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((x) => Number(x))
      .filter((z) => Number.isInteger(z) && z >= 1 && z <= 118)
      .slice(0, 5);
  } catch {
    return [];
  }
}

export function saveRecentElements(userCode: string | undefined, list: number[]): void {
  try {
    writeRaw(scopedKey(userCode, "table_recent"), JSON.stringify(list.slice(0, 5)));
  } catch {
    // ignore
  }
}
