import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Calendar,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  DatabaseZap,
  ExternalLink,
  FileSpreadsheet,
  KeyRound,
  LayoutGrid,
  Library,
  MessageCircle,
  PencilLine,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Settings,
  Shield,
  Table2,
  Trophy,
  Upload,
  Users,
  X,
} from "lucide-react";
import {
  AuthSession,
  ControlCalendarConflict,
  ControlCalendarEvent,
  ControlImportBatch,
  ControlOverviewPayload,
  ControlScheduleMeta,
  ControlStudentDetailPayload,
  ControlStudentRow,
  ControlSystemHealthPayload,
  ControlTicket,
  CurriculumDataset,
  Lesson,
} from "../types";
import {
  actionAdminCalendarEvent,
  applyAdminCalendarImport,
  CalendarImportPlanResult,
  checkAdminSheetsSync,
  ControlApiError,
  createAdminCalendarEvent,
  fetchAdminCalendarEvents,
  fetchAdminOverview,
  fetchAdminStudentDetail,
  fetchAdminStudents,
  fetchAdminSystemHealth,
  fetchAdminTickets,
  previewAdminCalendarImport,
  replyAdminTicket,
  resolveAdminCalendarConflict,
  rollbackAdminCalendarBatch,
  updateAdminCalendarEvent,
  updateAdminTicket,
} from "./api";
import { ControlHeroArt } from "./ControlHeroArt";
import { EVENT_TYPE_COLORS, EVENT_TYPE_LABELS } from "./ics";

export type AdminControlTab = "overview" | "students" | "events" | "help" | "system";
export type LegacyToolTab = "monitor" | "courses" | "bank" | "keys" | "chats";

interface AdminControlViewProps {
  session: AuthSession;
  curriculum: CurriculumDataset;
  unreadAdminChats: number;
  activeTab: AdminControlTab;
  onChangeTab: (tab: AdminControlTab) => void;
  onReturnToApp: () => void;
  onPreviewLesson: (lesson: Lesson, stepIndex?: number) => void;
  onOpenLegacyTool: (tool: LegacyToolTab) => void;
  activeLegacyTool: LegacyToolTab | null;
  onCloseLegacyTool: () => void;
  legacyToolNode: ReactNode;
}

function formatDurationMin(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} мин`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h} ч ${m} м`;
}

function formatRel(iso: string | null | undefined): string {
  if (!iso) return "—";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "—";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "сейчас";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} мин`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} ч`;
  return new Date(ts).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
}

function EventTypeIcon({ type }: { type: number }) {
  if (type === 1) return <Clock3 size={20} strokeWidth={2.1} />;
  if (type === 2) return <Trophy size={20} strokeWidth={2.1} />;
  if (type === 3) return <BookOpen size={20} strokeWidth={2.1} />;
  return <PencilLine size={20} strokeWidth={2.1} />;
}

const ALL_GRADES = ["8", "9", "10", "11"];
const ALL_TRACKS = [
  { id: "zero_munic", label: "0 → Муник" },
  { id: "vsosh_re", label: "ВсОШ РЭ" },
  { id: "vsosh_ze", label: "ВсОШ ЗЭ" },
];

export function AdminControlView({
  session,
  curriculum,
  unreadAdminChats,
  activeTab,
  onChangeTab,
  onReturnToApp,
  onPreviewLesson,
  onOpenLegacyTool,
  activeLegacyTool,
  onCloseLegacyTool,
  legacyToolNode,
}: AdminControlViewProps) {
  const perms = useMemo(
    () =>
      session.permissions || {
        viewMonitoring: true,
        support: true,
        publishCalendar: true,
        manageOps: true,
        manageAccess: true,
      },
    [session.permissions]
  );

  const [toast, setToast] = useState<string | null>(null);
  const showToast = useCallback((m: string) => {
    setToast(m);
    window.setTimeout(() => setToast((c) => (c === m ? null : c)), 3000);
  }, []);

  // Overview state
  const [period, setPeriod] = useState<"today" | "7d" | "28d" | "custom">("7d");
  const [customFrom, setCustomFrom] = useState(() => new Date(Date.now() - 6 * 86400_000).toISOString().slice(0, 10));
  const [customTo, setCustomTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [overview, setOverview] = useState<ControlOverviewPayload | null>(null);
  const [ovLoading, setOvLoading] = useState(false);
  const [ovError, setOvError] = useState<string | null>(null);
  const [showOvTable, setShowOvTable] = useState(false);
  const [ovKpiDialog, setOvKpiDialog] = useState<"active" | "first" | "ai" | null>(null);

  // Students state
  const [stQuery, setStQuery] = useState("");
  const [stFilter, setStFilter] = useState<"all" | "online" | "errors">("all");
  const [stTrack, setStTrack] = useState("all");
  const [stSort, setStSort] = useState<"activity" | "progress" | "errors">("activity");
  const [stPage, setStPage] = useState(1);
  const [stData, setStData] = useState<{ total: number; items: ControlStudentRow[] }>({ total: 0, items: [] });
  const [stLoading, setStLoading] = useState(false);
  const [stError, setStError] = useState<string | null>(null);
  const [selectedStudent, setSelectedStudent] = useState<ControlStudentDetailPayload["student"] | null>(null);
  const [stDetailLoading, setStDetailLoading] = useState(false);

  // Events state
  const [evFilter, setEvFilter] = useState<"upcoming" | "review" | "draft" | "scheduled" | "published" | "archived">("upcoming");
  const [adminEvents, setAdminEvents] = useState<ControlCalendarEvent[]>([]);
  const [evScope, setEvScope] = useState<{ allSchool?: boolean; allowedGrades: string[]; allowedTracks: string[] }>({
    allSchool: true,
    allowedGrades: ALL_GRADES,
    allowedTracks: ALL_TRACKS.map((t) => t.id),
  });
  const [scheduleMeta, setScheduleMeta] = useState<ControlScheduleMeta | null>(null);
  const [importLog, setImportLog] = useState<ControlImportBatch[]>([]);
  const [conflicts, setConflicts] = useState<ControlCalendarConflict[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const [importPlan, setImportPlan] = useState<CalendarImportPlanResult | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importMsg, setImportMsg] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);
  const [uploadedPkg, setUploadedPkg] = useState<{ name: string; data: unknown } | null>(null);
  const [evLoading, setEvLoading] = useState(false);
  const [evError, setEvError] = useState<string | null>(null);
  const [evEditor, setEvEditor] = useState<{ mode: "new" | "edit"; target?: ControlCalendarEvent } | null>(null);
  const [evPreview, setEvPreview] = useState<{ event: ControlCalendarEvent; recipientCount: number } | null>(null);
  const [evConflict, setEvConflict] = useState<ControlCalendarEvent | null>(null);

  // Event form fields
  const [fTitle, setFTitle] = useState("");
  const [fType, setFType] = useState(0);
  const [fOlympiad, setFOlympiad] = useState("");
  const [fStage, setFStage] = useState("");
  const [fDate, setFDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fTime, setFTime] = useState("18:00");
  const [fAllDay, setFAllDay] = useState(false);
  const [fTz, setFTz] = useState("Asia/Yekaterinburg");
  const [fUrl, setFUrl] = useState("");
  const [fNote, setFNote] = useState("");
  const [fVerified, setFVerified] = useState(true);
  const [fAudAll, setFAudAll] = useState(true);
  const [fAudGrades, setFAudGrades] = useState<string[]>([...ALL_GRADES]);
  const [fAudTracks, setFAudTracks] = useState<string[]>(ALL_TRACKS.map((t) => t.id));
  const [fPublishMode, setFPublishMode] = useState<"draft" | "now" | "schedule">("now");
  const [fPublishAt, setFPublishAt] = useState("");
  const [fSigChange, setFSigChange] = useState(false);
  const [fError, setFError] = useState<string | null>(null);
  const [fSaving, setFSaving] = useState(false);

  // Tickets state
  const [ticketFilter, setTicketFilter] = useState<"all" | "new" | "in_progress" | "closed">("all");
  const [tickets, setTickets] = useState<ControlTicket[]>([]);
  const [tkLoading, setTkLoading] = useState(false);
  const [tkError, setTkError] = useState<string | null>(null);
  const [activeTicketCode, setActiveTicketCode] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [replySending, setReplySending] = useState(false);
  const lastReplyIdRef = useRef<string | null>(null);

  // System state
  const [sysHealth, setSysHealth] = useState<ControlSystemHealthPayload | null>(null);
  const [sysLoading, setSysLoading] = useState(false);
  const [sysError, setSysError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  // Map lessonId -> Lesson for preview links
  const lessonMap = useMemo(() => {
    const m = new Map<string, Lesson>();
    for (const tr of curriculum.tracks || []) {
      for (const sec of tr.sections || []) {
        for (const l of sec.lessons || []) m.set(l.id, l);
      }
    }
    return m;
  }, [curriculum]);

  const loadOverview = useCallback(async (silent = false) => {
    if (!perms.viewMonitoring) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    if (!silent) setOvLoading(true);
    setOvError(null);
    try {
      const res = await fetchAdminOverview(
        session.code,
        { period, from: period === "custom" ? customFrom : undefined, to: period === "custom" ? customTo : undefined },
        ctrl.signal
      );
      if (!ctrl.signal.aborted) setOverview(res);
    } catch (err) {
      if (!ctrl.signal.aborted) setOvError(err instanceof Error ? err.message : "Ошибка загрузки обзора");
    } finally {
      if (!ctrl.signal.aborted) setOvLoading(false);
    }
  }, [session.code, period, customFrom, customTo, perms.viewMonitoring]);

  const loadStudents = useCallback(async () => {
    if (!perms.viewMonitoring) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setStLoading(true);
    setStError(null);
    try {
      const res = await fetchAdminStudents(
        session.code,
        { q: stQuery, filter: stFilter, track: stTrack, sort: stSort, page: stPage, pageSize: 25 },
        ctrl.signal
      );
      if (!ctrl.signal.aborted) setStData({ total: res.total, items: res.items });
    } catch (err) {
      if (!ctrl.signal.aborted) setStError(err instanceof Error ? err.message : "Ошибка загрузки списка");
    } finally {
      if (!ctrl.signal.aborted) setStLoading(false);
    }
  }, [session.code, stQuery, stFilter, stTrack, stSort, stPage, perms.viewMonitoring]);

  const loadEvents = useCallback(async () => {
    if (!perms.publishCalendar) return;
    setEvLoading(true);
    setEvError(null);
    try {
      const res = await fetchAdminCalendarEvents(session.code);
      setAdminEvents(res.events);
      setEvScope(res.scope);
      setScheduleMeta(res.scheduleMeta || null);
      setImportLog(Array.isArray(res.importLog) ? res.importLog : []);
      setConflicts(Array.isArray(res.conflicts) ? res.conflicts : []);
    } catch (err) {
      setEvError(err instanceof Error ? err.message : "Ошибка загрузки событий");
    } finally {
      setEvLoading(false);
    }
  }, [session.code, perms.publishCalendar]);

  const loadTickets = useCallback(async () => {
    if (!perms.support) return;
    setTkLoading(true);
    setTkError(null);
    try {
      const res = await fetchAdminTickets(session.code, ticketFilter);
      setTickets(res.tickets);
    } catch (err) {
      setTkError(err instanceof Error ? err.message : "Ошибка загрузки обращений");
    } finally {
      setTkLoading(false);
    }
  }, [session.code, ticketFilter, perms.support]);

  const loadSystem = useCallback(async () => {
    if (!perms.manageOps) return;
    setSysLoading(true);
    setSysError(null);
    try {
      const res = await fetchAdminSystemHealth(session.code);
      setSysHealth(res);
    } catch (err) {
      setSysError(err instanceof Error ? err.message : "Ошибка загрузки статуса сервисов");
    } finally {
      setSysLoading(false);
    }
  }, [session.code, perms.manageOps]);

  useEffect(() => {
    if (activeLegacyTool) return;
    if (activeTab === "overview") void loadOverview(false);
    if (activeTab === "students") void loadStudents();
    if (activeTab === "events") void loadEvents();
    if (activeTab === "help") void loadTickets();
    if (activeTab === "system") void loadSystem();
    return () => abortRef.current?.abort();
  }, [activeTab, activeLegacyTool, loadOverview, loadStudents, loadEvents, loadTickets, loadSystem]);

  // Periodic refresh while Overview is visible
  useEffect(() => {
    if (activeTab !== "overview" || activeLegacyTool) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadOverview(true);
    }, 30_000);
    return () => window.clearInterval(id);
  }, [activeTab, activeLegacyTool, loadOverview]);

  // Escape closes dialogs
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (ovKpiDialog) setOvKpiDialog(null);
      else if (evPreview) setEvPreview(null);
      else if (evEditor) setEvEditor(null);
      else if (selectedStudent) setSelectedStudent(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ovKpiDialog, evPreview, evEditor, selectedStudent]);

  const openStudentDossier = async (code: string) => {
    setStDetailLoading(true);
    try {
      const res = await fetchAdminStudentDetail(session.code, code);
      setSelectedStudent(res.student);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Нет доступа к карточке ученика");
    } finally {
      setStDetailLoading(false);
    }
  };

  const openNewSchoolEvent = () => {
    setFTitle("");
    setFType(0);
    setFOlympiad("");
    setFStage("");
    setFDate(new Date().toISOString().slice(0, 10));
    setFTime("18:00");
    setFAllDay(false);
    setFTz("Asia/Yekaterinburg");
    setFUrl("");
    setFNote("");
    setFVerified(false);
    setFAudAll(Boolean(evScope.allSchool));
    setFAudGrades([...(evScope.allowedGrades.length ? evScope.allowedGrades : ALL_GRADES)]);
    setFAudTracks([...(evScope.allowedTracks.length ? evScope.allowedTracks : ALL_TRACKS.map((t) => t.id))]);
    setFPublishMode("now");
    setFPublishAt("");
    setFSigChange(false);
    setFError(null);
    setEvConflict(null);
    setEvEditor({ mode: "new" });
  };

  const openEditSchoolEvent = (ev: ControlCalendarEvent) => {
    setFTitle(ev.title);
    setFType(ev.type);
    setFOlympiad(ev.olympiad || "");
    setFStage(ev.stage || "");
    setFDate(ev.localDate);
    setFTime(ev.timeStr || "18:00");
    setFAllDay(Boolean(ev.allDay));
    setFTz(ev.sourceTimezone || "Asia/Yekaterinburg");
    setFUrl(ev.sourceUrl || "");
    setFNote(ev.note || "");
    setFVerified(Boolean(ev.verifiedAt));
    setFAudAll(Boolean(ev.audience?.all));
    setFAudGrades(ev.audience?.grades ? [...ev.audience.grades] : [...ALL_GRADES]);
    setFAudTracks(ev.audience?.tracks ? [...ev.audience.tracks] : ALL_TRACKS.map((t) => t.id));
    setFPublishMode(ev.state === "scheduled" ? "schedule" : ev.state === "published" ? "now" : "draft");
    setFPublishAt(ev.publishAt ? ev.publishAt.slice(0, 16) : "");
    setFSigChange(false);
    setFError(null);
    setEvConflict(null);
    setEvEditor({ mode: "edit", target: ev });
  };

  const handleSubmitSchoolEvent = async (e: FormEvent) => {
    e.preventDefault();
    setFError(null);
    if (!fTitle.trim()) { setFError("Укажите название события"); return; }
    if (!fAudAll && (fAudGrades.length === 0 || fAudTracks.length === 0)) {
      setFError("Выберите минимум один класс и один трек");
      return;
    }
    setFSaving(true);
    try {
      const payload = {
        title: fTitle.trim(),
        type: fType,
        olympiad: fOlympiad.trim(),
        stage: fStage.trim(),
        localDate: fDate,
        timeStr: fTime,
        allDay: fAllDay,
        sourceTimezone: fTz,
        sourceUrl: fUrl.trim(),
        note: fNote.trim(),
        verified: fVerified,
        audience: fAudAll ? { all: true } : { all: false, grades: fAudGrades, tracks: fAudTracks },
        ...(evEditor?.mode === "edit" && evEditor.target
          ? { expectedRevision: evEditor.target.revision, significantChange: fSigChange }
          : {}),
      };

      let savedEv: ControlCalendarEvent;
      if (evEditor?.mode === "edit" && evEditor.target) {
        const res = await updateAdminCalendarEvent(session.code, evEditor.target.id, payload);
        savedEv = res.event;
      } else {
        const res = await createAdminCalendarEvent(session.code, payload);
        savedEv = res.event;
      }

      if (fPublishMode === "now" && savedEv.state === "draft") {
        await actionAdminCalendarEvent(session.code, savedEv.id, "publish", {
          confirmVerified: fVerified,
          allowNoSource: fType === 3,
        });
      } else if (fPublishMode === "schedule" && fPublishAt && savedEv.state === "draft") {
        await actionAdminCalendarEvent(session.code, savedEv.id, "publish", {
          confirmVerified: fVerified,
          allowNoSource: fType === 3,
          publishAt: new Date(fPublishAt).toISOString(),
        });
      }
      setEvEditor(null);
      showToast("Событие сохранено");
      await loadEvents();
    } catch (err) {
      if (err instanceof ControlApiError && err.status === 409 && err.serverEvent) {
        setEvConflict(err.serverEvent);
        setFError("Конфликт версии: событие изменил другой редактор. Сверьте свежую версию ниже.");
      } else {
        setFError(err instanceof Error ? err.message : "Не удалось сохранить событие");
      }
    } finally {
      setFSaving(false);
    }
  };

  const handleEventAction = async (ev: ControlCalendarEvent, action: "duplicate" | "cancel" | "archive" | "publish") => {
    if (action === "cancel" && !window.confirm(`Отменить «${ev.title}»?`)) return;
    try {
      await actionAdminCalendarEvent(session.code, ev.id, action, {
        expectedRevision: ev.revision,
        confirmVerified: action === "publish" ? true : undefined,
        allowNoSource: action === "publish" && ev.type === 3 ? true : undefined,
      });
      showToast(action === "duplicate" ? "Создана копия в черновиках" : action === "cancel" ? "Событие отменено" : action === "archive" ? "Перенесено в архив" : "Опубликовано");
      await loadEvents();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка выполнения действия");
    }
  };

  const activeTicket = useMemo(
    () => (activeTicketCode ? tickets.find((t) => t.code === activeTicketCode) ?? null : null),
    [tickets, activeTicketCode]
  );

  const handleSendTicketReply = async () => {
    if (!activeTicket || !replyDraft.trim() || replySending) return;
    setReplySending(true);
    const replyId = lastReplyIdRef.current || `rp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    lastReplyIdRef.current = replyId;
    try {
      await replyAdminTicket(session.code, activeTicket.code, replyDraft.trim(), replyId);
      setReplyDraft("");
      lastReplyIdRef.current = null;
      showToast("Ответ отправлен");
      await loadTickets();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Сбой отправки — повторите без дубля");
    } finally {
      setReplySending(false);
    }
  };

  const handleImportFile = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      setUploadedPkg({ name: file.name, data: parsed });
      setImportPlan(null);
      setImportMsg({ kind: "ok", text: `Загружен файл «${file.name}». Нажмите «Проверить (Dry-run)» для предпросмотра.` });
    } catch {
      setImportMsg({ kind: "err", text: "Не удалось прочитать JSON-файл: проверьте синтаксис." });
    }
  };

  const handlePreviewImport = async () => {
    setImportBusy(true);
    setImportMsg(null);
    try {
      const plan = await previewAdminCalendarImport(session.code, uploadedPkg?.data);
      setImportPlan(plan);
      setImportMsg({
        kind: plan.summary.conflict > 0 || plan.summary.ambiguous > 0 ? "warn" : "ok",
        text: `Dry-run завершён (без записи): +${plan.summary.insert} новых, ${plan.summary.link} связаны, ${plan.summary.update} обновятся, ${plan.summary.skip} без изменений, ${plan.summary.conflict} конфликтов.`,
      });
    } catch (err) {
      setImportMsg({ kind: "err", text: err instanceof Error ? err.message : "Ошибка предпросмотра импорта" });
    } finally {
      setImportBusy(false);
    }
  };

  const handleApplyImport = async () => {
    const label = uploadedPkg ? `«${uploadedPkg.name}»` : "встроенный пакет 2026/27";
    if (!window.confirm(`Применить импорт (${label}) в общий календарь? Массовые уведомления не отправляются.`)) return;
    setImportBusy(true);
    setImportMsg(null);
    try {
      const res = await applyAdminCalendarImport(session.code, uploadedPkg?.data);
      setImportPlan(res);
      setImportMsg({
        kind: res.summary.conflict > 0 ? "warn" : "ok",
        text: `Импорт применён (пакет ${res.batchId || "—"}): +${res.summary.insert}, связано ${res.summary.link}, обновлено ${res.summary.update}, пропущено ${res.summary.skip}, конфликтов ${res.summary.conflict}.`,
      });
      showToast("Расписание обновлено");
      await loadEvents();
    } catch (err) {
      setImportMsg({ kind: "err", text: err instanceof Error ? err.message : "Ошибка применения импорта" });
    } finally {
      setImportBusy(false);
    }
  };

  const handleRollbackBatch = async (batchId: string) => {
    if (!window.confirm(`Откатить пакет ${batchId}? Ручные правки после импорта и личные события учеников сохранятся.`)) return;
    setImportBusy(true);
    setImportMsg(null);
    try {
      const res = await rollbackAdminCalendarBatch(session.code, batchId);
      setImportMsg({
        kind: "ok",
        text: `Пакет ${res.batchId} откатан: удалено ${res.removed}, восстановлено ${res.restored}, сохранено ручных правок ${res.keptManual}.`,
      });
      setImportPlan(null);
      showToast("Откат выполнен");
      await loadEvents();
    } catch (err) {
      setImportMsg({ kind: "err", text: err instanceof Error ? err.message : "Ошибка отката пакета" });
    } finally {
      setImportBusy(false);
    }
  };

  const handleResolveConflict = async (eventId: string, resolution: "keep_manual" | "accept_incoming") => {
    try {
      await resolveAdminCalendarConflict(session.code, eventId, resolution);
      showToast(resolution === "keep_manual" ? "Ручная правка оставлена" : "Принято значение из импорта");
      await loadEvents();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Не удалось разрешить конфликт");
    }
  };

  const handleCheckSheets = async () => {
    setImportBusy(true);
    setImportMsg(null);
    try {
      const res = await checkAdminSheetsSync(session.code);
      setImportMsg({
        kind: res.disabled ? "warn" : res.ok ? "ok" : "err",
        text: res.message || res.error || (res.disabled ? "Сверка Google Sheets отключена на сервере." : "Проверка завершена."),
      });
    } catch (err) {
      setImportMsg({ kind: "err", text: err instanceof Error ? err.message : "Ошибка проверки Google Sheets" });
    } finally {
      setImportBusy(false);
    }
  };

  const reviewCount = useMemo(
    () =>
      adminEvents.filter(
        (ev) => ev.state !== "archived" && (ev.needsAdminReview || ev.sourceStatus === "listed" || ev.sourceStatus === "tentative")
      ).length,
    [adminEvents]
  );

  const filteredAdminEvents = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return adminEvents.filter((ev) => {
      if (evFilter === "review") {
        return ev.state !== "archived" && Boolean(ev.needsAdminReview || ev.sourceStatus === "listed" || ev.sourceStatus === "tentative");
      }
      if (evFilter === "upcoming") return (ev.state === "published" || ev.state === "scheduled") && (ev.endDateInclusive || ev.localDate) >= today;
      return ev.state === evFilter;
    });
  }, [adminEvents, evFilter]);

  const titleByTab: Record<AdminControlTab, string> = {
    overview: "Управление",
    students: "Ученики",
    events: "События",
    help: "Помощь",
    system: "Система",
  };

  // If a legacy studio sub-tool is open, show it cleanly with a return bar
  if (activeLegacyTool) {
    const toolLabels: Record<LegacyToolTab, string> = {
      monitor: "Подробный мониторинг",
      courses: "Редактор курсов",
      bank: "Быстрые задачи",
      keys: "Ключи и доступы",
      chats: "Все чаты и ИИ-настройки",
    };
    return (
      <div className="vc-shell" data-control-ui="admin" data-testid="admin-legacy-wrapper">
        <div className="vc-head">
          <div className="vc-head-left">
            <button type="button" className="vc-icon-btn" aria-label="Назад к системе" onClick={onCloseLegacyTool}>
              <ArrowLeft size={20} />
            </button>
            <h1 className="vc-h1">{toolLabels[activeLegacyTool]}</h1>
          </div>
          <button
            type="button"
            className="vc-btn is-butter"
            data-testid="admin-return-app-btn"
            onClick={onReturnToApp}
          >
            В приложение
          </button>
        </div>
        {legacyToolNode}
      </div>
    );
  }

  return (
    <div className="vc-shell" data-control-ui="admin" data-testid="admin-control-v2">
      <div className="vc-head">
        <h1 className="vc-h1">{titleByTab[activeTab]}</h1>
        <div className="vc-head-actions">
          <button
            type="button"
            className="vc-btn is-butter"
            data-testid="admin-return-app-btn"
            onClick={onReturnToApp}
          >
            <ArrowLeft size={15} />
            <span>В приложение</span>
          </button>
          <button
            type="button"
            className="vc-icon-btn"
            aria-label="Система и настройки"
            onClick={() => onChangeTab("system")}
          >
            <Settings size={20} strokeWidth={2.1} />
          </button>
        </div>
      </div>

      {/* ============ OVERVIEW ============ */}
      {activeTab === "overview" && (
        !perms.viewMonitoring ? (
          <div className="vc-notice is-warn">У вашего ключа нет права просмотра аналитики.</div>
        ) : (
          <>
            <section className="vc-hero">
              <ControlHeroArt />
              <button
                type="button"
                className="vc-admin-hero-btn"
                onClick={() => { setStFilter("online"); setStPage(1); onChangeTab("students"); }}
              >
                <span className="vc-online-pill">
                  <span className={`vc-online-dot ${overview?.onlineNow ? "" : "is-off"}`} />
                  Онлайн сейчас
                </span>
                <span className="vc-admin-hero-big">
                  {overview ? `${overview.onlineNow} уч.` : "—"}
                  <ChevronRight size={24} />
                </span>
                <span className="vc-admin-hero-sub">
                  {overview ? `${overview.totalStudents} в области · обн. ${formatRel(overview.serverTime)}` : "Загрузка…"}
                </span>
              </button>
            </section>

            <nav className="vc-tabs" aria-label="Период статистики">
              {(
                [
                  { id: "today", label: "Сегодня" },
                  { id: "7d", label: "7 дней" },
                  { id: "28d", label: "28 дней" },
                  { id: "custom", label: "Свой" },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`vc-tab ${period === p.id ? "is-on" : ""}`}
                  onClick={() => setPeriod(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </nav>

            {period === "custom" && (
              <div className="vc-card" style={{ marginBottom: 14, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
                <label className="vc-label" style={{ flex: 1, marginTop: 0 }}>
                  С даты
                  <input type="date" className="vc-input" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
                </label>
                <label className="vc-label" style={{ flex: 1, marginTop: 0 }}>
                  По дату
                  <input type="date" className="vc-input" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
                </label>
              </div>
            )}

            {ovError && (
              <div className="vc-notice is-err">
                {ovError}{" "}
                <button type="button" className="vc-btn is-soft" style={{ marginLeft: 8, minHeight: 34 }} onClick={() => void loadOverview(false)}>
                  Повторить
                </button>
              </div>
            )}

            <div className="vc-grid">
              <div className="vc-stack">
                <section className="vc-card">
                  <div className="vc-row">
                    <h2 className="vc-h2">Как идёт подготовка</h2>
                    <button type="button" className="vc-btn is-soft" style={{ minHeight: 36, fontSize: 13, padding: "0 10px" }} onClick={() => setShowOvTable((v) => !v)}>
                      <Table2 size={14} /> {showOvTable ? "График" : "Таблица"}
                    </button>
                  </div>

                  <div className="vc-kpi-row">
                    <button type="button" className="vc-kpi-card" onClick={() => setOvKpiDialog("active")}>
                      <strong>{overview ? overview.activeStudents : "—"}</strong>
                      <span>Занимались</span>
                    </button>
                    <button type="button" className="vc-kpi-card" onClick={() => setOvKpiDialog("first")}>
                      <strong>
                        {overview
                          ? overview.firstRate !== null
                            ? `${Math.round(overview.firstRate * 100)}%`
                            : "—"
                          : "—"}
                      </strong>
                      <span>С первой</span>
                    </button>
                    <button type="button" className="vc-kpi-card" onClick={() => setOvKpiDialog("ai")}>
                      <strong>{overview ? overview.aiTodayRequests : "—"}</strong>
                      <span>Запросы ИИ</span>
                    </button>
                  </div>

                  <div className="vc-row">
                    <h3 className="vc-h3">Решено задач</h3>
                    <span className="vc-sub" style={{ margin: 0 }}>{period === "today" ? "По часам" : "По дням"}</span>
                  </div>

                  {ovLoading && !overview ? (
                    <p className="vc-sub" style={{ padding: 16 }}>Загрузка…</p>
                  ) : showOvTable ? (
                    <div className="vc-table-wrap">
                      <table className="vc-table">
                        <thead><tr><th>Дата/час</th><th>Решено</th><th>Попыток</th></tr></thead>
                        <tbody>
                          {(overview?.bars ?? []).map((b) => (
                            <tr key={b.date}><td>{b.date}</td><td>{b.solved}</td><td>{b.attempts}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="vc-hist">
                      {(() => {
                        const bars = (overview?.bars ?? []).slice(-12);
                        const max = Math.max(1, ...bars.map((x) => x.solved));
                        return bars.map((b) => (
                          <button
                            key={b.date}
                            type="button"
                            className={`vc-hist-bar ${b.solved === 0 ? "is-empty" : ""}`}
                            title={`${b.date}: решено ${b.solved}, попыток ${b.attempts}`}
                          >
                            <strong>{b.solved}</strong>
                            <i style={{ height: `${b.solved > 0 ? Math.max(18, Math.round((b.solved / max) * 100)) : 6}%` }} />
                            <span>{b.label || b.date.slice(-2)}</span>
                          </button>
                        ));
                      })()}
                    </div>
                  )}
                </section>

                <section className="vc-card">
                  <div className="vc-row">
                    <div>
                      <h2 className="vc-h2">Где трудно</h2>
                      <p className="vc-sub">От 3 ошибок в одном шаге за сегодня без успеха</p>
                    </div>
                    <button
                      type="button"
                      className="vc-icon-btn is-sm"
                      aria-label="Открыть учеников с ошибками"
                      onClick={() => { setStFilter("errors"); setStPage(1); onChangeTab("students"); }}
                    >
                      <ChevronRight size={18} />
                    </button>
                  </div>
                  {!overview?.struggling.length ? (
                    <p className="vc-sub" style={{ paddingTop: 12 }}>Очередь затруднений пуста.</p>
                  ) : (
                    overview.struggling.slice(0, 6).map((item, idx) => (
                      <button
                        key={`${item.code}-${item.item}-${idx}`}
                        type="button"
                        className="vc-event-row"
                        onClick={() => void openStudentDossier(item.code)}
                      >
                        <span className="vc-avatar-sq">{item.displayName.slice(0, 1).toUpperCase()}</span>
                        <span className="vc-grow">
                          <span className="vc-ev-title">{item.displayName}{item.grade ? ` · ${item.grade} кл.` : ""}</span>
                          <span className="vc-sub" style={{ display: "block" }}>{item.title}</span>
                        </span>
                        <span className="vc-ev-when is-due">{item.wrongCount} ош.</span>
                        <ChevronRight size={17} color="var(--vc-mid)" />
                      </button>
                    ))
                  )}
                </section>
              </div>

              <div className="vc-stack">
                <section className="vc-card">
                  <h2 className="vc-h2" style={{ marginBottom: 6 }}>Сейчас</h2>
                  <button type="button" className="vc-event-row" onClick={() => onChangeTab("help")}>
                    <span className="vc-badge"><MessageCircle size={20} /></span>
                    <span className="vc-grow">
                      <span className="vc-ev-title">Обращения</span>
                      <span className="vc-sub" style={{ display: "block" }}>{overview?.waitingTickets ?? 0} ждут ответа</span>
                    </span>
                    <ChevronRight size={17} color="var(--vc-mid)" />
                  </button>
                  <button type="button" className="vc-event-row" onClick={() => onChangeTab("events")}>
                    <span className="vc-badge"><Calendar size={20} /></span>
                    <span className="vc-grow">
                      <span className="vc-ev-title">Календарь</span>
                      <span className="vc-sub" style={{ display: "block" }}>{overview?.upcomingEvents ?? 0} активных событий</span>
                    </span>
                    <ChevronRight size={17} color="var(--vc-mid)" />
                  </button>
                  <button type="button" className="vc-event-row" onClick={() => onChangeTab("system")}>
                    <span className={`vc-badge ${overview && !overview.servicesHealthy ? "is-err" : ""}`}>
                      {overview && !overview.servicesHealthy ? <AlertTriangle size={20} /> : <Settings size={20} />}
                    </span>
                    <span className="vc-grow">
                      <span className="vc-ev-title">Система</span>
                      <span className="vc-sub" style={{ display: "block" }}>
                        {overview ? (overview.servicesHealthy ? "Сбоев не зафиксировано" : "Есть предупреждения") : "Проверка…"}
                      </span>
                    </span>
                    <ChevronRight size={17} color="var(--vc-mid)" />
                  </button>
                </section>

                <section className="vc-card">
                  <h2 className="vc-h2" style={{ marginBottom: 6 }}>Последние действия</h2>
                  {!overview?.recentActions.length ? (
                    <p className="vc-sub">Пока нет свежих фактов.</p>
                  ) : (
                    overview.recentActions.slice(0, 8).map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        className="vc-event-row"
                        onClick={() => void openStudentDossier(a.code)}
                      >
                        <span className={`vc-badge ${a.ok === false ? "is-err" : ""}`}>
                          <Check size={18} />
                        </span>
                        <span className="vc-grow">
                          <span className="vc-ev-title">{a.displayName}</span>
                          <span className="vc-sub" style={{ display: "block" }}>{a.title}</span>
                        </span>
                        <span className="vc-sub">{formatRel(a.at)}</span>
                      </button>
                    ))
                  )}
                </section>
              </div>
            </div>
          </>
        )
      )}

      {/* ============ STUDENTS ============ */}
      {activeTab === "students" && (
        !perms.viewMonitoring ? (
          <div className="vc-notice is-warn">У вашего ключа нет права просмотра учеников.</div>
        ) : (
          <section className="vc-card">
            <div className="vc-row" style={{ gap: 8, marginBottom: 10 }}>
              <input
                type="search"
                className="vc-input"
                placeholder="Имя, класс, код или тема"
                value={stQuery}
                onChange={(e) => { setStQuery(e.target.value); setStPage(1); }}
              />
              <button type="button" className="vc-btn is-soft" onClick={() => onOpenLegacyTool("monitor")}>
                Лента
              </button>
            </div>
            <div className="vc-filters">
              {(
                [
                  { id: "all", label: "Все" },
                  { id: "online", label: "Онлайн" },
                  { id: "errors", label: "Ошибки" },
                ] as const
              ).map((f) => (
                <button key={f.id} type="button" className={`vc-chip ${stFilter === f.id ? "is-sel" : ""}`} onClick={() => { setStFilter(f.id); setStPage(1); }}>
                  {f.label}
                </button>
              ))}
              <select aria-label="Трек" className="vc-select" style={{ width: "auto", minHeight: 40 }} value={stTrack} onChange={(e) => { setStTrack(e.target.value); setStPage(1); }}>
                <option value="all">Все треки</option>
                {ALL_TRACKS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
              <select aria-label="Сортировка" className="vc-select" style={{ width: "auto", minHeight: 40 }} value={stSort} onChange={(e) => setStSort(e.target.value as "activity" | "progress" | "errors")}>
                <option value="activity">По активности</option>
                <option value="progress">По прогрессу</option>
                <option value="errors">По ошибкам</option>
              </select>
            </div>

            {stError && <div className="vc-notice is-err">{stError}</div>}
            {stLoading ? (
              <p className="vc-sub">Загрузка…</p>
            ) : stData.items.length === 0 ? (
              <p className="vc-sub" style={{ padding: "12px 0" }}>Никого не нашли</p>
            ) : (
              stData.items.map((st) => (
                <button
                  key={st.code}
                  type="button"
                  className="vc-event-row"
                  data-testid={`ctrl-student-${st.code}`}
                  onClick={() => void openStudentDossier(st.code)}
                >
                  <span className="vc-avatar-sq">
                    {st.displayName.slice(0, 1).toUpperCase()}
                    <span className={`vc-online-dot ${st.isOnline ? "" : "is-off"}`} />
                  </span>
                  <span className="vc-grow">
                    <span className="vc-ev-title">
                      {st.displayName}
                      {st.grade ? ` · ${st.grade} кл.` : ""}
                    </span>
                    <span className="vc-sub" style={{ display: "block" }}>
                      {st.currentActivity || st.label || st.code}
                    </span>
                  </span>
                  <span className={`vc-ev-when ${st.todayWrong >= 3 ? "is-due" : ""}`}>
                    {st.todayWrong >= 3 ? `${st.todayWrong} ош.` : `${st.completedSteps} ш.`}
                    <small>{st.isOnline ? "онлайн" : formatRel(st.lastSeenAt)}</small>
                  </span>
                  <ChevronRight size={17} color="var(--vc-mid)" />
                </button>
              ))
            )}

            {stData.total > 25 && (
              <div className="vc-row" style={{ marginTop: 14 }}>
                <button type="button" className="vc-btn is-soft" disabled={stPage <= 1} onClick={() => setStPage((p) => p - 1)}>Назад</button>
                <span className="vc-sub">Стр. {stPage} из {Math.ceil(stData.total / 25)} (всего {stData.total})</span>
                <button type="button" className="vc-btn is-soft" disabled={stPage * 25 >= stData.total} onClick={() => setStPage((p) => p + 1)}>Далее</button>
              </div>
            )}
          </section>
        )
      )}

      {/* ============ EVENTS ============ */}
      {activeTab === "events" && (
        !perms.publishCalendar ? (
          <div className="vc-notice is-warn">У вашего ключа нет права управления общим календарём.</div>
        ) : (
          <div className="vc-stack">
            {evScope.allSchool && conflicts.length > 0 && (
              <section className="vc-card" data-testid="admin-calendar-conflicts">
                <div className="vc-row">
                  <div>
                    <h2 className="vc-h2">Открытые конфликты ({conflicts.length})</h2>
                    <p className="vc-sub">События, изменённые вручную и отличающиеся от нового импорта. Выберите, какую версию оставить.</p>
                  </div>
                  <span className="vc-status-pill is-warn"><AlertTriangle size={13} /> Требует решения</span>
                </div>
                <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
                  {conflicts.map((cf) => (
                    <div key={cf.eventId} className="vc-notice is-warn" style={{ margin: 0 }}>
                      <div className="vc-ev-title">{cf.title}</div>
                      <div className="vc-sub" style={{ marginTop: 4 }}>
                        {Object.keys(cf.currentValues || {}).map((k) => (
                          <div key={k}>
                            <strong>{k}:</strong> вручную «{String(cf.currentValues[k] ?? "—")}» vs импорт «{String(cf.incomingValues?.[k] ?? "—")}»
                          </div>
                        ))}
                      </div>
                      <div className="vc-filters" style={{ marginTop: 8, marginBottom: 0 }}>
                        <button type="button" className="vc-btn is-soft" style={{ minHeight: 34, fontSize: 13 }} onClick={() => void handleResolveConflict(cf.eventId, "keep_manual")}>
                          Оставить правку
                        </button>
                        <button type="button" className="vc-btn is-butter" style={{ minHeight: 34, fontSize: 13 }} onClick={() => void handleResolveConflict(cf.eventId, "accept_incoming")}>
                          Принять из импорта
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {evScope.allSchool && (
              <section className="vc-card" data-testid="admin-calendar-import-card">
                <div className="vc-row">
                  <div>
                    <h2 className="vc-h2">Обновление расписания (JSON)</h2>
                    <p className="vc-sub">
                      {scheduleMeta
                        ? `Сезон ${scheduleMeta.season} · актуально на ${scheduleMeta.asOf} · ${scheduleMeta.olympiads?.length ?? 0} олимпиад / ${adminEvents.length} событий`
                        : "Импорт, dry-run, история пакетов и безопасный откат без дублей и рассылки."}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="vc-btn is-soft"
                    style={{ minHeight: 36, fontSize: 13 }}
                    data-testid="admin-toggle-import-btn"
                    onClick={() => setImportOpen((v) => !v)}
                  >
                    {importOpen ? "Скрыть" : "Открыть"}
                  </button>
                </div>

                {importOpen && (
                  <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
                    {scheduleMeta?.sheet && (
                      <div className="vc-sub">
                        Первичный источник:{" "}
                        <a href={scheduleMeta.sheet} target="_blank" rel="noopener noreferrer">
                          Химия, Атриум (Google Sheets)
                        </a>
                      </div>
                    )}

                    <div className="vc-filters" style={{ marginTop: 2, marginBottom: 0 }}>
                      <label className="vc-btn is-soft" style={{ minHeight: 38, fontSize: 13, cursor: "pointer" }}>
                        <Upload size={15} />
                        <span>{uploadedPkg ? uploadedPkg.name : "Загрузить JSON сезона"}</span>
                        <input
                          type="file"
                          accept=".json,application/json"
                          style={{ display: "none" }}
                          onChange={(e) => void handleImportFile(e.target.files?.[0] || null)}
                        />
                      </label>
                      {uploadedPkg && (
                        <button type="button" className="vc-btn is-soft" style={{ minHeight: 38, fontSize: 13 }} onClick={() => { setUploadedPkg(null); setImportPlan(null); }}>
                          Сбросить файл
                        </button>
                      )}
                      <button
                        type="button"
                        className="vc-btn is-soft"
                        style={{ minHeight: 38, fontSize: 13 }}
                        disabled={importBusy}
                        data-testid="admin-dryrun-import-btn"
                        onClick={() => void handlePreviewImport()}
                      >
                        <RefreshCw size={14} /> {uploadedPkg ? "Проверить загруженный JSON" : "Проверить встроенный пакет (Dry-run)"}
                      </button>
                      <button
                        type="button"
                        className="vc-btn is-soft"
                        style={{ minHeight: 38, fontSize: 13 }}
                        disabled={importBusy}
                        onClick={() => void handleCheckSheets()}
                      >
                        <FileSpreadsheet size={14} /> Проверить Google Sheets
                      </button>
                    </div>

                    {importMsg && (
                      <div className={`vc-notice ${importMsg.kind === "err" ? "is-err" : importMsg.kind === "warn" ? "is-warn" : ""}`} style={{ margin: 0 }}>
                        {importMsg.text}
                      </div>
                    )}

                    {importPlan && (
                      <div style={{ display: "grid", gap: 8 }}>
                        <div className="vc-import-summary">
                          <div className="vc-import-stat"><strong>{importPlan.summary.insert}</strong><span>Добавлено</span></div>
                          <div className="vc-import-stat"><strong>{importPlan.summary.link}</strong><span>Связано</span></div>
                          <div className="vc-import-stat"><strong>{importPlan.summary.skip}</strong><span>Без изменений</span></div>
                          <div className="vc-import-stat"><strong>{importPlan.summary.update}</strong><span>Обновлено</span></div>
                          <div className="vc-import-stat"><strong>{importPlan.summary.conflict}</strong><span>Конфликтов</span></div>
                          <div className="vc-import-stat"><strong>{importPlan.summary.awaitingReview}</strong><span>На проверке</span></div>
                        </div>
                        {importPlan.items.filter((it) => it.change !== "skip").length > 0 && (
                          <div className="vc-sub" style={{ display: "grid", gap: 4 }}>
                            {importPlan.items.filter((it) => it.change !== "skip").slice(0, 12).map((it) => (
                              <div key={`${it.externalId}-${it.change}`}>
                                <span className={`vc-status-pill ${it.change === "conflict" || it.change === "ambiguous" ? "is-warn" : "is-ok"}`} style={{ marginRight: 6 }}>
                                  {it.change}
                                </span>
                                {it.title}
                                {it.conflictingKeys?.length ? ` (${it.conflictingKeys.join(", ")})` : ""}
                              </div>
                            ))}
                          </div>
                        )}
                        {importPlan.dryRun && (
                          <button
                            type="button"
                            className="vc-btn is-action"
                            style={{ minHeight: 40, fontSize: 14 }}
                            disabled={importBusy}
                            data-testid="admin-apply-import-btn"
                            onClick={() => void handleApplyImport()}
                          >
                            <Check size={16} /> Применить импорт
                          </button>
                        )}
                      </div>
                    )}

                    {importLog.length > 0 && (
                      <div style={{ display: "grid", gap: 6, marginTop: 4 }}>
                        <div className="vc-sub"><strong>История пакетов импорта</strong></div>
                        {importLog.slice(0, 8).map((b) => (
                          <div key={b.batchId} className="vc-event-row" style={{ cursor: "default", minHeight: 44 }}>
                            <div className="vc-grow">
                              <div className="vc-ev-title" style={{ fontSize: 13 }}>
                                {b.batchId} · {b.season}
                                {b.rolledBackAt && <span className="vc-status-pill" style={{ marginLeft: 8 }}>Откатан</span>}
                              </div>
                              <div className="vc-sub">
                                {b.at.slice(0, 16).replace("T", " ")} · +{b.summary.insert} / ~{b.summary.update} / ≡{b.summary.link} / ={b.summary.skip}
                                {b.summary.conflict > 0 ? ` / ⚠${b.summary.conflict}` : ""}
                              </div>
                            </div>
                            {!b.rolledBackAt && (
                              <button
                                type="button"
                                className="vc-btn is-soft"
                                style={{ minHeight: 34, fontSize: 12 }}
                                disabled={importBusy}
                                onClick={() => void handleRollbackBatch(b.batchId)}
                              >
                                <RotateCcw size={13} /> Откатить пакет
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            <section className="vc-card">
              <h2 className="vc-h2">Общий календарь</h2>
              <p className="vc-sub">
                {evScope.allSchool ? "Вся школа" : `Классы: ${evScope.allowedGrades.join(", ")} · Треки: ${evScope.allowedTracks.join(", ")}`}
              </p>
              <button type="button" className="vc-btn is-action is-wide" style={{ marginTop: 14 }} data-testid="admin-add-event-btn" onClick={openNewSchoolEvent}>
                <Plus size={18} />
                <span>Добавить событие</span>
              </button>

              <div className="vc-filters">
                {(
                  [
                    { id: "upcoming", label: "Ближайшие" },
                    { id: "review", label: `На проверке (${reviewCount})` },
                    { id: "draft", label: "Черновики" },
                    { id: "scheduled", label: "Запланир." },
                    { id: "published", label: "Опубл." },
                    { id: "archived", label: "Архив" },
                  ] as const
                ).map((f) => (
                  <button key={f.id} type="button" className={`vc-chip ${evFilter === f.id ? "is-sel" : ""}`} data-testid={`admin-ev-filter-${f.id}`} onClick={() => setEvFilter(f.id)}>
                    {f.label}
                  </button>
                ))}
              </div>

              {evError && <div className="vc-notice is-err">{evError}</div>}
              {evLoading ? (
                <p className="vc-sub">Загрузка…</p>
              ) : filteredAdminEvents.length === 0 ? (
                <p className="vc-sub" style={{ padding: "12px 0" }}>В этом разделе пока нет событий.</p>
              ) : (
                filteredAdminEvents.map((ev) => {
                  const col = EVENT_TYPE_COLORS[ev.type] || EVENT_TYPE_COLORS[0];
                  const dateLabel = ev.endDateInclusive && ev.endDateInclusive !== ev.localDate
                    ? `${ev.localDate} — ${ev.endDateInclusive}`
                    : ev.localDate;
                  return (
                    <div key={ev.id} className="vc-event-row" style={{ cursor: "default", alignItems: "flex-start" }}>
                      <span className="vc-badge" style={{ background: col.bg, color: col.fg }}>
                        <EventTypeIcon type={ev.type} />
                      </span>
                      <div className="vc-grow">
                        <div className="vc-ev-title">{ev.title}</div>
                        <div className="vc-sub">
                          {dateLabel} · {ev.allDay ? "Весь день" : ev.timeStr} · рев. {ev.revision} ·{" "}
                          <span className={`vc-status-pill ${ev.state === "published" ? "is-ok" : ev.state === "cancelled" ? "is-err" : "is-warn"}`}>
                            {ev.state}
                          </span>
                          {ev.sourceStatus && (
                            <span
                              className={`vc-status-pill ${ev.sourceStatus === "verified" ? "is-ok" : ev.sourceStatus === "archive" ? "" : "is-warn"}`}
                              style={{ marginLeft: 4 }}
                            >
                              {ev.sourceStatus}
                            </span>
                          )}
                        </div>
                        {(ev.sheetCell || ev.adminNote) && (
                          <div className="vc-sub" style={{ marginTop: 4, fontStyle: "italic" }}>
                            {ev.sheetCell && !String(ev.adminNote || "").includes("Ячейка таблицы:") ? `[${ev.sheetCell}] ` : ""}
                            {ev.adminNote || ""}
                          </div>
                        )}
                        {ev.stats && (
                          <div className="vc-sub" style={{ marginTop: 4 }}>
                            Получателей: <strong>{ev.stats.recipients}</strong> · доставлено: <strong>{ev.stats.sent}</strong> · отметили сами: <strong>{ev.stats.marked}</strong>
                          </div>
                        )}
                        <div className="vc-filters" style={{ marginTop: 8, marginBottom: 0 }}>
                          <button type="button" className="vc-btn is-soft" style={{ minHeight: 36, fontSize: 13 }} onClick={() => openEditSchoolEvent(ev)}>Изменить</button>
                          <button type="button" className="vc-btn is-soft" style={{ minHeight: 36, fontSize: 13 }} onClick={() => setEvPreview({ event: ev, recipientCount: ev.stats?.recipients ?? 0 })}>Предпросмотр</button>
                          <button type="button" className="vc-btn is-soft" style={{ minHeight: 36, fontSize: 13 }} onClick={() => void handleEventAction(ev, "duplicate")}><Copy size={13} /> Копия</button>
                          {ev.state === "draft" && (
                            <button type="button" className="vc-btn is-butter" style={{ minHeight: 36, fontSize: 13 }} onClick={() => void handleEventAction(ev, "publish")}>Опубликовать</button>
                          )}
                          {(ev.state === "published" || ev.state === "scheduled") && (
                            <button type="button" className="vc-btn is-danger" style={{ minHeight: 36, fontSize: 13 }} onClick={() => void handleEventAction(ev, "cancel")}>Отменить</button>
                          )}
                          {ev.state !== "archived" && (
                            <button type="button" className="vc-btn is-soft" style={{ minHeight: 36, fontSize: 13 }} onClick={() => void handleEventAction(ev, "archive")}>В архив</button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </section>
          </div>
        )
      )}

      {/* ============ HELP (ESCALATED TICKETS ONLY) ============ */}
      {activeTab === "help" && (
        !perms.support ? (
          <div className="vc-notice is-warn">У вашего ключа нет права обработки обращений.</div>
        ) : activeTicket ? (
          <section className="vc-card">
            <div className="vc-row" style={{ marginBottom: 12 }}>
              <button type="button" className="vc-btn is-soft" onClick={() => { setActiveTicketCode(null); setReplyDraft(""); }}>
                <ArrowLeft size={16} /> Все обращения
              </button>
              <span className={`vc-status-pill ${activeTicket.status === "closed" ? "is-ok" : "is-warn"}`}>
                {activeTicket.status === "new" ? "Новое" : activeTicket.status === "in_progress" ? "В работе" : "Закрыто"}
              </span>
            </div>
            <h2 className="vc-h2">{activeTicket.displayName}</h2>
            <p className="vc-sub">
              {activeTicket.context || "Без контекста задачи"}
              {activeTicket.assigneeName ? ` · Ответственный: ${activeTicket.assigneeName}` : ""}
              {activeTicket.waitMinutes > 0 ? ` · Ожидание: ${activeTicket.waitMinutes} мин` : ""}
            </p>
            {activeTicket.contextMeta?.lessonId && lessonMap.has(activeTicket.contextMeta.lessonId) && (
              <button
                type="button"
                className="vc-btn is-butter"
                style={{ marginTop: 10 }}
                onClick={() => {
                  const les = lessonMap.get(activeTicket.contextMeta!.lessonId!);
                  if (les) onPreviewLesson(les, activeTicket.contextMeta?.stepIndex ?? 0);
                }}
              >
                <ExternalLink size={15} /> Открыть шаг (только просмотр)
              </button>
            )}
            <div style={{ margin: "14px 0", display: "grid", gap: 8 }}>
              {activeTicket.messages.length === 0 ? (
                <p className="vc-sub">Сообщений в обращении нет.</p>
              ) : (
                activeTicket.messages.map((m) => (
                  <div
                    key={m.id}
                    className="vc-notice"
                    style={{
                      margin: 0,
                      background: m.sender === "admin" ? "var(--vc-green-soft)" : "var(--vc-soft)",
                    }}
                  >
                    <div className="vc-sub" style={{ marginTop: 0 }}>
                      <strong>{m.senderName}</strong> · {formatRel(m.at)}
                    </div>
                    <div style={{ marginTop: 4, whiteSpace: "pre-wrap" }}>{m.text}</div>
                  </div>
                ))
              )}
            </div>
            <textarea
              className="vc-textarea"
              placeholder="Ответ ученику…"
              value={replyDraft}
              onChange={(e) => setReplyDraft(e.target.value)}
            />
            <div className="vc-filters" style={{ marginBottom: 0 }}>
              <button type="button" className="vc-btn is-action" disabled={replySending || !replyDraft.trim()} onClick={() => void handleSendTicketReply()}>
                <Send size={15} /> {replySending ? "Отправка…" : "Отправить ответ"}
              </button>
              <button type="button" className="vc-btn is-soft" onClick={async () => { await updateAdminTicket(session.code, activeTicket.code, { assignSelf: true }); await loadTickets(); }}>
                Взять себе
              </button>
              <button
                type="button"
                className="vc-btn is-soft"
                onClick={async () => {
                  const next = activeTicket.status === "closed" ? "new" : "closed";
                  await updateAdminTicket(session.code, activeTicket.code, { status: next });
                  await loadTickets();
                }}
              >
                {activeTicket.status === "closed" ? "Переоткрыть" : "Закрыть"}
              </button>
            </div>
          </section>
        ) : (
          <section className="vc-card">
            <div className="vc-row">
              <div>
                <h2 className="vc-h2">Обращения</h2>
                <p className="vc-sub">Показаны только диалоги, переданные администратору. Личные ИИ-чаты скрыты.</p>
              </div>
              <button type="button" className="vc-btn is-soft" onClick={() => void loadTickets()}>
                <RefreshCw size={15} />
              </button>
            </div>
            <div className="vc-filters">
              {(
                [
                  { id: "all", label: "Все" },
                  { id: "new", label: "Новые" },
                  { id: "in_progress", label: "В работе" },
                  { id: "closed", label: "Закрытые" },
                ] as const
              ).map((f) => (
                <button key={f.id} type="button" className={`vc-chip ${ticketFilter === f.id ? "is-sel" : ""}`} onClick={() => setTicketFilter(f.id)}>
                  {f.label}
                </button>
              ))}
            </div>
            {tkError && <div className="vc-notice is-err">{tkError}</div>}
            {tkLoading ? (
              <p className="vc-sub">Загрузка…</p>
            ) : tickets.length === 0 ? (
              <p className="vc-sub" style={{ padding: "12px 0" }}>Активных обращений нет.</p>
            ) : (
              tickets.map((t) => (
                <button key={t.code} type="button" className="vc-event-row" onClick={() => setActiveTicketCode(t.code)}>
                  <span className="vc-badge"><MessageCircle size={20} /></span>
                  <span className="vc-grow">
                    <span className="vc-ev-title">{t.displayName}</span>
                    <span className="vc-sub" style={{ display: "block" }}>{t.context || "Запрос помощи"}</span>
                  </span>
                  <span className={`vc-status-pill ${t.status === "closed" ? "is-ok" : "is-warn"}`}>
                    {t.status === "new" ? "Новое" : t.status === "in_progress" ? "В работе" : "Закрыто"}
                  </span>
                </button>
              ))
            )}
          </section>
        )
      )}

      {/* ============ SYSTEM & LEGACY STUDIO TOOLS ============ */}
      {activeTab === "system" && (
        <div className="vc-stack">
          {perms.manageOps && (
            <section className="vc-card">
              <div className="vc-row">
                <div>
                  <h2 className="vc-h2">Работа сервисов</h2>
                  <p className="vc-sub">Окно 15 минут · p95 по фактическим наблюдениям</p>
                </div>
                <button type="button" className="vc-icon-btn is-sm" aria-label="Обновить статус" onClick={() => void loadSystem()}>
                  <RefreshCw size={17} />
                </button>
              </div>
              {sysError && <div className="vc-notice is-err">{sysError}</div>}
              {sysLoading && !sysHealth ? (
                <p className="vc-sub">Загрузка…</p>
              ) : (
                <>
                  {(sysHealth?.services ?? []).map((s) => (
                    <div key={s.key} className="vc-event-row" style={{ cursor: "default" }}>
                      <span className={`vc-badge ${s.status === "error" || s.status === "degraded" ? "is-err" : s.status === "no_data" ? "is-purple" : ""}`}>
                        {s.status === "error" || s.status === "degraded" ? <AlertTriangle size={19} /> : <Check size={19} />}
                      </span>
                      <div className="vc-grow">
                        <div className="vc-ev-title">{s.label}</div>
                        <div className="vc-sub">
                          {s.status === "no_data"
                            ? "Нет данных (0 запросов)"
                            : `запросов: ${s.requests} · ошибок: ${s.errorRate}%`}
                          {s.lastError ? ` · ${s.lastError.code}` : ""}
                        </div>
                      </div>
                      <span className="vc-ev-when">
                        {s.p95Ms !== null ? `${s.p95Ms} мс` : "—"}
                        <small>{s.status === "ok" ? "ОК" : s.status === "no_data" ? "нет" : "сбой"}</small>
                      </span>
                    </div>
                  ))}
                  {sysHealth && (
                    <p className="vc-sub" style={{ marginTop: 10 }}>
                      Очередь календаря: {sysHealth.queues.pendingDeliveries} в ожидании · {sysHealth.queues.failedDeliveries} отказов ·
                      схема v{sysHealth.schemaVersion} · контент v:{sysHealth.curriculumVersion || "—"}
                    </p>
                  )}
                </>
              )}
            </section>
          )}

          {/* ALL EXISTING ADMIN STUDIO TOOLS PRESERVED */}
          <section className="vc-card">
            <h2 className="vc-h2" style={{ marginBottom: 6 }}>Инструменты студии</h2>
            <p className="vc-sub" style={{ marginBottom: 8 }}>Все прежние функции админ-панели сохранены полностью</p>
            <button type="button" className="vc-event-row" data-testid="admin-tab-courses" onClick={() => onOpenLegacyTool("courses")}>
              <span className="vc-badge"><BookOpen size={20} /></span>
              <span className="vc-grow">
                <span className="vc-ev-title">Курсы и модули</span>
                <span className="vc-sub" style={{ display: "block" }}>Редактор шагов, экспорт, импорт, сохранение на сервер</span>
              </span>
              <ChevronRight size={17} />
            </button>
            <button type="button" className="vc-event-row" data-testid="admin-tab-bank" onClick={() => onOpenLegacyTool("bank")}>
              <span className="vc-badge"><Library size={20} /></span>
              <span className="vc-grow">
                <span className="vc-ev-title">Быстрые задачи ({(curriculum.problemBank || []).length})</span>
                <span className="vc-sub" style={{ display: "block" }}>Добавление, редактирование и удаление задач банка</span>
              </span>
              <ChevronRight size={17} />
            </button>
            {perms.manageAccess && (
              <button type="button" className="vc-event-row" data-testid="admin-tab-keys" onClick={() => onOpenLegacyTool("keys")}>
                <span className="vc-badge"><KeyRound size={20} /></span>
                <span className="vc-grow">
                  <span className="vc-ev-title">Ключи, доступы и анти-слив</span>
                  <span className="vc-sub" style={{ display: "block" }}>Генератор ключей, сброс устройств, водяные знаки, перезагрузка</span>
                </span>
                <ChevronRight size={17} />
              </button>
            )}
            <button type="button" className="vc-event-row" data-testid="admin-tab-chats" onClick={() => onOpenLegacyTool("chats")}>
              <span className="vc-badge is-purple"><DatabaseZap size={20} /></span>
              <span className="vc-grow">
                <span className="vc-ev-title">ИИ-настройки и все диалоги</span>
                <span className="vc-sub" style={{ display: "block" }}>AI Studio, DeepSeek, лимиты, системный промпт</span>
              </span>
              <ChevronRight size={17} />
            </button>
            {perms.viewMonitoring && (
              <button type="button" className="vc-event-row" data-testid="admin-tab-monitor" onClick={() => onOpenLegacyTool("monitor")}>
                <span className="vc-badge"><Activity size={20} /></span>
                <span className="vc-grow">
                  <span className="vc-ev-title">Подробный мониторинг и лента</span>
                  <span className="vc-sub" style={{ display: "block" }}>Полный список модулей по трекам и живой журнал</span>
                </span>
                <ChevronRight size={17} />
              </button>
            )}
          </section>

          {perms.manageOps && sysHealth?.audit && sysHealth.audit.length > 0 && (
            <section className="vc-card">
              <h2 className="vc-h2" style={{ marginBottom: 8 }}>Журнал действий</h2>
              {sysHealth.audit.slice(0, 15).map((a) => (
                <div key={a.id} className="vc-event-row" style={{ cursor: "default", minHeight: 46 }}>
                  <span className="vc-badge is-purple"><Shield size={17} /></span>
                  <span className="vc-grow">
                    <span className="vc-ev-title">{a.action}</span>
                    <span className="vc-sub" style={{ display: "block" }}>{a.target} · {a.result}</span>
                  </span>
                  <span className="vc-sub">{formatRel(a.at)}</span>
                </div>
              ))}
            </section>
          )}
        </div>
      )}

      {/* ============ ADMIN 5-TAB BOTTOM BAR ============ */}
      <nav className="vc-admin-bottom-nav" aria-label="Навигация управления">
        <div className="vc-admin-bottom-inner">
          {(
            [
              { id: "overview", label: "Обзор", Icon: LayoutGrid },
              { id: "students", label: "Ученики", Icon: Users },
              { id: "events", label: "События", Icon: Calendar },
              { id: "help", label: "Помощь", Icon: MessageCircle },
              { id: "system", label: "Система", Icon: Settings },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              data-testid={`admin-nav-${id}`}
              className={`vc-admin-nav-btn ${activeTab === id ? "is-active" : ""}`}
              onClick={() => onChangeTab(id)}
            >
              <Icon size={20} strokeWidth={2.1} />
              <span>{label}</span>
              {id === "help" && unreadAdminChats > 0 && (
                <span className="vc-admin-nav-badge">{unreadAdminChats > 99 ? "99+" : unreadAdminChats}</span>
              )}
            </button>
          ))}
        </div>
      </nav>

      {/* ============ MODALS ============ */}
      {ovKpiDialog && overview && (
        <div className="vc-modal-backdrop" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setOvKpiDialog(null); }}>
          <div className="vc-modal-card">
            <div className="vc-modal-head">
              <h2 className="vc-h2">
                {ovKpiDialog === "active" ? "Занимались" : ovKpiDialog === "first" ? "Верно с первой" : "Запросы ИИ"}
              </h2>
              <button type="button" className="vc-icon-btn is-sm" aria-label="Закрыть" onClick={() => setOvKpiDialog(null)}><X size={18} /></button>
            </div>
            {ovKpiDialog === "active" && (
              <p>Уникальных учеников с проверками или теорией: <strong>{overview.activeStudents}</strong> из {overview.totalStudents}. Общее активное время: {formatDurationMin(overview.activeMsTotal)}.</p>
            )}
            {ovKpiDialog === "first" && (
              <p>Групповая доля первых проверок: <strong>{overview.firstCorrect} / {overview.firstDenominator}</strong> ({overview.firstRate !== null ? `${Math.round(overview.firstRate * 100)}%` : "нет данных"}).</p>
            )}
            {ovKpiDialog === "ai" && (
              <p>Сегодня запросов: <strong>{overview.aiTodayRequests}</strong> (AI Studio: {overview.aiTodayPrimary}, DeepSeek: {overview.aiTodayFallback}). Оценка стоимости DeepSeek: ~{overview.aiTodayCostCny.toFixed(4)}¥. Ответы администратора не списываются.</p>
            )}
          </div>
        </div>
      )}

      {(selectedStudent || stDetailLoading) && (
        <div className="vc-modal-backdrop" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setSelectedStudent(null); }}>
          <div className="vc-modal-card">
            <div className="vc-modal-head">
              <h2 className="vc-h2">
                {selectedStudent ? `${selectedStudent.profile.displayName}${selectedStudent.profile.grade ? ` · ${selectedStudent.profile.grade} кл.` : ""}` : "Загрузка…"}
              </h2>
              <button type="button" className="vc-icon-btn is-sm" aria-label="Закрыть" onClick={() => setSelectedStudent(null)}><X size={18} /></button>
            </div>
            {selectedStudent && (
              <>
                <span className={`vc-status-pill ${selectedStudent.isOnline ? "is-ok" : ""}`}>
                  {selectedStudent.isOnline ? "Онлайн" : `Был(а): ${formatRel(selectedStudent.lastSeenAt)}`}
                </span>
                <p style={{ marginTop: 10 }}><strong>Текущее:</strong> {selectedStudent.currentActivity || "—"}</p>
                <div className="vc-track">
                  <i className="is-yes" style={{ flex: Math.max(1, selectedStudent.totals.solved) }} />
                  <i style={{ flex: 5 }} />
                </div>
                <p className="vc-sub">
                  Решено уникальных: <strong>{selectedStudent.totals.solved}</strong> (проверено: {selectedStudent.totals.solvedVerified}, вручную: {selectedStudent.totals.solvedMarkedReal}) ·
                  восстановлено: <strong>{selectedStudent.totals.recovered}</strong> ·
                  активное время (7 дн.): <strong>{formatDurationMin(selectedStudent.period7.activeMs)}</strong> ·
                  заряд ИИ: <strong>{selectedStudent.quota.remainingPct}%</strong>
                </p>
                <h3 className="vc-h3" style={{ marginTop: 14 }}>Хронология</h3>
                {selectedStudent.timeline.length === 0 ? (
                  <p className="vc-sub">Сохранённых фактов пока нет.</p>
                ) : (
                  selectedStudent.timeline.slice(0, 10).map((f) => (
                    <div key={f.id} className="vc-event-row" style={{ cursor: "default", minHeight: 42 }}>
                      <span className="vc-grow">
                        <strong>{f.kind}</strong> · {f.title || f.item}
                        {f.ok === false ? " (ошибка)" : f.ok === true ? " (верно)" : ""}
                      </span>
                      {f.lessonId && lessonMap.has(f.lessonId) && (
                        <button
                          type="button"
                          className="vc-btn is-soft"
                          style={{ minHeight: 32, padding: "0 8px", fontSize: 12 }}
                          onClick={() => {
                            const les = lessonMap.get(f.lessonId!);
                            if (les) onPreviewLesson(les, f.stepIndex ?? 0);
                          }}
                        >
                          Открыть
                        </button>
                      )}
                    </div>
                  ))
                )}
                <button type="button" className="vc-btn is-action is-wide" style={{ marginTop: 14 }} onClick={() => setSelectedStudent(null)}>
                  Закрыть карточку
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {evPreview && (
        <div className="vc-modal-backdrop" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setEvPreview(null); }}>
          <div className="vc-modal-card">
            <div className="vc-modal-head">
              <h2 className="vc-h2">Предпросмотр карточки ученика</h2>
              <button type="button" className="vc-icon-btn is-sm" aria-label="Закрыть" onClick={() => setEvPreview(null)}><X size={18} /></button>
            </div>
            <div className="vc-notice">
              Получателей в выбранной аудитории: <strong>{evPreview.recipientCount}</strong>
            </div>
            <h3 className="vc-h3">{evPreview.event.title}</h3>
            <p className="vc-sub">
              {EVENT_TYPE_LABELS[evPreview.event.type]} ·{" "}
              {evPreview.event.endDateInclusive && evPreview.event.endDateInclusive !== evPreview.event.localDate
                ? `${evPreview.event.localDate} — ${evPreview.event.endDateInclusive}`
                : evPreview.event.localDate}{" "}
              · {evPreview.event.allDay ? "Весь день" : evPreview.event.timeStr}
            </p>
            {evPreview.event.note && <p style={{ whiteSpace: "pre-wrap" }}>{evPreview.event.note}</p>}
            {(evPreview.event.sourceStatus || evPreview.event.sheetCell || evPreview.event.adminNote) && (
              <div className="vc-notice is-warn" style={{ marginTop: 10 }}>
                <div className="vc-sub" style={{ marginTop: 0 }}><strong>Служебные заметки (не видны ученикам)</strong></div>
                {evPreview.event.sourceStatus && <div className="vc-sub">Статус источника: {evPreview.event.sourceStatus}</div>}
                {evPreview.event.sheetCell && <div className="vc-sub">Ячейка таблицы: {evPreview.event.sheetCell}</div>}
                {evPreview.event.adminNote && <div className="vc-sub">{evPreview.event.adminNote}</div>}
              </div>
            )}
            {evPreview.event.revisions && evPreview.event.revisions.length > 0 && (
              <>
                <h3 className="vc-h3" style={{ marginTop: 14 }}>История ревизий</h3>
                {evPreview.event.revisions.slice(-5).reverse().map((r) => (
                  <p key={r.revision} className="vc-sub">рев. {r.revision}: {r.summary} ({r.actor})</p>
                ))}
              </>
            )}
          </div>
        </div>
      )}

      {evEditor && (
        <div className="vc-modal-backdrop" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setEvEditor(null); }}>
          <div className="vc-modal-card">
            <div className="vc-modal-head">
              <h2 className="vc-h2">{evEditor.mode === "edit" ? "Редактировать событие" : "Новое событие школы"}</h2>
              <button type="button" className="vc-icon-btn is-sm" aria-label="Закрыть" onClick={() => setEvEditor(null)}><X size={18} /></button>
            </div>
            {fError && <div className="vc-notice is-err">{fError}</div>}
            {evConflict && (
              <div className="vc-notice is-warn">
                На сервере уже рев. {evConflict.revision}: «{evConflict.title}» ({evConflict.localDate}).
                <button type="button" className="vc-btn is-soft" style={{ marginTop: 8, minHeight: 34 }} onClick={() => openEditSchoolEvent(evConflict)}>
                  Загрузить свежую версию
                </button>
              </div>
            )}
            <form onSubmit={(e) => void handleSubmitSchoolEvent(e)}>
              <label className="vc-label">
                Название
                <input className="vc-input" required maxLength={120} value={fTitle} onChange={(e) => setFTitle(e.target.value)} />
              </label>
              <div className="vc-row" style={{ gap: 8 }}>
                <label className="vc-label" style={{ flex: 1 }}>
                  Тип
                  <select className="vc-select" value={fType} onChange={(e) => setFType(Number(e.target.value))}>
                    {EVENT_TYPE_LABELS.map((l, i) => <option key={l} value={i}>{l}</option>)}
                  </select>
                </label>
                <label className="vc-label" style={{ flex: 1 }}>
                  Олимпиада
                  <input className="vc-input" maxLength={80} value={fOlympiad} onChange={(e) => setFOlympiad(e.target.value)} placeholder="ВсОШ" />
                </label>
              </div>
              <label className="vc-label">
                Этап
                <input className="vc-input" maxLength={80} value={fStage} onChange={(e) => setFStage(e.target.value)} placeholder="Региональный этап" />
              </label>
              <div className="vc-row" style={{ gap: 8 }}>
                <label className="vc-label" style={{ flex: 1 }}>
                  Дата
                  <input type="date" required className="vc-input" value={fDate} onChange={(e) => setFDate(e.target.value)} />
                </label>
                {!fAllDay && (
                  <label className="vc-label" style={{ flex: 1 }}>
                    Время
                    <input type="time" required className="vc-input" value={fTime} onChange={(e) => setFTime(e.target.value)} />
                  </label>
                )}
              </div>
              <label className="vc-check">
                <input type="checkbox" checked={fAllDay} onChange={(e) => setFAllDay(e.target.checked)} />
                <span>Весь день</span>
              </label>
              <label className="vc-label">
                Часовой пояс организатора
                <select className="vc-select" value={fTz} onChange={(e) => setFTz(e.target.value)}>
                  <option value="Asia/Yekaterinburg">Asia/Yekaterinburg</option>
                  <option value="Europe/Moscow">Europe/Moscow</option>
                  <option value="Asia/Novosibirsk">Asia/Novosibirsk</option>
                  <option value="UTC">UTC</option>
                </select>
              </label>
              <label className="vc-label">
                Официальный HTTPS-источник
                <input type="url" className="vc-input" value={fUrl} onChange={(e) => setFUrl(e.target.value)} placeholder="https://vos.olimpiada.ru/..." />
              </label>
              <label className="vc-label">
                Описание / инструкция
                <textarea className="vc-textarea" maxLength={1200} value={fNote} onChange={(e) => setFNote(e.target.value)} />
              </label>
              {evScope.allSchool && (
                <label className="vc-check">
                  <input type="checkbox" checked={fAudAll} onChange={(e) => setFAudAll(e.target.checked)} />
                  <span>Всем ученикам в школе</span>
                </label>
              )}
              {!fAudAll && (
                <>
                  <div className="vc-label">Классы:</div>
                  <div className="vc-filters">
                    {ALL_GRADES.filter((g) => evScope.allowedGrades.includes(g)).map((g) => {
                      const on = fAudGrades.includes(g);
                      return (
                        <button key={g} type="button" className={`vc-chip ${on ? "is-sel" : ""}`} onClick={() => setFAudGrades((prev) => on ? prev.filter((x) => x !== g) : [...prev, g])}>
                          {g} кл.
                        </button>
                      );
                    })}
                  </div>
                  <div className="vc-label">Треки:</div>
                  <div className="vc-filters">
                    {ALL_TRACKS.filter((t) => evScope.allowedTracks.includes(t.id)).map((t) => {
                      const on = fAudTracks.includes(t.id);
                      return (
                        <button key={t.id} type="button" className={`vc-chip ${on ? "is-sel" : ""}`} onClick={() => setFAudTracks((prev) => on ? prev.filter((x) => x !== t.id) : [...prev, t.id])}>
                          {t.label}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
              <label className="vc-check">
                <input type="checkbox" checked={fVerified} onChange={(e) => setFVerified(e.target.checked)} />
                <span>Дата и источник проверены ответственным</span>
              </label>
              {evEditor.mode === "edit" && (
                <label className="vc-check">
                  <input type="checkbox" checked={fSigChange} onChange={(e) => setFSigChange(e.target.checked)} />
                  <span>Существенный перенос (попросить учеников подтвердить заново)</span>
                </label>
              )}
              {evEditor.mode === "new" && (
                <label className="vc-label">
                  Публикация
                  <select className="vc-select" value={fPublishMode} onChange={(e) => setFPublishMode(e.target.value as "draft" | "now" | "schedule")}>
                    <option value="draft">Сохранить как черновик</option>
                    <option value="now">Опубликовать сразу</option>
                    <option value="schedule">Запланировать по времени</option>
                  </select>
                </label>
              )}
              {evEditor.mode === "new" && fPublishMode === "schedule" && (
                <label className="vc-label">
                  Время публикации
                  <input type="datetime-local" required className="vc-input" value={fPublishAt} onChange={(e) => setFPublishAt(e.target.value)} />
                </label>
              )}
              <button type="submit" className="vc-btn is-action is-wide" style={{ marginTop: 14 }} disabled={fSaving}>
                {fSaving ? "Сохранение…" : "Сохранить событие"}
              </button>
            </form>
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          style={{
            position: "fixed",
            bottom: 92,
            left: "50%",
            transform: "translateX(-50%)",
            background: "var(--vc-ink)",
            color: "var(--vc-card)",
            padding: "10px 16px",
            borderRadius: 12,
            fontWeight: 800,
            fontSize: 14,
            zIndex: 1300,
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
