import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown,
  BookOpen,
  Check,
  CheckCircle2,
  GitBranch,
  Image as ImageIcon,
  Layers,
  Lock,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import {
  FULL_ACCESS_CONFIG,
  isGradeAllowed,
  isQuickProblemAllowed,
  isRealOlympiadAllowed,
} from "../access";
import {
  ApiRequestError,
  fetchRealProblemById,
  fetchRealProblemsCatalog,
} from "../api";
import {
  BankProblem,
  GradeLevel,
  InorganicGroup,
  KeyAccessConfig,
  RealOlympiadKey,
  RealProblem,
  RealProblemsCatalogDataset,
  SectionId,
} from "../types";
import {
  CHAIN_LEVEL_CHIPS,
  ChainLevelFilter,
  getGroupLabel,
  getOlympiadLabel,
  getSectionLabel,
  getTourLabel,
  getTrackShortLabel,
  INORGANIC_GROUPS,
  OLYMPIAD_CHIPS,
  QuickSectionFilter,
  SECTION_CHIPS_QUICK,
  SECTION_CHIPS_REAL,
} from "./bankMeta";
import { RealProblemModal } from "./RealProblemModal";

export { INORGANIC_GROUPS } from "./bankMeta";

type BankMode = "quick" | "real";
type QuickSortId = "default" | "diff_asc" | "diff_desc" | "kind" | "unsolved_first";
type RealSortId =
  | "year_desc"
  | "year_asc"
  | "diff_asc"
  | "diff_desc"
  | "tier_asc"
  | "short_first"
  | "unsolved_first";

interface ProblemBankProps {
  accessKey: string;
  problems: BankProblem[];
  solvedIds: string[];
  solvedRealIds: number[];
  totalRealFallback?: number;
  loadingQuickId?: string | null;
  access?: KeyAccessConfig;
  onOpenProblem: (problem: BankProblem) => void;
  onToggleRealSolved: (problemId: number) => void;
  onActivityChange?: (label: string | null) => void;
  onOpenChat?: () => void;
  chatUnreadCount?: number;
  onDeviceRevoked?: () => void;
}

const KIND_ORDER: Record<string, number> = {
  organic_chain: 0,
  inorganic_chain: 1,
  multi_part: 2,
  numeric: 3,
  short_text: 4,
  choice: 5,
};

const TIER_ORDER: Record<RealOlympiadKey, number> = {
  vsosh_re: 0,
  vsesib_ze: 1,
  mosh_ze: 2,
  vsosh_ze: 3,
};

const QUICK_SORT_OPTIONS: { id: QuickSortId; label: string; short: string }[] = [
  { id: "default", label: "По порядку программы", short: "Сортировка" },
  { id: "diff_asc", label: "Сначала проще (1★ → 5★)", short: "Сложность ↑" },
  { id: "diff_desc", label: "Сначала сложнее (5★ → 1★)", short: "Сложность ↓" },
  { id: "kind", label: "Формат: 2D-цепочки → Тесты", short: "По формату" },
  { id: "unsolved_first", label: "Сначала нерешённые", short: "Нерешённые" },
];

const REAL_SORT_OPTIONS: { id: RealSortId; label: string; short: string }[] = [
  { id: "year_desc", label: "Сначала свежие (2026 → 2018)", short: "Сортировка" },
  { id: "year_asc", label: "Сначала ранние (2018 → 2026)", short: "Ранние годы" },
  { id: "diff_asc", label: "Сначала проще (1★ → 5★)", short: "Сложность ↑" },
  { id: "diff_desc", label: "Сначала сложнее (5★ → 1★)", short: "Сложность ↓" },
  { id: "tier_asc", label: "Уровень: РЭ → Всесиб/МОШ → ЗЭ", short: "По уровню" },
  { id: "short_first", label: "Короткие условия сначала", short: "Короткие" },
  { id: "unsolved_first", label: "Сначала нерешённые", short: "Нерешённые" },
];

function sectionAccentClass(sec: string): string {
  if (sec === "organic" || sec === "organic_chains" || sec === "vsosh_ze") return "is-orange";
  if (sec === "physical" || sec === "vsosh_re") return "is-blue";
  if (sec === "inorganic" || sec === "mosh_ze") return "is-green";
  if (sec === "analytical" || sec === "vsesib_ze") return "is-teal";
  return "is-indigo";
}

function exerciseBadge(kind?: BankProblem["exerciseKind"]): { label: string; kind: string } {
  if (kind === "organic_chain") return { label: "2D-цепочка", kind: "chain" };
  if (kind === "inorganic_chain") return { label: "Цепочка Химэл", kind: "chain" };
  if (kind === "multi_part") return { label: "Многопунктовая", kind: "multi" };
  if (kind === "numeric") return { label: "Расчёт", kind: "num" };
  return { label: "Тест", kind: "test" };
}

function pluralizeStages(n: number): string {
  const mod100 = n % 100;
  const mod10 = n % 10;
  if (mod100 >= 11 && mod100 <= 14) return `${n} стадий`;
  if (mod10 === 1) return `${n} стадия`;
  if (mod10 >= 2 && mod10 <= 4) return `${n} стадии`;
  return `${n} стадий`;
}

export function ProblemBank({
  accessKey,
  problems,
  solvedIds,
  solvedRealIds,
  totalRealFallback = 773,
  loadingQuickId = null,
  access = FULL_ACCESS_CONFIG,
  onOpenProblem,
  onToggleRealSolved,
  onActivityChange,
  onOpenChat,
  chatUnreadCount = 0,
  onDeviceRevoked,
}: ProblemBankProps) {
  const [mode, setMode] = useState<BankMode>(() =>
    access.bankQuick ? "quick" : access.bankReal ? "real" : "quick"
  );

  useEffect(() => {
    if (mode === "quick" && !access.bankQuick && access.bankReal) {
      setMode("real");
    } else if (mode === "real" && !access.bankReal && access.bankQuick) {
      setMode("quick");
    }
  }, [mode, access.bankQuick, access.bankReal]);

  // Quick mode filters & sort
  const [section, setSection] = useState<QuickSectionFilter>("all");
  const [chainLevel, setChainLevel] = useState<ChainLevelFilter>("all");
  const [chainLength, setChainLength] = useState<"all" | "4_5" | "6_7">("all");
  const [group, setGroup] = useState<InorganicGroup | "all">("all");
  const [grade, setGrade] = useState<GradeLevel>("all");
  const [diffBand, setDiffBand] = useState<"all" | "easy" | "mid" | "hard">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "todo" | "done">("all");
  const [quickSort, setQuickSort] = useState<QuickSortId>("default");

  // Real archive state, filters & sort
  const [realData, setRealData] = useState<RealProblemsCatalogDataset | null>(null);
  const [realLoading, setRealLoading] = useState(false);
  const [realError, setRealError] = useState<string | null>(null);
  const [openedRealProblem, setOpenedRealProblem] = useState<RealProblem | null>(null);
  const [realItemLoading, setRealItemLoading] = useState(false);
  const [realItemError, setRealItemError] = useState<string | null>(null);

  const [realSearch, setRealSearch] = useState("");
  const [realOlympiad, setRealOlympiad] = useState<RealOlympiadKey | "all">("all");
  const [realSection, setRealSection] = useState<SectionId | "all">("all");
  const [realGroup, setRealGroup] = useState<InorganicGroup | "all">("all");
  const [realGrade, setRealGrade] = useState<"all" | "8" | "9" | "10" | "11">("all");
  const [realTour, setRealTour] = useState<"all" | "1" | "2" | "prac">("all");
  const [realYear, setRealYear] = useState<string>("all");
  const [realDiff, setRealDiff] = useState<"all" | "easy" | "mid" | "hard">("all");
  const [realStatus, setRealStatus] = useState<"all" | "todo" | "done">("all");
  const [onlyWithSolution, setOnlyWithSolution] = useState(false);
  const [realSort, setRealSort] = useState<RealSortId>("year_desc");
  const [visibleCount, setVisibleCount] = useState(30);
  const [selectedRealId, setSelectedRealId] = useState<number | null>(null);
  const [openSheet, setOpenSheet] = useState<null | "filters" | "sort">(null);

  useEffect(() => {
    setOpenSheet(null);
  }, [mode]);

  useEffect(() => {
    if (!openSheet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenSheet(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openSheet]);

  const solvedSet = useMemo(() => new Set(solvedIds), [solvedIds]);
  const solvedRealSet = useMemo(() => new Set(solvedRealIds), [solvedRealIds]);

  const loadRealArchive = () => {
    setRealLoading(true);
    setRealError(null);
    void fetchRealProblemsCatalog(accessKey)
      .then((dataset) => {
        setRealData(dataset);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiRequestError && err.code === "DEVICE_REVOKED") {
          onDeviceRevoked?.();
          return;
        }
        setRealError(err instanceof Error ? err.message : "Не удалось загрузить базу олимпиадных задач");
      })
      .finally(() => {
        setRealLoading(false);
      });
  };

  useEffect(() => {
    if (mode === "real" && access.bankReal && !realData && !realLoading && !realError) {
      loadRealArchive();
    }
  }, [mode, access.bankReal, realData, realLoading, realError]);

  const loadSingleRealProblem = (id: number) => {
    setRealItemLoading(true);
    setRealItemError(null);
    void fetchRealProblemById(accessKey, id)
      .then((full) => {
        setOpenedRealProblem((curr) => (curr && curr.id === id ? curr : full));
        setOpenedRealProblem(full);
        onActivityChange?.(`Реальная #${full.id}: ${full.title}`);
      })
      .catch((err: unknown) => {
        if (err instanceof ApiRequestError && err.code === "DEVICE_REVOKED") {
          onDeviceRevoked?.();
          return;
        }
        setRealItemError(err instanceof Error ? err.message : "Не удалось загрузить задачу");
      })
      .finally(() => {
        setRealItemLoading(false);
      });
  };

  useEffect(() => {
    if (selectedRealId === null) {
      setOpenedRealProblem(null);
      setRealItemError(null);
      setRealItemLoading(false);
      onActivityChange?.(mode === "real" ? "Банк: Реальные задачи" : "Банк: Быстрые задачи");
      return;
    }
    let alive = true;
    setRealItemLoading(true);
    setRealItemError(null);
    void fetchRealProblemById(accessKey, selectedRealId)
      .then((full) => {
        if (!alive) return;
        setOpenedRealProblem(full);
        onActivityChange?.(`Реальная #${full.id}: ${full.title}`);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        if (err instanceof ApiRequestError && err.code === "DEVICE_REVOKED") {
          onDeviceRevoked?.();
          return;
        }
        setRealItemError(err instanceof Error ? err.message : "Не удалось загрузить задачу");
      })
      .finally(() => {
        if (alive) setRealItemLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedRealId, accessKey, mode]);

  useEffect(() => {
    setVisibleCount(30);
  }, [
    realSearch,
    realOlympiad,
    realSection,
    realGroup,
    realGrade,
    realTour,
    realYear,
    realDiff,
    realStatus,
    onlyWithSolution,
    realSort,
  ]);

  const accessibleQuickProblems = useMemo(
    () => problems.filter((pb) => isQuickProblemAllowed(pb.trackId, pb.gradeLevel, access)),
    [problems, access]
  );

  // Filtered & sorted Quick problems
  const filteredQuick = useMemo(() => {
    const getChainStages = (pb: BankProblem): number => {
      if (typeof pb.stageCount === "number" && pb.stageCount > 0) return pb.stageCount;
      const fromStep = pb.step?.chain?.arrows?.length;
      if (typeof fromStep === "number" && fromStep > 0) return fromStep;
      for (const t of pb.tags || []) {
        const m = /(\d+)\s*стад/i.exec(t);
        if (m) return Number(m[1]);
      }
      return 0;
    };

    const base = accessibleQuickProblems.filter((pb) => {
      const kind = pb.exerciseKind ?? pb.step?.exerciseKind;
      if (section === "organic_chains") {
        if (kind !== "organic_chain") return false;
        const tr = pb.trackId ?? "vsosh_re";
        if (chainLevel !== "all" && tr !== chainLevel) return false;
        if (chainLength !== "all") {
          const st = getChainStages(pb);
          if (chainLength === "4_5" && (st < 4 || st > 5)) return false;
          if (chainLength === "6_7" && st < 6) return false;
        }
      } else if (section !== "all" && pb.section !== section) {
        return false;
      }
      if (section === "inorganic" && group !== "all" && pb.inorganicGroup !== group) {
        return false;
      }
      if (
        (section === "physical" || section === "organic") &&
        grade !== "all" &&
        pb.gradeLevel &&
        pb.gradeLevel !== "all" &&
        pb.gradeLevel !== grade
      ) {
        return false;
      }
      if (diffBand === "easy" && pb.difficulty > 2) return false;
      if (diffBand === "mid" && pb.difficulty !== 3) return false;
      if (diffBand === "hard" && pb.difficulty < 4) return false;
      const done = solvedSet.has(pb.id);
      if (statusFilter === "todo" && done) return false;
      if (statusFilter === "done" && !done) return false;
      return true;
    });

    if (quickSort === "default") return base;

    return [...base].sort((a, b) => {
      if (quickSort === "diff_asc") return a.difficulty - b.difficulty;
      if (quickSort === "diff_desc") return b.difficulty - a.difficulty;
      if (quickSort === "kind") {
        const ka = KIND_ORDER[a.exerciseKind ?? a.step?.exerciseKind ?? "choice"] ?? 9;
        const kb = KIND_ORDER[b.exerciseKind ?? b.step?.exerciseKind ?? "choice"] ?? 9;
        return ka - kb || b.difficulty - a.difficulty;
      }
      if (quickSort === "unsolved_first") {
        const da = solvedSet.has(a.id) ? 1 : 0;
        const db = solvedSet.has(b.id) ? 1 : 0;
        return da - db || a.difficulty - b.difficulty;
      }
      return 0;
    });
  }, [
    accessibleQuickProblems,
    section,
    chainLevel,
    chainLength,
    group,
    grade,
    diffBand,
    statusFilter,
    solvedSet,
    quickSort,
  ]);

  const accessibleRealProblems = useMemo(() => {
    if (!realData || !access.bankReal) return [];
    return realData.problems.filter(
      (rp) => isRealOlympiadAllowed(rp.olympiadKey, access) && isGradeAllowed(rp.grade, access)
    );
  }, [realData, access]);

  const realYears = useMemo(() => {
    const yrs = new Set<number>();
    for (const p of accessibleRealProblems) yrs.add(p.year);
    return Array.from(yrs).sort((a, b) => b - a);
  }, [accessibleRealProblems]);

  // Filtered & sorted Real problems
  const filteredReal = useMemo(() => {
    if (!realData) return [];
    const q = realSearch.trim().toLowerCase();

    const base = accessibleRealProblems.filter((rp) => {
      if (realOlympiad !== "all" && rp.olympiadKey !== realOlympiad) return false;
      if (realSection !== "all" && rp.section !== realSection) return false;
      if (realSection === "inorganic" && realGroup !== "all" && rp.inorganicGroup !== realGroup) {
        return false;
      }
      if (realGrade !== "all" && rp.grade !== Number(realGrade)) return false;
      if (realTour !== "all" && rp.tour !== realTour) return false;
      if (realYear !== "all" && rp.year !== Number(realYear)) return false;
      if (realDiff === "easy" && rp.difficulty > 2) return false;
      if (realDiff === "mid" && rp.difficulty !== 3) return false;
      if (realDiff === "hard" && rp.difficulty < 4) return false;
      if (onlyWithSolution && !rp.hasSolution) return false;

      const done = solvedRealSet.has(rp.id);
      if (realStatus === "todo" && done) return false;
      if (realStatus === "done" && !done) return false;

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
      if (realSort === "year_desc") {
        return b.year - a.year || TIER_ORDER[a.olympiadKey] - TIER_ORDER[b.olympiadKey] || a.id - b.id;
      }
      if (realSort === "year_asc") {
        return a.year - b.year || TIER_ORDER[a.olympiadKey] - TIER_ORDER[b.olympiadKey] || a.id - b.id;
      }
      if (realSort === "diff_asc") {
        return a.difficulty - b.difficulty || b.year - a.year;
      }
      if (realSort === "diff_desc") {
        return b.difficulty - a.difficulty || b.year - a.year;
      }
      if (realSort === "tier_asc") {
        return (
          TIER_ORDER[a.olympiadKey] - TIER_ORDER[b.olympiadKey] ||
          b.year - a.year ||
          a.difficulty - b.difficulty
        );
      }
      if (realSort === "short_first") {
        return a.statementLen - b.statementLen || b.year - a.year;
      }
      if (realSort === "unsolved_first") {
        const da = solvedRealSet.has(a.id) ? 1 : 0;
        const db = solvedRealSet.has(b.id) ? 1 : 0;
        return da - db || b.year - a.year || a.difficulty - b.difficulty;
      }
      return 0;
    });
  }, [
    realData,
    accessibleRealProblems,
    realSearch,
    realOlympiad,
    realSection,
    realGroup,
    realGrade,
    realTour,
    realYear,
    realDiff,
    realStatus,
    onlyWithSolution,
    solvedRealSet,
    realSort,
  ]);

  const solvedQuickCount = useMemo(
    () => accessibleQuickProblems.filter((p) => solvedSet.has(p.id)).length,
    [accessibleQuickProblems, solvedSet]
  );

  const realTotal = realData ? accessibleRealProblems.length : totalRealFallback;
  const solvedRealCount = useMemo(() => {
    if (!realData) return solvedRealIds.length;
    return accessibleRealProblems.filter((p) => solvedRealSet.has(p.id)).length;
  }, [realData, accessibleRealProblems, solvedRealIds.length, solvedRealSet]);

  const hasQuickActiveFilters =
    section !== "all" ||
    chainLevel !== "all" ||
    chainLength !== "all" ||
    group !== "all" ||
    grade !== "all" ||
    diffBand !== "all" ||
    statusFilter !== "all" ||
    quickSort !== "default";

  const resetQuickDrawerFilters = () => {
    setChainLevel("all");
    setChainLength("all");
    setGroup("all");
    setGrade("all");
    setDiffBand("all");
    setStatusFilter("all");
  };

  const resetQuickFilters = () => {
    setSection("all");
    resetQuickDrawerFilters();
    setQuickSort("default");
  };

  const hasRealActiveFilters =
    realSearch.trim() !== "" ||
    realOlympiad !== "all" ||
    realSection !== "all" ||
    realGroup !== "all" ||
    realGrade !== "all" ||
    realTour !== "all" ||
    realYear !== "all" ||
    realDiff !== "all" ||
    realStatus !== "all" ||
    onlyWithSolution;

  const resetRealDrawerFilters = () => {
    setRealOlympiad("all");
    setRealSection("all");
    setRealGroup("all");
    setRealGrade("all");
    setRealTour("all");
    setRealYear("all");
    setRealDiff("all");
    setRealStatus("all");
    setOnlyWithSolution(false);
  };

  const resetRealFilters = () => {
    setRealSearch("");
    resetRealDrawerFilters();
  };

  const quickActiveChips = useMemo(() => {
    const chips: { key: string; label: string; clear: () => void }[] = [];
    if (section === "organic_chains" && chainLevel !== "all") {
      const lbl = CHAIN_LEVEL_CHIPS.find((c) => c.id === chainLevel)?.label ?? chainLevel;
      chips.push({ key: "q-clv", label: lbl, clear: () => setChainLevel("all") });
    }
    if (section === "organic_chains" && chainLength !== "all") {
      chips.push({
        key: "q-cln",
        label: chainLength === "4_5" ? "4–5 стадий" : "6–7 стадий",
        clear: () => setChainLength("all"),
      });
    }
    if (section === "inorganic" && group !== "all") {
      chips.push({ key: "q-grp", label: getGroupLabel(group) ?? group, clear: () => setGroup("all") });
    }
    if ((section === "physical" || section === "organic") && grade !== "all") {
      chips.push({ key: "q-gr", label: `${grade} кл`, clear: () => setGrade("all") });
    }
    if (statusFilter !== "all") {
      chips.push({
        key: "q-st",
        label: statusFilter === "todo" ? "Новые" : "Решённые",
        clear: () => setStatusFilter("all"),
      });
    }
    if (diffBand !== "all") {
      chips.push({
        key: "q-df",
        label: diffBand === "easy" ? "1–2★" : diffBand === "mid" ? "3★" : "4–5★",
        clear: () => setDiffBand("all"),
      });
    }
    return chips;
  }, [section, chainLevel, chainLength, group, grade, statusFilter, diffBand]);

  const realActiveChips = useMemo(() => {
    const chips: { key: string; label: string; clear: () => void }[] = [];
    if (realOlympiad !== "all") {
      chips.push({ key: "r-oly", label: getOlympiadLabel(realOlympiad), clear: () => setRealOlympiad("all") });
    }
    if (realSection !== "all") {
      chips.push({
        key: "r-sec",
        label: getSectionLabel(realSection),
        clear: () => {
          setRealSection("all");
          setRealGroup("all");
        },
      });
    }
    if (realSection === "inorganic" && realGroup !== "all") {
      chips.push({ key: "r-grp", label: getGroupLabel(realGroup) ?? realGroup, clear: () => setRealGroup("all") });
    }
    if (realGrade !== "all") {
      chips.push({ key: "r-gr", label: `${realGrade} кл`, clear: () => setRealGrade("all") });
    }
    if (realTour !== "all") {
      chips.push({ key: "r-tr", label: getTourLabel(realTour), clear: () => setRealTour("all") });
    }
    if (realYear !== "all") {
      chips.push({ key: "r-yr", label: `${realYear} г.`, clear: () => setRealYear("all") });
    }
    if (realStatus !== "all") {
      chips.push({
        key: "r-st",
        label: realStatus === "todo" ? "Новые" : "Решённые",
        clear: () => setRealStatus("all"),
      });
    }
    if (onlyWithSolution) {
      chips.push({ key: "r-sol", label: "С разбором", clear: () => setOnlyWithSolution(false) });
    }
    if (realDiff !== "all") {
      chips.push({
        key: "r-df",
        label: realDiff === "easy" ? "1–2★" : realDiff === "mid" ? "3★" : "4–5★",
        clear: () => setRealDiff("all"),
      });
    }
    return chips;
  }, [realOlympiad, realSection, realGroup, realGrade, realTour, realYear, realStatus, onlyWithSolution, realDiff]);

  const activeChips = mode === "quick" ? quickActiveChips : realActiveChips;
  const quickSortMeta = QUICK_SORT_OPTIONS.find((s) => s.id === quickSort) ?? QUICK_SORT_OPTIONS[0];
  const realSortMeta = REAL_SORT_OPTIONS.find((s) => s.id === realSort) ?? REAL_SORT_OPTIONS[0];
  const currentSortShort = mode === "quick" ? quickSortMeta.short : realSortMeta.short;
  const isCustomSort = mode === "quick" ? quickSort !== "default" : realSort !== "year_desc";

  const selectedRealIdx = useMemo(() => {
    if (selectedRealId === null) return -1;
    return filteredReal.findIndex((p) => p.id === selectedRealId);
  }, [filteredReal, selectedRealId]);

  const selectedRealStub = selectedRealIdx >= 0 ? filteredReal[selectedRealIdx] : null;

  const visibleReal = filteredReal.slice(0, visibleCount);
  const remainingReal = Math.max(0, filteredReal.length - visibleReal.length);

  return (
    <div className="tab-content-pad problem-bank" data-testid="problem-bank-view">
      <div className="bank-head-row">
        <h1 className="lesson-h1" style={{ marginBottom: 0 }}>
          Банк задач
        </h1>
        <span className="bank-sub">
          {!access.bankQuick && !access.bankReal ? (
            <>Доступ ограничен</>
          ) : mode === "quick" ? (
            <>
              Решено: <strong>{solvedQuickCount}</strong> из {accessibleQuickProblems.length}
            </>
          ) : (
            <>
              Решено: <strong>{solvedRealCount}</strong> из {realTotal}
            </>
          )}
        </span>
      </div>

      {/* Mode Switcher: Quick vs Real */}
      <div className="bank-mode-switch" role="tablist" aria-label="Режим банка задач">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "quick"}
          disabled={!access.bankQuick}
          data-testid="bank-mode-quick"
          className={`bank-mode-btn ${mode === "quick" ? "is-active" : ""} ${
            !access.bankQuick ? "is-locked" : ""
          }`}
          onClick={() => access.bankQuick && setMode("quick")}
        >
          {access.bankQuick ? <Zap size={15} /> : <Lock size={14} />}
          <span>Быстрые ({accessibleQuickProblems.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === "real"}
          disabled={!access.bankReal}
          data-testid="bank-mode-real"
          className={`bank-mode-btn ${mode === "real" ? "is-active" : ""} ${
            !access.bankReal ? "is-locked" : ""
          }`}
          onClick={() => access.bankReal && setMode("real")}
        >
          {access.bankReal ? <Trophy size={15} /> : <Lock size={14} />}
          <span>Реальные ({access.bankReal ? realTotal : "🔒"})</span>
        </button>
      </div>

      {!access.bankQuick && !access.bankReal ? (
        <div className="info-block locked-empty-card" data-testid="bank-locked-notice">
          <Lock size={26} />
          <p className="prob-summary" style={{ marginBottom: 0 }}>
            В текущем тарифе задачи «Банка» отключены. Используйте учебный путь или обновите
            тариф у администратора.
          </p>
        </div>
      ) : mode === "quick" ? (
        <>
          <div className="bank-section-tabs" role="tablist" aria-label="Раздел быстрых задач">
            {SECTION_CHIPS_QUICK.map((ch) => (
              <button
                key={ch.id}
                type="button"
                role="tab"
                aria-selected={section === ch.id}
                data-testid={`bank-sec-${ch.id}`}
                className={`bank-sec-tab ${section === ch.id ? "is-active" : ""}`}
                onClick={() => {
                  setSection(ch.id);
                  setChainLevel("all");
                  setChainLength("all");
                  setGroup("all");
                  setGrade("all");
                }}
              >
                {ch.label}
              </button>
            ))}
          </div>

          <div className="bank-toolbar">
            <div className="bank-found-count">
              <span>
                Найдено: <strong>{filteredQuick.length}</strong>
              </span>
              {hasQuickActiveFilters && (
                <button type="button" className="bank-reset-btn" onClick={resetQuickFilters}>
                  Сбросить
                </button>
              )}
            </div>

            <div className="bank-actions">
              <button
                type="button"
                className={`bank-action-btn ${activeChips.length > 0 ? "has-active" : ""}`}
                data-testid="bank-open-filters"
                onClick={() => setOpenSheet("filters")}
              >
                <SlidersHorizontal size={14} />
                <span>Фильтры</span>
                {activeChips.length > 0 && <span className="bank-badge-dot">{activeChips.length}</span>}
              </button>
              <button
                type="button"
                className={`bank-action-btn ${isCustomSort ? "has-active" : ""}`}
                data-testid="bank-open-sort"
                onClick={() => setOpenSheet("sort")}
              >
                <ArrowUpDown size={14} />
                <span>{currentSortShort}</span>
              </button>
            </div>
          </div>

          {activeChips.length > 0 && (
            <div className="bank-active-strip">
              {activeChips.map((chip) => (
                <button key={chip.key} type="button" className="bank-active-chip" onClick={chip.clear}>
                  <span>{chip.label}</span>
                  <X size={12} />
                </button>
              ))}
            </div>
          )}

          {filteredQuick.length === 0 ? (
            <div className="editor-empty" style={{ marginTop: 8 }}>
              По выбранным фильтрам задач нет. Попробуйте сбросить фильтр.
            </div>
          ) : (
            <div className="bank-list">
              {filteredQuick.map((pb) => {
                const done = solvedSet.has(pb.id);
                const badge = exerciseBadge(pb.exerciseKind ?? pb.step?.exerciseKind);
                const grp = getGroupLabel(pb.inorganicGroup);
                const trackBadge =
                  (pb.exerciseKind ?? pb.step?.exerciseKind) === "organic_chain"
                    ? getTrackShortLabel(pb.trackId)
                    : null;
                const stageNum = pb.stageCount ?? pb.step?.chain?.arrows?.length;
                const isLoadingItem = loadingQuickId === pb.id;
                const crumbs = [
                  trackBadge,
                  typeof stageNum === "number" && stageNum > 0 ? pluralizeStages(stageNum) : null,
                  grp,
                  pb.gradeLevel && pb.gradeLevel !== "all" ? `${pb.gradeLevel} кл` : null,
                ].filter(Boolean);

                return (
                  <button
                    key={pb.id}
                    type="button"
                    className={`bank-card ${done ? "is-done" : ""}`}
                    data-testid={`bank-card-${pb.id}`}
                    disabled={Boolean(loadingQuickId)}
                    onClick={() => onOpenProblem(pb)}
                  >
                    <div className="bank-card-top">
                      <div className="bank-card-breadcrumb">
                        <span className={`bank-crumb-accent ${sectionAccentClass(pb.section)}`}>
                          {getSectionLabel(pb.section)}
                        </span>
                        {crumbs.length > 0 && <span>{` · ${crumbs.join(" · ")}`}</span>}
                      </div>
                      <div className="bank-card-right">
                        <span className="bank-card-stars">{isLoadingItem ? "…" : `${pb.difficulty}★`}</span>
                        {done && <CheckCircle2 size={16} className="bank-done-icon" />}
                      </div>
                    </div>

                    <div className="bank-card-title">{pb.title}</div>

                    <div className="bank-card-foot">
                      <span className="bank-card-kind">
                        {badge.kind === "chain" ? (
                          <GitBranch size={13} />
                        ) : badge.kind === "multi" ? (
                          <Layers size={13} />
                        ) : (
                          <Sparkles size={13} />
                        )}
                        <span>{isLoadingItem ? "Загрузка…" : badge.label}</span>
                      </span>

                      {pb.tags && pb.tags.length > 0 && (
                        <span className="bank-tags">{pb.tags.slice(0, 3).join(" · ")}</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="bank-search-wrap">
            <Search size={16} className="bank-search-icon" />
            <input
              type="search"
              className="bank-search-input"
              data-testid="bank-real-search"
              placeholder="Поиск по теме, веществу, реакции, году..."
              value={realSearch}
              onChange={(e) => setRealSearch(e.target.value)}
            />
            {realSearch && (
              <button
                type="button"
                className="bank-search-clear"
                aria-label="Очистить поиск"
                onClick={() => setRealSearch("")}
              >
                <X size={15} />
              </button>
            )}
          </div>

          <div className="bank-toolbar">
            <div className="bank-found-count">
              <span>
                Найдено: <strong>{realData ? filteredReal.length : "…"}</strong>
              </span>
              {hasRealActiveFilters && (
                <button type="button" className="bank-reset-btn" onClick={resetRealFilters}>
                  Сбросить
                </button>
              )}
            </div>

            <div className="bank-actions">
              <button
                type="button"
                className={`bank-action-btn ${activeChips.length > 0 ? "has-active" : ""}`}
                data-testid="bank-open-filters"
                onClick={() => setOpenSheet("filters")}
              >
                <SlidersHorizontal size={14} />
                <span>Фильтры</span>
                {activeChips.length > 0 && <span className="bank-badge-dot">{activeChips.length}</span>}
              </button>
              <button
                type="button"
                className={`bank-action-btn ${isCustomSort ? "has-active" : ""}`}
                data-testid="bank-open-sort"
                onClick={() => setOpenSheet("sort")}
              >
                <ArrowUpDown size={14} />
                <span>{currentSortShort}</span>
              </button>
            </div>
          </div>

          {activeChips.length > 0 && (
            <div className="bank-active-strip">
              {activeChips.map((chip) => (
                <button key={chip.key} type="button" className="bank-active-chip" onClick={chip.clear}>
                  <span>{chip.label}</span>
                  <X size={12} />
                </button>
              ))}
            </div>
          )}

          {realLoading ? (
            <div className="editor-empty" style={{ marginTop: 8 }}>
              Загрузка архива 773 реальных олимпиадных задач…
            </div>
          ) : realError ? (
            <div className="editor-empty" style={{ marginTop: 8 }}>
              <div style={{ marginBottom: 8 }}>{realError}</div>
              <button type="button" className="mini-chip-btn is-primary" onClick={loadRealArchive}>
                Повторить загрузку
              </button>
            </div>
          ) : filteredReal.length === 0 ? (
            <div className="editor-empty" style={{ marginTop: 8 }}>
              По выбранным фильтрам реальных задач не найдено.
            </div>
          ) : (
            <div className="bank-list">
              {visibleReal.map((rp) => {
                const done = solvedRealSet.has(rp.id);
                const olyLabel = getOlympiadLabel(rp.olympiadKey);
                const secLabel = getSectionLabel(rp.section);
                const grpLabel = getGroupLabel(rp.inorganicGroup);
                const tourLabel = getTourLabel(rp.tour);
                const crumbs = [
                  rp.year,
                  rp.grade > 0 ? `${rp.grade} кл` : null,
                  rp.tour !== "1" ? tourLabel : null,
                  secLabel,
                  grpLabel,
                ].filter(Boolean);

                return (
                  <button
                    key={rp.id}
                    type="button"
                    className={`bank-card ${done ? "is-done" : ""}`}
                    data-testid={`real-card-${rp.id}`}
                    onClick={() => setSelectedRealId(rp.id)}
                  >
                    <div className="bank-card-top">
                      <div className="bank-card-breadcrumb">
                        <span className={`bank-crumb-accent ${sectionAccentClass(rp.olympiadKey)}`}>
                          {olyLabel}
                        </span>
                        <span>{` · ${crumbs.join(" · ")}`}</span>
                      </div>
                      <div className="bank-card-right">
                        <span className="bank-card-stars">{rp.difficulty}★</span>
                        {done && <CheckCircle2 size={16} className="bank-done-icon" />}
                      </div>
                    </div>

                    <div className="bank-card-title">{rp.title}</div>

                    {rp.summaryRu && <div className="real-card-summary">{rp.summaryRu}</div>}

                    <div className="bank-card-foot">
                      <span className={`bank-card-kind ${rp.hasSolution ? "is-sol" : ""}`}>
                        <BookOpen size={13} />
                        <span>{rp.hasSolution ? "С разбором" : "Только условие"}</span>
                        {rp.statementImageCount > 0 && (
                          <>
                            <span>·</span>
                            <ImageIcon size={12} />
                            <span>Схемы PDF</span>
                          </>
                        )}
                      </span>

                      {rp.keySubstances.length > 0 && (
                        <span className="bank-tags">{rp.keySubstances.slice(0, 3).join(" · ")}</span>
                      )}
                    </div>
                  </button>
                );
              })}

              {remainingReal > 0 && (
                <button
                  type="button"
                  className="bank-load-more-btn"
                  data-testid="bank-load-more"
                  onClick={() => setVisibleCount((c) => c + 30)}
                >
                  Показать ещё {Math.min(30, remainingReal)} (осталось {remainingReal})
                </button>
              )}
            </div>
          )}
        </>
      )}

      {/* Bottom Sheet: Filters or Sort */}
      {openSheet && (
        <div
          className="bank-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={openSheet === "sort" ? "Сортировка задач" : "Фильтры банка задач"}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpenSheet(null);
          }}
        >
          <div className="bank-sheet-panel">
            <div className="bank-sheet-handle" />
            <div className="bank-sheet-head">
              <span className="bank-sheet-title">
                {openSheet === "sort" ? "Сортировка задач" : "Фильтры"}
              </span>
              <button
                type="button"
                className="bank-sheet-close"
                aria-label="Закрыть"
                onClick={() => setOpenSheet(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="bank-sheet-body">
              {openSheet === "sort" ? (
                <div className="bank-sort-list" data-testid="bank-sort-options">
                  {(mode === "quick" ? QUICK_SORT_OPTIONS : REAL_SORT_OPTIONS).map((opt) => {
                    const selected = mode === "quick" ? quickSort === opt.id : realSort === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`bank-sort-opt ${selected ? "is-selected" : ""}`}
                        onClick={() => {
                          if (mode === "quick") setQuickSort(opt.id as QuickSortId);
                          else setRealSort(opt.id as RealSortId);
                          setOpenSheet(null);
                        }}
                      >
                        <span>{opt.label}</span>
                        {selected && <Check size={16} />}
                      </button>
                    );
                  })}
                </div>
              ) : mode === "quick" ? (
                <>
                  {section === "organic_chains" && (
                    <div className="bank-sheet-group" data-testid="bank-organic-chains-filters">
                      <div className="bank-sheet-label">Уровень и длина органической цепочки</div>
                      <div className="bank-sheet-chips" style={{ marginBottom: 8 }}>
                        {CHAIN_LEVEL_CHIPS.map((lv) => (
                          <button
                            key={lv.id}
                            type="button"
                            data-testid={`bank-chain-lvl-${lv.id}`}
                            className={`bank-sheet-chip ${chainLevel === lv.id ? "is-selected" : ""}`}
                            onClick={() => setChainLevel(lv.id)}
                          >
                            {lv.label}
                          </button>
                        ))}
                      </div>
                      <div className="bank-sheet-chips">
                        {(
                          [
                            { id: "all", label: "Любая длина" },
                            { id: "4_5", label: "4–5 стадий" },
                            { id: "6_7", label: "6–7 стадий" },
                          ] as const
                        ).map((ln) => (
                          <button
                            key={ln.id}
                            type="button"
                            data-testid={`bank-chain-len-${ln.id}`}
                            className={`bank-sheet-chip ${chainLength === ln.id ? "is-selected" : ""}`}
                            onClick={() => setChainLength(ln.id)}
                          >
                            {ln.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {section === "inorganic" && (
                    <div className="bank-sheet-group" data-testid="bank-inorganic-groups">
                      <div className="bank-sheet-label">Группы элементов (Химэл)</div>
                      <div className="bank-sheet-chips">
                        {INORGANIC_GROUPS.map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            data-testid={`bank-grp-${g.id}`}
                            className={`bank-sheet-chip ${group === g.id ? "is-selected" : ""}`}
                            onClick={() => setGroup(g.id)}
                          >
                            {g.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {(section === "physical" || section === "organic") && (
                    <div className="bank-sheet-group" data-testid="bank-grade-filter">
                      <div className="bank-sheet-label">Класс</div>
                      <div className="bank-sheet-chips">
                        {(section === "organic"
                          ? (["all", "10", "11"] as GradeLevel[])
                          : (["all", "9", "10", "11"] as GradeLevel[])
                        ).map((gl) => (
                          <button
                            key={gl}
                            type="button"
                            className={`bank-sheet-chip ${grade === gl ? "is-selected" : ""}`}
                            onClick={() => setGrade(gl)}
                          >
                            {gl === "all" ? "Все классы" : `${gl} кл`}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="bank-sheet-group">
                    <div className="bank-sheet-label">Статус</div>
                    <div className="bank-sheet-chips">
                      {(
                        [
                          { id: "all", label: "Все" },
                          { id: "todo", label: "Новые" },
                          { id: "done", label: "Решённые" },
                        ] as const
                      ).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          className={`bank-sheet-chip ${statusFilter === st.id ? "is-selected" : ""}`}
                          onClick={() => setStatusFilter(st.id)}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="bank-sheet-group">
                    <div className="bank-sheet-label">Сложность</div>
                    <div className="bank-sheet-chips">
                      {(
                        [
                          { id: "all", label: "Любая ★" },
                          { id: "easy", label: "1–2★" },
                          { id: "mid", label: "3★" },
                          { id: "hard", label: "4–5★" },
                        ] as const
                      ).map((df) => (
                        <button
                          key={df.id}
                          type="button"
                          className={`bank-sheet-chip ${diffBand === df.id ? "is-selected" : ""}`}
                          onClick={() => setDiffBand(df.id)}
                        >
                          {df.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="bank-sheet-group">
                    <div className="bank-sheet-label">Олимпиада и этап</div>
                    <div className="bank-sheet-chips">
                      {OLYMPIAD_CHIPS.map((o) => (
                        <button
                          key={o.id}
                          type="button"
                          data-testid={`bank-oly-${o.id}`}
                          className={`bank-sheet-chip ${realOlympiad === o.id ? "is-selected" : ""}`}
                          onClick={() => setRealOlympiad(o.id)}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="bank-sheet-group">
                    <div className="bank-sheet-label">Раздел химии</div>
                    <div className="bank-sheet-chips">
                      {SECTION_CHIPS_REAL.map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          data-testid={`bank-real-sec-${ch.id}`}
                          className={`bank-sheet-chip ${realSection === ch.id ? "is-selected" : ""}`}
                          onClick={() => {
                            setRealSection(ch.id);
                            setRealGroup("all");
                          }}
                        >
                          {ch.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {realSection === "inorganic" && (
                    <div className="bank-sheet-group" data-testid="bank-real-inorganic-groups">
                      <div className="bank-sheet-label">Группы элементов (Химэл)</div>
                      <div className="bank-sheet-chips">
                        {INORGANIC_GROUPS.map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            data-testid={`bank-real-grp-${g.id}`}
                            className={`bank-sheet-chip ${realGroup === g.id ? "is-selected" : ""}`}
                            onClick={() => setRealGroup(g.id)}
                          >
                            {g.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="bank-sheet-group">
                    <div className="bank-sheet-label">Класс, тур и год</div>
                    <div className="bank-sheet-chips" style={{ marginBottom: 8 }}>
                      {(["all", "8", "9", "10", "11"] as const).map((gl) => (
                        <button
                          key={gl}
                          type="button"
                          className={`bank-sheet-chip ${realGrade === gl ? "is-selected" : ""}`}
                          onClick={() => setRealGrade(gl)}
                        >
                          {gl === "all" ? "Все кл" : `${gl} кл`}
                        </button>
                      ))}
                    </div>
                    <div className="bank-sheet-chips" style={{ alignItems: "center" }}>
                      {(
                        [
                          { id: "all", label: "Все туры" },
                          { id: "1", label: "Тур 1" },
                          { id: "2", label: "Тур 2" },
                          { id: "prac", label: "Практур" },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          className={`bank-sheet-chip ${realTour === t.id ? "is-selected" : ""}`}
                          onClick={() => setRealTour(t.id)}
                        >
                          {t.label}
                        </button>
                      ))}
                      <select
                        className="bank-year-select"
                        aria-label="Год олимпиады"
                        data-testid="bank-real-year"
                        value={realYear}
                        onChange={(e) => setRealYear(e.target.value)}
                      >
                        <option value="all">Все годы</option>
                        {realYears.map((y) => (
                          <option key={y} value={String(y)}>
                            {y}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="bank-sheet-group">
                    <div className="bank-sheet-label">Статус, разбор и сложность</div>
                    <div className="bank-sheet-chips" style={{ marginBottom: 8 }}>
                      {(
                        [
                          { id: "all", label: "Все" },
                          { id: "todo", label: "Новые" },
                          { id: "done", label: "Решённые" },
                        ] as const
                      ).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          className={`bank-sheet-chip ${realStatus === st.id ? "is-selected" : ""}`}
                          onClick={() => setRealStatus(st.id)}
                        >
                          {st.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        className={`bank-sheet-chip ${onlyWithSolution ? "is-selected" : ""}`}
                        onClick={() => setOnlyWithSolution((v) => !v)}
                      >
                        Только с разбором
                      </button>
                    </div>
                    <div className="bank-sheet-chips">
                      {(
                        [
                          { id: "all", label: "Любая ★" },
                          { id: "easy", label: "1–2★" },
                          { id: "mid", label: "3★" },
                          { id: "hard", label: "4–5★" },
                        ] as const
                      ).map((df) => (
                        <button
                          key={df.id}
                          type="button"
                          className={`bank-sheet-chip ${realDiff === df.id ? "is-selected" : ""}`}
                          onClick={() => setRealDiff(df.id)}
                        >
                          {df.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>

            {openSheet === "filters" && (
              <div className="bank-sheet-foot">
                <button
                  type="button"
                  className="bank-sheet-btn-sec"
                  onClick={mode === "quick" ? resetQuickDrawerFilters : resetRealDrawerFilters}
                >
                  Сбросить
                </button>
                <button
                  type="button"
                  className="bank-sheet-btn-pri"
                  data-testid="bank-filters-apply"
                  onClick={() => setOpenSheet(null)}
                >
                  Показать ({mode === "quick" ? filteredQuick.length : realData ? filteredReal.length : "…"})
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {selectedRealId !== null &&
        (openedRealProblem && openedRealProblem.id === selectedRealId && !realItemError ? (
          <RealProblemModal
            problem={openedRealProblem}
            solved={solvedRealSet.has(openedRealProblem.id)}
            positionLabel={
              selectedRealIdx >= 0 ? `${selectedRealIdx + 1} / ${filteredReal.length}` : undefined
            }
            hasPrev={selectedRealIdx > 0}
            hasNext={selectedRealIdx >= 0 && selectedRealIdx < filteredReal.length - 1}
            onPrev={() => {
              if (selectedRealIdx > 0) setSelectedRealId(filteredReal[selectedRealIdx - 1].id);
            }}
            onNext={() => {
              if (selectedRealIdx < filteredReal.length - 1) {
                setSelectedRealId(filteredReal[selectedRealIdx + 1].id);
              }
            }}
            onToggleSolved={onToggleRealSolved}
            onOpenChat={onOpenChat}
            chatUnreadCount={chatUnreadCount}
            onClose={() => setSelectedRealId(null)}
          />
        ) : (
          <div className="modal-overlay" role="dialog" aria-modal="true" data-testid="real-problem-loading">
            <div className="sirius-topbar real-modal-topbar">
              <button
                type="button"
                className="sirius-close-btn"
                onClick={() => setSelectedRealId(null)}
                aria-label="Закрыть задачу"
              >
                <X size={20} strokeWidth={2.75} />
              </button>
              <div className="real-modal-head-info">
                <div className="real-head-meta">
                  {selectedRealStub ? selectedRealStub.title : `Задача #${selectedRealId}`}
                </div>
              </div>
              <div className="real-head-right" />
            </div>
            <div className="modal-body" style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
              <div className="info-block" style={{ width: "100%", textAlign: "center" }}>
                {realItemLoading ? (
                  <p className="prob-summary" style={{ marginBottom: 0 }}>
                    Загрузка условия и разбора с сервера…
                  </p>
                ) : (
                  <>
                    <div className="auth-error" style={{ marginBottom: 10 }}>
                      {realItemError || "Не удалось загрузить задачу"}
                    </div>
                    <button
                      type="button"
                      className="btn-3d"
                      onClick={() => loadSingleRealProblem(selectedRealId)}
                    >
                      Повторить загрузку
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
    </div>
  );
}
