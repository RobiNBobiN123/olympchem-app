import { isRealOlympiadAllowed } from "../access";
import {
  BankProblem,
  GradeLevel,
  InorganicGroup,
  KeyAccessConfig,
  RealOlympiadKey,
  RealProblemCatalogItem,
  SectionId,
} from "../types";
import { ChainLevelFilter, QuickSectionFilter } from "../components/bankMeta";
import type { LabGroup, LabVisual } from "./lab";

export type BankMode = "real" | "quick";
export type QuickFormatKey = "all" | "test" | "calculation" | "chain" | "parts";

export type QuickSortId =
  | "default"
  | "diff_asc"
  | "diff_desc"
  | "kind"
  | "unsolved_first";

export type RealSortId =
  | "year_desc"
  | "year_asc"
  | "diff_asc"
  | "diff_desc"
  | "tier_asc"
  | "short_first"
  | "unsolved_first";

export interface QuickFilterState {
  section: QuickSectionFilter;
  format: QuickFormatKey;
  chainLevel: ChainLevelFilter;
  chainLength: "all" | "4_5" | "6_7";
  group: InorganicGroup | "all";
  grade: GradeLevel;
  diffBand: "all" | "easy" | "mid" | "hard";
  status: "all" | "todo" | "done";
}

export interface RealFilterState {
  olympiad: RealOlympiadKey | "all";
  section: SectionId | "all";
  group: InorganicGroup | "all";
  grade: "all" | "8" | "9" | "10" | "11";
  tour: "all" | "1" | "2" | "prac";
  year: string;
  diff: "all" | "easy" | "mid" | "hard";
  status: "all" | "todo" | "done";
  onlyWithSolution: boolean;
  onlyWithPdf: boolean;
}

export const INITIAL_QUICK_FILTERS: QuickFilterState = {
  section: "all",
  format: "all",
  chainLevel: "all",
  chainLength: "all",
  group: "all",
  grade: "all",
  diffBand: "all",
  status: "all",
};

export const INITIAL_REAL_FILTERS: RealFilterState = {
  olympiad: "all",
  section: "all",
  group: "all",
  grade: "all",
  tour: "all",
  year: "all",
  diff: "all",
  status: "all",
  onlyWithSolution: false,
  onlyWithPdf: false,
};

export const KIND_ORDER: Record<string, number> = {
  organic_chain: 0,
  inorganic_chain: 1,
  multi_part: 2,
  numeric: 3,
  short_text: 4,
  choice: 5,
};

export const TIER_ORDER: Record<RealOlympiadKey, number> = {
  vsosh_re: 0,
  vsesib_ze: 1,
  mosh_ze: 2,
  vsosh_ze: 3,
};

export const QUICK_SORT_OPTIONS: { id: QuickSortId; label: string; short: string }[] = [
  { id: "default", label: "По порядку программы", short: "По порядку" },
  { id: "diff_asc", label: "Сначала проще (1★ → 5★)", short: "Сначала проще" },
  { id: "diff_desc", label: "Сначала сложнее (5★ → 1★)", short: "Сначала сложнее" },
  { id: "kind", label: "Формат: цепочки → тесты", short: "По формату" },
  { id: "unsolved_first", label: "Сначала нерешённые", short: "Нерешённые" },
];

export const REAL_SORT_OPTIONS: { id: RealSortId; label: string; short: string }[] = [
  { id: "year_desc", label: "Сначала свежие (2026 → 2018)", short: "Сначала свежие" },
  { id: "year_asc", label: "Сначала ранние (2018 → 2026)", short: "Ранние годы" },
  { id: "diff_asc", label: "Сначала проще (1★ → 5★)", short: "Сначала проще" },
  { id: "diff_desc", label: "Сначала сложнее (5★ → 1★)", short: "Сначала сложнее" },
  { id: "tier_asc", label: "Уровень: РЭ → Всесиб/МОШ → ЗЭ", short: "По уровню" },
  { id: "short_first", label: "Короткие условия сначала", short: "Короткие" },
  { id: "unsolved_first", label: "Сначала нерешённые", short: "Нерешённые" },
];

export const QUICK_FORMAT_OPTIONS: {
  id: Exclude<QuickFormatKey, "all">;
  label: string;
  fullTitle: string;
  visual: LabVisual;
}[] = [
  { id: "test", label: "Тесты", fullTitle: "Тестовые задания", visual: "test" },
  { id: "calculation", label: "Расчёты", fullTitle: "Расчётные задачи", visual: "calculation" },
  { id: "chain", label: "Цепочки", fullTitle: "Цепочки превращений", visual: "chain" },
  { id: "parts", label: "По пунктам", fullTitle: "Многопунктовые задачи", visual: "parts" },
];

export const OLYMPIAD_LAB_SPECS: {
  key: RealOlympiadKey;
  label: string;
  fullTitle: string;
  visual: LabVisual;
}[] = [
  { key: "vsosh_re", label: "ВсОШ РЭ", fullTitle: "ВсОШ · Региональный этап", visual: "conical" },
  { key: "vsosh_ze", label: "ВсОШ ЗЭ", fullTitle: "ВсОШ · Заключительный этап", visual: "round" },
  { key: "vsesib_ze", label: "Всесиб", fullTitle: "Всесиб · Заключительный этап", visual: "bottle" },
  { key: "mosh_ze", label: "МОШ", fullTitle: "МОШ · Заключительный этап", visual: "volumetric" },
];

export function getQuickKind(pb: BankProblem): string {
  return pb.exerciseKind ?? pb.step?.exerciseKind ?? "choice";
}

export function getQuickFormat(pb: BankProblem): Exclude<QuickFormatKey, "all"> {
  const kind = getQuickKind(pb);
  if (kind === "organic_chain" || kind === "inorganic_chain") return "chain";
  if (kind === "multi_part") return "parts";
  if (kind === "numeric" || kind === "short_text") return "calculation";
  return "test";
}

export function getChainStages(pb: BankProblem): number {
  if (typeof pb.stageCount === "number" && pb.stageCount > 0) return pb.stageCount;
  const fromStep = pb.step?.chain?.arrows?.length;
  if (typeof fromStep === "number" && fromStep > 0) return fromStep;
  for (const t of pb.tags || []) {
    const m = /(\d+)\s*стад/i.exec(t);
    if (m) return Number(m[1]);
  }
  return 0;
}

export function buildOlympiadLabGroups(
  accessibleReal: RealProblemCatalogItem[],
  realLoaded: boolean,
  solvedRealSet: Set<number>,
  access: KeyAccessConfig
): LabGroup[] {
  const seenByKey = new Map<RealOlympiadKey, Set<number>>();
  const doneByKey = new Map<RealOlympiadKey, Set<number>>();
  for (const spec of OLYMPIAD_LAB_SPECS) {
    seenByKey.set(spec.key, new Set());
    doneByKey.set(spec.key, new Set());
  }
  if (realLoaded) {
    for (const rp of accessibleReal) {
      const seen = seenByKey.get(rp.olympiadKey);
      if (!seen || seen.has(rp.id)) continue;
      seen.add(rp.id);
      if (solvedRealSet.has(rp.id)) {
        doneByKey.get(rp.olympiadKey)?.add(rp.id);
      }
    }
  }
  return OLYMPIAD_LAB_SPECS.filter((s) => isRealOlympiadAllowed(s.key, access)).map((spec) => {
    if (!realLoaded) {
      return {
        key: spec.key,
        label: spec.label,
        title: spec.fullTitle,
        visual: spec.visual,
      };
    }
    return {
      key: spec.key,
      label: spec.label,
      title: spec.fullTitle,
      visual: spec.visual,
      done: doneByKey.get(spec.key)?.size ?? 0,
      total: seenByKey.get(spec.key)?.size ?? 0,
    };
  });
}

export function buildQuickLabGroups(
  accessibleQuick: BankProblem[],
  solvedSet: Set<string>
): LabGroup[] {
  const seenByFmt = new Map<Exclude<QuickFormatKey, "all">, Set<string>>();
  const doneByFmt = new Map<Exclude<QuickFormatKey, "all">, Set<string>>();
  for (const opt of QUICK_FORMAT_OPTIONS) {
    seenByFmt.set(opt.id, new Set());
    doneByFmt.set(opt.id, new Set());
  }
  for (const pb of accessibleQuick) {
    const fmt = getQuickFormat(pb);
    const seen = seenByFmt.get(fmt);
    if (!seen || seen.has(pb.id)) continue;
    seen.add(pb.id);
    if (solvedSet.has(pb.id)) {
      doneByFmt.get(fmt)?.add(pb.id);
    }
  }
  return QUICK_FORMAT_OPTIONS.map((opt) => ({
    key: opt.id,
    label: opt.label,
    title: opt.fullTitle,
    visual: opt.visual,
    done: doneByFmt.get(opt.id)?.size ?? 0,
    total: seenByFmt.get(opt.id)?.size ?? 0,
  }));
}

export function filterAndSortQuick(
  accessibleQuick: BankProblem[],
  filters: QuickFilterState,
  search: string,
  sort: QuickSortId,
  solvedSet: Set<string>
): BankProblem[] {
  const q = search.trim().toLowerCase();
  const base = accessibleQuick.filter((pb) => {
    const kind = getQuickKind(pb);
    if (filters.format !== "all" && getQuickFormat(pb) !== filters.format) {
      return false;
    }
    if (filters.section === "organic_chains") {
      if (kind !== "organic_chain") return false;
      const tr = pb.trackId ?? "vsosh_re";
      if (filters.chainLevel !== "all" && tr !== filters.chainLevel) return false;
      if (filters.chainLength !== "all") {
        const st = getChainStages(pb);
        if (filters.chainLength === "4_5" && (st < 4 || st > 5)) return false;
        if (filters.chainLength === "6_7" && st < 6) return false;
      }
    } else if (filters.section !== "all" && pb.section !== filters.section) {
      return false;
    }
    if (
      filters.format === "chain" &&
      kind === "organic_chain" &&
      filters.section !== "organic_chains"
    ) {
      const tr = pb.trackId ?? "vsosh_re";
      if (filters.chainLevel !== "all" && tr !== filters.chainLevel) return false;
      if (filters.chainLength !== "all") {
        const st = getChainStages(pb);
        if (filters.chainLength === "4_5" && (st < 4 || st > 5)) return false;
        if (filters.chainLength === "6_7" && st < 6) return false;
      }
    }
    if (
      filters.section === "inorganic" &&
      filters.group !== "all" &&
      pb.inorganicGroup !== filters.group
    ) {
      return false;
    }
    if (
      (filters.section === "physical" || filters.section === "organic") &&
      filters.grade !== "all" &&
      pb.gradeLevel &&
      pb.gradeLevel !== "all" &&
      pb.gradeLevel !== filters.grade
    ) {
      return false;
    }
    if (filters.diffBand === "easy" && pb.difficulty > 2) return false;
    if (filters.diffBand === "mid" && pb.difficulty !== 3) return false;
    if (filters.diffBand === "hard" && pb.difficulty < 4) return false;
    const done = solvedSet.has(pb.id);
    if (filters.status === "todo" && done) return false;
    if (filters.status === "done" && !done) return false;
    if (q) {
      const hay = [
        pb.title,
        ...(pb.tags ?? []),
        ...(pb.namedReactions ?? []),
        pb.section,
        pb.inorganicGroup ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (sort === "default") return base;
  return [...base].sort((a, b) => {
    if (sort === "diff_asc") return a.difficulty - b.difficulty;
    if (sort === "diff_desc") return b.difficulty - a.difficulty;
    if (sort === "kind") {
      const ka = KIND_ORDER[getQuickKind(a)] ?? 9;
      const kb = KIND_ORDER[getQuickKind(b)] ?? 9;
      return ka - kb || b.difficulty - a.difficulty;
    }
    if (sort === "unsolved_first") {
      const da = solvedSet.has(a.id) ? 1 : 0;
      const db = solvedSet.has(b.id) ? 1 : 0;
      return da - db || a.difficulty - b.difficulty;
    }
    return 0;
  });
}

export function filterAndSortReal(
  accessibleReal: RealProblemCatalogItem[],
  filters: RealFilterState,
  search: string,
  sort: RealSortId,
  solvedRealSet: Set<number>
): RealProblemCatalogItem[] {
  const q = search.trim().toLowerCase();
  const base = accessibleReal.filter((rp) => {
    if (filters.olympiad !== "all" && rp.olympiadKey !== filters.olympiad) return false;
    if (filters.section !== "all" && rp.section !== filters.section) return false;
    if (
      filters.section === "inorganic" &&
      filters.group !== "all" &&
      rp.inorganicGroup !== filters.group
    ) {
      return false;
    }
    if (filters.grade !== "all" && rp.grade !== Number(filters.grade)) return false;
    if (filters.tour !== "all" && rp.tour !== filters.tour) return false;
    if (filters.year !== "all" && rp.year !== Number(filters.year)) return false;
    if (filters.diff === "easy" && rp.difficulty > 2) return false;
    if (filters.diff === "mid" && rp.difficulty !== 3) return false;
    if (filters.diff === "hard" && rp.difficulty < 4) return false;
    if (filters.onlyWithSolution && !rp.hasSolution) return false;
    if (filters.onlyWithPdf && !(rp.statementImageCount > 0)) return false;
    const done = solvedRealSet.has(rp.id);
    if (filters.status === "todo" && done) return false;
    if (filters.status === "done" && !done) return false;
    if (q) {
      const hay = [
        rp.title,
        rp.lessonTitle,
        rp.summaryRu,
        String(rp.year),
        ...rp.keySubstances,
        ...rp.keyConcepts,
        ...rp.namedReactions,
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return [...base].sort((a, b) => {
    if (sort === "year_desc") {
      return b.year - a.year || TIER_ORDER[a.olympiadKey] - TIER_ORDER[b.olympiadKey] || a.id - b.id;
    }
    if (sort === "year_asc") {
      return a.year - b.year || TIER_ORDER[a.olympiadKey] - TIER_ORDER[b.olympiadKey] || a.id - b.id;
    }
    if (sort === "diff_asc") return a.difficulty - b.difficulty || b.year - a.year;
    if (sort === "diff_desc") return b.difficulty - a.difficulty || b.year - a.year;
    if (sort === "tier_asc") {
      return (
        TIER_ORDER[a.olympiadKey] - TIER_ORDER[b.olympiadKey] ||
        b.year - a.year ||
        a.difficulty - b.difficulty
      );
    }
    if (sort === "short_first") return a.statementLen - b.statementLen || b.year - a.year;
    if (sort === "unsolved_first") {
      const da = solvedRealSet.has(a.id) ? 1 : 0;
      const db = solvedRealSet.has(b.id) ? 1 : 0;
      return da - db || b.year - a.year || a.difficulty - b.difficulty;
    }
    return 0;
  });
}

export function pluralizeTasksRu(n: number): string {
  const m100 = n % 100;
  const m10 = n % 10;
  if (m100 >= 11 && m100 <= 14) return `${n} задач`;
  if (m10 === 1) return `${n} задача`;
  if (m10 >= 2 && m10 <= 4) return `${n} задачи`;
  return `${n} задач`;
}

export function pluralizeStages(n: number): string {
  const m100 = n % 100;
  const m10 = n % 10;
  if (m100 >= 11 && m100 <= 14) return `${n} стадий`;
  if (m10 === 1) return `${n} стадия`;
  if (m10 >= 2 && m10 <= 4) return `${n} стадии`;
  return `${n} стадий`;
}
