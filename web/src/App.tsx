import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Library, LogOut, RefreshCw, Route, Shield, User, X } from "lucide-react";
import valentLogo from "./assets/brand/valent.svg";
import valentDarkLogo from "./assets/brand/valent-dark.svg";
import { ALL_GRADES, resolveSessionAccess } from "./access";
import {
  filterLessonsByGrade,
  getAccessLessons,
  getGradeOptions,
  sectionIdToOhTheme,
} from "./pathKit/path";
import {
  ApiRequestError,
  clearContentCache,
  clearRealCatalogCache,
  fetchCatalog,
  fetchFullCurriculumForAdmin,
  fetchLessonById,
  fetchQuickProblemById,
  reportActivityEvent,
  saveCurriculum,
  sendPresencePing,
  verifySessionKey,
} from "./api";
import { AppUpdateBanner } from "./components/AppUpdateBanner";
import { AuthGate } from "./components/AuthGate";
import { ProgressView } from "./components/ProgressView";
import { SectionHeader } from "./components/SectionHeader";
import { TrackSheet } from "./components/TrackSheet";
import { WindingPath } from "./components/WindingPath";
import {
  clearControlCaches,
  sendControlFactFireAndForget,
  sendControlSessionHeartbeat,
} from "./control/api";
import { getControlFlags } from "./control/flags";
import { TaskUiProvider, useTaskUi } from "./taskUi/TaskUiContext";

const AdminPanel = lazy(() =>
  import("./components/AdminPanel").then((m) => ({ default: m.AdminPanel }))
);
const LessonModal = lazy(() =>
  import("./components/LessonModal").then((m) => ({ default: m.LessonModal }))
);
const ProblemBank = lazy(() =>
  import("./components/ProblemBank").then((m) => ({ default: m.ProblemBank }))
);
const SupportChatWidget = lazy(() =>
  import("./components/SupportChatWidget").then((m) => ({ default: m.SupportChatWidget }))
);
import {
  loadProgressState,
  loadSession,
  restoreSessionFromTelegramCloud,
  saveProgressState,
  saveSession,
} from "./storage";
import {
  initTelegramMiniApp,
  isTelegramMiniApp,
  setTelegramClosingConfirmation,
  setTelegramHeaderColor,
  syncTelegramBackButton,
  tgHapticImpact,
} from "./telegram";
import {
  applyThemeMode,
  AppThemeMode,
  loadThemeMode,
  saveThemeMode,
  subscribeSystemTheme,
} from "./theme";
import {
  AuthSession,
  BankProblem,
  CatalogDataset,
  ChatContextMeta,
  ControlReviewItem,
  CurriculumDataset,
  GradeLevel,
  KeyProgressSummary,
  Lesson,
  SectionId,
  StudentProgressDetail,
  TabId,
  UserProgressState,
} from "./types";

function LegacyChatOrSkip({
  canUseChat,
  isModalOpen,
  isRealProblemOpen,
  session,
  currentActivity,
  chatContextMeta,
  unreadUserChats,
  chatOpen,
  setChatOpen,
  setUnreadUserChats,
  pickerMode,
  gradeMenuOpen,
  closePicker,
  setGradeMenuOpen,
  closeModals,
}: {
  canUseChat: boolean;
  isModalOpen: boolean;
  isRealProblemOpen: boolean;
  session: AuthSession;
  currentActivity: string;
  chatContextMeta?: ChatContextMeta;
  unreadUserChats: number;
  chatOpen: boolean;
  setChatOpen: (next: boolean) => void;
  setUnreadUserChats: (next: number) => void;
  pickerMode: "course" | "section" | null;
  gradeMenuOpen: boolean;
  closePicker: () => void;
  setGradeMenuOpen: (next: boolean) => void;
  closeModals: () => void;
}) {
  const { taskUiV4, hasEscapeLayer, triggerTopEscape } = useTaskUi();

  useEffect(() => {
    if (pickerMode) {
      return syncTelegramBackButton(true, closePicker);
    }
    if (gradeMenuOpen) {
      return syncTelegramBackButton(true, () => setGradeMenuOpen(false));
    }
    if (taskUiV4 && hasEscapeLayer) {
      return syncTelegramBackButton(true, () => {
        triggerTopEscape();
      });
    }
    if (isModalOpen) {
      return syncTelegramBackButton(true, closeModals);
    }
    return syncTelegramBackButton(false, () => {});
  }, [
    pickerMode,
    gradeMenuOpen,
    taskUiV4,
    hasEscapeLayer,
    triggerTopEscape,
    isModalOpen,
    closePicker,
    setGradeMenuOpen,
    closeModals,
  ]);

  if (!canUseChat) return null;
  // In v4 mode, both LessonModal and RealProblemModal embed SupportChatWidget inside TaskToolsPane.
  if (taskUiV4 && (isModalOpen || isRealProblemOpen)) return null;

  return (
    <Suspense fallback={null}>
      <SupportChatWidget
        session={session}
        contextLabel={currentActivity}
        contextMeta={chatContextMeta}
        unreadCount={unreadUserChats}
        insideModal={isModalOpen}
        open={chatOpen}
        hideFab={true}
        onOpenChange={setChatOpen}
        onUnreadChange={setUnreadUserChats}
      />
    </Suspense>
  );
}

export function App() {
  const [session, setSession] = useState<AuthSession | null>(() => loadSession());
  const [catalog, setCatalog] = useState<CatalogDataset | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [serverMode, setServerMode] = useState<"server" | "local">("server");

  const [adminCurriculum, setAdminCurriculum] = useState<CurriculumDataset | null>(null);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [themeMode, setThemeMode] = useState<AppThemeMode>(() => loadThemeMode());
  const [effectiveTheme, setEffectiveTheme] = useState<"light" | "dark">(() =>
    applyThemeMode(loadThemeMode())
  );

  const [state, setState] = useState<UserProgressState>(() =>
    loadProgressState(loadSession()?.code)
  );
  const [activeTab, setActiveTab] = useState<TabId>("path");
  const [gradeFilter, setGradeFilter] = useState<GradeLevel>("all");

  const [activeLesson, setActiveLesson] = useState<Lesson | null>(null);
  const [loadingLessonId, setLoadingLessonId] = useState<string | null>(null);
  const [activeBankProblem, setActiveBankProblem] = useState<BankProblem | null>(null);
  const [loadingQuickId, setLoadingQuickId] = useState<string | null>(null);
  const [previewLesson, setPreviewLesson] = useState<Lesson | null>(null);
  const [previewStepIndex, setPreviewStepIndex] = useState<number | undefined>(undefined);
  const [cleanRetryTarget, setCleanRetryTarget] = useState<{ stepIndex: number; returnToTab: "analytics" } | null>(null);
  const [cabinetInitialTab, setCabinetInitialTab] = useState<"profile" | "analytics" | "collection">("profile");
  const controlFlags = getControlFlags();
  const [pickerMode, setPickerMode] = useState<"course" | "section" | null>(null);
  const [gradeMenuOpen, setGradeMenuOpen] = useState(false);
  const [locateSignal, setLocateSignal] = useState(0);
  const [bankBlindMode, setBankBlindMode] = useState(false);
  const [contentNotice, setContentNotice] = useState<string | null>(null);
  const [bankActivityLabel, setBankActivityLabel] = useState<string | null>(null);
  const [activeStepInfo, setActiveStepInfo] = useState<{
    stepIndex: number;
    totalSteps: number;
    stepTitle: string;
    testOutMode: boolean;
  } | null>(null);

  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [savingCourse, setSavingCourse] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [unreadUserChats, setUnreadUserChats] = useState(0);
  const [unreadAdminChats, setUnreadAdminChats] = useState(0);
  const [chatOpen, setChatOpen] = useState(false);

  const scrollHostRef = useRef<HTMLElement | null>(null);
  const courseBtnRef = useRef<HTMLButtonElement | null>(null);
  const sectionBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastPickerTriggerRef = useRef<"course" | "section" | null>(null);

  const handleLogout = useCallback(() => {
    clearContentCache();
    clearRealCatalogCache();
    clearControlCaches();
    saveSession(null);
    setSession(null);
    setCatalog(null);
    setCatalogError(null);
    setAdminCurriculum(null);
    setAdminError(null);
    setActiveLesson(null);
    setActiveBankProblem(null);
    setPreviewLesson(null);
    setContentNotice(null);
    setUnreadUserChats(0);
    setUnreadAdminChats(0);
    setChatOpen(false);
    setActiveTab("path");
  }, []);

  const loadUserCatalog = useCallback(
    async (code: string) => {
      setCatalogLoading(true);
      setCatalogError(null);
      try {
        const nextCat = await fetchCatalog(code);
        setCatalog(nextCat);
        setServerMode("server");
      } catch (err) {
        if (err instanceof ApiRequestError && err.code === "DEVICE_REVOKED") {
          handleLogout();
          return;
        }
        if (err instanceof ApiRequestError && (err.status === 401 || err.status === 403)) {
          handleLogout();
          return;
        }
        setCatalogError(err instanceof Error ? err.message : "Не удалось загрузить каталог");
      } finally {
        setCatalogLoading(false);
      }
    },
    [handleLogout]
  );

  useEffect(() => {
    if (!session) return;
    let alive = true;
    void verifySessionKey(session.code).then((check) => {
      if (!alive) return;
      if (!check.valid) {
        handleLogout();
        return;
      }
      const nextRole = check.role ?? session.role;
      const nextAccess = check.access ?? session.access;
      if (
        nextRole !== session.role ||
        JSON.stringify(nextAccess) !== JSON.stringify(session.access)
      ) {
        const nextSess = { ...session, role: nextRole, access: nextAccess };
        saveSession(nextSess);
        setSession(nextSess);
      }
      void loadUserCatalog(session.code);
    });
    return () => {
      alive = false;
    };
  }, [session?.code]);

  useEffect(() => {
    if (!session) return;
    saveProgressState(state, session.code);
  }, [state, session]);

  const isAdmin = session?.role === "root_admin" || session?.role === "admin";
  const userAccess = useMemo(() => resolveSessionAccess(session), [session]);

  const activeTrack = useMemo(() => {
    if (!catalog || catalog.tracks.length === 0) return null;
    const allowedSet = new Set(userAccess.allowedTracks);
    const current = catalog.tracks.find((t) => t.id === state.activeTrackId);
    if (current && allowedSet.has(current.id) && current.sections.length > 0) return current;
    return (
      catalog.tracks.find((t) => allowedSet.has(t.id) && t.sections.length > 0) ??
      catalog.tracks[0]
    );
  }, [catalog, state.activeTrackId, userAccess.allowedTracks]);

  useEffect(() => {
    if (!session || !activeTrack || activeTrack.sections.length === 0) return;
    if (state.activeTrackId !== activeTrack.id) {
      const hasSec = activeTrack.sections.some((s) => s.id === state.activeSectionId);
      setState((prev) => ({
        ...prev,
        activeTrackId: activeTrack.id,
        activeSectionId: hasSec ? prev.activeSectionId : activeTrack.sections[0].id,
      }));
    }
  }, [session, activeTrack, state.activeTrackId, state.activeSectionId]);

  const activeSecIndex = useMemo(() => {
    if (!activeTrack || activeTrack.sections.length === 0) return 0;
    const idx = activeTrack.sections.findIndex((s) => s.id === state.activeSectionId);
    return idx >= 0 ? idx : 0;
  }, [activeTrack, state.activeSectionId]);

  const activeSection = activeTrack?.sections[activeSecIndex] ?? null;
  const nextSection =
    activeTrack && activeTrack.sections.length > 0
      ? activeTrack.sections[(activeSecIndex + 1) % activeTrack.sections.length]
      : null;
  const prevSection =
    activeTrack && activeTrack.sections.length > 0
      ? activeTrack.sections[
          (activeSecIndex - 1 + activeTrack.sections.length) % activeTrack.sections.length
        ]
      : null;

  // Apply selected theme & follow OS preference when set to "system"
  useEffect(() => {
    setEffectiveTheme(applyThemeMode(themeMode));
    if (themeMode !== "system") return;
    return subscribeSystemTheme(() => {
      setEffectiveTheme(applyThemeMode("system"));
    });
  }, [themeMode]);

  const handleChangeTheme = useCallback((next: AppThemeMode) => {
    saveThemeMode(next);
    setThemeMode(next);
    setEffectiveTheme(applyThemeMode(next));
  }, []);

  // Lazy-load full curriculum for Admin Studio
  const loadAdminCurriculum = useCallback(async () => {
    if (!session || !isAdmin) return;
    setAdminLoading(true);
    setAdminError(null);
    try {
      const res = await fetchFullCurriculumForAdmin(session.code);
      setAdminCurriculum(res.data);
      setServerMode(res.mode);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : "Не удалось загрузить полный курс");
    } finally {
      setAdminLoading(false);
    }
  }, [session, isAdmin]);

  useEffect(() => {
    if (activeTab === "admin" && isAdmin && adminCurriculum === null && !adminLoading && !adminError) {
      void loadAdminCurriculum();
    }
  }, [activeTab, isAdmin, adminCurriculum, adminLoading, adminError, loadAdminCurriculum]);

  // Presence & real-time update heartbeat
  const progressSummary = useMemo<KeyProgressSummary>(() => {
    const completedEntries = Object.values(state.completedSteps);
    const completedSteps = completedEntries.reduce((acc, arr) => acc + new Set(arr).size, 0);
    const completedLessons = completedEntries.filter((arr) => arr.length > 0).length;
    return {
      completedLessons,
      completedSteps,
      solvedQuick: (state.solvedBankIds ?? []).length,
      solvedReal: (state.solvedRealIds ?? []).length,
      masteredTraps: state.masteredTraps.length,
    };
  }, [state.completedSteps, state.solvedBankIds, state.solvedRealIds, state.masteredTraps.length]);

  const progressDetail = useMemo<StudentProgressDetail>(
    () => ({
      completedSteps: state.completedSteps,
      solvedBankIds: state.solvedBankIds ?? [],
      solvedRealIds: state.solvedRealIds ?? [],
    }),
    [state.completedSteps, state.solvedBankIds, state.solvedRealIds]
  );

  const buildProgressSnapshot = useCallback((st: UserProgressState) => {
    const entries = Object.values(st.completedSteps);
    const completedSteps = entries.reduce((acc, arr) => acc + new Set(arr).size, 0);
    const completedLessons = entries.filter((arr) => arr.length > 0).length;
    return {
      progressSummary: {
        completedLessons,
        completedSteps,
        solvedQuick: (st.solvedBankIds ?? []).length,
        solvedReal: (st.solvedRealIds ?? []).length,
        masteredTraps: st.masteredTraps.length,
      },
      progressDetail: {
        completedSteps: st.completedSteps,
        solvedBankIds: st.solvedBankIds ?? [],
        solvedRealIds: st.solvedRealIds ?? [],
      },
    };
  }, []);

  const currentActivity = useMemo(() => {
    const modalLes = previewLesson ?? activeLesson;
    if (modalLes) {
      const prefix = previewLesson ? "Предпросмотр" : "Модуль";
      if (activeStepInfo) {
        const sNum = activeStepInfo.stepIndex + 1;
        const sTot = activeStepInfo.totalSteps || modalLes.steps.length;
        const titlePart = activeStepInfo.stepTitle ? `: ${activeStepInfo.stepTitle}` : "";
        return `${prefix}: ${modalLes.title} · Шаг ${sNum}/${sTot}${titlePart}`;
      }
      return `${prefix}: ${modalLes.title}`;
    }
    if (activeBankProblem) {
      return bankBlindMode ? "Быстрая задача" : `Быстрая задача: ${activeBankProblem.title}`;
    }
    if (activeTab === "bank") return bankActivityLabel || "Банк задач";
    if (activeTab === "progress") return "Личный кабинет";
    if (activeTab === "admin") return "Админ-панель";
    return activeSection ? `Путь: ${activeSection.headerTitle}` : "Главная";
  }, [
    previewLesson,
    activeLesson,
    activeStepInfo,
    activeBankProblem,
    bankBlindMode,
    activeTab,
    bankActivityLabel,
    activeSection,
  ]);

  const chatContextMeta = useMemo<ChatContextMeta | undefined>(() => {
    const modalLes = previewLesson ?? activeLesson;
    if (modalLes) {
      return {
        kind: "lesson",
        lessonId: modalLes.id,
        stepIndex: activeStepInfo?.stepIndex ?? 0,
        totalSteps: activeStepInfo?.totalSteps ?? modalLes.steps.length,
        stepTitle: activeStepInfo?.stepTitle,
        testOutMode: Boolean(activeStepInfo?.testOutMode),
      };
    }
    if (activeBankProblem) {
      return {
        kind: "quick_problem",
        problemId: activeBankProblem.id,
      };
    }
    if (activeTab === "bank" && bankActivityLabel) {
      const m = bankActivityLabel.match(/^Реальная #(\d+):/);
      if (m) {
        return {
          kind: "real_problem",
          realProblemId: Number(m[1]),
        };
      }
    }
    return undefined;
  }, [previewLesson, activeLesson, activeStepInfo, activeBankProblem, activeTab, bankActivityLabel]);

  const latestPingRef = useRef({
    activity: currentActivity,
    displayName: session?.displayName,
    progressSummary,
    progressDetail,
    catalogVersion: catalog?.version,
    accessJson: JSON.stringify(session?.access ?? null),
  });
  latestPingRef.current = {
    activity: currentActivity,
    displayName: session?.displayName,
    progressSummary,
    progressDetail,
    catalogVersion: catalog?.version,
    accessJson: JSON.stringify(session?.access ?? null),
  };

  const runHeartbeat = useCallback(async () => {
    if (!session) return;
    const snap = latestPingRef.current;
    const res = await sendPresencePing(session.code, {
      activity: snap.activity,
      displayName: snap.displayName,
      progressSummary: snap.progressSummary,
      progressDetail: snap.progressDetail,
    });
    if (!res.reachable) return;
    if (!res.valid) {
      handleLogout();
      return;
    }
    if (typeof res.unreadUserChats === "number") {
      setUnreadUserChats(res.unreadUserChats);
    }
    if (typeof res.unreadAdminChats === "number") {
      setUnreadAdminChats(res.unreadAdminChats);
    }
    if (res.curriculumVersion && snap.catalogVersion && res.curriculumVersion !== snap.catalogVersion) {
      clearContentCache();
      clearRealCatalogCache();
      void loadUserCatalog(session.code);
    }
    if (res.access && JSON.stringify(res.access) !== snap.accessJson) {
      const updatedSess = { ...session, access: res.access };
      saveSession(updatedSess);
      setSession(updatedSess);
      clearContentCache();
      clearRealCatalogCache();
      void loadUserCatalog(session.code);
    }
  }, [session, handleLogout, loadUserCatalog]);

  useEffect(() => {
    if (!session) return;
    const debounced = window.setTimeout(() => {
      void runHeartbeat();
    }, 1200);
    return () => window.clearTimeout(debounced);
  }, [session?.code, currentActivity, runHeartbeat]);

  useEffect(() => {
    if (!session) return;
    const interval = window.setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void runHeartbeat();
      }
    }, 35000);
    return () => window.clearInterval(interval);
  }, [session?.code, runHeartbeat]);

  // Foreground active-time tracking (90s idle cap, pauses when tab hidden)
  useEffect(() => {
    if (!session || !controlFlags.analyticsV2) return;
    const tabId = `tab-${Math.random().toString(36).slice(2, 8)}`;
    let lastInteractionMs = Date.now();
    let intervalStartMs = Date.now();
    const markInteraction = () => {
      const now = Date.now();
      if (now - lastInteractionMs > 90_000) {
        intervalStartMs = now;
      }
      lastInteractionMs = now;
    };
    const flush = (forceIdle = false) => {
      const now = Date.now();
      const visible = document.visibilityState === "visible";
      const idle = forceIdle || now - lastInteractionMs > 90_000;
      const endMs = Math.min(now, lastInteractionMs + 90_000);
      const sendActive = !idle && visible && endMs > intervalStartMs + 1000;
      sendControlSessionHeartbeat(session.code, {
        active: sendActive,
        visible,
        tabId,
        ...(sendActive ? { intervalStartMs, intervalEndMs: endMs } : {}),
      });
      intervalStartMs = now;
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") flush(true);
      else {
        markInteraction();
        flush(false);
      }
    };
    const events = ["pointerdown", "keydown", "scroll"];
    for (const ev of events) window.addEventListener(ev, markInteraction, { passive: true });
    document.addEventListener("visibilitychange", onVis);
    flush(false);
    const id = window.setInterval(() => flush(false), 30_000);
    return () => {
      window.clearInterval(id);
      for (const ev of events) window.removeEventListener(ev, markInteraction);
      document.removeEventListener("visibilitychange", onVis);
      flush(true);
    };
  }, [session?.code, controlFlags.analyticsV2]);

  const bankAsLesson = useMemo<Lesson | null>(() => {
    if (!activeBankProblem || !activeBankProblem.step) return null;
    return {
      id: `bank:${activeBankProblem.id}`,
      index: 1,
      title: bankBlindMode ? "Быстрая задача" : activeBankProblem.title,
      subtitle: bankBlindMode ? "Банк задач" : "Задача из банка РЭ",
      problemCount: 1,
      frequencyPct: 0,
      avgDifficulty: activeBankProblem.difficulty,
      steps: [activeBankProblem.step],
    };
  }, [activeBankProblem, bankBlindMode]);

  const sectionProgressPct = useMemo(() => {
    if (!activeSection) return 0;
    const lessons = activeSection.lessons;
    if (lessons.length === 0) return 0;
    const totalSteps = lessons.reduce(
      (acc, l) => acc + Math.max(1, l.steps.length || l.stepCount || 1),
      0
    );
    const doneSteps = lessons.reduce((acc, l) => {
      const len = Math.max(1, l.steps.length || l.stepCount || 1);
      return acc + Math.min(len, new Set(state.completedSteps[l.id] ?? []).size);
    }, 0);
    return totalSteps > 0 ? Math.round((doneSteps / totalSteps) * 100) : 0;
  }, [activeSection, state.completedSteps]);

  const isGradeRestricted = userAccess.allowedGrades.length < ALL_GRADES.length;

  const accessLessons = useMemo(() => {
    if (!activeSection) return [];
    return getAccessLessons(activeSection.lessons, userAccess.allowedGrades);
  }, [activeSection, userAccess.allowedGrades]);

  const gradeOptions = useMemo(() => getGradeOptions(accessLessons), [accessLessons]);
  const hasGradeFilter = gradeOptions.length > 1;

  useEffect(() => {
    if (gradeFilter !== "all" && !gradeOptions.includes(gradeFilter)) {
      setGradeFilter("all");
    }
  }, [gradeFilter, gradeOptions]);

  const visibleLessons = useMemo(() => {
    if (!activeTrack) return accessLessons;
    return filterLessonsByGrade(
      accessLessons,
      activeTrack.id,
      gradeFilter,
      gradeOptions.length > 0
    );
  }, [accessLessons, activeTrack, gradeFilter, gradeOptions.length]);

  const gradeCounts = useMemo<Record<string, number>>(() => {
    const map: Record<string, number> = { all: accessLessons.length };
    if (!activeTrack) return map;
    for (const g of gradeOptions) {
      map[g] = filterLessonsByGrade(accessLessons, activeTrack.id, g, true).length;
    }
    return map;
  }, [accessLessons, activeTrack, gradeOptions]);

  const openPicker = useCallback((mode: "course" | "section") => {
    lastPickerTriggerRef.current = mode;
    setGradeMenuOpen(false);
    setPickerMode(mode);
  }, []);

  const closePicker = useCallback(() => {
    setPickerMode(null);
    const trigger = lastPickerTriggerRef.current;
    window.requestAnimationFrame(() => {
      if (trigger === "course") courseBtnRef.current?.focus({ preventScroll: true });
      else if (trigger === "section") sectionBtnRef.current?.focus({ preventScroll: true });
    });
  }, []);

  const handleLoginSuccess = (nextSession: AuthSession) => {
    clearContentCache();
    clearRealCatalogCache();
    clearControlCaches();
    setCatalog(null);
    setAdminCurriculum(null);
    setActiveLesson(null);
    setActiveBankProblem(null);
    setPreviewLesson(null);
    setContentNotice(null);
    setUnreadUserChats(0);
    setUnreadAdminChats(0);
    setChatOpen(false);
    saveSession(nextSession);
    setSession(nextSession);
    setState(loadProgressState(nextSession.code));
    setActiveTab("path");
    void loadUserCatalog(nextSession.code);
  };

  const handleOpenLesson = async (lessonStub: Lesson) => {
    if (!session || loadingLessonId) return;
    if (lessonStub.steps && lessonStub.steps.length > 0) {
      setActiveLesson(lessonStub);
      return;
    }
    setContentNotice(null);
    setLoadingLessonId(lessonStub.id);
    try {
      const full = await fetchLessonById(session.code, lessonStub.id, catalog?.version);
      setActiveLesson(full);
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === "DEVICE_REVOKED") {
        handleLogout();
        return;
      }
      setContentNotice(err instanceof Error ? err.message : "Не удалось загрузить модуль");
    } finally {
      setLoadingLessonId(null);
    }
  };

  const handleOpenBankProblem = async (pbStub: BankProblem) => {
    if (!session || loadingQuickId) return;
    if (pbStub.step) {
      setActiveBankProblem(pbStub);
      return;
    }
    setContentNotice(null);
    setLoadingQuickId(pbStub.id);
    try {
      const full = await fetchQuickProblemById(session.code, pbStub.id, catalog?.version);
      setActiveBankProblem(full);
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === "DEVICE_REVOKED") {
        handleLogout();
        return;
      }
      setContentNotice(err instanceof Error ? err.message : "Не удалось загрузить задачу");
    } finally {
      setLoadingQuickId(null);
    }
  };

  const handleSelectTrack = (trackId: string) => {
    if (!userAccess.allowedTracks.includes(trackId) || !catalog) return;
    const targetTrack = catalog.tracks.find((t) => t.id === trackId);
    if (!targetTrack || targetTrack.sections.length === 0) return;
    const hasCurrentSec = targetTrack.sections.some((s) => s.id === state.activeSectionId);
    setGradeFilter("all");
    setGradeMenuOpen(false);
    setState((prev) => ({
      ...prev,
      activeTrackId: trackId,
      activeSectionId: hasCurrentSec ? prev.activeSectionId : targetTrack.sections[0].id,
    }));
  };

  const handleSelectSection = (sectionId: SectionId) => {
    setGradeFilter("all");
    setGradeMenuOpen(false);
    setState((prev) => ({ ...prev, activeSectionId: sectionId }));
    setActiveTab("path");
  };

  const handleStepSection = (direction: 1 | -1) => {
    const target = direction === 1 ? nextSection : prevSection;
    if (!target) return;
    setGradeFilter("all");
    setGradeMenuOpen(false);
    setState((prev) => ({ ...prev, activeSectionId: target.id }));
    setActiveTab("path");
  };

  const handleCompleteStep = (lessonId: string, stepIdx: number) => {
    if (lessonId.startsWith("bank:")) {
      const bankId = lessonId.slice("bank:".length);
      const existing = state.solvedBankIds ?? [];
      if (existing.includes(bankId)) return;
      const nextState: UserProgressState = {
        ...state,
        solvedBankIds: [...existing, bankId],
      };
      setState(nextState);
      if (session) {
        const snap = buildProgressSnapshot(nextState);
        reportActivityEvent(session.code, {
          type: "quick_solved",
          problemId: bankId,
          title: activeBankProblem?.title,
          displayName: session.displayName,
          ...snap,
        });
      }
      return;
    }

    const existing = state.completedSteps[lessonId] ?? [];
    if (existing.includes(stepIdx)) return;
    const nextSteps = [...existing, stepIdx].sort((a, b) => a - b);
    const nextState: UserProgressState = {
      ...state,
      completedSteps: {
        ...state.completedSteps,
        [lessonId]: nextSteps,
      },
    };
    setState(nextState);
    if (session) {
      const snap = buildProgressSnapshot(nextState);
      const les = activeLesson && activeLesson.id === lessonId ? activeLesson : null;
      const stepObj = les?.steps[stepIdx];
      const totalLesSteps = les?.steps.length ?? 0;
      const isLessonFinished = totalLesSteps > 0 && nextSteps.length >= totalLesSteps;
      reportActivityEvent(session.code, {
        type: isLessonFinished ? "lesson_done" : "step_done",
        lessonId,
        stepIndex: stepIdx,
        title: les?.title,
        detail: isLessonFinished
          ? `Пройдены все ${totalLesSteps} шагов`
          : `Шаг ${stepIdx + 1}${totalLesSteps ? `/${totalLesSteps}` : ""}${stepObj?.title ? `: ${stepObj.title}` : ""}`,
        displayName: session.displayName,
        ...snap,
      });
    }
  };

  const handleCompleteAllSteps = (lessonId: string, totalSteps: number) => {
    const allIndices = Array.from({ length: totalSteps }, (_, i) => i);
    const nextState: UserProgressState = {
      ...state,
      completedSteps: {
        ...state.completedSteps,
        [lessonId]: allIndices,
      },
    };
    setState(nextState);
    if (session) {
      const snap = buildProgressSnapshot(nextState);
      const les = activeLesson && activeLesson.id === lessonId ? activeLesson : null;
      reportActivityEvent(session.code, {
        type: "lesson_done",
        lessonId,
        title: les?.title,
        detail: `Зачёт сдан (${totalSteps} шагов)`,
        displayName: session.displayName,
        ...snap,
      });
    }
  };

  const handleToggleRealSolved = (problemId: number) => {
    const existing = state.solvedRealIds ?? [];
    const has = existing.includes(problemId);
    const nextState: UserProgressState = {
      ...state,
      solvedRealIds: has
        ? existing.filter((id) => id !== problemId)
        : [...existing, problemId],
    };
    setState(nextState);
    if (session && controlFlags.analyticsV2) {
      sendControlFactFireAndForget(session.code, {
        eventId: `mark-${problemId}-${has ? "off" : "on"}-${Date.now().toString(36)}`,
        kind: "mark",
        source: "real",
        item: `real:${problemId}`,
        on: !has,
      });
    }
    if (!has && session) {
      const snap = buildProgressSnapshot(nextState);
      reportActivityEvent(session.code, {
        type: "real_solved",
        realProblemId: problemId,
        displayName: session.displayName,
        ...snap,
      });
    }
  };

  const handleOpenReviewTarget = useCallback(
    async (item: ControlReviewItem) => {
      if (!session) return;
      if (item.source === "quick") {
        const pb = (catalog?.problemBank ?? []).find((p) => p.id === item.item);
        if (!pb) return;
        setCleanRetryTarget({ stepIndex: 0, returnToTab: "analytics" });
        await handleOpenBankProblem(pb);
        return;
      }
      if (item.source === "course" && item.lessonId) {
        try {
          const full = await fetchLessonById(session.code, item.lessonId, catalog?.version);
          setCleanRetryTarget({ stepIndex: item.stepIndex ?? 0, returnToTab: "analytics" });
          setActiveLesson(full);
        } catch {
          setContentNotice("Не удалось открыть модуль для повторения");
        }
      }
    },
    [session, catalog]
  );

  const handleOpenManualReal = useCallback(
    () => {
      setActiveTab("bank");
    },
    []
  );

  const switchTab = (tab: TabId) => {
    setGradeMenuOpen(false);
    if (tab !== activeTab) {
      tgHapticImpact("light");
    } else if (tab === "path") {
      setLocateSignal((n) => n + 1);
    }
    setActiveTab(tab);
  };

  useEffect(() => initTelegramMiniApp(), []);

  useEffect(() => {
    if (session || !isTelegramMiniApp()) return;
    let alive = true;
    void restoreSessionFromTelegramCloud().then((restored) => {
      if (!alive || !restored) return;
      setSession(restored);
      setState(loadProgressState(restored.code));
    });
    return () => {
      alive = false;
    };
  }, [session]);

  const isModalOpen = Boolean(previewLesson || activeBankProblem || activeLesson);
  const isRealProblemOpen = Boolean(
    activeTab === "bank" && chatContextMeta?.kind === "real_problem"
  );
  const canUseChat = Boolean(isModalOpen || isRealProblemOpen);

  useEffect(() => {
    if (!canUseChat) {
      setChatOpen(false);
    }
  }, [canUseChat]);

  useEffect(() => {
    if (!isModalOpen) {
      setActiveStepInfo(null);
    }
  }, [isModalOpen]);

  useEffect(() => {
    setTelegramHeaderColor(
      isModalOpen ? "#0F1D2E" : effectiveTheme === "dark" ? "#0F172A" : "#FFFFFF"
    );
    setTelegramClosingConfirmation(isModalOpen);
  }, [isModalOpen, effectiveTheme]);

  const closeModals = useCallback(() => {
    setPreviewLesson(null);
    setActiveBankProblem(null);
    setActiveLesson(null);
  }, []);

  const handleUpdateCurriculum = (next: CurriculumDataset) => {
    setAdminCurriculum(next);
    setHasUnsavedChanges(true);
    setSaveError(null);
  };

  const handleSaveCourse = async () => {
    if (!session || !adminCurriculum) return;
    setSavingCourse(true);
    setSaveError(null);
    try {
      const res = await saveCurriculum(session.code, adminCurriculum);
      setServerMode(res.mode);
      if (res.ok) {
        setHasUnsavedChanges(false);
        setLastSavedAt(res.savedAt ?? new Date().toISOString());
        clearRealCatalogCache();
        await loadUserCatalog(session.code);
      } else {
        setSaveError(res.error || "Ошибка сохранения курса");
      }
    } catch {
      setSaveError("Сетевая ошибка при сохранении");
    } finally {
      setSavingCourse(false);
    }
  };

  if (!session) {
    return (
      <div className="app-viewport">
        <div className="phone-shell" data-section="inorganic">
          <AuthGate effectiveTheme={effectiveTheme} onSuccess={handleLoginSuccess} />
          <AppUpdateBanner />
        </div>
      </div>
    );
  }

  if (!catalog || !activeTrack || !activeSection) {
    return (
      <div className="app-viewport">
        <div className="phone-shell" data-section="inorganic">
          <div className="auth-gate">
            <div className="auth-card" style={{ textAlign: "center" }}>
              <div className="auth-brand-wrap is-compact">
                <img
                  src={effectiveTheme === "dark" ? valentDarkLogo : valentLogo}
                  alt="Valent"
                  className="auth-brand-logo is-wordmark"
                />
              </div>
              <h1 className="sr-only">Valent</h1>
              {catalogError ? (
                <>
                  <div className="auth-error" style={{ marginTop: 12, marginBottom: 12 }}>
                    {catalogError}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <button
                      type="button"
                      className="btn-3d"
                      onClick={() => void loadUserCatalog(session.code)}
                      disabled={catalogLoading}
                    >
                      <RefreshCw size={16} />
                      <span>{catalogLoading ? "Подключение…" : "Повторить загрузку"}</span>
                    </button>
                    <button type="button" className="btn-3d is-secondary" onClick={handleLogout}>
                      <LogOut size={16} />
                      <span>Сменить ключ</span>
                    </button>
                  </div>
                </>
              ) : (
                <p className="auth-subtitle" style={{ marginTop: 10 }}>
                  Загрузка структуры курса с сервера…
                </p>
              )}
            </div>
          </div>
          <AppUpdateBanner />
        </div>
      </div>
    );
  }

  const modalLesson = previewLesson ?? bankAsLesson ?? activeLesson;
  const modalCompletedSteps = previewLesson
    ? []
    : activeBankProblem
    ? (state.solvedBankIds ?? []).includes(activeBankProblem.id)
      ? [0]
      : []
    : activeLesson
    ? state.completedSteps[activeLesson.id] ?? []
    : [];

  const isPathTab = activeTab === "path";
  const isBankTab = activeTab === "bank";
  const isControlBg =
    (activeTab === "progress" && controlFlags.cabinetV2) ||
    (activeTab === "admin" && isAdmin && controlFlags.adminV2);
  const hideStudentNav = activeTab === "admin" && isAdmin && controlFlags.adminV2;
  const ohTheme = isPathTab ? sectionIdToOhTheme(activeSection.id) : null;

  return (
    <TaskUiProvider
      session={session}
      effectiveTheme={effectiveTheme}
      themeMode={themeMode}
      onChangeTheme={handleChangeTheme}
      chatOpen={chatOpen}
      setChatOpen={setChatOpen}
      unreadUserChats={unreadUserChats}
      setUnreadUserChats={setUnreadUserChats}
      currentActivity={currentActivity}
      chatContextMeta={chatContextMeta}
    >
    <div className={`app-viewport ${isPathTab ? "is-path-v6" : ""} ${isBankTab ? "is-bank-v1" : ""}`}>
      <div
        className={`phone-shell ${
          (activeTab === "admin" && isAdmin) || (activeTab === "progress" && controlFlags.cabinetV2)
            ? "is-admin-wide"
            : ""
        } ${
          isPathTab ? "is-path-v6" : ""
        } ${isBankTab ? "is-bank-v1" : ""} ${isControlBg ? "is-control-bg" : ""} ${
          isPathTab && gradeMenuOpen ? "is-grade-open" : ""
        }`}
        data-section={activeSection.id}
        data-oh-theme={ohTheme ?? undefined}
      >
        {isPathTab && (
          <SectionHeader
            activeTrack={activeTrack}
            activeSection={activeSection}
            progressPct={sectionProgressPct}
            pickerMode={pickerMode}
            onOpenPicker={openPicker}
            courseBtnRef={courseBtnRef}
            sectionBtnRef={sectionBtnRef}
            gradeOptions={gradeOptions}
            gradeFilter={gradeFilter}
            gradeCounts={gradeCounts}
            gradeMenuOpen={gradeMenuOpen}
            onGradeMenuOpenChange={setGradeMenuOpen}
            onChangeGradeFilter={setGradeFilter}
          />
        )}

        {contentNotice && (
          <div className="content-notice-bar" role="alert">
            <span>{contentNotice}</span>
            <button
              type="button"
              className="content-notice-close"
              onClick={() => setContentNotice(null)}
              aria-label="Скрыть сообщение"
            >
              <X size={14} />
            </button>
          </div>
        )}

        <main className={`main-scroll ${isPathTab ? "is-path-canvas" : ""}`} ref={scrollHostRef}>
          {isPathTab && (
            <WindingPath
              trackId={activeTrack.id}
              sectionId={activeSection.id}
              lessons={visibleLessons}
              completedSteps={state.completedSteps}
              gradeFilter={gradeFilter}
              hasGradeFilter={hasGradeFilter}
              isGradeRestricted={isGradeRestricted}
              allowedGrades={userAccess.allowedGrades}
              onSelectLesson={(lesson) => void handleOpenLesson(lesson)}
              onSwipeNext={() => handleStepSection(1)}
              onSwipePrev={() => handleStepSection(-1)}
              onScrollStart={() => setGradeMenuOpen(false)}
              locateSignal={locateSignal}
              loadingLessonId={loadingLessonId}
            />
          )}

          {activeTab === "bank" && (
            <Suspense
              fallback={
                <div className="tab-content-pad">
                  <div className="editor-empty">Загрузка банка задач…</div>
                </div>
              }
            >
              <ProblemBank
                accessKey={session.code}
                problems={catalog.problemBank ?? []}
                solvedIds={state.solvedBankIds ?? []}
                solvedRealIds={state.solvedRealIds ?? []}
                totalRealFallback={catalog.realProblemsCount || catalog.totalValidProblems || 773}
                loadingQuickId={loadingQuickId}
                access={userAccess}
                effectiveTheme={effectiveTheme}
                blindMode={bankBlindMode}
                onChangeBlindMode={setBankBlindMode}
                onOpenProblem={(pb) => void handleOpenBankProblem(pb)}
                onToggleRealSolved={handleToggleRealSolved}
                onActivityChange={setBankActivityLabel}
                onOpenChat={() => setChatOpen(true)}
                chatUnreadCount={unreadUserChats}
                onDeviceRevoked={handleLogout}
              />
            </Suspense>
          )}

          {activeTab === "progress" && (
            <ProgressView
              session={session}
              access={userAccess}
              themeMode={themeMode}
              onChangeTheme={handleChangeTheme}
              onLogout={handleLogout}
              onOpenAdmin={isAdmin ? () => switchTab("admin") : undefined}
              onProfileDisplayName={(nextName) => {
                const updated = { ...session, displayName: nextName };
                saveSession(updated);
                setSession(updated);
              }}
              onOpenReviewTarget={(item) => void handleOpenReviewTarget(item)}
              onOpenManualReal={handleOpenManualReal}
              initialTab={cabinetInitialTab}
              onReturnTabConsumed={() => setCabinetInitialTab("profile")}
            />
          )}

          {activeTab === "admin" && isAdmin && (
            adminCurriculum ? (
              <Suspense
                fallback={
                  <div className="tab-content-pad">
                    <div className="editor-empty">Загрузка админ-студии…</div>
                  </div>
                }
              >
                <AdminPanel
                  session={session}
                  curriculum={adminCurriculum}
                  serverMode={serverMode}
                  hasUnsavedChanges={hasUnsavedChanges}
                  saving={savingCourse}
                  saveError={saveError}
                  lastSavedAt={lastSavedAt}
                  unreadAdminChats={unreadAdminChats}
                  onUnreadAdminChatsChange={setUnreadAdminChats}
                  onUpdateCurriculum={handleUpdateCurriculum}
                  onSaveCourse={handleSaveCourse}
                  onPreviewLesson={(les, stepIndex) => {
                    setPreviewLesson(les);
                    setPreviewStepIndex(stepIndex);
                  }}
                  onReturnToApp={() => switchTab("progress")}
                />
              </Suspense>
            ) : (
              <div className="tab-content-pad">
                <div className="ed-card" style={{ textAlign: "center" }}>
                  {adminLoading ? (
                    <div className="editor-empty">Загрузка полного курса для админ-студии…</div>
                  ) : (
                    <>
                      <div className="auth-error" style={{ marginBottom: 10 }}>
                        {adminError || "Не удалось загрузить полный курс"}
                      </div>
                      <button
                        type="button"
                        className="btn-3d"
                        onClick={() => void loadAdminCurriculum()}
                      >
                        Повторить загрузку
                      </button>
                    </>
                  )}
                </div>
              </div>
            )
          )}
        </main>

        {!hideStudentNav && (
        <nav className="bottom-nav" aria-label="Основная навигация">
          <button
            type="button"
            className={`nav-item ${activeTab === "path" ? "is-active" : ""}`}
            data-testid="nav-path"
            onClick={() => switchTab("path")}
          >
            <Route size={19} strokeWidth={2.4} />
            <span>Путь</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === "bank" ? "is-active" : ""}`}
            data-testid="nav-bank"
            onClick={() => switchTab("bank")}
          >
            <Library size={19} strokeWidth={2.4} />
            <span>Банк</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === "progress" ? "is-active" : ""}`}
            data-testid="nav-progress"
            onClick={() => switchTab("progress")}
          >
            <User size={19} strokeWidth={2.4} />
            <span>Кабинет</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              className={`nav-item ${activeTab === "admin" ? "is-active" : ""}`}
              data-testid="nav-admin"
              onClick={() => switchTab("admin")}
            >
              <Shield size={19} strokeWidth={2.4} />
              <span>Админ</span>
              {unreadAdminChats > 0 && (
                <span className="nav-badge" data-testid="nav-admin-badge">
                  {unreadAdminChats > 99 ? "99+" : unreadAdminChats}
                </span>
              )}
            </button>
          )}
        </nav>
        )}

        {loadingLessonId && !modalLesson && (
          <div className="content-loading-overlay" role="status">
            <div className="content-loading-pill">Загрузка модуля…</div>
          </div>
        )}

        {modalLesson && (
          <Suspense
            fallback={
              <div className="content-loading-overlay" role="status">
                <div className="content-loading-pill">Загрузка модуля…</div>
              </div>
            }
          >
            <LessonModal
              lesson={modalLesson}
              initialCompletedSteps={modalCompletedSteps}
              initialStepIndex={previewLesson ? previewStepIndex : cleanRetryTarget?.stepIndex}
              previewMode={Boolean(previewLesson)}
              cleanRetryMode={Boolean(cleanRetryTarget && !previewLesson)}
              allowReveal={Boolean(activeBankProblem && !activeLesson && !previewLesson)}
              onCompleteStep={handleCompleteStep}
              onCompleteAllSteps={handleCompleteAllSteps}
              onStepChange={setActiveStepInfo}
              onExerciseEvent={(ev) => {
                if (!session || previewLesson) return;
                const isBank = Boolean(activeBankProblem && !activeLesson);
                const lesId = isBank ? undefined : activeLesson?.id;
                const pbId = isBank ? activeBankProblem?.id : undefined;

                // Structured Valent-Control fact (never blocks learning UI)
                if (controlFlags.analyticsV2) {
                  const secMatch = lesId
                    ? lesId.split(":")[1] || ""
                    : activeBankProblem?.section || "";
                  const trMatch = lesId
                    ? lesId.split(":")[0] || ""
                    : activeBankProblem?.trackId || "";
                  const itemKey = isBank
                    ? pbId || ""
                    : `${lesId || ""}:${ev.stepIndex}`;
                  const kind =
                    ev.type === "answer_correct" || ev.type === "answer_wrong"
                      ? "answer"
                      : ev.type === "hint_used"
                      ? "hint"
                      : ev.type === "answer_revealed"
                      ? "reveal"
                      : "theory";
                  sendControlFactFireAndForget(session.code, {
                    eventId: ev.attemptId || `${kind}-${itemKey}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
                    kind,
                    source: isBank ? "quick" : "course",
                    item: itemKey,
                    section: secMatch,
                    trackId: trMatch,
                    lessonId: lesId,
                    stepIndex: ev.stepIndex,
                    title: isBank ? activeBankProblem?.title : activeLesson?.title,
                    run: ev.runId,
                    attempt: ev.attemptId,
                    ...(kind === "answer" ? { ok: Boolean(ev.isCorrect ?? ev.type === "answer_correct") } : {}),
                  });
                }

                // Legacy activity feed events preserved verbatim
                if (ev.type === "answer_wrong" || ev.type === "answer_revealed" || ev.type === "hint_used") {
                  const snap = buildProgressSnapshot(state);
                  reportActivityEvent(session.code, {
                    type: ev.type,
                    lessonId: lesId,
                    problemId: pbId,
                    stepIndex: ev.stepIndex,
                    title: isBank ? activeBankProblem?.title : activeLesson?.title,
                    detail: isBank
                      ? ev.detail || "Быстрая задача"
                      : `Шаг ${ev.stepIndex + 1}${ev.stepTitle ? `: ${ev.stepTitle}` : ""}${ev.detail ? ` (${ev.detail})` : ""}`,
                    displayName: session.displayName,
                    ...snap,
                  });
                }
              }}
              onOpenChat={() => setChatOpen(true)}
              chatUnreadCount={unreadUserChats}
              onClose={() => {
                const returnToAnalytics = Boolean(cleanRetryTarget?.returnToTab === "analytics");
                setPreviewLesson(null);
                setPreviewStepIndex(undefined);
                setActiveBankProblem(null);
                setActiveLesson(null);
                setCleanRetryTarget(null);
                if (returnToAnalytics) {
                  setCabinetInitialTab("analytics");
                  setActiveTab("progress");
                }
              }}
            />
          </Suspense>
        )}

        {pickerMode && (
          <TrackSheet
            mode={pickerMode}
            tracks={catalog.tracks}
            activeTrack={activeTrack}
            activeSectionId={activeSection.id}
            completedSteps={state.completedSteps}
            allowedTrackIds={userAccess.allowedTracks}
            onSelectTrack={handleSelectTrack}
            onSelectSection={handleSelectSection}
            onClose={closePicker}
          />
        )}

        <LegacyChatOrSkip
          canUseChat={canUseChat}
          isModalOpen={isModalOpen}
          isRealProblemOpen={isRealProblemOpen}
          session={session}
          currentActivity={currentActivity}
          chatContextMeta={chatContextMeta}
          unreadUserChats={unreadUserChats}
          chatOpen={chatOpen}
          setChatOpen={setChatOpen}
          setUnreadUserChats={setUnreadUserChats}
          pickerMode={pickerMode}
          gradeMenuOpen={gradeMenuOpen}
          closePicker={closePicker}
          setGradeMenuOpen={setGradeMenuOpen}
          closeModals={closeModals}
        />

        <AppUpdateBanner />
      </div>
    </div>
    </TaskUiProvider>
  );
}
