import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  Eye,
  Lightbulb,
  LogIn,
  MessageCircle,
  Navigation,
  RefreshCw,
  Search,
  Trophy,
  Users,
  XCircle,
} from "lucide-react";
import { fetchAdminMonitoring, fetchRealProblemById } from "../api";
import {
  ActivityEventRecord,
  AdminMonitoringPayload,
  BankProblem,
  CurriculumDataset,
  Lesson,
  MonitoringStudentRecord,
  RealProblem,
} from "../types";
import { RealProblemModal } from "./RealProblemModal";

interface StudentMonitorProps {
  accessKey: string;
  curriculum: CurriculumDataset;
  initialKeyFilter?: string;
  onPreviewLesson: (lesson: Lesson, stepIndex?: number) => void;
  onOpenChatForCode?: (code: string) => void;
}

type ResolvedTarget =
  | { kind: "lesson"; lesson: Lesson; stepIndex?: number; label: string }
  | { kind: "quick"; problem: BankProblem; label: string }
  | { kind: "real"; realProblemId: number; label: string };

interface SectionProgressItem {
  key: string;
  trackId: string;
  trackTitle: string;
  sectionId: string;
  headerTitle: string;
  doneSteps: number;
  totalSteps: number;
  pct: number;
  completedModules: number;
  totalModules: number;
}

interface TrackProgressItem {
  trackId: string;
  title: string;
  shortSuffix: string;
  doneSteps: number;
  totalSteps: number;
  pct: number;
  completedModules: number;
  totalModules: number;
  sections: SectionProgressItem[];
}

interface StudentProgressBreakdown {
  overall: {
    doneSteps: number;
    totalSteps: number;
    pct: number;
    completedModules: number;
    totalModules: number;
    isEstimated: boolean;
  };
  tracks: TrackProgressItem[];
  allSections: SectionProgressItem[];
  activeSections: SectionProgressItem[];
}

const KNOWN_SECTION_IDS = new Set([
  "general",
  "inorganic",
  "physical",
  "organic",
  "analytical",
  "biochem_polymers",
]);

function sectionColorClass(sectionId: string): string {
  return KNOWN_SECTION_IDS.has(sectionId) ? `is-sec-${sectionId}` : "is-sec-default";
}

function computeStudentProgress(
  st: MonitoringStudentRecord,
  curriculum: CurriculumDataset
): StudentProgressBreakdown {
  const doneByLesson = new Map<string, number>();
  const progressTrackIds = new Set<string>();
  for (const m of st.modules) {
    doneByLesson.set(m.lessonId, m.doneSteps);
    if (m.doneSteps > 0 && m.trackId) {
      progressTrackIds.add(m.trackId);
    }
  }

  const allowedList = Array.isArray(st.allowedTracks) ? st.allowedTracks.filter(Boolean) : [];
  const allowedSet = allowedList.length > 0 ? new Set(allowedList) : null;
  const allTracks = curriculum.tracks || [];
  const includedTracks = allowedSet
    ? allTracks.filter((tr) => allowedSet.has(tr.id) || progressTrackIds.has(tr.id))
    : allTracks;
  const tracksToUse = includedTracks.length > 0 ? includedTracks : allTracks;

  const tracks: TrackProgressItem[] = [];
  const allSections: SectionProgressItem[] = [];
  let overallDoneSteps = 0;
  let overallTotalSteps = 0;
  let overallCompletedModules = 0;
  let overallTotalModules = 0;

  for (const tr of tracksToUse) {
    let trDone = 0;
    let trTotal = 0;
    let trCompletedMods = 0;
    let trTotalMods = 0;
    const trSections: SectionProgressItem[] = [];

    for (const sec of tr.sections || []) {
      const lessons = sec.lessons || [];
      let secDone = 0;
      let secTotal = 0;
      let secCompletedMods = 0;

      for (const l of lessons) {
        const len = Math.max(1, l.steps.length || l.stepCount || 1);
        const done = Math.min(len, Math.max(0, doneByLesson.get(l.id) ?? 0));
        secTotal += len;
        secDone += done;
        if (done >= len) secCompletedMods += 1;
      }

      const secPct = secTotal > 0 ? Math.round((secDone / secTotal) * 100) : 0;
      const item: SectionProgressItem = {
        key: `${tr.id}:${sec.id}`,
        trackId: tr.id,
        trackTitle: tr.shortSuffix || tr.title || tr.id,
        sectionId: sec.id,
        headerTitle: sec.headerTitle || sec.shortName || sec.fullName || sec.id,
        doneSteps: secDone,
        totalSteps: secTotal,
        pct: secPct,
        completedModules: secCompletedMods,
        totalModules: lessons.length,
      };
      trSections.push(item);
      allSections.push(item);

      trDone += secDone;
      trTotal += secTotal;
      trCompletedMods += secCompletedMods;
      trTotalMods += lessons.length;
    }

    tracks.push({
      trackId: tr.id,
      title: tr.title || tr.shortSuffix || tr.id,
      shortSuffix: tr.shortSuffix || tr.title || tr.id,
      doneSteps: trDone,
      totalSteps: trTotal,
      pct: trTotal > 0 ? Math.round((trDone / trTotal) * 100) : 0,
      completedModules: trCompletedMods,
      totalModules: trTotalMods,
      sections: trSections,
    });

    overallDoneSteps += trDone;
    overallTotalSteps += trTotal;
    overallCompletedModules += trCompletedMods;
    overallTotalModules += trTotalMods;
  }

  let isEstimated = false;
  if (st.modules.length === 0 && st.progressSummary.completedSteps > 0) {
    overallDoneSteps = Math.min(overallTotalSteps, st.progressSummary.completedSteps);
    overallCompletedModules = Math.min(overallTotalModules, st.progressSummary.completedLessons);
    isEstimated = true;
  }

  const overallPct =
    overallTotalSteps > 0 ? Math.round((overallDoneSteps / overallTotalSteps) * 100) : 0;

  const activeSections = allSections
    .filter((s) => s.doneSteps > 0)
    .sort((a, b) => b.pct - a.pct || b.doneSteps - a.doneSteps);

  return {
    overall: {
      doneSteps: overallDoneSteps,
      totalSteps: overallTotalSteps,
      pct: overallPct,
      completedModules: overallCompletedModules,
      totalModules: overallTotalModules,
      isEstimated,
    },
    tracks,
    allSections,
    activeSections,
  };
}

function normTitle(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

function wrapBankProblemAsLesson(pb: BankProblem): Lesson | null {
  if (!pb.step) return null;
  return {
    id: `bank:${pb.id}`,
    index: 1,
    title: pb.title,
    subtitle: "Задача из банка",
    problemCount: 1,
    frequencyPct: 0,
    avgDifficulty: pb.difficulty,
    steps: [pb.step],
  };
}

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "не заходил(а)";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "недавно";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "только что";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} мин назад`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} ч назад`;
  return new Date(ts).toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatEventTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function eventMeta(type: string): { label: string; tone: string; Icon: typeof Activity } {
  switch (type) {
    case "lesson_done":
      return { label: "Модуль пройден", tone: "ok", Icon: Trophy };
    case "step_done":
      return { label: "Шаг выполнен", tone: "ok", Icon: CheckCircle2 };
    case "quick_solved":
      return { label: "Быстрая решена", tone: "ok", Icon: Trophy };
    case "real_solved":
      return { label: "Реальная решена", tone: "ok", Icon: Trophy };
    case "answer_wrong":
      return { label: "Ошибка", tone: "err", Icon: XCircle };
    case "answer_revealed":
      return { label: "Открыл(а) ответ", tone: "warn", Icon: Eye };
    case "hint_used":
      return { label: "Подсказка", tone: "info", Icon: Lightbulb };
    case "lesson_open":
      return { label: "Открыт модуль", tone: "blue", Icon: BookOpen };
    case "quick_open":
      return { label: "Открыта быстрая", tone: "blue", Icon: BookOpen };
    case "real_open":
      return { label: "Открыта реальная", tone: "blue", Icon: BookOpen };
    case "chat_msg":
      return { label: "Чат с ИИ", tone: "purple", Icon: MessageCircle };
    case "login":
      return { label: "Вход", tone: "neutral", Icon: LogIn };
    default:
      return { label: "Переход", tone: "neutral", Icon: Navigation };
  }
}

export function StudentMonitor({
  accessKey,
  curriculum,
  initialKeyFilter = "",
  onPreviewLesson,
  onOpenChatForCode,
}: StudentMonitorProps) {
  const [data, setData] = useState<AdminMonitoringPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loadingRealId, setLoadingRealId] = useState<number | null>(null);
  const [activeRealProblem, setActiveRealProblem] = useState<RealProblem | null>(null);

  const [keyFilter, setKeyFilter] = useState<string>(initialKeyFilter);
  const [hideAdmins, setHideAdmins] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<"all" | "online" | "today">("all");
  const [search, setSearch] = useState<string>("");
  const [view, setView] = useState<"students" | "feed">("students");
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [dossierTab, setDossierTab] = useState<"modules" | "tasks" | "history">("modules");
  const [showAllSections, setShowAllSections] = useState<boolean>(false);
  const [sectionFilterKey, setSectionFilterKey] = useState<string | null>(null);

  useEffect(() => {
    setShowAllSections(false);
    setSectionFilterKey(null);
  }, [selectedKey]);

  const indexes = useMemo(() => {
    const lessonById = new Map<string, Lesson>();
    const lessonByNormTitle = new Map<string, Lesson>();
    const allLessons: { norm: string; lesson: Lesson }[] = [];
    for (const tr of curriculum.tracks || []) {
      for (const sec of tr.sections || []) {
        for (const les of sec.lessons || []) {
          lessonById.set(les.id, les);
          const n = normTitle(les.title);
          if (!lessonByNormTitle.has(n)) lessonByNormTitle.set(n, les);
          allLessons.push({ norm: n, lesson: les });
        }
      }
    }
    const bankById = new Map<string, BankProblem>();
    const bankByNormTitle = new Map<string, BankProblem>();
    const allBank: { norm: string; problem: BankProblem }[] = [];
    for (const pb of curriculum.problemBank || []) {
      bankById.set(pb.id, pb);
      const n = normTitle(pb.title);
      if (!bankByNormTitle.has(n)) bankByNormTitle.set(n, pb);
      allBank.push({ norm: n, problem: pb });
    }
    return { lessonById, lessonByNormTitle, allLessons, bankById, bankByNormTitle, allBank };
  }, [curriculum]);

  const findLessonByTitle = useCallback(
    (rawTitle: string): Lesson | null => {
      const n = normTitle(rawTitle.replace(/…$/, ""));
      if (!n) return null;
      const exact = indexes.lessonByNormTitle.get(n);
      if (exact) return exact;
      if (n.length >= 6) {
        const hit = indexes.allLessons.find((x) => x.norm.startsWith(n) || n.startsWith(x.norm));
        if (hit) return hit.lesson;
      }
      return null;
    },
    [indexes]
  );

  const findBankByTitle = useCallback(
    (rawTitle: string): BankProblem | null => {
      const n = normTitle(rawTitle.replace(/…$/, ""));
      if (!n) return null;
      const exact = indexes.bankByNormTitle.get(n);
      if (exact) return exact;
      if (n.length >= 6) {
        const hit = indexes.allBank.find((x) => x.norm.startsWith(n) || n.startsWith(x.norm));
        if (hit) return hit.problem;
      }
      return null;
    },
    [indexes]
  );

  const resolveFromText = useCallback(
    (rawText: string, evType?: string): ResolvedTarget | null => {
      const raw = (rawText || "").trim();
      if (!raw) return null;

      // Unwrap "Чат (...)" wrapper if present
      const chatMatch = raw.match(/^Чат\s*\((.+)\)$/i);
      const text = chatMatch ? chatMatch[1].trim() : raw;

      const realMatch = text.match(/^Реальная\s*#(\d+)/i) || text.match(/^#(\d+)\s*·/);
      if (realMatch) {
        const rid = Number(realMatch[1]);
        if (rid > 0) return { kind: "real", realProblemId: rid, label: `Открыть #${rid}` };
      }

      const quickMatch = text.match(/^Быстрая задача:\s*(.+)$/i);
      if (quickMatch) {
        const pb = findBankByTitle(quickMatch[1]);
        if (pb && pb.step) return { kind: "quick", problem: pb, label: "Открыть задачу" };
      }

      const modMatch = text.match(/^(?:Модуль|Предпросмотр):\s*(.+?)(?:\s*·\s*Шаг\s*(\d+)(?:\/\d+)?.*)?$/i);
      if (modMatch) {
        const les = findLessonByTitle(modMatch[1]);
        if (les) {
          const stepNum = modMatch[2] ? Number(modMatch[2]) : undefined;
          const stepIdx =
            stepNum && Number.isFinite(stepNum) && stepNum >= 1 ? stepNum - 1 : undefined;
          return {
            kind: "lesson",
            lesson: les,
            stepIndex: stepIdx,
            label: stepIdx !== undefined ? `Открыть шаг ${stepIdx + 1}` : "Открыть модуль",
          };
        }
      }

      if (evType === "lesson_open") {
        const les = findLessonByTitle(text);
        if (les) return { kind: "lesson", lesson: les, label: "Открыть модуль" };
      }

      if (evType === "quick_open") {
        const pb = findBankByTitle(text);
        if (pb && pb.step) return { kind: "quick", problem: pb, label: "Открыть задачу" };
      }

      return null;
    },
    [findLessonByTitle, findBankByTitle]
  );

  const resolveEventTarget = useCallback(
    (ev: ActivityEventRecord): ResolvedTarget | null => {
      if (ev.lessonId) {
        const les = indexes.lessonById.get(ev.lessonId);
        if (les) {
          let stepIdx = ev.stepIndex;
          if (stepIdx === undefined && ev.detail) {
            const sm = ev.detail.match(/Шаг\s*(\d+)/i);
            if (sm) stepIdx = Math.max(0, Number(sm[1]) - 1);
          }
          return {
            kind: "lesson",
            lesson: les,
            stepIndex: stepIdx,
            label: stepIdx !== undefined ? `Открыть шаг ${stepIdx + 1}` : "Открыть модуль",
          };
        }
      }
      if (ev.problemId) {
        const pb = indexes.bankById.get(ev.problemId);
        if (pb && pb.step) return { kind: "quick", problem: pb, label: "Открыть задачу" };
      }
      if (ev.realProblemId) {
        return {
          kind: "real",
          realProblemId: ev.realProblemId,
          label: `Открыть #${ev.realProblemId}`,
        };
      }
      const fromTitle = resolveFromText(ev.title, ev.type);
      if (fromTitle && fromTitle.kind === "lesson" && fromTitle.stepIndex === undefined && ev.detail) {
        const sm = ev.detail.match(/Шаг\s*(\d+)/i);
        if (sm) {
          const idx = Math.max(0, Number(sm[1]) - 1);
          return { ...fromTitle, stepIndex: idx, label: `Открыть шаг ${idx + 1}` };
        }
      }
      return fromTitle;
    },
    [indexes, resolveFromText]
  );

  const openTarget = useCallback(
    async (target: ResolvedTarget) => {
      setActionError(null);
      if (target.kind === "lesson") {
        onPreviewLesson(target.lesson, target.stepIndex ?? 0);
        return;
      }
      if (target.kind === "quick") {
        const wrapped = wrapBankProblemAsLesson(target.problem);
        if (!wrapped) {
          setActionError("У этой задачи нет содержимого для предпросмотра");
          return;
        }
        onPreviewLesson(wrapped, 0);
        return;
      }
      setLoadingRealId(target.realProblemId);
      try {
        const full = await fetchRealProblemById(accessKey, target.realProblemId);
        setActiveRealProblem(full);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : "Не удалось открыть реальную задачу");
      } finally {
        setLoadingRealId(null);
      }
    },
    [accessKey, onPreviewLesson]
  );

  useEffect(() => {
    setKeyFilter(initialKeyFilter);
    setSelectedKey(null);
  }, [initialKeyFilter]);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await fetchAdminMonitoring(accessKey, {
          code: keyFilter || undefined,
          includeAdmins: !hideAdmins,
          limit: 200,
        });
        setData(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Не удалось загрузить статистику");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [accessKey, keyFilter, hideAdmins]
  );

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void loadData(true);
      }
    }, 10000);
    return () => window.clearInterval(id);
  }, [autoRefresh, loadData]);

  const filteredStudents = useMemo(() => {
    const list = data?.students ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((st) => {
      if (statusFilter === "online" && !st.isOnline) return false;
      if (statusFilter === "today" && !st.activeToday) return false;
      if (q) {
        const hay = `${st.displayName} ${st.code} ${st.keyLabel} ${st.ip} ${st.deviceLabel} ${st.currentActivity}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data?.students, statusFilter, search]);

  const filteredFeed = useMemo(() => {
    const list = data?.liveFeed ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((ev) => {
      const hay = `${ev.displayName ?? ""} ${ev.code ?? ""} ${ev.title} ${ev.detail ?? ""} ${ev.ip ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [data?.liveFeed, search]);

  const selectedStudent = useMemo<MonitoringStudentRecord | null>(() => {
    if (!selectedKey || !data?.students) return null;
    return data.students.find((s) => `${s.code}::${s.deviceId}` === selectedKey) ?? null;
  }, [selectedKey, data?.students]);

  const progressByStudent = useMemo(() => {
    const map = new Map<string, StudentProgressBreakdown>();
    for (const st of data?.students ?? []) {
      map.set(`${st.code}::${st.deviceId}`, computeStudentProgress(st, curriculum));
    }
    return map;
  }, [data?.students, curriculum]);

  const openStudentFromEvent = (ev: ActivityEventRecord) => {
    if (!ev.code || !ev.deviceId) return;
    setSelectedKey(`${ev.code}::${ev.deviceId}`);
    setDossierTab("history");
  };

  const renderEventRow = (ev: ActivityEventRecord, showActor: boolean, fallbackCode?: string) => {
    const meta = eventMeta(ev.type);
    const Icon = meta.Icon;
    const target = resolveEventTarget(ev);
    const targetCode = ev.code || fallbackCode;
    const isChat = ev.type === "chat_msg";

    return (
      <div key={ev.id} className="mon-ev-row">
        <span className={`mon-ev-icon is-${meta.tone}`}>
          <Icon size={13} />
        </span>
        <div className="mon-ev-body">
          <div className="mon-ev-top">
            {showActor ? (
              <button
                type="button"
                className="mon-ev-actor"
                onClick={() => openStudentFromEvent(ev)}
              >
                {ev.displayName || ev.code}
              </button>
            ) : (
              <span className="mon-ev-label">{meta.label}</span>
            )}
            <span className="mon-ev-time">{formatEventTime(ev.at)}</span>
          </div>
          {showActor && (
            <div className="mon-ev-meta-line">
              <span className="mon-ev-label">{meta.label}</span>
              {ev.code && <span className="mon-ev-code">{ev.code}</span>}
            </div>
          )}

          {target && !isChat ? (
            <button
              type="button"
              className="mon-ev-title-btn"
              onClick={() => void openTarget(target)}
            >
              <span>{ev.title}</span>
              <ExternalLink size={12} className="mon-ev-ext-icon" />
            </button>
          ) : (
            <div className="mon-ev-title">{ev.title}</div>
          )}

          {ev.detail && <div className="mon-ev-detail">{ev.detail}</div>}

          {(isChat || target) && (
            <div className="mon-ev-actions">
              {target && (
                <button
                  type="button"
                  className="mon-open-pill"
                  onClick={() => void openTarget(target)}
                >
                  <ExternalLink size={11} />
                  <span>{target.label}</span>
                </button>
              )}
              {isChat && targetCode && onOpenChatForCode && (
                <button
                  type="button"
                  className="mon-open-pill is-chat"
                  onClick={() => onOpenChatForCode(targetCode)}
                >
                  <MessageCircle size={11} />
                  <span>Открыть чат</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="mon-wrap" data-testid="student-monitor">
      {actionError && <div className="auth-error">{actionError}</div>}

      {selectedStudent ? (
        (() => {
          const st = selectedStudent;
          const studentId = `${st.code}::${st.deviceId}`;
          const pb =
            progressByStudent.get(studentId) ?? computeStudentProgress(st, curriculum);
          const totalTasks = st.solvedQuickList.length + st.solvedRealList.length;
          const liveTarget = resolveFromText(st.currentActivity);
          const activeSecFilter = sectionFilterKey
            ? pb.allSections.find((s) => s.key === sectionFilterKey) ?? null
            : null;
          const sectionsToShow =
            showAllSections || pb.activeSections.length === 0 ? pb.allSections : pb.activeSections;
          const visibleModules = activeSecFilter
            ? st.modules.filter(
                (m) =>
                  m.trackId === activeSecFilter.trackId &&
                  m.sectionId === activeSecFilter.sectionId
              )
            : st.modules;

          return (
            <div className="mon-wrap" data-testid="student-dossier">
              <div className="mon-dossier-top">
                <button
                  type="button"
                  className="mini-chip-btn"
                  onClick={() => setSelectedKey(null)}
                >
                  <ArrowLeft size={14} />
                  <span>К списку учеников</span>
                </button>
                <button
                  type="button"
                  className="mini-chip-btn"
                  onClick={() => void loadData(true)}
                  title="Обновить"
                >
                  <RefreshCw size={13} />
                  <span>Обновить</span>
                </button>
              </div>

              <div className="ed-card mon-dossier-head">
                <div className="mon-student-top">
                  <div className="mon-student-name-row">
                    <span className={`km-online-dot ${st.isOnline ? "is-live" : ""}`} />
                    <span className="mon-dossier-name">{st.displayName}</span>
                  </div>
                  <span className={`mon-status-pill ${st.isOnline ? "is-live" : ""}`}>
                    {st.isOnline ? "Онлайн" : formatRelativeTime(st.lastSeenAt)}
                  </span>
                </div>

                <div className="mon-chip-row">
                  <span className="km-device-chip">{st.code}</span>
                  {st.keyLabel && <span className="km-device-chip">{st.keyLabel}</span>}
                  {st.deviceLabel && <span className="km-device-chip">{st.deviceLabel}</span>}
                  {st.ip && <span className="km-device-chip">{st.ip}</span>}
                </div>

                {st.currentActivity &&
                  (liveTarget ? (
                    <button
                      type="button"
                      className="mon-live-line mon-clickable"
                      onClick={() => void openTarget(liveTarget)}
                    >
                      <Activity size={13} />
                      <span className="mon-live-line-text">
                        {st.isOnline ? "Сейчас: " : "Последнее: "}
                        <strong>{st.currentActivity}</strong>
                      </span>
                      <ChevronRight size={14} className="mon-row-chevron" />
                    </button>
                  ) : (
                    <div className="mon-live-line">
                      <Activity size={13} />
                      <span>
                        {st.isOnline ? "Сейчас: " : "Последнее: "}
                        <strong>{st.currentActivity}</strong>
                      </span>
                    </div>
                  ))}

                <div className="mon-overall-box">
                  <div className="mon-overall-top">
                    <span className="mon-overall-label">Общий прогресс по курсу</span>
                    <span className="mon-overall-pct">
                      {pb.overall.isEstimated ? "~" : ""}
                      {pb.overall.pct}%
                    </span>
                  </div>
                  <div className="mon-bar is-lg">
                    <div
                      className={`mon-bar-fill ${pb.overall.pct >= 100 ? "is-done" : ""}`}
                      style={{ width: `${pb.overall.pct}%` }}
                    />
                  </div>
                  <div className="mon-overall-sub">
                    {pb.overall.doneSteps} из {pb.overall.totalSteps} шагов ·{" "}
                    {pb.overall.completedModules} из {pb.overall.totalModules} модулей
                    {pb.overall.isEstimated ? " (оценка по общему счётчику)" : ""}
                  </div>
                  {pb.tracks.length > 1 && (
                    <div className="mon-track-pills">
                      {pb.tracks.map((tr) => (
                        <span
                          key={tr.trackId}
                          className={`mon-track-pill ${tr.pct > 0 ? "is-active" : ""}`}
                        >
                          {tr.title}: <b>{tr.pct}%</b>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mon-mini-stats">
                  <div className="mon-mini-stat">
                    <strong>
                      {pb.overall.completedModules}/{pb.overall.totalModules}
                    </strong>
                    <span>модулей</span>
                  </div>
                  <div className="mon-mini-stat">
                    <strong>{st.progressSummary.completedSteps}</strong>
                    <span>шагов</span>
                  </div>
                  <div className="mon-mini-stat">
                    <strong>{st.progressSummary.solvedQuick}</strong>
                    <span>быстрых</span>
                  </div>
                  <div className="mon-mini-stat">
                    <strong>{st.progressSummary.solvedReal}</strong>
                    <span>реальных</span>
                  </div>
                </div>

                <div className="mon-meta-dates">
                  {st.firstSeenAt && <span>Первый вход: {formatEventTime(st.firstSeenAt)}</span>}
                  <span>Действий сегодня: {st.todayActions}</span>
                </div>
              </div>

              <div className="mon-subtabs">
                <button
                  type="button"
                  className={`mon-subtab ${dossierTab === "modules" ? "is-active" : ""}`}
                  onClick={() => setDossierTab("modules")}
                >
                  Модули ({st.modules.length})
                </button>
                <button
                  type="button"
                  className={`mon-subtab ${dossierTab === "tasks" ? "is-active" : ""}`}
                  onClick={() => setDossierTab("tasks")}
                >
                  Задачи ({totalTasks})
                </button>
                <button
                  type="button"
                  className={`mon-subtab ${dossierTab === "history" ? "is-active" : ""}`}
                  onClick={() => setDossierTab("history")}
                >
                  История ({st.recentEvents.length})
                </button>
              </div>

              {dossierTab === "modules" && (
                <div className="mon-tasks-wrap">
                  {pb.allSections.length > 0 && (
                    <div className="ed-card mon-list-card">
                      <div className="mon-sec-head-row">
                        <span className="mon-section-label">Прогресс по разделам</span>
                        {pb.activeSections.length > 0 &&
                          pb.activeSections.length < pb.allSections.length && (
                            <button
                              type="button"
                              className="mini-chip-btn"
                              onClick={() => setShowAllSections((v) => !v)}
                            >
                              {showAllSections
                                ? "Только начатые"
                                : `Все разделы (${pb.allSections.length})`}
                            </button>
                          )}
                      </div>
                      <div className="mon-sec-list">
                        {sectionsToShow.map((sec) => {
                          const isSelected = sectionFilterKey === sec.key;
                          return (
                            <button
                              key={sec.key}
                              type="button"
                              className={`mon-sec-card ${sectionColorClass(sec.sectionId)} ${
                                isSelected ? "is-selected" : ""
                              }`}
                              onClick={() =>
                                setSectionFilterKey((curr) => (curr === sec.key ? null : sec.key))
                              }
                            >
                              <div className="mon-sec-card-top">
                                <span className="mon-sec-card-title">
                                  <span className="mon-sec-dot" />
                                  <span className="mon-sec-card-name">{sec.headerTitle}</span>
                                </span>
                                <span className="mon-sec-card-pct">{sec.pct}%</span>
                              </div>
                              <div className="mon-sec-bar">
                                <div
                                  className="mon-sec-bar-fill"
                                  style={{ width: `${sec.pct}%` }}
                                />
                              </div>
                              <div className="mon-sec-card-sub">
                                {sec.doneSteps} из {sec.totalSteps} шагов · пройдено модулей:{" "}
                                {sec.completedModules} из {sec.totalModules}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="ed-card mon-list-card">
                    <div className="mon-sec-head-row">
                      <span className="mon-section-label">
                        {activeSecFilter
                          ? `${activeSecFilter.headerTitle} (${visibleModules.length})`
                          : `Начатые и пройденные модули (${visibleModules.length})`}
                      </span>
                      {activeSecFilter && (
                        <button
                          type="button"
                          className="mini-chip-btn"
                          onClick={() => setSectionFilterKey(null)}
                        >
                          Сбросить фильтр
                        </button>
                      )}
                    </div>

                    {visibleModules.length === 0 ? (
                      <div className="editor-empty">
                        {activeSecFilter
                          ? "В этом разделе пока нет начатых модулей."
                          : "Пока нет детальных данных по модулям. Они появятся, как только ученик обновит страницу/приложение и откроет или пройдёт любой шаг."}
                      </div>
                    ) : (
                      <div className="mon-mod-list">
                        {visibleModules.map((m) => {
                          const les = indexes.lessonById.get(m.lessonId);
                          const nextStep = m.isCompleted ? 0 : Math.max(0, m.doneSteps);
                          const secCls = sectionColorClass(m.sectionId);
                          const inner = (
                            <>
                              <div className="mon-mod-top">
                                <span className="mon-mod-title">{m.title}</span>
                                <span
                                  className={`mon-mod-badge ${m.isCompleted ? "is-done" : ""}`}
                                >
                                  {m.isCompleted ? "Пройден · 100%" : `${m.pct}%`}
                                </span>
                              </div>
                              <div className={`mon-mod-meta ${secCls}`}>
                                <span className="mon-sec-dot" />
                                <span>
                                  {[m.trackTitle, m.sectionName].filter(Boolean).join(" · ")} ·{" "}
                                  {m.doneSteps} из {m.totalSteps} шагов
                                </span>
                              </div>
                              <div className={`mon-sec-bar ${secCls}`}>
                                <div
                                  className={`mon-sec-bar-fill ${m.isCompleted ? "is-done" : ""}`}
                                  style={{ width: `${m.pct}%` }}
                                />
                              </div>
                            </>
                          );
                          return les ? (
                            <button
                              key={m.lessonId}
                              type="button"
                              className="mon-mod-row mon-clickable-row"
                              onClick={() => onPreviewLesson(les, nextStep)}
                            >
                              {inner}
                            </button>
                          ) : (
                            <div key={m.lessonId} className="mon-mod-row">
                              {inner}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {dossierTab === "tasks" && (
                <div className="mon-tasks-wrap">
                  <div className="ed-card mon-list-card">
                    <div className="mon-section-label">
                      Быстрые задачи ({st.solvedQuickList.length})
                    </div>
                    {st.solvedQuickList.length === 0 ? (
                      <div className="editor-empty">Нет решённых быстрых задач</div>
                    ) : (
                      <div className="mon-task-list">
                        {st.solvedQuickList.map((q) => {
                          const pb = indexes.bankById.get(q.id);
                          return pb && pb.step ? (
                            <button
                              key={q.id}
                              type="button"
                              className="mon-task-row mon-clickable-row"
                              onClick={() =>
                                void openTarget({ kind: "quick", problem: pb, label: q.title })
                              }
                            >
                              <CheckCircle2 size={14} className="mon-task-icon" />
                              <div className="mon-task-body">
                                <div className="mon-task-title">{q.title}</div>
                                <div className="mon-task-meta">
                                  {[q.section, q.difficulty > 0 ? `${q.difficulty}★` : ""]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </div>
                              </div>
                              <ChevronRight size={14} className="mon-row-chevron" />
                            </button>
                          ) : (
                            <div key={q.id} className="mon-task-row">
                              <CheckCircle2 size={14} className="mon-task-icon" />
                              <div className="mon-task-body">
                                <div className="mon-task-title">{q.title}</div>
                                <div className="mon-task-meta">
                                  {[q.section, q.difficulty > 0 ? `${q.difficulty}★` : ""]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="ed-card mon-list-card">
                    <div className="mon-section-label">
                      Реальные олимпиадные задачи ({st.solvedRealList.length})
                    </div>
                    {st.solvedRealList.length === 0 ? (
                      <div className="editor-empty">Нет отмеченных реальных задач</div>
                    ) : (
                      <div className="mon-task-list">
                        {st.solvedRealList.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            className="mon-task-row mon-clickable-row"
                            onClick={() =>
                              void openTarget({
                                kind: "real",
                                realProblemId: r.id,
                                label: `#${r.id}`,
                              })
                            }
                          >
                            <Trophy size={14} className="mon-task-icon" />
                            <div className="mon-task-body">
                              <div className="mon-task-title">
                                #{r.id} · {r.title}
                              </div>
                              <div className="mon-task-meta">
                                {[
                                  r.olympiad,
                                  r.year > 0 ? String(r.year) : "",
                                  r.grade > 0 ? `${r.grade} кл` : "",
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </div>
                            </div>
                            <ChevronRight size={14} className="mon-row-chevron" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {dossierTab === "history" && (
                <div className="ed-card mon-list-card">
                  {st.recentEvents.length === 0 ? (
                    <div className="editor-empty">События этого ученика ещё не записаны.</div>
                  ) : (
                    <div className="mon-timeline">
                      {st.recentEvents.map((ev) => renderEventRow(ev, false, st.code))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()
      ) : (
        <>
          <div className="mon-stats-grid">
            <div className="mon-stat-card">
              <div className="mon-stat-val is-live">{data?.summary.onlineStudents ?? "—"}</div>
              <div className="mon-stat-lbl">Онлайн</div>
            </div>
            <div className="mon-stat-card">
              <div className="mon-stat-val">{data?.summary.activeToday ?? "—"}</div>
              <div className="mon-stat-lbl">Сегодня</div>
            </div>
            <div className="mon-stat-card">
              <div className="mon-stat-val">{data?.summary.totalStudents ?? "—"}</div>
              <div className="mon-stat-lbl">Всего</div>
            </div>
            <div className="mon-stat-card">
              <div className="mon-stat-val">{data?.summary.eventsToday ?? "—"}</div>
              <div className="mon-stat-lbl">Событий</div>
            </div>
          </div>

          <div className="ed-card mon-controls">
            <div className="mon-controls-top">
              <div className="mon-view-switch">
                <button
                  type="button"
                  className={`mon-view-btn ${view === "students" ? "is-active" : ""}`}
                  onClick={() => setView("students")}
                >
                  <Users size={14} />
                  <span>Ученики ({filteredStudents.length})</span>
                </button>
                <button
                  type="button"
                  className={`mon-view-btn ${view === "feed" ? "is-active" : ""}`}
                  onClick={() => setView("feed")}
                >
                  <Activity size={14} />
                  <span>Лента ({filteredFeed.length})</span>
                </button>
              </div>
              <div className="mon-refresh-row">
                <button
                  type="button"
                  className={`mini-chip-btn ${autoRefresh ? "is-selected" : ""}`}
                  onClick={() => setAutoRefresh((v) => !v)}
                >
                  {autoRefresh ? "Авто 10с: ВКЛ" : "Авто 10с: ВЫКЛ"}
                </button>
                <button
                  type="button"
                  className="mini-chip-btn"
                  onClick={() => void loadData(false)}
                  title="Обновить сейчас"
                >
                  <RefreshCw size={13} />
                </button>
              </div>
            </div>

            <div className="mon-search-wrap">
              <Search size={14} className="mon-search-icon" />
              <input
                type="text"
                className="ed-input mon-search-input"
                placeholder="Поиск по имени, ключу, IP, модулю…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="mon-filter-row">
              <select
                className="ed-select mon-key-select"
                value={keyFilter}
                onChange={(e) => setKeyFilter(e.target.value)}
              >
                <option value="">Все ключи ({data?.keys.length ?? 0})</option>
                {(data?.keys ?? []).map((k) => (
                  <option key={k.code} value={k.code}>
                    {k.label || k.code} ({k.onlineCount}/{k.deviceCount}) — {k.code}
                  </option>
                ))}
              </select>
            </div>

            <div className="mon-chips-row">
              <button
                type="button"
                className={`mini-chip-btn ${statusFilter === "all" ? "is-selected" : ""}`}
                onClick={() => setStatusFilter("all")}
              >
                Все
              </button>
              <button
                type="button"
                className={`mini-chip-btn ${statusFilter === "online" ? "is-selected" : ""}`}
                onClick={() => setStatusFilter("online")}
              >
                Онлайн
              </button>
              <button
                type="button"
                className={`mini-chip-btn ${statusFilter === "today" ? "is-selected" : ""}`}
                onClick={() => setStatusFilter("today")}
              >
                За сегодня
              </button>
              <button
                type="button"
                className={`mini-chip-btn ${hideAdmins ? "is-selected" : ""}`}
                onClick={() => setHideAdmins((v) => !v)}
              >
                {hideAdmins ? "Без админов" : "С админами"}
              </button>
            </div>
          </div>

          {error && <div className="auth-error">{error}</div>}

          {loading && !data ? (
            <div className="editor-empty">Загрузка данных мониторинга…</div>
          ) : view === "students" ? (
            filteredStudents.length === 0 ? (
              <div className="editor-empty">По выбранным фильтрам ученики не найдены.</div>
            ) : (
              <div className="mon-student-list">
                {filteredStudents.map((st) => {
                  const sid = `${st.code}::${st.deviceId}`;
                  const pb = progressByStudent.get(sid) ?? computeStudentProgress(st, curriculum);
                  const shownChips = pb.activeSections.slice(0, 4);
                  const extraChips = Math.max(0, pb.activeSections.length - shownChips.length);
                  return (
                    <button
                      key={sid}
                      type="button"
                      className="mon-student-card"
                      onClick={() => {
                        setSelectedKey(sid);
                        setDossierTab("modules");
                      }}
                    >
                      <div className="mon-student-top">
                        <div className="mon-student-name-row">
                          <span className={`km-online-dot ${st.isOnline ? "is-live" : ""}`} />
                          <span className="mon-student-name">{st.displayName}</span>
                        </div>
                        <span className={`mon-status-pill ${st.isOnline ? "is-live" : ""}`}>
                          {st.isOnline ? "Онлайн" : formatRelativeTime(st.lastSeenAt)}
                        </span>
                      </div>

                      <div className="mon-chip-row">
                        <span className="km-device-chip">{st.code}</span>
                        {st.deviceLabel && <span className="km-device-chip">{st.deviceLabel}</span>}
                        {st.ip && <span className="km-device-chip">{st.ip}</span>}
                      </div>

                      {st.currentActivity && (
                        <div className="mon-student-act">
                          {st.isOnline ? "Сейчас: " : "Последнее: "}
                          <strong>{st.currentActivity}</strong>
                        </div>
                      )}

                      <div className="mon-card-progress">
                        <div className="mon-card-progress-row">
                          <span className="mon-card-progress-label">Общий прогресс</span>
                          <span className="mon-card-progress-pct">
                            {pb.overall.isEstimated ? "~" : ""}
                            {pb.overall.pct}%
                          </span>
                        </div>
                        <div className="mon-bar">
                          <div
                            className={`mon-bar-fill ${pb.overall.pct >= 100 ? "is-done" : ""}`}
                            style={{ width: `${pb.overall.pct}%` }}
                          />
                        </div>
                        {shownChips.length > 0 && (
                          <div className="mon-sec-chips">
                            {shownChips.map((sec) => (
                              <span
                                key={sec.key}
                                className={`mon-sec-chip ${sectionColorClass(sec.sectionId)}`}
                              >
                                <span className="mon-sec-dot" />
                                <span className="mon-sec-chip-name">{sec.headerTitle}</span>
                                <b>{sec.pct}%</b>
                              </span>
                            ))}
                            {extraChips > 0 && (
                              <span className="mon-sec-chip is-more">+{extraChips}</span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="mon-student-counters">
                        <span>
                          Модулей: <b>{st.progressSummary.completedLessons}</b>
                        </span>
                        <span>
                          Шагов: <b>{st.progressSummary.completedSteps}</b>
                        </span>
                        <span>
                          Быстрых: <b>{st.progressSummary.solvedQuick}</b>
                        </span>
                        <span>
                          Реальных: <b>{st.progressSummary.solvedReal}</b>
                        </span>
                        <span>
                          Сегодня: <b>{st.todayActions}</b>
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )
          ) : (
            <div className="ed-card mon-list-card">
              {filteredFeed.length === 0 ? (
                <div className="editor-empty">
                  Пока нет событий в ленте. Новые действия учеников появятся здесь автоматически.
                </div>
              ) : (
                <div className="mon-timeline">
                  {filteredFeed.map((ev) => renderEventRow(ev, true))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {loadingRealId !== null && (
        <div className="content-loading-overlay" role="status">
          <div className="content-loading-pill">Загрузка задачи #{loadingRealId}…</div>
        </div>
      )}

      {activeRealProblem && (
        <RealProblemModal
          problem={activeRealProblem}
          solved={false}
          hasPrev={false}
          hasNext={false}
          onPrev={() => {}}
          onNext={() => {}}
          onToggleSolved={() => {}}
          onClose={() => setActiveRealProblem(null)}
        />
      )}
    </div>
  );
}
