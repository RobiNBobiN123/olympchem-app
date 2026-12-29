import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownWideNarrow,
  BookOpen,
  Calculator,
  Check,
  CheckCircle2,
  EyeOff,
  FileText,
  Layers,
  ListChecks,
  Lock,
  Search,
  SlidersHorizontal,
  Star,
  Trophy,
  Workflow,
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
  BankMode,
  buildOlympiadLabGroups,
  buildQuickLabGroups,
  filterAndSortQuick,
  filterAndSortReal,
  INITIAL_QUICK_FILTERS,
  INITIAL_REAL_FILTERS,
  pluralizeTasksRu,
  QUICK_FORMAT_OPTIONS,
  QUICK_SORT_OPTIONS,
  QuickFilterState,
  QuickFormatKey,
  QuickSortId,
  REAL_SORT_OPTIONS,
  RealFilterState,
  RealSortId,
} from "../bankKit/catalogLogic";
import { LabMode, MountedLab, mountLab } from "../bankKit/lab";
import { hasOlympiadEmblem, OlympiadEmblem } from "../bankKit/OlympiadEmblem";
import { projectQuickCard, projectRealCard } from "../bankKit/spoilers";
import {
  BankProblem,
  GradeLevel,
  KeyAccessConfig,
  RealOlympiadKey,
  RealProblem,
  RealProblemsCatalogDataset,
} from "../types";
import {
  CHAIN_LEVEL_CHIPS,
  getGroupLabel,
  getOlympiadLabel,
  getSectionLabel,
  getTourLabel,
  INORGANIC_GROUPS,
  OLYMPIAD_CHIPS,
  SECTION_CHIPS_QUICK,
  SECTION_CHIPS_REAL,
} from "./bankMeta";
import { RealProblemModal } from "./RealProblemModal";

export { INORGANIC_GROUPS } from "./bankMeta";

interface ProblemBankProps {
  accessKey: string;
  problems: BankProblem[];
  solvedIds: string[];
  solvedRealIds: number[];
  totalRealFallback?: number;
  loadingQuickId?: string | null;
  access?: KeyAccessConfig;
  effectiveTheme?: "light" | "dark";
  blindMode?: boolean;
  onChangeBlindMode?: (next: boolean) => void;
  onOpenProblem: (problem: BankProblem) => void;
  onToggleRealSolved: (problemId: number) => void;
  onActivityChange?: (label: string | null) => void;
  onOpenChat?: () => void;
  chatUnreadCount?: number;
  onDeviceRevoked?: () => void;
}

function QuickFormatIcon({ kind }: { kind: "chain" | "multi" | "num" | "test" }) {
  if (kind === "chain") return <Workflow size={14} strokeWidth={2.2} aria-hidden="true" />;
  if (kind === "multi") return <Layers size={14} strokeWidth={2.2} aria-hidden="true" />;
  if (kind === "num") return <Calculator size={14} strokeWidth={2.2} aria-hidden="true" />;
  return <ListChecks size={14} strokeWidth={2.2} aria-hidden="true" />;
}

export function ProblemBank({
  accessKey,
  problems,
  solvedIds,
  solvedRealIds,
  totalRealFallback = 773,
  loadingQuickId = null,
  access = FULL_ACCESS_CONFIG,
  effectiveTheme = "light",
  blindMode: controlledBlind,
  onChangeBlindMode,
  onOpenProblem,
  onToggleRealSolved,
  onActivityChange,
  onOpenChat,
  chatUnreadCount = 0,
  onDeviceRevoked,
}: ProblemBankProps) {
  const [localBlind, setLocalBlind] = useState(false);
  const blindMode = controlledBlind ?? localBlind;
  const setBlindMode = useCallback(
    (next: boolean) => {
      if (onChangeBlindMode) onChangeBlindMode(next);
      else setLocalBlind(next);
    },
    [onChangeBlindMode]
  );

  // Default to Olympiad («Реальные») when allowed, matching reference «Лаборатория»
  const [mode, setMode] = useState<BankMode>(() =>
    access.bankReal ? "real" : access.bankQuick ? "quick" : "real"
  );

  useEffect(() => {
    if (mode === "quick" && !access.bankQuick && access.bankReal) {
      setMode("real");
    } else if (mode === "real" && !access.bankReal && access.bankQuick) {
      setMode("quick");
    }
  }, [mode, access.bankQuick, access.bankReal]);

  // Independent state per mode so switching tabs never leaks filters or search
  const [quickSearch, setQuickSearch] = useState("");
  const [quickFilters, setQuickFilters] = useState<QuickFilterState>(INITIAL_QUICK_FILTERS);
  const [quickSort, setQuickSort] = useState<QuickSortId>("default");

  const [realData, setRealData] = useState<RealProblemsCatalogDataset | null>(null);
  const [realLoading, setRealLoading] = useState(false);
  const [realError, setRealError] = useState<string | null>(null);
  const [realSearch, setRealSearch] = useState("");
  const [realFilters, setRealFilters] = useState<RealFilterState>(INITIAL_REAL_FILTERS);
  const [realSort, setRealSort] = useState<RealSortId>("year_desc");
  const [visibleCount, setVisibleCount] = useState(30);

  // Opened real problem & stable snapshot queue (so solving inside «Новые» never breaks Next/Prev)
  const [selectedRealId, setSelectedRealId] = useState<number | null>(null);
  const [realQueueIds, setRealQueueIds] = useState<number[]>([]);
  const [openedRealProblem, setOpenedRealProblem] = useState<RealProblem | null>(null);
  const [realItemLoading, setRealItemLoading] = useState(false);
  const [realItemError, setRealItemError] = useState<string | null>(null);

  // Dialog sheet state (draft/apply for filters)
  const [openSheet, setOpenSheet] = useState<null | "filters" | "sort">(null);
  const [draftQuick, setDraftQuick] = useState<QuickFilterState>(INITIAL_QUICK_FILTERS);
  const [draftReal, setDraftReal] = useState<RealFilterState>(INITIAL_REAL_FILTERS);
  const [draftBlind, setDraftBlind] = useState(false);

  const heroRef = useRef<HTMLElement | null>(null);
  const labHostRef = useRef<HTMLDivElement | null>(null);
  const labRef = useRef<MountedLab | null>(null);
  const filtersBtnRef = useRef<HTMLButtonElement | null>(null);
  const sortBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastSheetTriggerRef = useRef<"filters" | "sort" | null>(null);
  const sheetPanelRef = useRef<HTMLDivElement | null>(null);
  const blindModeRef = useRef(blindMode);
  blindModeRef.current = blindMode;

  const isDark = effectiveTheme === "dark";
  const solvedSet = useMemo(() => new Set(solvedIds), [solvedIds]);
  const solvedRealSet = useMemo(() => new Set(solvedRealIds), [solvedRealIds]);

  const canSwitchModes = access.bankReal && access.bankQuick;

  const loadRealArchive = useCallback(() => {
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
        setRealError(
          err instanceof Error ? err.message : "Не удалось загрузить базу олимпиадных задач"
        );
      })
      .finally(() => {
        setRealLoading(false);
      });
  }, [accessKey, onDeviceRevoked]);

  useEffect(() => {
    if (mode === "real" && access.bankReal && !realData && !realLoading && !realError) {
      loadRealArchive();
    }
  }, [mode, access.bankReal, realData, realLoading, realError, loadRealArchive]);

  // Also preload real catalog count when authorized so Olympiad tab stays snappy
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
        onActivityChange?.(
          blindModeRef.current
            ? `Реальная #${full.id}: Задача`
            : `Реальная #${full.id}: ${full.title}`
        );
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
  }, [selectedRealId, accessKey, mode, onActivityChange, onDeviceRevoked]);

  useEffect(() => {
    setVisibleCount(30);
  }, [realSearch, realFilters, realSort]);

  const closeSheet = useCallback(() => {
    setOpenSheet(null);
    const trigger = lastSheetTriggerRef.current;
    window.requestAnimationFrame(() => {
      if (trigger === "filters") filtersBtnRef.current?.focus({ preventScroll: true });
      else if (trigger === "sort") sortBtnRef.current?.focus({ preventScroll: true });
    });
  }, []);

  useEffect(() => {
    if (!openSheet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeSheet();
      }
    };
    window.addEventListener("keydown", onKey);
    window.requestAnimationFrame(() => {
      sheetPanelRef.current
        ?.querySelector<HTMLElement>("button, input, select")
        ?.focus({ preventScroll: true });
    });
    return () => window.removeEventListener("keydown", onKey);
  }, [openSheet, closeSheet]);

  const accessibleQuick = useMemo(
    () => problems.filter((pb) => isQuickProblemAllowed(pb.trackId, pb.gradeLevel, access)),
    [problems, access]
  );

  const accessibleReal = useMemo(() => {
    if (!realData || !access.bankReal) return [];
    return realData.problems.filter(
      (rp) => isRealOlympiadAllowed(rp.olympiadKey, access) && isGradeAllowed(rp.grade, access)
    );
  }, [realData, access]);

  const realYears = useMemo(() => {
    const yrs = new Set<number>();
    for (const p of accessibleReal) yrs.add(p.year);
    return Array.from(yrs).sort((a, b) => b - a);
  }, [accessibleReal]);

  const filteredQuick = useMemo(
    () => filterAndSortQuick(accessibleQuick, quickFilters, quickSearch, quickSort, solvedSet),
    [accessibleQuick, quickFilters, quickSearch, quickSort, solvedSet]
  );

  const filteredReal = useMemo(
    () => filterAndSortReal(accessibleReal, realFilters, realSearch, realSort, solvedRealSet),
    [accessibleReal, realFilters, realSearch, realSort, solvedRealSet]
  );

  const draftQuickCount = useMemo(
    () => filterAndSortQuick(accessibleQuick, draftQuick, quickSearch, quickSort, solvedSet).length,
    [accessibleQuick, draftQuick, quickSearch, quickSort, solvedSet]
  );

  const draftRealCount = useMemo(
    () => filterAndSortReal(accessibleReal, draftReal, realSearch, realSort, solvedRealSet).length,
    [accessibleReal, draftReal, realSearch, realSort, solvedRealSet]
  );

  const solvedQuickCount = useMemo(
    () => accessibleQuick.filter((p) => solvedSet.has(p.id)).length,
    [accessibleQuick, solvedSet]
  );

  const realTotal = realData ? accessibleReal.length : totalRealFallback;
  const solvedRealCount = useMemo(() => {
    if (!realData) return solvedRealIds.length;
    return accessibleReal.filter((p) => solvedRealSet.has(p.id)).length;
  }, [realData, accessibleReal, solvedRealIds.length, solvedRealSet]);

  const olympiadGroups = useMemo(
    () => buildOlympiadLabGroups(accessibleReal, Boolean(realData), solvedRealSet, access),
    [accessibleReal, realData, solvedRealSet, access]
  );

  const quickGroups = useMemo(
    () => buildQuickLabGroups(accessibleQuick, solvedSet),
    [accessibleQuick, solvedSet]
  );

  // Stable refs for lab callbacks so mountLab is mounted ONCE without re-creating Shadow DOM
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const canSwitchRef = useRef(canSwitchModes);
  canSwitchRef.current = canSwitchModes;

  const handleLabSelect = useCallback((key: string, wasSelected: boolean) => {
    if (modeRef.current === "real") {
      setRealFilters((prev) => ({
        ...prev,
        olympiad: wasSelected ? "all" : (key as RealOlympiadKey),
      }));
    } else {
      setQuickFilters((prev) => ({
        ...prev,
        format: wasSelected ? "all" : (key as Exclude<QuickFormatKey, "all">),
        chainLevel: wasSelected ? "all" : prev.chainLevel,
        chainLength: wasSelected ? "all" : prev.chainLength,
      }));
    }
  }, []);

  const handleLabMode = useCallback((nextLabMode: LabMode) => {
    if (!canSwitchRef.current) return;
    setOpenSheet(null);
    setMode(nextLabMode === "quick" ? "quick" : "real");
  }, []);

  const hasAnyBankAccess = access.bankQuick || access.bankReal;

  useEffect(() => {
    const el = labHostRef.current;
    if (!el || !hasAnyBankAccess) return;
    const mounted = mountLab(el, {
      onSelect: handleLabSelect,
      onMode: canSwitchModes ? handleLabMode : undefined,
    });
    labRef.current = mounted;
    return () => {
      mounted.destroy();
      labRef.current = null;
    };
  }, [hasAnyBankAccess, canSwitchModes, handleLabSelect, handleLabMode]);

  useEffect(() => {
    const lab = labRef.current;
    const hero = heroRef.current;
    if (!lab) return;
    const selected =
      mode === "real"
        ? realFilters.olympiad === "all"
          ? null
          : realFilters.olympiad
        : quickFilters.format === "all"
        ? null
        : quickFilters.format;
    const { wall, wash } = lab.render({
      mode: mode === "quick" ? "quick" : "olympiad",
      groups: mode === "quick" ? quickGroups : olympiadGroups,
      selected,
      dark: isDark,
    });
    if (hero) {
      hero.style.setProperty("--ohb-hero-wall", wall);
      hero.style.setProperty("--ohb-hero-wash", wash);
    }
  }, [mode, olympiadGroups, quickGroups, realFilters.olympiad, quickFilters.format, isDark, hasAnyBankAccess]);

  const openFiltersSheet = () => {
    lastSheetTriggerRef.current = "filters";
    setDraftQuick(quickFilters);
    setDraftReal(realFilters);
    setDraftBlind(blindMode);
    setOpenSheet("filters");
  };

  const openSortSheet = () => {
    lastSheetTriggerRef.current = "sort";
    setOpenSheet("sort");
  };

  const applyFiltersSheet = () => {
    if (mode === "quick") setQuickFilters(draftQuick);
    else setRealFilters(draftReal);
    setBlindMode(draftBlind);
    closeSheet();
  };

  // Active chips (preserve blindMode on «Сбросить» per SPOILERS.md!)
  const quickActiveChips = useMemo(() => {
    const chips: { key: string; label: string; clear: () => void }[] = [];
    if (quickFilters.format !== "all") {
      const lbl = QUICK_FORMAT_OPTIONS.find((f) => f.id === quickFilters.format)?.label ?? quickFilters.format;
      chips.push({
        key: "q-fmt",
        label: lbl,
        clear: () => setQuickFilters((p) => ({ ...p, format: "all", chainLevel: "all", chainLength: "all" })),
      });
    }
    if (quickFilters.section !== "all") {
      const lbl = SECTION_CHIPS_QUICK.find((s) => s.id === quickFilters.section)?.label ?? quickFilters.section;
      chips.push({
        key: "q-sec",
        label: lbl,
        clear: () =>
          setQuickFilters((p) => ({
            ...p,
            section: "all",
            group: "all",
            grade: "all",
            chainLevel: "all",
            chainLength: "all",
          })),
      });
    }
    if (quickFilters.chainLevel !== "all") {
      const lbl = CHAIN_LEVEL_CHIPS.find((c) => c.id === quickFilters.chainLevel)?.label ?? quickFilters.chainLevel;
      chips.push({
        key: "q-clv",
        label: lbl,
        clear: () => setQuickFilters((p) => ({ ...p, chainLevel: "all" })),
      });
    }
    if (quickFilters.chainLength !== "all") {
      chips.push({
        key: "q-cln",
        label: quickFilters.chainLength === "4_5" ? "4–5 стадий" : "6–7 стадий",
        clear: () => setQuickFilters((p) => ({ ...p, chainLength: "all" })),
      });
    }
    if (quickFilters.section === "inorganic" && quickFilters.group !== "all") {
      chips.push({
        key: "q-grp",
        label: getGroupLabel(quickFilters.group) ?? quickFilters.group,
        clear: () => setQuickFilters((p) => ({ ...p, group: "all" })),
      });
    }
    if (
      (quickFilters.section === "physical" || quickFilters.section === "organic") &&
      quickFilters.grade !== "all"
    ) {
      chips.push({
        key: "q-gr",
        label: `${quickFilters.grade} кл.`,
        clear: () => setQuickFilters((p) => ({ ...p, grade: "all" })),
      });
    }
    if (quickFilters.status !== "all") {
      chips.push({
        key: "q-st",
        label: quickFilters.status === "todo" ? "Новые" : "Решённые",
        clear: () => setQuickFilters((p) => ({ ...p, status: "all" })),
      });
    }
    if (quickFilters.diffBand !== "all") {
      chips.push({
        key: "q-df",
        label:
          quickFilters.diffBand === "easy" ? "1–2★" : quickFilters.diffBand === "mid" ? "3★" : "4–5★",
        clear: () => setQuickFilters((p) => ({ ...p, diffBand: "all" })),
      });
    }
    return chips;
  }, [quickFilters]);

  const realActiveChips = useMemo(() => {
    const chips: { key: string; label: string; clear: () => void }[] = [];
    if (realFilters.olympiad !== "all") {
      chips.push({
        key: "r-oly",
        label: getOlympiadLabel(realFilters.olympiad),
        clear: () => setRealFilters((p) => ({ ...p, olympiad: "all" })),
      });
    }
    if (realFilters.section !== "all") {
      chips.push({
        key: "r-sec",
        label: getSectionLabel(realFilters.section),
        clear: () => setRealFilters((p) => ({ ...p, section: "all", group: "all" })),
      });
    }
    if (realFilters.section === "inorganic" && realFilters.group !== "all") {
      chips.push({
        key: "r-grp",
        label: getGroupLabel(realFilters.group) ?? realFilters.group,
        clear: () => setRealFilters((p) => ({ ...p, group: "all" })),
      });
    }
    if (realFilters.grade !== "all") {
      chips.push({
        key: "r-gr",
        label: `${realFilters.grade} кл.`,
        clear: () => setRealFilters((p) => ({ ...p, grade: "all" })),
      });
    }
    if (realFilters.tour !== "all") {
      chips.push({
        key: "r-tr",
        label: getTourLabel(realFilters.tour),
        clear: () => setRealFilters((p) => ({ ...p, tour: "all" })),
      });
    }
    if (realFilters.year !== "all") {
      chips.push({
        key: "r-yr",
        label: `${realFilters.year} г.`,
        clear: () => setRealFilters((p) => ({ ...p, year: "all" })),
      });
    }
    if (realFilters.status !== "all") {
      chips.push({
        key: "r-st",
        label: realFilters.status === "todo" ? "Новые" : "Решённые",
        clear: () => setRealFilters((p) => ({ ...p, status: "all" })),
      });
    }
    if (realFilters.onlyWithSolution) {
      chips.push({
        key: "r-sol",
        label: "С разбором",
        clear: () => setRealFilters((p) => ({ ...p, onlyWithSolution: false })),
      });
    }
    if (realFilters.onlyWithPdf) {
      chips.push({
        key: "r-pdf",
        label: "С PDF",
        clear: () => setRealFilters((p) => ({ ...p, onlyWithPdf: false })),
      });
    }
    if (realFilters.diff !== "all") {
      chips.push({
        key: "r-df",
        label: realFilters.diff === "easy" ? "1–2★" : realFilters.diff === "mid" ? "3★" : "4–5★",
        clear: () => setRealFilters((p) => ({ ...p, diff: "all" })),
      });
    }
    return chips;
  }, [realFilters]);

  const filterChips = mode === "quick" ? quickActiveChips : realActiveChips;
  const activeFilterCount = filterChips.length;
  const currentSearch = mode === "quick" ? quickSearch : realSearch;
  const setCurrentSearch = mode === "quick" ? setQuickSearch : setRealSearch;

  const resetActiveConditions = () => {
    if (mode === "quick") {
      setQuickSearch("");
      setQuickFilters(INITIAL_QUICK_FILTERS);
    } else {
      setRealSearch("");
      setRealFilters(INITIAL_REAL_FILTERS);
    }
  };

  const quickSortMeta = QUICK_SORT_OPTIONS.find((s) => s.id === quickSort) ?? QUICK_SORT_OPTIONS[0];
  const realSortMeta = REAL_SORT_OPTIONS.find((s) => s.id === realSort) ?? REAL_SORT_OPTIONS[0];
  const currentSortShort = mode === "quick" ? quickSortMeta.short : realSortMeta.short;

  const openRealProblem = (id: number) => {
    setRealQueueIds(filteredReal.map((p) => p.id));
    setSelectedRealId(id);
  };

  const retrySingleRealProblem = (id: number) => {
    setRealItemLoading(true);
    setRealItemError(null);
    void fetchRealProblemById(accessKey, id)
      .then((full) => {
        setOpenedRealProblem(full);
        onActivityChange?.(
          blindModeRef.current
            ? `Реальная #${full.id}: Задача`
            : `Реальная #${full.id}: ${full.title}`
        );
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

  const activeQueue = realQueueIds.length > 0 ? realQueueIds : filteredReal.map((p) => p.id);
  const selectedRealIdx = selectedRealId === null ? -1 : activeQueue.indexOf(selectedRealId);
  const selectedRealStub = useMemo(() => {
    if (selectedRealId === null) return null;
    return accessibleReal.find((p) => p.id === selectedRealId) ?? null;
  }, [selectedRealId, accessibleReal]);

  const visibleReal = filteredReal.slice(0, visibleCount);
  const remainingReal = Math.max(0, filteredReal.length - visibleReal.length);
  const foundCount = mode === "quick" ? filteredQuick.length : realData ? filteredReal.length : null;

  return (
    <div data-oh-bank="1" data-testid="problem-bank-view">
      <section className="ohb-hero" ref={heroRef}>
        <div className="ohb-wrap ohb-hero-inner">
          <div className="ohb-head">
            <h1>Банк задач</h1>
            {hasAnyBankAccess && (
              <span className="ohb-solved-pill" aria-label="Решено задач в текущем режиме">
                <span>Решено</span>
                <strong>
                  {mode === "quick"
                    ? `${solvedQuickCount}/${accessibleQuick.length}`
                    : realData
                    ? `${solvedRealCount}/${realTotal}`
                    : `…/${realTotal}`}
                </strong>
              </span>
            )}
          </div>

          <div
            className={`ohb-tabs ${mode === "quick" ? "is-quick" : ""}`}
            role="tablist"
            aria-label="Тип задач"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "real"}
              disabled={!access.bankReal}
              data-testid="bank-mode-real"
              onClick={() => {
                if (!access.bankReal) return;
                setOpenSheet(null);
                setMode("real");
              }}
            >
              {access.bankReal ? (
                <Trophy size={18} strokeWidth={2.05} aria-hidden="true" />
              ) : (
                <Lock size={16} strokeWidth={2.1} aria-hidden="true" />
              )}
              <span>Олимпиадные</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={mode === "quick"}
              disabled={!access.bankQuick}
              data-testid="bank-mode-quick"
              onClick={() => {
                if (!access.bankQuick) return;
                setOpenSheet(null);
                setMode("quick");
              }}
            >
              {access.bankQuick ? (
                <Zap size={18} strokeWidth={2.05} aria-hidden="true" />
              ) : (
                <Lock size={16} strokeWidth={2.1} aria-hidden="true" />
              )}
              <span>Быстрые</span>
            </button>
          </div>
        </div>

        {hasAnyBankAccess && <div ref={labHostRef} className="ohb-lab-mount" />}
      </section>

      <div className="ohb-wrap ohb-catalog">
        {!hasAnyBankAccess ? (
          <div className="ohb-empty" style={{ marginTop: 24 }} data-testid="bank-locked-notice">
            <Lock className="ohb-empty-icon" aria-hidden="true" />
            <p style={{ margin: 0 }}>
              В текущем тарифе задачи «Банка» отключены. Используйте учебный путь или обновите
              тариф у администратора.
            </p>
          </div>
        ) : (
          <>
            <div className="ohb-toolbar">
              <div className="ohb-toolbar-row">
                <label className="ohb-search">
                  <Search size={19} strokeWidth={2.05} aria-hidden="true" />
                  <input
                    type="search"
                    data-testid={mode === "real" ? "bank-real-search" : "bank-quick-search"}
                    aria-label="Поиск задач"
                    placeholder={
                      mode === "real" ? "Тема, вещество, год…" : "Тема, вещество, тег…"
                    }
                    value={currentSearch}
                    onChange={(e) => setCurrentSearch(e.target.value)}
                    autoComplete="off"
                  />
                  {currentSearch && (
                    <button
                      type="button"
                      className="ohb-search-clear"
                      aria-label="Очистить поиск"
                      onClick={() => setCurrentSearch("")}
                    >
                      <X size={17} strokeWidth={2.2} aria-hidden="true" />
                    </button>
                  )}
                </label>

                <button
                  ref={filtersBtnRef}
                  type="button"
                  className={`ohb-btn ohb-filters-btn ${activeFilterCount > 0 ? "is-on" : ""}`}
                  aria-label="Фильтры"
                  data-testid="bank-open-filters"
                  onClick={openFiltersSheet}
                >
                  <SlidersHorizontal size={18} strokeWidth={2.05} aria-hidden="true" />
                  <span className="ohb-filter-label">Фильтры</span>
                  {activeFilterCount > 0 && (
                    <span className="ohb-filter-count">{activeFilterCount}</span>
                  )}
                </button>

                <button
                  type="button"
                  className={`ohb-btn ohb-square ohb-desk-only ${blindMode ? "is-on" : ""}`}
                  aria-pressed={blindMode}
                  aria-label="Без спойлеров"
                  title="Без спойлеров"
                  data-testid="bank-blind-toggle"
                  onClick={() => setBlindMode(!blindMode)}
                >
                  <EyeOff size={19} strokeWidth={2.05} aria-hidden="true" />
                </button>
              </div>

              {(blindMode || filterChips.length > 0) && (
                <div className="ohb-scope">
                  {blindMode && (
                    <button
                      type="button"
                      className="ohb-pill"
                      data-testid="bank-chip-blind"
                      onClick={() => setBlindMode(false)}
                    >
                      <EyeOff size={14} strokeWidth={2.2} aria-hidden="true" />
                      <span>Без спойлеров</span>
                      <X size={14} strokeWidth={2.3} aria-hidden="true" />
                    </button>
                  )}
                  {filterChips.map((chip) => (
                    <button key={chip.key} type="button" className="ohb-pill" onClick={chip.clear}>
                      <span>{chip.label}</span>
                      <X size={14} strokeWidth={2.3} aria-hidden="true" />
                    </button>
                  ))}
                  {(filterChips.length > 0 || currentSearch.trim() !== "") && (
                    <button
                      type="button"
                      className="ohb-plain-btn"
                      onClick={resetActiveConditions}
                    >
                      Сбросить
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="ohb-result-head">
              <span aria-live="polite">
                {foundCount === null ? "Загрузка…" : pluralizeTasksRu(foundCount)}
              </span>
              <button
                ref={sortBtnRef}
                type="button"
                className="ohb-sort-btn"
                data-testid="bank-open-sort"
                onClick={openSortSheet}
              >
                <ArrowDownWideNarrow size={18} strokeWidth={2.1} aria-hidden="true" />
                <span>{currentSortShort}</span>
              </button>
            </div>

            {mode === "real" ? (
              realLoading ? (
                <div className="ohb-empty">Загрузка архива олимпиадных задач…</div>
              ) : realError ? (
                <div className="ohb-empty">
                  <div>{realError}</div>
                  <button type="button" className="ohb-primary" onClick={loadRealArchive}>
                    Повторить загрузку
                  </button>
                </div>
              ) : filteredReal.length === 0 ? (
                <div className="ohb-empty">
                  <Search className="ohb-empty-icon" aria-hidden="true" />
                  <div>По выбранным условиям задач не найдено.</div>
                  <button type="button" className="ohb-primary" onClick={resetActiveConditions}>
                    Сбросить фильтры
                  </button>
                </div>
              ) : (
                <div className="ohb-grid">
                  {visibleReal.map((rp) => {
                    const done = solvedRealSet.has(rp.id);
                    const view = projectRealCard(rp, blindMode, done);
                    return (
                      <article
                        key={rp.id}
                        className={`ohb-card ${done ? "is-done" : ""}`}
                      >
                        <button
                          type="button"
                          className="ohb-open"
                          data-testid={`real-card-${rp.id}`}
                          aria-label={view.ariaLabel}
                          onClick={() => openRealProblem(rp.id)}
                        >
                          <span className="ohb-source">
                            <span
                              className={`ohb-source-icon is-${rp.olympiadKey}${
                                hasOlympiadEmblem(rp.olympiadKey) ? " is-emblem" : ""
                              }`}
                              aria-hidden="true"
                            >
                              <OlympiadEmblem olympiadKey={rp.olympiadKey} />
                            </span>
                            <strong>{view.olympiadLabel}</strong>
                            {view.metaParts.length > 0 && (
                              <span>{`· ${view.metaParts.join(" · ")}`}</span>
                            )}
                            {done && (
                              <span className="ohb-source-done">
                                <CheckCircle2 size={15} strokeWidth={2.3} aria-hidden="true" />
                                Решена
                              </span>
                            )}
                          </span>

                          <span className="ohb-title">{view.title}</span>

                          {view.summaryRu && (
                            <span className="ohb-summary">{view.summaryRu}</span>
                          )}

                          <span className="ohb-meta">
                            {view.sectionLabel && view.topicTone && (
                              <span className={`ohb-tag is-${view.topicTone}`}>
                                {view.sectionLabel}
                              </span>
                            )}
                            <span className="ohb-meta-item">
                              <Star className="ohb-star" size={14} strokeWidth={1.6} aria-hidden="true" />
                              {view.difficulty}/5
                            </span>
                            <span className="ohb-meta-item">
                              <BookOpen size={14} strokeWidth={2.1} aria-hidden="true" />
                              {view.hasSolution ? "Разбор" : "Условие"}
                            </span>
                            {view.hasPdf && (
                              <span className="ohb-meta-item">
                                <FileText size={14} strokeWidth={2.1} aria-hidden="true" />
                                PDF
                              </span>
                            )}
                          </span>
                        </button>
                      </article>
                    );
                  })}

                  {remainingReal > 0 && (
                    <button
                      type="button"
                      className="ohb-load-more"
                      data-testid="bank-load-more"
                      onClick={() => setVisibleCount((c) => c + 30)}
                    >
                      Показать ещё {Math.min(30, remainingReal)} (осталось {remainingReal})
                    </button>
                  )}
                </div>
              )
            ) : filteredQuick.length === 0 ? (
              <div className="ohb-empty">
                <Search className="ohb-empty-icon" aria-hidden="true" />
                <div>По выбранным условиям заданий не найдено.</div>
                <button type="button" className="ohb-primary" onClick={resetActiveConditions}>
                  Сбросить фильтры
                </button>
              </div>
            ) : (
              <div className="ohb-grid">
                {filteredQuick.map((pb) => {
                  const done = solvedSet.has(pb.id);
                  const isLoadingItem = loadingQuickId === pb.id;
                  const view = projectQuickCard(pb, blindMode, done);
                  return (
                    <article
                      key={pb.id}
                      className={`ohb-card ${done ? "is-done" : ""}`}
                    >
                      <button
                        type="button"
                        className="ohb-open"
                        data-testid={`bank-card-${pb.id}`}
                        disabled={Boolean(loadingQuickId)}
                        aria-label={view.ariaLabel}
                        onClick={() => onOpenProblem(pb)}
                      >
                        <span className="ohb-source">
                          <span className="ohb-source-icon" aria-hidden="true">
                            <QuickFormatIcon kind={view.formatKind} />
                          </span>
                          <strong>{isLoadingItem ? "Загрузка…" : view.formatLabel}</strong>
                          {view.metaParts.length > 0 && (
                            <span>{`· ${view.metaParts.join(" · ")}`}</span>
                          )}
                          {done && (
                            <span className="ohb-source-done">
                              <CheckCircle2 size={15} strokeWidth={2.3} aria-hidden="true" />
                              Решена
                            </span>
                          )}
                        </span>

                        <span className="ohb-title">{view.title}</span>

                        <span className="ohb-meta">
                          {view.sectionLabel && view.topicTone && (
                            <span className={`ohb-tag is-${view.topicTone}`}>
                              {view.sectionLabel}
                            </span>
                          )}
                          <span className="ohb-meta-item">
                            <Star className="ohb-star" size={14} strokeWidth={1.6} aria-hidden="true" />
                            {view.difficulty}/5
                          </span>
                          {view.tags.length > 0 && (
                            <span className="ohb-card-tags">{view.tags.join(" · ")}</span>
                          )}
                        </span>
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Filters / Sort Dialog */}
      {openSheet && (
        <div
          className="ohb-sheet-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeSheet();
          }}
        >
          <div
            ref={sheetPanelRef}
            className="ohb-sheet-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ohb-sheet-title"
          >
            <div className="ohb-sheet-cap">
              <h2 id="ohb-sheet-title">
                {openSheet === "sort" ? "Сортировка" : "Фильтры"}
              </h2>
              <button
                type="button"
                className="ohb-sheet-dismiss"
                aria-label="Закрыть"
                onClick={closeSheet}
              >
                <X size={20} strokeWidth={2.1} aria-hidden="true" />
              </button>
            </div>

            <div className="ohb-sheet-body">
              {openSheet === "sort" ? (
                <div data-testid="bank-sort-options">
                  {(mode === "quick" ? QUICK_SORT_OPTIONS : REAL_SORT_OPTIONS).map((opt) => {
                    const selected =
                      mode === "quick" ? quickSort === opt.id : realSort === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`ohb-sort-row ${selected ? "is-selected" : ""}`}
                        onClick={() => {
                          if (mode === "quick") setQuickSort(opt.id as QuickSortId);
                          else setRealSort(opt.id as RealSortId);
                          closeSheet();
                        }}
                      >
                        <ArrowDownWideNarrow size={18} strokeWidth={2} aria-hidden="true" />
                        <span>{opt.label}</span>
                        {selected && <Check size={19} strokeWidth={2.4} aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draftBlind}
                    className="ohb-switch-row"
                    data-testid="bank-switch-blind"
                    onClick={() => setDraftBlind((v) => !v)}
                  >
                    <EyeOff size={21} strokeWidth={2.05} aria-hidden="true" />
                    <span className="ohb-switch-text">
                      <strong>Без спойлеров</strong>
                      <small>Скрыть названия, темы и подсказки до открытия разбора</small>
                    </span>
                    <span className="ohb-switch" aria-hidden="true" />
                  </button>

                  {mode === "real" ? (
                    <>
                      <div className="ohb-sheet-group">
                        <h3>Олимпиада и этап</h3>
                        <div className="ohb-options">
                          {OLYMPIAD_CHIPS.filter(
                            (o) => o.id === "all" || isRealOlympiadAllowed(o.id, access)
                          ).map((o) => (
                            <button
                              key={o.id}
                              type="button"
                              aria-pressed={draftReal.olympiad === o.id}
                              data-testid={`bank-oly-${o.id}`}
                              className="ohb-opt"
                              onClick={() =>
                                setDraftReal((p) => ({ ...p, olympiad: o.id }))
                              }
                            >
                              {o.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="ohb-sheet-group">
                        <h3>Раздел</h3>
                        <div className="ohb-options">
                          {SECTION_CHIPS_REAL.map((ch) => (
                            <button
                              key={ch.id}
                              type="button"
                              aria-pressed={draftReal.section === ch.id}
                              data-testid={`bank-real-sec-${ch.id}`}
                              className="ohb-opt"
                              onClick={() =>
                                setDraftReal((p) => ({ ...p, section: ch.id, group: "all" }))
                              }
                            >
                              {ch.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {draftReal.section === "inorganic" && (
                        <div className="ohb-sheet-group" data-testid="bank-real-inorganic-groups">
                          <h3>Группы элементов (Химэл)</h3>
                          <div className="ohb-options">
                            {INORGANIC_GROUPS.map((g) => (
                              <button
                                key={g.id}
                                type="button"
                                aria-pressed={draftReal.group === g.id}
                                data-testid={`bank-real-grp-${g.id}`}
                                className="ohb-opt"
                                onClick={() => setDraftReal((p) => ({ ...p, group: g.id }))}
                              >
                                {g.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="ohb-sheet-group">
                        <h3>Класс</h3>
                        <div className="ohb-options">
                          {(["all", "8", "9", "10", "11"] as const).map((gl) => (
                            <button
                              key={gl}
                              type="button"
                              aria-pressed={draftReal.grade === gl}
                              className="ohb-opt"
                              onClick={() => setDraftReal((p) => ({ ...p, grade: gl }))}
                            >
                              {gl === "all" ? "Все" : `${gl} класс`}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="ohb-sheet-group">
                        <h3>Тур и год</h3>
                        <div className="ohb-options">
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
                              aria-pressed={draftReal.tour === t.id}
                              className="ohb-opt"
                              onClick={() => setDraftReal((p) => ({ ...p, tour: t.id }))}
                            >
                              {t.label}
                            </button>
                          ))}
                          <select
                            className="ohb-year-select"
                            aria-label="Год олимпиады"
                            data-testid="bank-real-year"
                            value={draftReal.year}
                            onChange={(e) =>
                              setDraftReal((p) => ({ ...p, year: e.target.value }))
                            }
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

                      <div className="ohb-sheet-group">
                        <h3>Материалы</h3>
                        <div className="ohb-options">
                          <button
                            type="button"
                            aria-pressed={draftReal.onlyWithSolution}
                            data-testid="bank-filter-sol"
                            className="ohb-opt"
                            onClick={() =>
                              setDraftReal((p) => ({
                                ...p,
                                onlyWithSolution: !p.onlyWithSolution,
                              }))
                            }
                          >
                            С разбором
                          </button>
                          <button
                            type="button"
                            aria-pressed={draftReal.onlyWithPdf}
                            data-testid="bank-filter-pdf"
                            className="ohb-opt"
                            onClick={() =>
                              setDraftReal((p) => ({ ...p, onlyWithPdf: !p.onlyWithPdf }))
                            }
                          >
                            С оригиналом PDF
                          </button>
                        </div>
                      </div>

                      <div className="ohb-sheet-group">
                        <h3>Статус и сложность</h3>
                        <div className="ohb-options" style={{ marginBottom: 8 }}>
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
                              aria-pressed={draftReal.status === st.id}
                              className="ohb-opt"
                              onClick={() => setDraftReal((p) => ({ ...p, status: st.id }))}
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>
                        <div className="ohb-options">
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
                              aria-pressed={draftReal.diff === df.id}
                              className="ohb-opt"
                              onClick={() => setDraftReal((p) => ({ ...p, diff: df.id }))}
                            >
                              {df.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="ohb-sheet-group">
                        <h3>Формат</h3>
                        <div className="ohb-options">
                          <button
                            type="button"
                            aria-pressed={draftQuick.format === "all"}
                            className="ohb-opt"
                            onClick={() =>
                              setDraftQuick((p) => ({
                                ...p,
                                format: "all",
                                chainLevel: "all",
                                chainLength: "all",
                              }))
                            }
                          >
                            Все форматы
                          </button>
                          {QUICK_FORMAT_OPTIONS.map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              aria-pressed={draftQuick.format === f.id}
                              data-testid={`bank-fmt-${f.id}`}
                              className="ohb-opt"
                              onClick={() => setDraftQuick((p) => ({ ...p, format: f.id }))}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="ohb-sheet-group">
                        <h3>Раздел</h3>
                        <div className="ohb-options">
                          {SECTION_CHIPS_QUICK.map((ch) => (
                            <button
                              key={ch.id}
                              type="button"
                              aria-pressed={draftQuick.section === ch.id}
                              data-testid={`bank-sec-${ch.id}`}
                              className="ohb-opt"
                              onClick={() =>
                                setDraftQuick((p) => ({
                                  ...p,
                                  section: ch.id,
                                  group: "all",
                                  grade: "all",
                                  chainLevel: "all",
                                  chainLength: "all",
                                }))
                              }
                            >
                              {ch.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {(draftQuick.section === "organic_chains" ||
                        draftQuick.format === "chain") && (
                        <div className="ohb-sheet-group" data-testid="bank-organic-chains-filters">
                          <h3>Уровень и длина органической цепочки</h3>
                          <div className="ohb-options" style={{ marginBottom: 8 }}>
                            {CHAIN_LEVEL_CHIPS.map((lv) => (
                              <button
                                key={lv.id}
                                type="button"
                                aria-pressed={draftQuick.chainLevel === lv.id}
                                data-testid={`bank-chain-lvl-${lv.id}`}
                                className="ohb-opt"
                                onClick={() =>
                                  setDraftQuick((p) => ({ ...p, chainLevel: lv.id }))
                                }
                              >
                                {lv.label}
                              </button>
                            ))}
                          </div>
                          <div className="ohb-options">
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
                                aria-pressed={draftQuick.chainLength === ln.id}
                                data-testid={`bank-chain-len-${ln.id}`}
                                className="ohb-opt"
                                onClick={() =>
                                  setDraftQuick((p) => ({ ...p, chainLength: ln.id }))
                                }
                              >
                                {ln.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {draftQuick.section === "inorganic" && (
                        <div className="ohb-sheet-group" data-testid="bank-inorganic-groups">
                          <h3>Группы элементов (Химэл)</h3>
                          <div className="ohb-options">
                            {INORGANIC_GROUPS.map((g) => (
                              <button
                                key={g.id}
                                type="button"
                                aria-pressed={draftQuick.group === g.id}
                                data-testid={`bank-grp-${g.id}`}
                                className="ohb-opt"
                                onClick={() => setDraftQuick((p) => ({ ...p, group: g.id }))}
                              >
                                {g.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {(draftQuick.section === "physical" || draftQuick.section === "organic") && (
                        <div className="ohb-sheet-group" data-testid="bank-grade-filter">
                          <h3>Класс</h3>
                          <div className="ohb-options">
                            {(draftQuick.section === "organic"
                              ? (["all", "10", "11"] as GradeLevel[])
                              : (["all", "9", "10", "11"] as GradeLevel[])
                            ).map((gl) => (
                              <button
                                key={gl}
                                type="button"
                                aria-pressed={draftQuick.grade === gl}
                                className="ohb-opt"
                                onClick={() => setDraftQuick((p) => ({ ...p, grade: gl }))}
                              >
                                {gl === "all" ? "Все классы" : `${gl} кл`}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="ohb-sheet-group">
                        <h3>Статус и сложность</h3>
                        <div className="ohb-options" style={{ marginBottom: 8 }}>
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
                              aria-pressed={draftQuick.status === st.id}
                              className="ohb-opt"
                              onClick={() => setDraftQuick((p) => ({ ...p, status: st.id }))}
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>
                        <div className="ohb-options">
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
                              aria-pressed={draftQuick.diffBand === df.id}
                              className="ohb-opt"
                              onClick={() => setDraftQuick((p) => ({ ...p, diffBand: df.id }))}
                            >
                              {df.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>

            {openSheet === "filters" && (
              <div className="ohb-sheet-foot">
                <button
                  type="button"
                  className="ohb-plain-btn"
                  onClick={() => {
                    if (mode === "quick") setDraftQuick(INITIAL_QUICK_FILTERS);
                    else setDraftReal(INITIAL_REAL_FILTERS);
                  }}
                >
                  Сбросить
                </button>
                <button
                  type="button"
                  className="ohb-primary"
                  data-testid="bank-filters-apply"
                  onClick={applyFiltersSheet}
                >
                  Показать{" "}
                  {mode === "quick"
                    ? pluralizeTasksRu(draftQuickCount)
                    : realData
                    ? pluralizeTasksRu(draftRealCount)
                    : ""}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Existing RealProblemModal (unchanged solver + optional blindMode) */}
      {selectedRealId !== null &&
        (openedRealProblem && openedRealProblem.id === selectedRealId && !realItemError ? (
          <RealProblemModal
            problem={openedRealProblem}
            solved={solvedRealSet.has(openedRealProblem.id)}
            blindMode={blindMode}
            positionLabel={
              selectedRealIdx >= 0 ? `${selectedRealIdx + 1} / ${activeQueue.length}` : undefined
            }
            hasPrev={selectedRealIdx > 0}
            hasNext={selectedRealIdx >= 0 && selectedRealIdx < activeQueue.length - 1}
            onPrev={() => {
              if (selectedRealIdx > 0) setSelectedRealId(activeQueue[selectedRealIdx - 1]);
            }}
            onNext={() => {
              if (selectedRealIdx < activeQueue.length - 1) {
                setSelectedRealId(activeQueue[selectedRealIdx + 1]);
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
                  {blindMode
                    ? selectedRealStub?.problemNum
                      ? `Задача №${selectedRealStub.problemNum}`
                      : `Задача #${selectedRealId}`
                    : selectedRealStub
                    ? selectedRealStub.title
                    : `Задача #${selectedRealId}`}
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
                      onClick={() => retrySingleRealProblem(selectedRealId)}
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
