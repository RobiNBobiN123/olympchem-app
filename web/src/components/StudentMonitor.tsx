import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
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
import { fetchAdminMonitoring } from "../api";
import {
  ActivityEventRecord,
  AdminMonitoringPayload,
  MonitoringStudentRecord,
} from "../types";

interface StudentMonitorProps {
  accessKey: string;
  initialKeyFilter?: string;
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

export function StudentMonitor({ accessKey, initialKeyFilter = "" }: StudentMonitorProps) {
  const [data, setData] = useState<AdminMonitoringPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [keyFilter, setKeyFilter] = useState<string>(initialKeyFilter);
  const [hideAdmins, setHideAdmins] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<"all" | "online" | "today">("all");
  const [search, setSearch] = useState<string>("");
  const [view, setView] = useState<"students" | "feed">("students");
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [dossierTab, setDossierTab] = useState<"modules" | "tasks" | "history">("modules");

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

  const openStudentFromEvent = (ev: ActivityEventRecord) => {
    if (!ev.code || !ev.deviceId) return;
    setSelectedKey(`${ev.code}::${ev.deviceId}`);
    setDossierTab("history");
  };

  if (selectedStudent) {
    const st = selectedStudent;
    const completedModCount = st.modules.filter((m) => m.isCompleted).length;
    const totalTasks = st.solvedQuickList.length + st.solvedRealList.length;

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

          {st.currentActivity && (
            <div className="mon-live-line">
              <Activity size={13} />
              <span>
                {st.isOnline ? "Сейчас: " : "Последнее: "}
                <strong>{st.currentActivity}</strong>
              </span>
            </div>
          )}

          <div className="mon-mini-stats">
            <div className="mon-mini-stat">
              <strong>{completedModCount}/{st.modules.length}</strong>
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
          <div className="ed-card mon-list-card">
            {st.modules.length === 0 ? (
              <div className="editor-empty">
                Пока нет детальных данных по модулям. Они появятся, как только ученик обновит
                страницу/приложение и откроет или пройдёт любой шаг.
              </div>
            ) : (
              <div className="mon-mod-list">
                {st.modules.map((m) => (
                  <div key={m.lessonId} className="mon-mod-row">
                    <div className="mon-mod-top">
                      <span className="mon-mod-title">{m.title}</span>
                      <span className={`mon-mod-badge ${m.isCompleted ? "is-done" : ""}`}>
                        {m.isCompleted ? "Пройден" : `${m.doneSteps}/${m.totalSteps}`}
                      </span>
                    </div>
                    <div className="mon-mod-meta">
                      {[m.trackTitle, m.sectionName].filter(Boolean).join(" · ")} · {m.pct}%
                    </div>
                    <div className="mon-bar">
                      <div
                        className={`mon-bar-fill ${m.isCompleted ? "is-done" : ""}`}
                        style={{ width: `${m.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {dossierTab === "tasks" && (
          <div className="mon-tasks-wrap">
            <div className="ed-card mon-list-card">
              <div className="mon-section-label">Быстрые задачи ({st.solvedQuickList.length})</div>
              {st.solvedQuickList.length === 0 ? (
                <div className="editor-empty">Нет решённых быстрых задач</div>
              ) : (
                <div className="mon-task-list">
                  {st.solvedQuickList.map((q) => (
                    <div key={q.id} className="mon-task-row">
                      <CheckCircle2 size={14} className="mon-task-icon" />
                      <div className="mon-task-body">
                        <div className="mon-task-title">{q.title}</div>
                        <div className="mon-task-meta">
                          {[q.section, q.difficulty > 0 ? `${q.difficulty}★` : ""].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                    </div>
                  ))}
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
                    <div key={r.id} className="mon-task-row">
                      <Trophy size={14} className="mon-task-icon" />
                      <div className="mon-task-body">
                        <div className="mon-task-title">
                          #{r.id} · {r.title}
                        </div>
                        <div className="mon-task-meta">
                          {[r.olympiad, r.year > 0 ? String(r.year) : "", r.grade > 0 ? `${r.grade} кл` : ""]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </div>
                    </div>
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
                {st.recentEvents.map((ev) => {
                  const meta = eventMeta(ev.type);
                  const Icon = meta.Icon;
                  return (
                    <div key={ev.id} className="mon-ev-row">
                      <span className={`mon-ev-icon is-${meta.tone}`}>
                        <Icon size={13} />
                      </span>
                      <div className="mon-ev-body">
                        <div className="mon-ev-top">
                          <span className="mon-ev-label">{meta.label}</span>
                          <span className="mon-ev-time">{formatEventTime(ev.at)}</span>
                        </div>
                        <div className="mon-ev-title">{ev.title}</div>
                        {ev.detail && <div className="mon-ev-detail">{ev.detail}</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mon-wrap" data-testid="student-monitor">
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
            {filteredStudents.map((st) => (
              <button
                key={`${st.code}::${st.deviceId}`}
                type="button"
                className="mon-student-card"
                onClick={() => {
                  setSelectedKey(`${st.code}::${st.deviceId}`);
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

                <div className="mon-student-counters">
                  <span>Модулей: <b>{st.progressSummary.completedLessons}</b></span>
                  <span>Шагов: <b>{st.progressSummary.completedSteps}</b></span>
                  <span>Быстрых: <b>{st.progressSummary.solvedQuick}</b></span>
                  <span>Реальных: <b>{st.progressSummary.solvedReal}</b></span>
                  <span>Сегодня: <b>{st.todayActions}</b></span>
                </div>
              </button>
            ))}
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
              {filteredFeed.map((ev) => {
                const meta = eventMeta(ev.type);
                const Icon = meta.Icon;
                return (
                  <div key={ev.id} className="mon-ev-row">
                    <span className={`mon-ev-icon is-${meta.tone}`}>
                      <Icon size={13} />
                    </span>
                    <div className="mon-ev-body">
                      <div className="mon-ev-top">
                        <button
                          type="button"
                          className="mon-ev-actor"
                          onClick={() => openStudentFromEvent(ev)}
                        >
                          {ev.displayName || ev.code}
                        </button>
                        <span className="mon-ev-time">{formatEventTime(ev.at)}</span>
                      </div>
                      <div className="mon-ev-meta-line">
                        <span className="mon-ev-label">{meta.label}</span>
                        {ev.code && <span className="mon-ev-code">{ev.code}</span>}
                      </div>
                      <div className="mon-ev-title">{ev.title}</div>
                      {ev.detail && <div className="mon-ev-detail">{ev.detail}</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
