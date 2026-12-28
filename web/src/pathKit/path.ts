import { ALL_GRADES } from "../access";
import { AllowedGrade, GradeLevel, Lesson } from "../types";

export type OhThemeKey =
  | "base"
  | "inorganic"
  | "physical"
  | "organic"
  | "analytical"
  | "biochemistry";

const SECTION_THEME_MAP: Record<string, OhThemeKey> = {
  general: "base",
  inorganic: "inorganic",
  physical: "physical",
  organic: "organic",
  analytical: "analytical",
  biochem_polymers: "biochemistry",
};

export function sectionIdToOhTheme(sectionId: string): OhThemeKey | null {
  return SECTION_THEME_MAP[sectionId] ?? null;
}

export function getAccessLessons(
  lessons: Lesson[],
  allowedGrades: AllowedGrade[] = ALL_GRADES
): Lesson[] {
  if (allowedGrades.length >= ALL_GRADES.length) return lessons;
  const allowedSet = new Set<string>(allowedGrades);
  return lessons.filter(
    (l) => !l.gradeLevel || l.gradeLevel === "all" || allowedSet.has(l.gradeLevel)
  );
}

export function getGradeOptions(accessLessons: Lesson[]): GradeLevel[] {
  const found = new Set<GradeLevel>();
  for (const l of accessLessons) {
    if (l.gradeLevel && l.gradeLevel !== "all") found.add(l.gradeLevel);
  }
  const ordered: GradeLevel[] = [];
  if (found.has("8")) ordered.push("8");
  if (found.has("9")) ordered.push("9");
  if (found.has("10")) ordered.push("10");
  if (found.has("11")) ordered.push("11");
  return ordered;
}

export function filterLessonsByGrade(
  accessLessons: Lesson[],
  trackId: string,
  gradeFilter: GradeLevel,
  hasGradeOptions: boolean
): Lesson[] {
  if (!hasGradeOptions || gradeFilter === "all") return accessLessons;
  const filterNum = Number(gradeFilter);
  return accessLessons.filter((l) => {
    if (!l.gradeLevel || l.gradeLevel === "all") return true;
    if (trackId === "zero_munic" && Number.isFinite(filterNum)) {
      return Number(l.gradeLevel) <= filterNum;
    }
    return l.gradeLevel === gradeFilter;
  });
}

export function pluralizeModules(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} модуль`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} модуля`;
  return `${n} модулей`;
}

export function pluralizeTasks(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} задача`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} задачи`;
  return `${n} задач`;
}

export function pluralizeSteps(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} шаг`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} шага`;
  return `${n} шагов`;
}

export function formatDecimalComma(n: number): string {
  return n.toFixed(1).replace(".", ",");
}

// Pure view helpers ported from kit/path.mjs.
export function rowHeight(containerHeight: number, physicalRegional = false): number {
  const extent = containerHeight - 6;
  const count = Math.max(2, Math.floor(extent / (physicalRegional ? 178 : 167)));
  return Math.min(232, Math.max(158, (extent - 8) / count));
}

export interface NodeCenter {
  x: number;
  y: number;
  radius: number;
  rowTop: number;
  active: boolean;
}

export interface ConnectorPaths {
  ribbon: string;
  guide: string;
  tip: string;
  tipTransform: string;
}

export function connectors(width: number, centers: NodeCenter[]): ConnectorPaths[] {
  if (!(width > 0) || !Number.isFinite(width) || centers.length < 2) return [];
  const pad = (c: NodeCenter) => c.radius + (c.active ? 11 : 3);
  return centers.slice(1).map((b, i) => {
    const a = centers[i];
    const mid = a.rowTop;
    if (
      ![a.x, a.y, a.radius, b.x, b.y, b.radius, mid].every(Number.isFinite) ||
      a.y <= b.y
    ) {
      throw new RangeError("Measure visible rows bottom-up before drawing");
    }
    const bot = a.y - pad(a) - 10;
    const top = b.y + pad(b) + 16;
    const dir = Math.sign(b.x - a.x);
    const r = Math.min(width * 0.16, 72);
    const curve =
      "C" +
      a.x +
      " " +
      mid +
      " " +
      (a.x + r * dir) +
      " " +
      mid +
      " " +
      width / 2 +
      " " +
      mid +
      " S" +
      b.x +
      " " +
      mid +
      " " +
      b.x +
      " " +
      top;
    return {
      ribbon:
        "M" +
        a.x +
        " " +
        a.y +
        " L" +
        a.x +
        " " +
        bot +
        " " +
        curve +
        " L" +
        b.x +
        " " +
        b.y,
      guide: "M" + a.x + " " + bot + " " + curve,
      tip: "M-5 4L0 -3 5 4",
      tipTransform: "translate(" + b.x + " " + top + ")",
    };
  });
}
