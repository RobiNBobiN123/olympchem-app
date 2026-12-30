import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  ExternalLink,
  FlaskConical,
  LockKeyhole,
  LogOut,
  Monitor,
  Moon,
  Pencil,
  PencilLine,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  Sun,
  Table2,
  Trash2,
  Trophy,
  UserRound,
  X,
} from "lucide-react";
import { formatAccessSummary } from "../access";
import { AppThemeMode } from "../theme";
import {
  AuthSession,
  ControlAward,
  ControlCabinetPayload,
  ControlCalendarEvent,
  ControlReviewItem,
  KeyAccessConfig,
} from "../types";
import {
  createPrivateEventApi,
  deletePrivateEventApi,
  fetchCalendarEvents,
  fetchControlCabinet,
  loadControlCache,
  markControlNotificationsRead,
  setSchoolEventMarkApi,
  updateControlProfile,
  updatePrivateEventApi,
} from "./api";
import { ControlHeroArt } from "./ControlHeroArt";
import { downloadIcsCopy, EVENT_TYPE_COLORS, EVENT_TYPE_LABELS } from "./ics";

interface CabinetViewProps {
  session: AuthSession;
  access: KeyAccessConfig;
  themeMode: AppThemeMode;
  calendarEnabled: boolean;
  analyticsEnabled: boolean;
  onChangeTheme: (mode: AppThemeMode) => void;
  onLogout: () => void;
  onOpenAdmin?: () => void;
  onProfileDisplayName?: (name: string) => void;
  onOpenReviewTarget?: (item: ControlReviewItem) => void;
  onOpenManualReal?: (id: number) => void;
  initialTab?: "profile" | "analytics" | "collection";
  onReturnTabConsumed?: () => void;
}

const SECTION_LABELS: Record<string, string> = {
  general: "Общая химия",
  inorganic: "Неорганика",
  physical: "Физхимия",
  organic: "Органика",
  analytical: "Аналитика",
  biochem_polymers: "Биохимия",
};

const DOW_SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

function toLocalDateStr(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function addDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return toLocalDateStr(dt);
}

function shortDateRu(dateStr: string): string {
  const m = String(dateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateStr;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dt.toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
}

function zoneShortLabel(tz: string): string {
  if (tz === "Europe/Moscow") return "МСК";
  if (tz === "Asia/Yekaterinburg") return "Екб";
  if (tz === "Asia/Novosibirsk") return "Нск";
  if (tz === "Asia/Almaty") return "Алматы";
  if (tz === "UTC") return "UTC";
  return tz.split("/").pop()?.replace(/_/g, " ") || tz;
}

function formatEventTimeDual(ev: ControlCalendarEvent, userTz: string): string {
  if (ev.allDay || !ev.timeStr) return "Весь день";
  const srcLabel = zoneShortLabel(ev.sourceTimezone);
  const srcPart = `${ev.timeStr} ${srcLabel}`;
  if (!ev.dueAtUtc || !userTz || userTz === ev.sourceTimezone) return srcPart;
  try {
    const dt = new Date(ev.dueAtUtc);
    const localTime = new Intl.DateTimeFormat("ru-RU", {
      timeZone: userTz,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(dt);
    const localLabel = zoneShortLabel(userTz);
    return localTime === ev.timeStr && localLabel === srcLabel
      ? srcPart
      : `${localTime} ${localLabel} (${srcPart})`;
  } catch {
    return srcPart;
  }
}

function formatEventRangeRu(ev: ControlCalendarEvent): string {
  const s = ev.startDate || ev.localDate;
  const e = ev.endDateInclusive || ev.localDate;
  if (s === e) return shortDateRu(s);
  return `${shortDateRu(s)} — ${shortDateRu(e)}`;
}

function eventNextBoundary(ev: ControlCalendarEvent, todayStr: string): string {
  const s = ev.startDate || ev.localDate;
  const e = ev.endDateInclusive || ev.localDate;
  if (s >= todayStr) return s;
  if (e >= todayStr) return e;
  return ev.actionDate || e;
}

function boundaryLabelForDay(ev: ControlCalendarEvent, dayStr: string): string {
  const s = ev.startDate || ev.localDate;
  const e = ev.endDateInclusive || ev.localDate;
  if (ev.kind === "opening" && dayStr === s) return "Открытие";
  if (s === e) return ev.action || "Событие";
  if (dayStr === s) return "Начало";
  if (dayStr === e) return ev.action || "Окончание";
  return "Идёт сейчас";
}

function statusBadgeInfo(ev: ControlCalendarEvent): { label: string; cls: string } | null {
  if (ev.scope !== "school") return null;
  if (ev.state === "archived" || ev.sourceStatus === "archive") return { label: "Архив", cls: "is-archive" };
  if (ev.sourceStatus === "listed") return { label: "По сводному расписанию", cls: "is-listed" };
  if (ev.sourceStatus === "tentative") return { label: "Предварительно", cls: "is-tentative" };
  if (ev.sourceStatus === "verified") return { label: "Проверено", cls: "is-verified" };
  return null;
}

function eventHitsBoundary(ev: ControlCalendarEvent, dayStr: string): boolean {
  const s = ev.startDate || ev.localDate;
  const e = ev.endDateInclusive || ev.localDate;
  return s === dayStr || e === dayStr || ev.localDate === dayStr;
}

function isInteriorActiveDay(ev: ControlCalendarEvent, dayStr: string): boolean {
  const s = ev.startDate || ev.localDate;
  const e = ev.endDateInclusive || ev.localDate;
  return s < dayStr && dayStr < e;
}

function formatDueBadge(ev: ControlCalendarEvent, todayStr: string): { main: string; sub: string; due: boolean } {
  const targetDate = eventNextBoundary(ev, todayStr);
  const isToday = targetDate === todayStr;
  const isTomorrow = targetDate === addDays(todayStr, 1);
  const sub = ev.scope === "school" ? (ev.olympiad || "От Valent") : "Личное";
  if (ev.state === "cancelled") return { main: "Отменено", sub, due: true };
  if (ev.state === "archived" || ev.sourceStatus === "archive") return { main: shortDateRu(ev.endDateInclusive || ev.localDate), sub, due: false };
  if (ev.done) return { main: "Отмечено", sub, due: false };
  if (isToday) return { main: "Сегодня", sub, due: true };
  if (isTomorrow) return { main: "Завтра", sub, due: true };
  return {
    main: shortDateRu(targetDate),
    sub,
    due: false,
  };
}

function EventTypeIcon({ type }: { type: number }) {
  if (type === 1) return <Clock3 size={21} strokeWidth={2.1} />;
  if (type === 2) return <Trophy size={21} strokeWidth={2.1} />;
  if (type === 3) return <BookOpen size={21} strokeWidth={2.1} />;
  return <PencilLine size={21} strokeWidth={2.1} />;
}

function maskKey(code: string): string {
  if (!code || code.length < 8) return "••••";
  return `${code.slice(0, 6)}••••${code.slice(-4)}`;
}

function clampDayInMonth(year: number, month0: number, prevDay: number): string {
  const maxDay = new Date(year, month0 + 1, 0).getDate();
  const safeDay = Math.min(prevDay, maxDay);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${year}-${p(month0 + 1)}-${p(safeDay)}`;
}

export function CabinetView({
  session,
  access,
  themeMode,
  calendarEnabled,
  analyticsEnabled,
  onChangeTheme,
  onLogout,
  onOpenAdmin,
  onProfileDisplayName,
  onOpenReviewTarget,
  onOpenManualReal,
  initialTab = "profile",
  onReturnTabConsumed,
}: CabinetViewProps) {
  const todayStr = useMemo(() => toLocalDateStr(new Date()), []);
  const [tab, setTab] = useState<"profile" | "analytics" | "collection">(initialTab);
  const [fullCal, setFullCal] = useState(false);
  const [calFilter, setCalFilter] = useState<"all" | "school" | "private" | "archive">("all");
  const [calGradeFilter, setCalGradeFilter] = useState<string>("all");
  const [awaitingOpen, setAwaitingOpen] = useState(false);
  const [selectedDay, setSelectedDay] = useState(todayStr);
  const [calYear, setCalYear] = useState(() => new Date().getFullYear());
  const [calMonth0, setCalMonth0] = useState(() => new Date().getMonth());
  const [showTableWeek, setShowTableWeek] = useState(false);
  const [showTableSec, setShowTableSec] = useState(false);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);

  const [data, setData] = useState<ControlCabinetPayload | null>(null);
  const [offlineAt, setOfflineAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [poppedAward, setPoppedAward] = useState<string | null>(null);

  // Dialogs
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [kpiModal, setKpiModal] = useState<"solved" | "streak" | "awards" | null>(null);
  const [awardModal, setAwardModal] = useState<ControlAward | null>(null);
  const [eventModal, setEventModal] = useState<ControlCalendarEvent | null>(null);
  const [eventEditorOpen, setEventEditorOpen] = useState<{ mode: "new" | "edit"; target?: ControlCalendarEvent; defaultDate: string } | null>(null);
  const [dayBarDetail, setDayBarDetail] = useState<{ date: string; solved: number; attempts: number; wrong: number } | null>(null);

  // Edit profile form
  const [profName, setProfName] = useState(session.displayName);
  const [profGrade, setProfGrade] = useState("");
  const [profTarget, setProfTarget] = useState("ВсОШ РЭ");
  const [profGoal, setProfGoal] = useState(5);
  const [profTz, setProfTz] = useState("Asia/Yekaterinburg");
  const [savingProf, setSavingProf] = useState(false);

  // Private event form
  const [evName, setEvName] = useState("");
  const [evType, setEvType] = useState(0);
  const [evDate, setEvDate] = useState(todayStr);
  const [evTime, setEvTime] = useState("18:00");
  const [evAllDay, setEvAllDay] = useState(false);
  const [evNote, setEvNote] = useState("");
  const [evAlert, setEvAlert] = useState(1440);
  const [savingEv, setSavingEv] = useState(false);
  const [evFormError, setEvFormError] = useState<string | null>(null);

  const lastFocusRef = useRef<HTMLElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (initialTab) {
      setTab(initialTab);
      onReturnTabConsumed?.();
    }
  }, [initialTab, onReturnTabConsumed]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((c) => (c === msg ? null : c)), 2800);
  }, []);

  const loadCabinet = useCallback(async (silent = false) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await fetchControlCabinet(session.code, { signal: ctrl.signal });
      if (ctrl.signal.aborted) return;
      setData(res);
      setOfflineAt(null);
      setProfName(res.profile.displayName || session.displayName);
      setProfGrade(res.profile.grade || "");
      setProfTarget(res.profile.target || "ВсОШ РЭ");
      setProfGoal(res.profile.weeklyGoal || 5);
      setProfTz(res.profile.timezone || "Asia/Yekaterinburg");
      const fresh = res.awards.find((a) => a.newlyEarned);
      if (fresh) {
        setPoppedAward(fresh.code);
        window.setTimeout(() => setPoppedAward(null), 900);
      }
    } catch (err) {
      if (ctrl.signal.aborted) return;
      const cached = loadControlCache<ControlCabinetPayload>("cabinet", session.code);
      if (cached) {
        setData(cached.data);
        setOfflineAt(cached.at);
      }
      setError(err instanceof Error ? err.message : "Не удалось загрузить кабинет");
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, [session.code, session.displayName]);

  useEffect(() => {
    void loadCabinet(false);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadCabinet(true);
    }, 45_000);
    const onFocus = () => void loadCabinet(true);
    window.addEventListener("focus", onFocus);
    return () => {
      abortRef.current?.abort();
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [loadCabinet]);

  // Escape key closes top-most dialog or full calendar
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (eventEditorOpen) { setEventEditorOpen(null); lastFocusRef.current?.focus(); return; }
      if (eventModal) { setEventModal(null); lastFocusRef.current?.focus(); return; }
      if (awardModal) { setAwardModal(null); lastFocusRef.current?.focus(); return; }
      if (kpiModal) { setKpiModal(null); lastFocusRef.current?.focus(); return; }
      if (settingsOpen) { setSettingsOpen(false); lastFocusRef.current?.focus(); return; }
      if (dayBarDetail) { setDayBarDetail(null); return; }
      if (fullCal) setFullCal(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [eventEditorOpen, eventModal, awardModal, kpiModal, settingsOpen, dayBarDetail, fullCal]);

  const rememberFocus = () => {
    lastFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  };

  const openNewEvent = (defaultDate = selectedDay) => {
    rememberFocus();
    setEvName("");
    setEvType(0);
    setEvDate(defaultDate);
    setEvTime("18:00");
    setEvAllDay(false);
    setEvNote("");
    setEvAlert(1440);
    setEvFormError(null);
    setEventEditorOpen({ mode: "new", defaultDate });
  };

  const openEditEvent = (ev: ControlCalendarEvent) => {
    rememberFocus();
    setEventModal(null);
    setEvName(ev.title);
    setEvType(ev.type);
    setEvDate(ev.localDate);
    setEvTime(ev.timeStr || "18:00");
    setEvAllDay(Boolean(ev.allDay));
    setEvNote(ev.note || "");
    setEvAlert(ev.alertMinutes ?? 1440);
    setEvFormError(null);
    setEventEditorOpen({ mode: "edit", target: ev, defaultDate: ev.localDate });
  };

  const handleSavePrivateEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!evName.trim()) {
      setEvFormError("Введите название события");
      return;
    }
    setSavingEv(true);
    setEvFormError(null);
    try {
      if (eventEditorOpen?.mode === "edit" && eventEditorOpen.target) {
        await updatePrivateEventApi(session.code, eventEditorOpen.target.id, {
          title: evName.trim(),
          type: evType,
          localDate: evDate,
          timeStr: evTime,
          allDay: evAllDay,
          note: evNote,
          alertMinutes: evAlert,
        });
        showToast("Событие обновлено");
      } else {
        await createPrivateEventApi(session.code, {
          title: evName.trim(),
          type: evType,
          localDate: evDate,
          timeStr: evTime,
          allDay: evAllDay,
          note: evNote,
          alertMinutes: evAlert,
        });
        showToast("Личное событие добавлено");
      }
      setSelectedDay(evDate);
      const [y, m] = evDate.split("-").map(Number);
      setCalYear(y);
      setCalMonth0(m - 1);
      setEventEditorOpen(null);
      await loadCabinet(true);
    } catch (err) {
      setEvFormError(err instanceof Error ? err.message : "Не удалось сохранить событие");
    } finally {
      setSavingEv(false);
    }
  };

  const handleDeletePrivate = async (ev: ControlCalendarEvent) => {
    if (!window.confirm(`Удалить «${ev.title}»?`)) return;
    try {
      await deletePrivateEventApi(session.code, ev.id);
      setEventModal(null);
      showToast("Событие удалено");
      await loadCabinet(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка удаления");
    }
  };

  const handleToggleEventMark = async (ev: ControlCalendarEvent) => {
    try {
      if (ev.scope === "school") {
        const nextMarked = ev.needsReconfirm ? true : !ev.done;
        await setSchoolEventMarkApi(session.code, ev.id, { marked: nextMarked });
        showToast(nextMarked ? "Отмечено в кабинете" : "Отметка снята");
      } else {
        await updatePrivateEventApi(session.code, ev.id, { done: !ev.done });
        showToast(!ev.done ? "Отмечено выполненным" : "Возвращено в список");
      }
      setEventModal(null);
      await loadCabinet(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Не удалось сохранить отметку");
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProf(true);
    try {
      const res = await updateControlProfile(session.code, {
        displayName: profName.trim() || session.displayName,
        grade: profGrade,
        target: profTarget.trim() || "ВсОШ РЭ",
        weeklyGoal: profGoal,
        timezone: profTz,
      });
      onProfileDisplayName?.(res.profile.displayName);
      setSettingsOpen(false);
      showToast("Профиль сохранён");
      await loadCabinet(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Ошибка сохранения профиля");
    } finally {
      setSavingProf(false);
    }
  };

  const handlePickAvatar = async (code: string) => {
    try {
      await updateControlProfile(session.code, { avatarElement: code });
      setAwardModal(null);
      showToast("Элемент поставлен на аватар");
      await loadCabinet(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Нельзя выбрать этот элемент");
    }
  };

  const handleMarkNotificationsRead = async () => {
    try {
      await markControlNotificationsRead(session.code);
      await loadCabinet(true);
    } catch {
      // non-fatal
    }
  };

  const refreshCalendarOnly = async () => {
    try {
      const cal = await fetchCalendarEvents(session.code);
      setData((prev) => (prev ? { ...prev, calendar: cal } : prev));
    } catch {
      // keep existing
    }
  };

  const events = data?.calendar?.events ?? [];
  const scheduleMeta = data?.calendar?.scheduleMeta ?? null;
  const userTz = data?.timezone || "Asia/Yekaterinburg";
  const archiveCount = useMemo(
    () => events.filter((e) => e.state === "archived" || e.sourceStatus === "archive").length,
    [events]
  );
  const awaitingOlympiads = useMemo(
    () => (scheduleMeta?.olympiads ?? []).filter((o) => o.awaitingDates || o.watch),
    [scheduleMeta]
  );
  const filteredEvents = useMemo(
    () =>
      events.filter((e) => {
        const isArch = e.state === "archived" || e.sourceStatus === "archive";
        if (calFilter === "archive") {
          if (!isArch) return false;
        } else {
          if (isArch) return false;
          if (calFilter !== "all" && e.scope !== calFilter) return false;
        }
        if (calGradeFilter !== "all" && Array.isArray(e.grades) && e.grades.length > 0) {
          if (!e.grades.includes(Number(calGradeFilter))) return false;
        }
        return true;
      }),
    [events, calFilter, calGradeFilter]
  );

  const upcoming3 = useMemo(
    () =>
      events
        .filter((e) => {
          const isArch = e.state === "archived" || e.sourceStatus === "archive";
          const end = e.endDateInclusive || e.localDate;
          return !isArch && e.state !== "cancelled" && !e.done && end >= todayStr;
        })
        .sort((a, b) => {
          const ba = eventNextBoundary(a, todayStr);
          const bb = eventNextBoundary(b, todayStr);
          if (ba !== bb) return ba.localeCompare(bb);
          return (a.actionDate || a.localDate).localeCompare(b.actionDate || b.localDate);
        })
        .slice(0, 4),
    [events, todayStr]
  );

  const sevenDays = useMemo(() => {
    const out: Array<{ date: string; dow: string; day: number; dots: string[] }> = [];
    for (let i = 0; i < 7; i++) {
      const ds = addDays(todayStr, i);
      const [y, m, d] = ds.split("-").map(Number);
      const dt = new Date(y, m - 1, d);
      const dowIdx = (dt.getDay() + 6) % 7;
      const dots = Array.from(
        new Set(
          events
            .filter((e) => e.state !== "cancelled" && e.state !== "archived" && eventHitsBoundary(e, ds))
            .map((e) => EVENT_TYPE_COLORS[e.type]?.dot || "#91530a")
        )
      ).slice(0, 3);
      out.push({ date: ds, dow: DOW_SHORT[dowIdx].toLowerCase(), day: d, dots });
    }
    return out;
  }, [todayStr, events]);

  const monthCells = useMemo(() => {
    const first = new Date(calYear, calMonth0, 1);
    const startOffset = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(calYear, calMonth0 + 1, 0).getDate();
    const cells: Array<{ empty: true } | { empty: false; date: string; day: number; dots: string[] }> = [];
    for (let i = 0; i < startOffset; i++) cells.push({ empty: true });
    const p = (n: number) => String(n).padStart(2, "0");
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${calYear}-${p(calMonth0 + 1)}-${p(d)}`;
      // One marker per event per date on start/end boundaries (no 100-day spam)
      const dots = Array.from(
        new Set(
          filteredEvents
            .filter((e) => eventHitsBoundary(e, ds))
            .map((e) => EVENT_TYPE_COLORS[e.type]?.dot || "#91530a")
        )
      ).slice(0, 3);
      cells.push({ empty: false, date: ds, day: d, dots });
    }
    return cells;
  }, [calYear, calMonth0, filteredEvents]);

  const awards = data?.awards ?? [];
  const earnedAwards = awards.filter((a) => a.earned);
  const nextLocked = awards.find((a) => !a.earned && a.available) ?? null;
  const avatarAward = data?.profile?.avatarElement
    ? awards.find((a) => a.code === data.profile.avatarElement && a.earned)
    : null;

  const isAdmin = session.role === "root_admin" || session.role === "admin";
  const weekBars = data?.period7?.bars ?? [];
  const maxBarVal = Math.max(1, ...weekBars.map((b) => Math.max(b.solved, b.attempts)));

  // ==================== FULL CALENDAR SUB-VIEW ====================
  if (fullCal && calendarEnabled) {
    const p = (n: number) => String(n).padStart(2, "0");
    const monthPrefix = `${calYear}-${p(calMonth0 + 1)}`;
    const dayEvents = filteredEvents.filter((e) => eventHitsBoundary(e, selectedDay));
    const interiorActiveEvents = filteredEvents.filter(
      (e) => !eventHitsBoundary(e, selectedDay) && isInteriorActiveDay(e, selectedDay)
    );
    const otherMonthEvents = filteredEvents.filter((e) => {
      if (eventHitsBoundary(e, selectedDay)) return false;
      const s = e.startDate || e.localDate;
      const end = e.endDateInclusive || e.localDate;
      return s.startsWith(monthPrefix) || end.startsWith(monthPrefix);
    });
    // Group same-day events ONLY when they belong to the same olympiadId/name (keeping different olympiads separate!)
    const dayGroups = new Map<string, { label: string; items: ControlCalendarEvent[] }>();
    for (const ev of dayEvents) {
      const key = ev.scope === "school" && (ev.olympiadId || ev.olympiad)
        ? `org:${ev.olympiadId || ev.olympiad}`
        : `single:${ev.id}`;
      const cur = dayGroups.get(key) || { label: ev.olympiad || ev.title, items: [] };
      cur.items.push(ev);
      dayGroups.set(key, cur);
    }
    const dayGroupList = [...dayGroups.values()];
    const renderEventCard = (ev: ControlCalendarEvent, boundaryDay?: string) => {
      const badge = formatDueBadge(ev, todayStr);
      const col = EVENT_TYPE_COLORS[ev.type] || EVENT_TYPE_COLORS[0];
      const stInfo = statusBadgeInfo(ev);
      const bLbl = boundaryDay ? boundaryLabelForDay(ev, boundaryDay) : null;
      return (
        <button
          key={ev.id}
          type="button"
          className="vc-event-row"
          onClick={() => { rememberFocus(); setEventModal(ev); }}
        >
          <span className="vc-badge" style={{ background: col.bg, color: col.fg }}>
            <EventTypeIcon type={ev.type} />
          </span>
          <span className="vc-grow">
            <span className="vc-ev-title">{ev.title}</span>
            <span className="vc-sub" style={{ display: "block", marginTop: 2 }}>
              {bLbl ? `${bLbl} · ` : ""}{formatEventRangeRu(ev)} · {formatEventTimeDual(ev, userTz)}
              {ev.needsReconfirm ? " · Срок изменился" : ""}
            </span>
            {(stInfo || ev.forAdmittedOnly || (ev.grades && ev.grades.length > 0)) && (
              <span className="vc-cal-tags">
                {stInfo && <span className={`vc-cal-tag ${stInfo.cls}`}>{stInfo.label}</span>}
                {ev.forAdmittedOnly && <span className="vc-cal-tag is-admitted">Для допущенных участников</span>}
                {ev.grades && ev.grades.length > 0 && (
                  <span className="vc-cal-tag">{ev.grades.join(", ")} кл.</span>
                )}
              </span>
            )}
          </span>
          <span className={`vc-ev-when ${badge.due ? "is-due" : ""}`}>
            {badge.main}
            <small>{badge.sub}</small>
          </span>
          <ChevronRight size={17} color="var(--vc-mid)" />
        </button>
      );
    };
    const rawMonthTitle = new Date(calYear, calMonth0, 1)
      .toLocaleDateString("ru-RU", { month: "long", year: "numeric" })
      .replace(/\s*г\.$/i, "")
      .trim();
    const monthTitle = rawMonthTitle.charAt(0).toUpperCase() + rawMonthTitle.slice(1);

    const shiftMonth = (delta: number) => {
      const prevDayNum = Number(selectedDay.split("-")[2] || 1);
      const next = new Date(calYear, calMonth0 + delta, 1);
      setCalYear(next.getFullYear());
      setCalMonth0(next.getMonth());
      setSelectedDay(clampDayInMonth(next.getFullYear(), next.getMonth(), prevDayNum));
    };

    const goToday = () => {
      const now = new Date();
      setCalYear(now.getFullYear());
      setCalMonth0(now.getMonth());
      setSelectedDay(todayStr);
    };

    return (
      <div className="vc-shell" data-control-ui="cabinet" data-testid="vc-calendar-page">
        <div className="vc-head">
          <div className="vc-head-left">
            <button
              type="button"
              className="vc-icon-btn"
              aria-label="Назад в кабинет"
              onClick={() => setFullCal(false)}
            >
              <ArrowLeft size={20} strokeWidth={2.2} />
            </button>
            <h1 className="vc-h1">Календарь</h1>
          </div>
          <button type="button" className="vc-btn is-butter" onClick={goToday}>
            Сегодня
          </button>
        </div>

        <div className="vc-filters">
          {(
            [
              { id: "all", label: "Все" },
              { id: "school", label: "От Valent" },
              { id: "private", label: "Личные" },
              { id: "archive", label: `Архив (${archiveCount})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              className={`vc-chip ${calFilter === f.id ? "is-sel" : ""}`}
              onClick={() => setCalFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
          <select
            aria-label="Фильтр по классу"
            className="vc-grade-select"
            value={calGradeFilter}
            onChange={(e) => setCalGradeFilter(e.target.value)}
          >
            <option value="all">Все классы</option>
            <option value="8">8 класс</option>
            <option value="9">9 класс</option>
            <option value="10">10 класс</option>
            <option value="11">11 класс</option>
          </select>
        </div>

        <section className="vc-card vc-month-card">
          <div className="vc-month-head">
            <button type="button" className="vc-icon-btn is-sm" aria-label="Предыдущий месяц" onClick={() => shiftMonth(-1)}>
              <ChevronLeft size={19} />
            </button>
            <button
              type="button"
              className="vc-month-title"
              aria-expanded={monthPickerOpen}
              onClick={() => setMonthPickerOpen((v) => !v)}
            >
              <span>{monthTitle}</span>
            </button>
            <button type="button" className="vc-icon-btn is-sm" aria-label="Следующий месяц" onClick={() => shiftMonth(1)}>
              <ChevronRight size={19} />
            </button>
          </div>

          {monthPickerOpen && (
            <div className="vc-row" style={{ padding: "10px 14px", borderBottom: "1px solid var(--vc-line)" }}>
              <select
                aria-label="Месяц"
                className="vc-select"
                value={calMonth0}
                onChange={(e) => {
                  const m = Number(e.target.value);
                  const d = Number(selectedDay.split("-")[2] || 1);
                  setCalMonth0(m);
                  setSelectedDay(clampDayInMonth(calYear, m, d));
                }}
              >
                {Array.from({ length: 12 }, (_, idx) => (
                  <option key={idx} value={idx}>
                    {new Date(2026, idx, 1).toLocaleDateString("ru-RU", { month: "long" })}
                  </option>
                ))}
              </select>
              <input
                type="number"
                aria-label="Год"
                className="vc-input"
                style={{ width: 100 }}
                min={2024}
                max={2035}
                value={calYear}
                onChange={(e) => {
                  const y = Math.min(2035, Math.max(2024, Number(e.target.value) || calYear));
                  const d = Number(selectedDay.split("-")[2] || 1);
                  setCalYear(y);
                  setSelectedDay(clampDayInMonth(y, calMonth0, d));
                }}
              />
            </div>
          )}

          <div className="vc-month-grid">
            {DOW_SHORT.map((d) => (
              <div key={d} className="vc-month-dow">{d}</div>
            ))}
            {monthCells.map((cell, idx) =>
              cell.empty ? (
                <div key={`e-${idx}`} />
              ) : (
                <button
                  key={cell.date}
                  type="button"
                  data-testid={`vc-cal-day-${cell.date}`}
                  className={`vc-day ${cell.date === selectedDay ? "is-active" : ""} ${cell.date === todayStr ? "is-today" : ""}`}
                  onClick={() => setSelectedDay(cell.date)}
                >
                  <b>{cell.day}</b>
                  <span className="vc-dots">
                    {cell.dots.map((dot, di) => (
                      <i key={di} style={{ background: dot }} />
                    ))}
                  </span>
                </button>
              )
            )}
          </div>

          <div className="vc-legend">
            {EVENT_TYPE_LABELS.map((lbl, i) => (
              <span key={lbl}>
                <i style={{ background: EVENT_TYPE_COLORS[i].dot }} />
                {lbl}
              </span>
            ))}
          </div>
        </section>

        <section className="vc-card" style={{ marginTop: 16 }}>
          <div className="vc-row">
            <h2 className="vc-h2">
              {new Date(selectedDay + "T12:00:00").toLocaleDateString("ru-RU", {
                day: "numeric",
                month: "long",
              })}
            </h2>
            <button type="button" className="vc-btn is-soft" onClick={() => openNewEvent(selectedDay)}>
              <Plus size={16} />
              <span>Добавить</span>
            </button>
          </div>

          {dayGroupList.length === 0 ? (
            <p className="vc-sub" style={{ padding: "12px 0" }}>На эту дату нет начал или окончаний этапов.</p>
          ) : (
            dayGroupList.map((grp, gi) =>
              grp.items.length > 1 ? (
                <div key={`g-${gi}`} className="vc-day-group">
                  <div className="vc-day-group-title">{grp.label} · {grp.items.length} события в этот день</div>
                  {grp.items.map((ev) => renderEventCard(ev, selectedDay))}
                </div>
              ) : (
                renderEventCard(grp.items[0], selectedDay)
              )
            )
          )}

          {interiorActiveEvents.length > 0 && (
            <details style={{ marginTop: 12 }}>
              <summary className="vc-sub" style={{ cursor: "pointer", fontWeight: 800 }}>
                Идут сейчас ({interiorActiveEvents.length})
              </summary>
              <div style={{ marginTop: 4 }}>
                {interiorActiveEvents.map((ev) => renderEventCard(ev, selectedDay))}
              </div>
            </details>
          )}

          {otherMonthEvents.length > 0 && (
            <>
              <h3 className="vc-h3" style={{ marginTop: 18, marginBottom: 4 }}>Другие даты месяца</h3>
              {otherMonthEvents.map((ev) => renderEventCard(ev))}
            </>
          )}
        </section>

        {awaitingOlympiads.length > 0 && (
          <section className="vc-card" style={{ marginTop: 16 }}>
            <button
              type="button"
              className="vc-row"
              style={{ width: "100%", border: 0, background: "transparent", padding: 0, cursor: "pointer", textAlign: "left" }}
              onClick={() => setAwaitingOpen((v) => !v)}
              aria-expanded={awaitingOpen}
            >
              <span>
                <h2 className="vc-h2">Ждём расписание</h2>
                <span className="vc-sub">Без дат-заглушек и напоминаний ({awaitingOlympiads.length} олимпиад)</span>
              </span>
              <ChevronRight size={19} style={{ transform: awaitingOpen ? "rotate(90deg)" : "none", transition: "transform 0.15s" }} />
            </button>
            {awaitingOpen && (
              <div style={{ marginTop: 10 }}>
                {awaitingOlympiads.map((o) => (
                  <div key={o.id} className="vc-event-row" style={{ cursor: "default", alignItems: "flex-start" }}>
                    <span className="vc-badge" style={{ background: "var(--vc-butter)", color: "var(--vc-gold)" }}>
                      <Clock3 size={18} />
                    </span>
                    <div className="vc-grow">
                      <div className="vc-ev-title">
                        {o.name}{o.levelInSheet ? ` · уровень ${o.levelInSheet}` : ""}
                      </div>
                      <div className="vc-sub">
                        {o.grades.join(", ")} кл.
                        {o.watch ? ` · ${o.watch}` : o.upcomingEvents === 0 ? " · Следующий этап пока не объявлен." : ""}
                      </div>
                      {o.website && (
                        <a href={o.website} target="_blank" rel="noopener noreferrer" className="vc-sub" style={{ color: "var(--vc-gold)", fontWeight: 800, display: "inline-flex", alignItems: "center", gap: 4, marginTop: 4 }}>
                          Официальный сайт <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        <div className="vc-fine">
          <div>
            Часовой пояс: {userTz}.{" "}
            <button
              type="button"
              style={{ border: 0, background: "transparent", color: "var(--vc-gold)", fontWeight: 800, cursor: "pointer" }}
              onClick={() => void refreshCalendarOnly()}
            >
              Обновить
            </button>
          </div>
          {scheduleMeta && (
            <div className="vc-meta-links">
              <span>Расписание {scheduleMeta.season} · срез на {shortDateRu(scheduleMeta.asOf)}</span>
              {scheduleMeta.sheet && (
                <a href={scheduleMeta.sheet} target="_blank" rel="noopener noreferrer">
                  Таблица «Химия, Атриум»
                </a>
              )}
              <span>Уровень из таблицы не гарантирует льготы при поступлении.</span>
            </div>
          )}
        </div>

        {renderModals()}
      </div>
    );
  }

  function renderModals() {
    return (
      <>
        {/* Settings dialog (preserves Theme picker, Access summary, Admin entry, Logout) */}
        {settingsOpen && (
          <div className="vc-modal-backdrop" role="dialog" aria-modal="true" aria-label="Настройки кабинета" onClick={(e) => { if (e.target === e.currentTarget) setSettingsOpen(false); }}>
            <div className="vc-modal-card">
              <div className="vc-modal-head">
                <h2 className="vc-h2">Настройки</h2>
                <button type="button" className="vc-icon-btn is-sm" aria-label="Закрыть" onClick={() => setSettingsOpen(false)}>
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={(e) => void handleSaveProfile(e)}>
                <label className="vc-label">
                  Имя
                  <input className="vc-input" maxLength={60} value={profName} onChange={(e) => setProfName(e.target.value)} />
                </label>
                <div className="vc-row" style={{ gap: 10 }}>
                  <label className="vc-label" style={{ flex: 1 }}>
                    Класс
                    <select className="vc-select" value={profGrade} onChange={(e) => setProfGrade(e.target.value)}>
                      <option value="">Не указан</option>
                      <option value="8">8 класс</option>
                      <option value="9">9 класс</option>
                      <option value="10">10 класс</option>
                      <option value="11">11 класс</option>
                    </select>
                  </label>
                  <label className="vc-label" style={{ flex: 1 }}>
                    Цель
                    <input className="vc-input" maxLength={60} value={profTarget} onChange={(e) => setProfTarget(e.target.value)} placeholder="ВсОШ РЭ" />
                  </label>
                </div>
                <div className="vc-row" style={{ gap: 10 }}>
                  <label className="vc-label" style={{ flex: 1 }}>
                    Цель дней в неделю
                    <select className="vc-select" value={profGoal} onChange={(e) => setProfGoal(Number(e.target.value))}>
                      {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                        <option key={n} value={n}>{n} дн.</option>
                      ))}
                    </select>
                  </label>
                  <label className="vc-label" style={{ flex: 1 }}>
                    Часовой пояс
                    <select className="vc-select" value={profTz} onChange={(e) => setProfTz(e.target.value)}>
                      <option value="Asia/Yekaterinburg">Екатеринбург (UTC+5)</option>
                      <option value="Europe/Moscow">Москва (UTC+3)</option>
                      <option value="Asia/Novosibirsk">Новосибирск (UTC+7)</option>
                      <option value="Asia/Almaty">Алматы (UTC+5)</option>
                      <option value="UTC">UTC</option>
                    </select>
                  </label>
                </div>
                <button type="submit" className="vc-btn is-action is-wide" style={{ marginTop: 14 }} disabled={savingProf}>
                  {savingProf ? "Сохранение…" : "Сохранить профиль"}
                </button>
              </form>

              <div style={{ marginTop: 18 }}>
                <div className="vc-h3" style={{ marginBottom: 8 }}>Тема приложения</div>
                <div className="vc-filters" role="radiogroup" aria-label="Тема приложения" style={{ margin: 0 }}>
                  {(
                    [
                      { id: "light", label: "Светлая", Icon: Sun },
                      { id: "dark", label: "Тёмная", Icon: Moon },
                      { id: "system", label: "Система", Icon: Monitor },
                    ] as const
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={themeMode === id}
                      data-testid={`theme-opt-${id}`}
                      className={`vc-chip ${themeMode === id ? "is-sel" : ""}`}
                      style={{ flex: 1 }}
                      onClick={() => onChangeTheme(id)}
                    >
                      <Icon size={15} />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="vc-notice" style={{ marginTop: 16 }}>
                <div><strong>Доступ:</strong> {formatAccessSummary(access)}</div>
                {access.expiresAt && <div>Действует до {new Date(access.expiresAt).toLocaleDateString("ru-RU")}</div>}
                <div><strong>Ключ:</strong> <code>{maskKey(session.code)}</code></div>
              </div>

              <p className="vc-sub">
                Мы сохраняем только учебные факты (ответы, подсказки, время на видимой вкладке). Тексты личных заметок и обычные ИИ-чаты администраторам не показываются.
              </p>

              <div className="vc-modal-actions">
                {isAdmin && onOpenAdmin && (
                  <button
                    type="button"
                    className="vc-btn is-butter is-wide"
                    data-testid="cabinet-open-admin-btn"
                    onClick={() => { setSettingsOpen(false); onOpenAdmin(); }}
                  >
                    <Shield size={16} />
                    <span>Открыть управление (Админ)</span>
                  </button>
                )}
                <button
                  type="button"
                  className="vc-btn is-danger is-wide"
                  data-testid="logout-btn"
                  onClick={() => { setSettingsOpen(false); onLogout(); }}
                >
                  <LogOut size={16} />
                  <span>Выйти из аккаунта</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* KPI explanation modal */}
        {kpiModal && data && (
          <div className="vc-modal-backdrop" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setKpiModal(null); }}>
            <div className="vc-modal-card">
              <div className="vc-modal-head">
                <h2 className="vc-h2">
                  {kpiModal === "solved" ? "Решённые задачи" : kpiModal === "streak" ? "Серия дней" : "Коллекция элементов"}
                </h2>
                <button type="button" className="vc-icon-btn is-sm" aria-label="Закрыть" onClick={() => setKpiModal(null)}>
                  <X size={18} />
                </button>
              </div>
              {kpiModal === "solved" && (
                <>
                  <p>Всего уникальных задач: <strong>{data.totals.solved}</strong> ({data.verificationNote}).</p>
                  <p className="vc-sub">Проверено в курсах и быстрых: {data.totals.solvedVerified}. Отмечено вручную в реальных олимпиадах: {data.totals.solvedMarkedReal}. Быстрая задача считается один раз.</p>
                  {!data.totals.hasFactsHistory && data.totals.legacyCompletedSteps > 0 && (
                    <p className="vc-notice is-warn">Учёт попыток по датам включён недавно. Прежние итоги учтены в базовом числе ({data.totals.legacyCompletedSteps} шагов).</p>
                  )}
                  <button type="button" className="vc-btn is-action is-wide" onClick={() => { setKpiModal(null); setTab("analytics"); }}>
                    Перейти к аналитике
                  </button>
                </>
              )}
              {kpiModal === "streak" && (
                <>
                  <p>Текущая серия: <strong>{data.streak} дн.</strong> подряд.</p>
                  <p className="vc-sub">Учитываются подряд календарные дни с решением или теорией в поясе {data.timezone}. Штрафов за пропуск дня нет.</p>
                </>
              )}
              {kpiModal === "awards" && (
                <>
                  <p>Открыто элементов: <strong>{earnedAwards.length} / {awards.length}</strong>.</p>
                  <p className="vc-sub">Любой открытый элемент можно поставить на аватар профиля.</p>
                  <button type="button" className="vc-btn is-action is-wide" onClick={() => { setKpiModal(null); setTab("collection"); }}>
                    Открыть коллекцию
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Award detail modal */}
        {awardModal && (
          <div className="vc-modal-backdrop" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setAwardModal(null); }}>
            <div className="vc-modal-card" style={{ textAlign: "center" }}>
              <div className="vc-modal-head">
                <h2 className="vc-h2">{awardModal.name}</h2>
                <button type="button" className="vc-icon-btn is-sm" aria-label="Закрыть" onClick={() => setAwardModal(null)}>
                  <X size={18} />
                </button>
              </div>
              <div
                className={`vc-tile ${awardModal.earned ? "" : "is-lock"}`}
                style={{
                  margin: "12px auto 16px",
                  transform: "scale(1.15)",
                  "--vc-t-tint": awardModal.tint,
                  "--vc-t-edge": awardModal.edge,
                  "--vc-t-txt": awardModal.txt,
                } as React.CSSProperties}
              >
                <small>{awardModal.z}</small>
                {awardModal.earned ? <i className="vc-tile-sparkle" /> : <LockKeyhole size={14} className="vc-tile-lock-ic" />}
                <b>{awardModal.code}</b>
                {awardModal.name}
              </div>
              <p style={{ fontWeight: 700 }}>{awardModal.rule}</p>
              <p className="vc-sub">
                {awardModal.available
                  ? `Прогресс: ${awardModal.progress} из ${awardModal.target}`
                  : "Появится вместе с разделом пробных туров"}
              </p>
              {awardModal.earned && (
                <button
                  type="button"
                  className="vc-btn is-action is-wide"
                  style={{ marginTop: 14 }}
                  disabled={data?.profile?.avatarElement === awardModal.code}
                  onClick={() => void handlePickAvatar(awardModal.code)}
                >
                  {data?.profile?.avatarElement === awardModal.code ? "Уже на аватаре" : "Поставить на аватар"}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Event detail modal */}
        {eventModal && (
          <div className="vc-modal-backdrop" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setEventModal(null); }}>
            <div className="vc-modal-card">
              <div className="vc-modal-head">
                <h2 className="vc-h2">{EVENT_TYPE_LABELS[eventModal.type] || "Событие"}</h2>
                <button type="button" className="vc-icon-btn is-sm" aria-label="Закрыть" onClick={() => setEventModal(null)}>
                  <X size={18} />
                </button>
              </div>
              <h3 className="vc-h3">{eventModal.title}</h3>
              {eventModal.olympiad && (
                <p className="vc-sub">
                  {eventModal.olympiad}
                  {eventModal.olympiadLevel ? ` · уровень ${eventModal.olympiadLevel} (не гарантирует льготы)` : ""}
                  {eventModal.stage ? ` · ${eventModal.stage}` : ""}
                </p>
              )}
              <div className="vc-cal-tags" style={{ marginTop: 8 }}>
                {(() => {
                  const st = statusBadgeInfo(eventModal);
                  return st ? <span className={`vc-cal-tag ${st.cls}`}>{st.label}</span> : null;
                })()}
                {eventModal.forAdmittedOnly && <span className="vc-cal-tag is-admitted">Для допущенных участников</span>}
                {eventModal.grades && eventModal.grades.length > 0 && (
                  <span className="vc-cal-tag">Классы: {eventModal.grades.join(", ")}</span>
                )}
              </div>
              <p style={{ margin: "10px 0", fontWeight: 700 }}>
                {formatEventRangeRu(eventModal)}
                {" · "}
                {formatEventTimeDual(eventModal, userTz)}
              </p>
              {eventModal.state === "cancelled" && (
                <div className="vc-notice is-err">Событие отменено организатором / командой.</div>
              )}
              {eventModal.needsReconfirm && (
                <div className="vc-notice is-warn">Срок изменился. Проверь новую дату и подтверди отметку ниже.</div>
              )}
              {eventModal.note && (
                <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.5 }}>{eventModal.note}</p>
              )}
              {eventModal.sourceUrl && (
                <a
                  href={eventModal.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="vc-btn is-soft is-wide"
                  style={{ textDecoration: "none", marginTop: 10 }}
                >
                  <ExternalLink size={16} />
                  <span>{eventModal.sourceKind === "pdf" ? "Расписание (PDF)" : "Страница этапа / источник"}</span>
                </a>
              )}
              {eventModal.olympiadWebsite && eventModal.olympiadWebsite !== eventModal.sourceUrl && (
                <a
                  href={eventModal.olympiadWebsite}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="vc-btn is-soft is-wide"
                  style={{ textDecoration: "none", marginTop: 8 }}
                >
                  <ExternalLink size={16} />
                  <span>Официальный сайт организатора</span>
                </a>
              )}
              {(eventModal.verifiedAt || eventModal.asOf) && (
                <p className="vc-sub" style={{ marginTop: 8 }}>
                  {eventModal.verifiedAt
                    ? `Сверено: ${new Date(eventModal.verifiedAt).toLocaleDateString("ru-RU")}`
                    : `Срез расписания: ${eventModal.asOf}`}
                </p>
              )}
              <div className="vc-modal-actions">
                <button type="button" className="vc-btn is-soft is-wide" onClick={() => downloadIcsCopy(eventModal)}>
                  <Download size={16} />
                  <span>Скачать копию (.ics)</span>
                </button>
                <p className="vc-sub" style={{ textAlign: "center", margin: 0 }}>
                  Копия не обновляется автоматически при переносе срока.
                </p>
                {eventModal.state !== "cancelled" && (
                  <button type="button" className="vc-btn is-action is-wide" onClick={() => void handleToggleEventMark(eventModal)}>
                    {eventModal.needsReconfirm
                      ? "Подтвердить новый срок"
                      : eventModal.done
                      ? "Снять отметку"
                      : eventModal.type === 0
                      ? "Я зарегистрировался"
                      : "Отметить выполненным"}
                  </button>
                )}
                {eventModal.scope === "school" ? (
                  <p className="vc-sub" style={{ margin: 0 }}>
                    Событие команды Valent. Отметка видна только тебе и не заменяет регистрацию на сайте организатора.
                  </p>
                ) : (
                  <div className="vc-row" style={{ gap: 8 }}>
                    <button type="button" className="vc-btn is-soft" style={{ flex: 1 }} onClick={() => openEditEvent(eventModal)}>
                      <Pencil size={15} />
                      <span>Изменить</span>
                    </button>
                    <button type="button" className="vc-btn is-danger" style={{ flex: 1 }} onClick={() => void handleDeletePrivate(eventModal)}>
                      <Trash2 size={15} />
                      <span>Удалить</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Private Event Editor */}
        {eventEditorOpen && (
          <div className="vc-modal-backdrop" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setEventEditorOpen(null); }}>
            <div className="vc-modal-card">
              <div className="vc-modal-head">
                <h2 className="vc-h2">{eventEditorOpen.mode === "edit" ? "Изменить событие" : "Личное событие"}</h2>
                <button type="button" className="vc-icon-btn is-sm" aria-label="Закрыть" onClick={() => setEventEditorOpen(null)}>
                  <X size={18} />
                </button>
              </div>
              {evFormError && <div className="vc-notice is-err">{evFormError}</div>}
              <form onSubmit={(e) => void handleSavePrivateEvent(e)}>
                <label className="vc-label">
                  Название
                  <input className="vc-input" required maxLength={80} value={evName} onChange={(e) => setEvName(e.target.value)} placeholder="Например, МОШ" />
                </label>
                <label className="vc-label">
                  Тип
                  <select className="vc-select" value={evType} onChange={(e) => setEvType(Number(e.target.value))}>
                    {EVENT_TYPE_LABELS.map((lbl, i) => (
                      <option key={lbl} value={i}>{lbl}</option>
                    ))}
                  </select>
                </label>
                <div className="vc-row" style={{ gap: 10 }}>
                  <label className="vc-label" style={{ flex: 1 }}>
                    Дата
                    <input type="date" required className="vc-input" value={evDate} onChange={(e) => setEvDate(e.target.value)} />
                  </label>
                  {!evAllDay && (
                    <label className="vc-label" style={{ flex: 1 }}>
                      Время
                      <input type="time" required className="vc-input" value={evTime} onChange={(e) => setEvTime(e.target.value)} />
                    </label>
                  )}
                </div>
                <label className="vc-check">
                  <input type="checkbox" checked={evAllDay} onChange={(e) => setEvAllDay(e.target.checked)} />
                  <span>Весь день</span>
                </label>
                <label className="vc-label">
                  Заметка (видна только тебе)
                  <textarea className="vc-textarea" maxLength={600} value={evNote} onChange={(e) => setEvNote(e.target.value)} />
                </label>
                <label className="vc-label">
                  Напоминание при экспорте .ics
                  <select className="vc-select" value={evAlert} onChange={(e) => setEvAlert(Number(e.target.value))}>
                    <option value={1440}>За сутки</option>
                    <option value={4320}>За три дня</option>
                    <option value={60}>За час</option>
                    <option value={0}>Без напоминания</option>
                  </select>
                </label>
                <button type="submit" className="vc-btn is-action is-wide" style={{ marginTop: 14 }} disabled={savingEv}>
                  {savingEv ? "Сохранение…" : "Сохранить"}
                </button>
              </form>
            </div>
          </div>
        )}

        {/* Day bar detail */}
        {dayBarDetail && (
          <div className="vc-modal-backdrop" role="dialog" aria-modal="true" onClick={(e) => { if (e.target === e.currentTarget) setDayBarDetail(null); }}>
            <div className="vc-modal-card">
              <div className="vc-modal-head">
                <h2 className="vc-h2">{dayBarDetail.date}</h2>
                <button type="button" className="vc-icon-btn is-sm" aria-label="Закрыть" onClick={() => setDayBarDetail(null)}>
                  <X size={18} />
                </button>
              </div>
              <p>Решено новых задач: <strong>{dayBarDetail.solved}</strong></p>
              <p className="vc-sub">Первых проверок: {dayBarDetail.attempts}. Неверных отправок: {dayBarDetail.wrong}.</p>
            </div>
          </div>
        )}
      </>
    );
  }

  // ==================== MAIN CABINET VIEW ====================
  return (
    <div className="vc-shell" data-control-ui="cabinet" data-testid="cabinet-v2">
      <div className="vc-head">
        <h1 className="vc-h1">Кабинет</h1>
        <div className="vc-head-actions">
          {data?.calendar?.unreadNotifications ? (
            <button
              type="button"
              className="vc-icon-btn"
              aria-label={`Новых уведомлений: ${data.calendar.unreadNotifications}`}
              title="Отметить уведомления прочитанными"
              onClick={() => void handleMarkNotificationsRead()}
            >
              <Bell size={19} strokeWidth={2.1} />
            </button>
          ) : null}
          <button
            type="button"
            className="vc-icon-btn"
            aria-label="Настройки"
            data-testid="cabinet-settings-btn"
            onClick={() => { rememberFocus(); setSettingsOpen(true); }}
          >
            <Settings size={20} strokeWidth={2.1} />
          </button>
        </div>
      </div>

      {offlineAt && (
        <div className="vc-notice is-warn">
          Офлайн. Показана копия от {new Date(offlineAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}.
          <button type="button" className="vc-btn is-soft" style={{ marginLeft: 10, minHeight: 34 }} onClick={() => void loadCabinet(false)}>
            <RefreshCw size={14} /> Повторить
          </button>
        </div>
      )}
      {error && !data && (
        <div className="vc-notice is-err">
          {error}{" "}
          <button type="button" className="vc-btn is-soft" style={{ marginLeft: 8, minHeight: 36 }} onClick={() => void loadCabinet(false)}>
            Повторить
          </button>
        </div>
      )}

      {/* Warm Honey Hero */}
      <section className="vc-hero">
        <ControlHeroArt />
        <div className="vc-hero-body">
          <div className="vc-person">
            {avatarAward ? (
              <button
                type="button"
                className="vc-tile"
                aria-label={`Аватар: ${avatarAward.name}`}
                style={{
                  "--vc-t-tint": avatarAward.tint,
                  "--vc-t-edge": avatarAward.edge,
                  "--vc-t-txt": avatarAward.txt,
                } as React.CSSProperties}
                onClick={() => setTab("collection")}
              >
                <small>{avatarAward.z}</small>
                <i className="vc-tile-sparkle" />
                <b>{avatarAward.code}</b>
                {avatarAward.name}
              </button>
            ) : (
              <button
                type="button"
                className="vc-tile is-neutral"
                aria-label="Открыть коллекцию элементов"
                onClick={() => setTab("collection")}
              >
                <b>{(data?.profile?.displayName || session.displayName || "У").slice(0, 1).toUpperCase()}</b>
                элемент
              </button>
            )}
            <div className="vc-person-meta">
              <h2 className="vc-person-name">
                <span>{data?.profile?.displayName || session.displayName}</span>
                <button
                  type="button"
                  className="vc-edit-pencil"
                  aria-label="Редактировать профиль"
                  onClick={() => { rememberFocus(); setSettingsOpen(true); }}
                >
                  <Pencil size={17} strokeWidth={2.2} />
                </button>
              </h2>
              <p className="vc-person-sub">
                {data?.profile?.grade ? `${data.profile.grade} класс · ` : ""}
                {data?.profile?.target || "ВсОШ РЭ"}
              </p>
            </div>
          </div>

          <div className="vc-hero-metrics">
            <button type="button" className="vc-hero-metric" onClick={() => { rememberFocus(); setKpiModal("solved"); }}>
              <strong>{data ? data.totals.solved : "—"}</strong>
              задач решено
            </button>
            <button type="button" className="vc-hero-metric" onClick={() => { rememberFocus(); setKpiModal("streak"); }}>
              <strong>{data ? data.streak : "—"}</strong>
              дней подряд
            </button>
            <button type="button" className="vc-hero-metric" onClick={() => { rememberFocus(); setKpiModal("awards"); }}>
              <strong>{data ? `${earnedAwards.length} / ${awards.length}` : "—"}</strong>
              элементов
            </button>
          </div>
        </div>
      </section>

      {/* Tabs */}
      <nav className="vc-tabs" aria-label="Разделы кабинета">
        <button type="button" className={`vc-tab ${tab === "profile" ? "is-on" : ""}`} data-testid="cab-tab-profile" onClick={() => setTab("profile")}>
          <UserRound size={17} strokeWidth={2.1} />
          <span>Профиль</span>
        </button>
        <button type="button" className={`vc-tab ${tab === "analytics" ? "is-on" : ""}`} data-testid="cab-tab-analytics" onClick={() => setTab("analytics")}>
          <CalendarDays size={17} strokeWidth={2.1} />
          <span>Аналитика</span>
        </button>
        <button type="button" className={`vc-tab ${tab === "collection" ? "is-on" : ""}`} data-testid="cab-tab-collection" onClick={() => setTab("collection")}>
          <FlaskConical size={17} strokeWidth={2.1} />
          <span>Коллекция</span>
        </button>
      </nav>

      {loading && !data ? (
        <div className="vc-card" style={{ textAlign: "center", padding: 32 }}>Загрузка кабинета…</div>
      ) : tab === "profile" ? (
        <div className="vc-grid">
          {/* Left: Calendar card */}
          <div className="vc-stack">
            {calendarEnabled ? (
              <section className="vc-card">
                <div className="vc-row">
                  <h2 className="vc-h2">Календарь</h2>
                  <button type="button" className="vc-btn is-butter" data-testid="cab-open-calendar-btn" onClick={() => setFullCal(true)}>
                    <span>Весь календарь</span>
                    <ArrowRight size={15} />
                  </button>
                </div>

                <div className="vc-week">
                  {sevenDays.map((d) => (
                    <button
                      key={d.date}
                      type="button"
                      className={`vc-day ${d.date === todayStr ? "is-active" : ""}`}
                      onClick={() => {
                        setSelectedDay(d.date);
                        const [y, m] = d.date.split("-").map(Number);
                        setCalYear(y);
                        setCalMonth0(m - 1);
                        setFullCal(true);
                      }}
                    >
                      <span>{d.dow}</span>
                      <b>{d.day}</b>
                      <span className="vc-dots">
                        {d.dots.map((dot, di) => (
                          <i key={di} style={{ background: dot }} />
                        ))}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="vc-row" style={{ marginBottom: 4 }}>
                  <h3 className="vc-h3">Ближайшие события</h3>
                  <button
                    type="button"
                    className="vc-icon-btn is-sm"
                    aria-label="Добавить личное событие"
                    data-testid="cab-add-event-btn"
                    onClick={() => openNewEvent(todayStr)}
                  >
                    <Plus size={18} />
                  </button>
                </div>

                {upcoming3.length === 0 ? (
                  <p className="vc-sub" style={{ padding: "10px 0 4px" }}>
                    Ближайших событий пока нет. Нажмите +, чтобы добавить личный срок.
                  </p>
                ) : (
                  upcoming3.map((ev) => {
                    const badge = formatDueBadge(ev, todayStr);
                    const col = EVENT_TYPE_COLORS[ev.type] || EVENT_TYPE_COLORS[0];
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        className="vc-event-row"
                        onClick={() => { rememberFocus(); setEventModal(ev); }}
                      >
                        <span className="vc-badge" style={{ background: col.bg, color: col.fg }}>
                          <EventTypeIcon type={ev.type} />
                        </span>
                        <span className="vc-grow">
                          <span className="vc-ev-title">{ev.title}</span>
                          <span className="vc-sub" style={{ display: "block", marginTop: 2 }}>
                            {EVENT_TYPE_LABELS[ev.type]} · {formatEventRangeRu(ev)} · {formatEventTimeDual(ev, userTz)}
                          </span>
                        </span>
                        <span className={`vc-ev-when ${badge.due ? "is-due" : ""}`}>
                          {badge.main}
                          <small>{badge.sub}</small>
                        </span>
                        <ChevronRight size={17} color="var(--vc-mid)" />
                      </button>
                    );
                  })
                )}
              </section>
            ) : (
              <section className="vc-card">
                <h2 className="vc-h2">Календарь</h2>
                <p className="vc-sub">Раздел календаря временно выключен настройками.</p>
              </section>
            )}
          </div>

          {/* Right: Collection shelf + Week in numbers */}
          <div className="vc-stack">
            <section className="vc-card is-showcase">
              <div className="vc-row">
                <h2 className="vc-h2">Моя коллекция</h2>
                <button
                  type="button"
                  style={{ display: "inline-flex", alignItems: "center", gap: 4, border: 0, background: "transparent", color: "var(--vc-gold)", fontWeight: 800, cursor: "pointer" }}
                  onClick={() => setTab("collection")}
                >
                  <span>{earnedAwards.length} из {awards.length}</span>
                  <ChevronRight size={16} />
                </button>
              </div>
              <div className="vc-shelf">
                {(earnedAwards.length > 0 ? earnedAwards : awards).slice(0, 4).map((a) => (
                  <button
                    key={a.code}
                    type="button"
                    className={`vc-tile ${a.earned ? "" : "is-lock"} ${poppedAward === a.code ? "is-unlocked-pop" : ""}`}
                    style={{
                      "--vc-t-tint": a.tint,
                      "--vc-t-edge": a.edge,
                      "--vc-t-txt": a.txt,
                    } as React.CSSProperties}
                    onClick={() => { rememberFocus(); setAwardModal(a); }}
                  >
                    <small>{a.z}</small>
                    {a.earned ? <i className="vc-tile-sparkle" /> : <LockKeyhole size={12} className="vc-tile-lock-ic" />}
                    <b>{a.code}</b>
                    {a.name}
                  </button>
                ))}
              </div>
              {nextLocked && (
                <button
                  type="button"
                  className="vc-event-row"
                  style={{ borderTop: "1px solid var(--vc-line)", paddingTop: 12 }}
                  onClick={() => { rememberFocus(); setAwardModal(nextLocked); }}
                >
                  <span className="vc-badge" style={{ background: "var(--vc-soft)", color: "var(--vc-mid)" }}>
                    <LockKeyhole size={18} />
                  </span>
                  <span className="vc-grow">
                    <span className="vc-ev-title">{nextLocked.code} · {nextLocked.name}</span>
                    <span className="vc-sub" style={{ display: "block" }}>
                      {nextLocked.rule} · {nextLocked.progress} из {nextLocked.target}
                    </span>
                  </span>
                  <ChevronRight size={17} color="var(--vc-mid)" />
                </button>
              )}
            </section>

            {analyticsEnabled && (
              <section className="vc-card">
                <div className="vc-row">
                  <h2 className="vc-h2">Неделя в цифрах</h2>
                  <button type="button" className="vc-btn is-butter" onClick={() => setTab("analytics")}>
                    <span>Аналитика</span>
                    <ArrowRight size={15} />
                  </button>
                </div>
                <div className="vc-hist" role="img" aria-label="Решено задач по дням за неделю">
                  {weekBars.map((b) => {
                    const hPct = b.solved > 0 ? Math.max(18, Math.round((b.solved / maxBarVal) * 100)) : 6;
                    return (
                      <button
                        key={b.date}
                        type="button"
                        className={`vc-hist-bar ${b.solved === 0 ? "is-empty" : ""}`}
                        onClick={() => setDayBarDetail({ date: b.date, solved: b.solved, attempts: b.attempts, wrong: b.wrong || 0 })}
                      >
                        <strong>{b.solved}</strong>
                        <i style={{ height: `${hPct}%` }} />
                        <span>{b.label}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="vc-row" style={{ marginTop: 10 }}>
                  <span className="vc-sub">{data?.verificationNote}</span>
                  <button
                    type="button"
                    className="vc-btn is-soft"
                    style={{ minHeight: 36, padding: "0 10px", fontSize: 13 }}
                    onClick={() => setShowTableWeek((v) => !v)}
                  >
                    <Table2 size={14} />
                    <span>{showTableWeek ? "Скрыть таблицу" : "Таблица"}</span>
                  </button>
                </div>
                {showTableWeek && (
                  <div className="vc-table-wrap">
                    <table className="vc-table">
                      <thead><tr><th>Дата</th><th>Решено</th><th>Первых</th><th>Ошибок</th></tr></thead>
                      <tbody>
                        {weekBars.map((b) => (
                          <tr key={b.date}><td>{b.date}</td><td>{b.solved}</td><td>{b.attempts}</td><td>{b.wrong || 0}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      ) : tab === "analytics" ? (
        <div className="vc-grid">
          <div className="vc-stack">
            <section className="vc-card">
              <div className="vc-row">
                <h2 className="vc-h2">По разделам · 28 дней</h2>
                <button type="button" className="vc-btn is-soft" style={{ minHeight: 36, fontSize: 13, padding: "0 10px" }} onClick={() => setShowTableSec((v) => !v)}>
                  <Table2 size={14} />
                  <span>{showTableSec ? "График" : "Таблица"}</span>
                </button>
              </div>
              <p className="vc-sub">Точность с первой попытки (числитель / знаменатель) · {data?.verificationNote}</p>
              {!data?.period28.sections.length ? (
                <p className="vc-sub" style={{ paddingTop: 14 }}>Пока нет проверок за последние 28 дней. Решите шаг курса или быструю задачу.</p>
              ) : showTableSec ? (
                <div className="vc-table-wrap">
                  <table className="vc-table">
                    <thead><tr><th>Раздел</th><th>Верно с первой</th><th>Доля</th></tr></thead>
                    <tbody>
                      {data.period28.sections.map((s) => (
                        <tr key={s.section}>
                          <td>{SECTION_LABELS[s.section] || s.section}</td>
                          <td>{s.ok} / {s.total}</td>
                          <td>{s.pct !== null ? `${s.pct}%` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                data.period28.sections.map((s) => (
                  <div key={s.section} className="vc-bar-item">
                    <div className="vc-row">
                      <strong>{SECTION_LABELS[s.section] || s.section}</strong>
                      <span>{s.ok} / {s.total} ({s.pct !== null ? `${s.pct}%` : "—"})</span>
                    </div>
                    <div className="vc-bar-track">
                      <span className="vc-bar-fill" style={{ width: `${s.pct ?? 0}%` }} />
                    </div>
                  </div>
                ))
              )}
            </section>

            <section className="vc-card">
              <h2 className="vc-h2">Цель недели и дни занятий</h2>
              <p className="vc-sub">
                Занимался в <strong>{data?.weekGoal.done ?? 0}</strong> из <strong>{data?.weekGoal.target ?? 5}</strong> дн. с понедельника
              </p>
              <div className="vc-track">
                {(data?.weekGoal.days ?? []).map((d) => (
                  <i key={d.date} className={d.active ? "is-yes" : ""} title={d.date} />
                ))}
              </div>
              <div className="vc-heat" aria-label="Активность за 28 дней">
                {(data?.period28.heatmap ?? []).map((c) => (
                  <button
                    key={c.date}
                    type="button"
                    className={`vc-heat-cell ${c.solved >= 3 ? "is-high" : c.active ? "is-on" : ""}`}
                    title={`${c.date}: решено ${c.solved}, попыток ${c.attempts}`}
                    onClick={() => setDayBarDetail({ date: c.date, solved: c.solved, attempts: c.attempts, wrong: 0 })}
                  />
                ))}
              </div>
            </section>
          </div>

          <div className="vc-stack">
            <section className="vc-card">
              <h2 className="vc-h2">Повторить без подсказок</h2>
              <p className="vc-sub">
                Здесь показаны шаги и задачи, где раньше использовалась подсказка или показ ответа.
                Новый заход откроется чисто, прежний зачёт сохранится.
              </p>
              {!data?.reviewQueue.length ? (
                <p className="vc-sub" style={{ paddingTop: 12 }}>Очередь пуста — отличная самостоятельная работа!</p>
              ) : (
                data.reviewQueue.map((item) => (
                  <button
                    key={`${item.source}:${item.item}`}
                    type="button"
                    className="vc-event-row"
                    onClick={() => onOpenReviewTarget?.(item)}
                  >
                    <span className="vc-badge is-purple"><FlaskConical size={20} /></span>
                    <span className="vc-grow">
                      <span className="vc-ev-title">{item.title}</span>
                      <span className="vc-sub" style={{ display: "block" }}>
                        {SECTION_LABELS[item.section] || item.section} · была помощь
                      </span>
                    </span>
                    <ChevronRight size={17} color="var(--vc-mid)" />
                  </button>
                ))
              )}
            </section>

            <section className="vc-card">
              <h2 className="vc-h2">Личное повторение (олимпиады)</h2>
              <p className="vc-sub">
                Реальные задачи отмечаются вручную без автопроверки навыка.
              </p>
              {!data?.manualRealReview.length ? (
                <p className="vc-sub" style={{ paddingTop: 10 }}>Отмеченных реальных задач пока нет.</p>
              ) : (
                data.manualRealReview.slice(0, 6).map((rp) => (
                  <button
                    key={rp.id}
                    type="button"
                    className="vc-event-row"
                    onClick={() => onOpenManualReal?.(rp.id)}
                  >
                    <span className="vc-badge"><Check size={19} /></span>
                    <span className="vc-grow">
                      <span className="vc-ev-title">#{rp.id} · {rp.title}</span>
                      <span className="vc-sub" style={{ display: "block" }}>{rp.olympiad || SECTION_LABELS[rp.section] || rp.section}</span>
                    </span>
                    <ChevronRight size={17} color="var(--vc-mid)" />
                  </button>
                ))
              )}
            </section>
          </div>
        </div>
      ) : (
        <section className="vc-card">
          <div className="vc-row">
            <div>
              <h2 className="vc-h2">Коллекция элементов</h2>
              <p className="vc-sub">Открытый элемент можно поставить на аватар. Нажми на плитку для подробностей.</p>
            </div>
            <strong>{earnedAwards.length} / {awards.length}</strong>
          </div>
          <div className="vc-collect-grid">
            {awards.map((a) => (
              <button
                key={a.code}
                type="button"
                data-testid={`vc-award-${a.code}`}
                className={`vc-tile ${a.earned ? "" : "is-lock"} ${poppedAward === a.code ? "is-unlocked-pop" : ""}`}
                style={{
                  "--vc-t-tint": a.tint,
                  "--vc-t-edge": a.edge,
                  "--vc-t-txt": a.txt,
                } as React.CSSProperties}
                onClick={() => { rememberFocus(); setAwardModal(a); }}
              >
                <small>{a.z}</small>
                {a.earned ? <i className="vc-tile-sparkle" /> : <LockKeyhole size={13} className="vc-tile-lock-ic" />}
                <b>{a.code}</b>
                {a.name}
              </button>
            ))}
          </div>
        </section>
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
            maxWidth: "92vw",
          }}
        >
          {toast}
        </div>
      )}

      {renderModals()}
    </div>
  );
}
