import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Award, Library, LogOut, RefreshCw, Route, Shield, X } from "lucide-react";
import { resolveSessionAccess } from "./access";
import {
  ApiRequestError,
  clearContentCache,
  clearRealCatalogCache,
  fetchCatalog,
  fetchFullCurriculumForAdmin,
  fetchLessonById,
  fetchQuickProblemById,
  fetchTrapsDeck,
  saveCurriculum,
  sendPresencePing,
  verifySessionKey,
} from "./api";
import { AdminPanel } from "./components/AdminPanel";
import { AppUpdateBanner } from "./components/AppUpdateBanner";
import { AuthGate } from "./components/AuthGate";
import { LessonModal } from "./components/LessonModal";
import { ProblemBank } from "./components/ProblemBank";
import { ProgressView } from "./components/ProgressView";
import { SectionHeader } from "./components/SectionHeader";
import { SupportChatWidget } from "./components/SupportChatWidget";
import { TrackSheet } from "./components/TrackSheet";
import { TrapsDeck } from "./components/TrapsDeck";
import { WindingPath } from "./components/WindingPath";
import {
  loadProgressState,
  loadSession,
  resetProgressState,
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
  AuthSession,
  BankProblem,
  CatalogDataset,
  ChatContextMeta,
  CurriculumDataset,
  GradeLevel,
  KeyProgressSummary,
  Lesson,
  SectionId,
  TabId,
  TrapCard,
  UserProgressState,
} from "./types";

export function App() {
  const [session, setSession] = useState<AuthSession | null>(() => loadSession());
  const [catalog, setCatalog] = useState<CatalogDataset | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [serverMode, setServerMode] = useState<"server" | "local">("server");

  const [traps, setTraps] = useState<TrapCard[] | null>(null);
  const [trapsLoading, setTrapsLoading] = useState(false);

  const [adminCurriculum, setAdminCurriculum] = useState<CurriculumDataset | null>(null);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);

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
  const [sheetOpen, setSheetOpen] = useState(false);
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

  const handleLogout = useCallback(() => {
    clearContentCache();
    clearRealCatalogCache();
    saveSession(null);
    setSession(null);
    setCatalog(null);
    setCatalogError(null);
    setTraps(null);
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

  // Lazy-load Traps Deck when user visits Traps tab
  useEffect(() => {
    if (activeTab !== "traps" || !session || !userAccess.trapsAccess || traps !== null || trapsLoading) {
      return;
    }
    let alive = true;
    setTrapsLoading(true);
    void fetchTrapsDeck(session.code)
      .then((list) => {
        if (!alive) return;
        setTraps(list);
      })
      .catch((err) => {
        if (!alive) return;
        if (err instanceof ApiRequestError && err.code === "DEVICE_REVOKED") {
          handleLogout();
          return;
        }
        setContentNotice(err instanceof Error ? err.message : "Не удалось загрузить ловушки");
      })
      .finally(() => {
        if (alive) setTrapsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [activeTab, session, userAccess.trapsAccess, traps, trapsLoading, handleLogout]);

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
    if (activeBankProblem) return `Быстрая задача: ${activeBankProblem.title}`;
    if (activeTab === "bank") return bankActivityLabel || "Банк задач";
    if (activeTab === "traps") return "Колода ловушек";
    if (activeTab === "progress") return "Прогресс и тариф";
    if (activeTab === "admin") return "Админ-панель";
    return activeSection ? `Путь: ${activeSection.headerTitle}` : "Главная";
  }, [
    previewLesson,
    activeLesson,
    activeStepInfo,
    activeBankProblem,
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
    progressSummary,
    catalogVersion: catalog?.version,
    accessJson: JSON.stringify(session?.access ?? null),
  });
  latestPingRef.current = {
    activity: currentActivity,
    progressSummary,
    catalogVersion: catalog?.version,
    accessJson: JSON.stringify(session?.access ?? null),
  };

  const runHeartbeat = useCallback(async () => {
    if (!session) return;
    const snap = latestPingRef.current;
    const res = await sendPresencePing(session.code, {
      activity: snap.activity,
      progressSummary: snap.progressSummary,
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
      setTraps(null);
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

  const bankAsLesson = useMemo<Lesson | null>(() => {
    if (!activeBankProblem || !activeBankProblem.step) return null;
    return {
      id: `bank:${activeBankProblem.id}`,
      index: 1,
      title: activeBankProblem.title,
      subtitle: "Задача из банка РЭ",
      problemCount: 1,
      frequencyPct: 0,
      avgDifficulty: activeBankProblem.difficulty,
      steps: [activeBankProblem.step],
    };
  }, [activeBankProblem]);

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

  const handleLoginSuccess = (nextSession: AuthSession) => {
    clearContentCache();
    clearRealCatalogCache();
    setCatalog(null);
    setTraps(null);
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
    setState((prev) => ({
      ...prev,
      activeTrackId: trackId,
      activeSectionId: hasCurrentSec ? prev.activeSectionId : targetTrack.sections[0].id,
    }));
  };

  const handleSelectSection = (sectionId: SectionId) => {
    setGradeFilter("all");
    setState((prev) => ({ ...prev, activeSectionId: sectionId }));
    setActiveTab("path");
  };

  const handleStepSection = (direction: 1 | -1) => {
    const target = direction === 1 ? nextSection : prevSection;
    if (!target) return;
    setGradeFilter("all");
    setState((prev) => ({ ...prev, activeSectionId: target.id }));
    setActiveTab("path");
  };

  const handleCompleteStep = (lessonId: string, stepIdx: number) => {
    if (lessonId.startsWith("bank:")) {
      const bankId = lessonId.slice("bank:".length);
      setState((prev) => {
        const existing = prev.solvedBankIds ?? [];
        if (existing.includes(bankId)) return prev;
        return { ...prev, solvedBankIds: [...existing, bankId] };
      });
      return;
    }

    setState((prev) => {
      const existing = prev.completedSteps[lessonId] ?? [];
      if (existing.includes(stepIdx)) return prev;
      return {
        ...prev,
        completedSteps: {
          ...prev.completedSteps,
          [lessonId]: [...existing, stepIdx].sort((a, b) => a - b),
        },
      };
    });
  };

  const handleCompleteAllSteps = (lessonId: string, totalSteps: number) => {
    const allIndices = Array.from({ length: totalSteps }, (_, i) => i);
    setState((prev) => ({
      ...prev,
      completedSteps: {
        ...prev.completedSteps,
        [lessonId]: allIndices,
      },
    }));
  };

  const handleToggleRealSolved = (problemId: number) => {
    setState((prev) => {
      const existing = prev.solvedRealIds ?? [];
      const has = existing.includes(problemId);
      return {
        ...prev,
        solvedRealIds: has
          ? existing.filter((id) => id !== problemId)
          : [...existing, problemId],
      };
    });
  };

  const handleToggleTrap = (trapId: string) => {
    setState((prev) => {
      const exists = prev.masteredTraps.includes(trapId);
      return {
        ...prev,
        masteredTraps: exists
          ? prev.masteredTraps.filter((x) => x !== trapId)
          : [...prev.masteredTraps, trapId],
      };
    });
  };

  const handleReset = () => {
    setState(resetProgressState(session?.code));
    setActiveTab("path");
  };

  const switchTab = (tab: TabId) => {
    if (tab !== activeTab) {
      tgHapticImpact("light");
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
    setTelegramHeaderColor(isModalOpen ? "#2C1259" : "#FFFFFF");
    setTelegramClosingConfirmation(isModalOpen);
  }, [isModalOpen]);

  useEffect(() => {
    if (sheetOpen) {
      return syncTelegramBackButton(true, () => setSheetOpen(false));
    }
    if (isModalOpen) {
      return syncTelegramBackButton(true, () => {
        setPreviewLesson(null);
        setActiveBankProblem(null);
        setActiveLesson(null);
      });
    }
    return syncTelegramBackButton(false, () => {});
  }, [sheetOpen, isModalOpen]);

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
        setTraps(null);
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
          <AuthGate onSuccess={handleLoginSuccess} />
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
              <h1 className="auth-title">ОлимпХимия</h1>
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

  return (
    <div className="app-viewport">
      <div
        className={`phone-shell ${activeTab === "admin" && isAdmin ? "is-admin-wide" : ""}`}
        data-section={activeSection.id}
      >
        {activeTab === "path" && nextSection && (
          <SectionHeader
            headerTitle={activeSection.headerTitle}
            nextSectionName={nextSection.shortName}
            progressPct={sectionProgressPct}
            onOpenPicker={() => setSheetOpen(true)}
            onNextSection={() => handleStepSection(1)}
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

        <main className="main-scroll" ref={scrollHostRef}>
          {activeTab === "path" && (
            <WindingPath
              trackId={activeTrack.id}
              sectionId={activeSection.id}
              lessons={activeSection.lessons}
              completedSteps={state.completedSteps}
              gradeFilter={gradeFilter}
              allowedGrades={userAccess.allowedGrades}
              onChangeGradeFilter={setGradeFilter}
              onSelectLesson={(lesson) => void handleOpenLesson(lesson)}
              onSwipeNext={() => handleStepSection(1)}
              onSwipePrev={() => handleStepSection(-1)}
              scrollHostRef={scrollHostRef}
            />
          )}

          {activeTab === "bank" && (
            <ProblemBank
              accessKey={session.code}
              problems={catalog.problemBank ?? []}
              solvedIds={state.solvedBankIds ?? []}
              solvedRealIds={state.solvedRealIds ?? []}
              totalRealFallback={catalog.realProblemsCount || catalog.totalValidProblems || 773}
              loadingQuickId={loadingQuickId}
              access={userAccess}
              onOpenProblem={(pb) => void handleOpenBankProblem(pb)}
              onToggleRealSolved={handleToggleRealSolved}
              onActivityChange={setBankActivityLabel}
              onOpenChat={() => setChatOpen(true)}
              chatUnreadCount={unreadUserChats}
              onDeviceRevoked={handleLogout}
            />
          )}

          {activeTab === "traps" && (
            trapsLoading ? (
              <div className="tab-content-pad">
                <div className="editor-empty">Загрузка колоды ловушек жюри…</div>
              </div>
            ) : (
              <TrapsDeck
                traps={traps ?? []}
                masteredTraps={state.masteredTraps}
                hasAccess={userAccess.trapsAccess}
                onToggleMastered={handleToggleTrap}
              />
            )
          )}

          {activeTab === "progress" && (
            <ProgressView
              session={session}
              access={userAccess}
              tracks={catalog.tracks}
              activeTrack={activeTrack}
              completedSteps={state.completedSteps}
              masteredCount={state.masteredTraps.length}
              totalTraps={traps?.length ?? catalog.trapsCount ?? 0}
              solvedQuickCount={(state.solvedBankIds ?? []).length}
              totalQuickCount={(catalog.problemBank ?? []).length}
              solvedRealCount={(state.solvedRealIds ?? []).length}
              totalRealCount={catalog.realProblemsCount || catalog.totalValidProblems || 773}
              onSelectTrack={handleSelectTrack}
              onJumpSection={handleSelectSection}
              onResetProgress={handleReset}
              onLogout={handleLogout}
            />
          )}

          {activeTab === "admin" && isAdmin && (
            adminCurriculum ? (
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
                onPreviewLesson={(les) => setPreviewLesson(les)}
              />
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
            className={`nav-item ${activeTab === "traps" ? "is-active" : ""}`}
            data-testid="nav-traps"
            onClick={() => switchTab("traps")}
          >
            <AlertTriangle size={19} strokeWidth={2.4} />
            <span>Ловушки</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === "progress" ? "is-active" : ""}`}
            data-testid="nav-progress"
            onClick={() => switchTab("progress")}
          >
            <Award size={19} strokeWidth={2.4} />
            <span>Прогресс</span>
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

        {loadingLessonId && !modalLesson && (
          <div className="content-loading-overlay" role="status">
            <div className="content-loading-pill">Загрузка модуля…</div>
          </div>
        )}

        {modalLesson && (
          <LessonModal
            lesson={modalLesson}
            initialCompletedSteps={modalCompletedSteps}
            previewMode={Boolean(previewLesson)}
            onCompleteStep={handleCompleteStep}
            onCompleteAllSteps={handleCompleteAllSteps}
            onStepChange={setActiveStepInfo}
            onOpenChat={() => setChatOpen(true)}
            chatUnreadCount={unreadUserChats}
            onClose={() => {
              setPreviewLesson(null);
              setActiveBankProblem(null);
              setActiveLesson(null);
            }}
          />
        )}

        {sheetOpen && (
          <TrackSheet
            tracks={catalog.tracks}
            activeTrack={activeTrack}
            activeSectionId={activeSection.id}
            completedSteps={state.completedSteps}
            allowedTrackIds={userAccess.allowedTracks}
            onSelectTrack={handleSelectTrack}
            onSelectSection={handleSelectSection}
            onClose={() => setSheetOpen(false)}
          />
        )}

        {canUseChat && (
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
        )}

        <AppUpdateBanner />
      </div>
    </div>
  );
}
