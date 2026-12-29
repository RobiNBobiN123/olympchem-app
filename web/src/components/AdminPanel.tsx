import { ChangeEvent, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
  KeyRound,
  Library,
  MessageCircle,
  Pencil,
  Play,
  Plus,
  Save,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import {
  AuthSession,
  BankProblem,
  CurriculumDataset,
  GradeLevel,
  InorganicGroup,
  Lesson,
  LessonStep,
  SectionId,
} from "../types";
import { AdminChatPanel } from "./AdminChatPanel";
import { KeyManager } from "./KeyManager";
import { ModuleEditor } from "./ModuleEditor";
import { INORGANIC_GROUPS } from "./ProblemBank";
import { StudentMonitor } from "./StudentMonitor";
import { AdminControlTab, AdminControlView, LegacyToolTab } from "../control/AdminControlView";
import { getControlFlags } from "../control/flags";

interface AdminPanelProps {
  session: AuthSession;
  curriculum: CurriculumDataset;
  serverMode: "server" | "local";
  hasUnsavedChanges: boolean;
  saving: boolean;
  saveError: string | null;
  lastSavedAt: string | null;
  unreadAdminChats?: number;
  onUnreadAdminChatsChange?: (n: number) => void;
  onUpdateCurriculum: (next: CurriculumDataset) => void;
  onSaveCourse: () => Promise<void>;
  onPreviewLesson: (lesson: Lesson, stepIndex?: number) => void;
  onReturnToApp?: () => void;
}

function MiniStepIcon({ icon }: { icon: LessonStep["icon"] }) {
  if (icon === "check") return <Check size={11} strokeWidth={3} />;
  if (icon === "practice") return <Pencil size={10} strokeWidth={2.6} />;
  if (icon === "boss") return <Star size={11} strokeWidth={2.6} />;
  return <Play size={10} strokeWidth={2.6} fill="currentColor" />;
}

function createStarterLesson(trackId: string, sectionId: SectionId, index: number): Lesson {
  return {
    id: `${trackId}:${sectionId}:custom-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 5)}`,
    index,
    title: `Новый модуль ${index}`,
    subtitle: "Краткое описание темы модуля",
    problemCount: 1,
    frequencyPct: 10,
    avgDifficulty: 2.5,
    steps: [
      {
        stepType: "theory",
        icon: "theory",
        title: "Теория: основные понятия",
        blocks: [
          {
            type: "paragraph",
            text: "Добавьте объяснение темы, формулы $\\ce{H2O}$ и наглядные схемы.",
          },
        ],
      },
      {
        stepType: "warmup",
        icon: "check",
        title: "Чек-ин: закрепление",
        blocks: [{ type: "paragraph", text: "Короткий вопрос по изученной теории." }],
        exerciseKind: "choice",
        prompt: "Выберите верный вариант:",
        options: ["Верный вариант", "Отвлекающий вариант"],
        correctIndex: 0,
        explanation: "Пояснение к правильному ответу.",
      },
    ],
  };
}

export function AdminPanel({
  session,
  curriculum,
  serverMode,
  hasUnsavedChanges,
  saving,
  saveError,
  lastSavedAt,
  unreadAdminChats,
  onUnreadAdminChatsChange,
  onUpdateCurriculum,
  onSaveCourse,
  onPreviewLesson,
  onReturnToApp,
}: AdminPanelProps) {
  const flags = getControlFlags();
  const [controlTab, setControlTab] = useState<AdminControlTab>("overview");
  const [activeLegacyTool, setActiveLegacyTool] = useState<LegacyToolTab | null>(null);
  const [subTab, setSubTab] = useState<"monitor" | "courses" | "bank" | "keys" | "chats">("courses");
  const [monitorKeyFilter, setMonitorKeyFilter] = useState<string>("");
  const [chatThreadFilter, setChatThreadFilter] = useState<string>("");
  const [trackId, setTrackId] = useState<string>(curriculum.tracks[0]?.id ?? "vsosh_re");
  const [sectionId, setSectionId] = useState<SectionId>(
    curriculum.tracks[0]?.sections[0]?.id ?? "inorganic"
  );
  const [editingLessonId, setEditingLessonId] = useState<string | null>(null);
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [bankSecFilter, setBankSecFilter] = useState<SectionId | "all">("all");
  const [sectionMetaOpen, setSectionMetaOpen] = useState(false);
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeTrack = useMemo(
    () => curriculum.tracks.find((t) => t.id === trackId) ?? curriculum.tracks[0],
    [curriculum.tracks, trackId]
  );

  const activeSection = useMemo(
    () =>
      activeTrack?.sections.find((s) => s.id === sectionId) ?? activeTrack?.sections[0],
    [activeTrack, sectionId]
  );

  const editingLesson = useMemo(() => {
    if (!editingLessonId || !activeSection) return null;
    return activeSection.lessons.find((l) => l.id === editingLessonId) ?? null;
  }, [activeSection, editingLessonId]);

  const bankProblems = curriculum.problemBank ?? [];
  const editingBankProblem = useMemo(
    () => (editingBankId ? bankProblems.find((b) => b.id === editingBankId) ?? null : null),
    [bankProblems, editingBankId]
  );

  const handleAddBankProblem = () => {
    const newSec: SectionId = bankSecFilter === "all" ? "inorganic" : bankSecFilter;
    const fresh: BankProblem = {
      id: `custom-bank-${Date.now().toString(36)}`,
      section: newSec,
      inorganicGroup: newSec === "inorganic" ? "halogens" : undefined,
      gradeLevel: newSec === "physical" ? "9" : newSec === "organic" ? "10" : "all",
      difficulty: 3,
      title: "Новая задача банка РЭ",
      tags: ["авторская"],
      step: {
        stepType: "practice",
        icon: "practice",
        title: "Новая задача банка РЭ",
        blocks: [{ type: "paragraph", text: "Условие задачи." }],
        exerciseKind: "choice",
        prompt: "Выберите правильный ответ:",
        options: ["Вариант A", "Вариант B"],
        correctIndex: 0,
        explanation: "Пояснение решения.",
      },
    };
    onUpdateCurriculum({
      ...curriculum,
      problemBank: [fresh, ...bankProblems],
    });
    setEditingBankId(fresh.id);
  };

  const handleUpdateBankFromLesson = (pb: BankProblem, nextLesson: Lesson) => {
    const nextStep = nextLesson.steps[0] ?? pb.step;
    if (!nextStep) return;
    const updated: BankProblem = {
      ...pb,
      title: nextLesson.title || pb.title,
      gradeLevel: nextLesson.gradeLevel ?? pb.gradeLevel,
      inorganicGroup: nextLesson.inorganicGroup ?? pb.inorganicGroup,
      difficulty: nextLesson.avgDifficulty || pb.difficulty,
      step: { ...nextStep, title: nextLesson.title || nextStep.title },
    };
    onUpdateCurriculum({
      ...curriculum,
      problemBank: bankProblems.map((x) => (x.id === pb.id ? updated : x)),
    });
  };

  const handleDeleteBankProblem = (id: string) => {
    onUpdateCurriculum({
      ...curriculum,
      problemBank: bankProblems.filter((x) => x.id !== id),
    });
    if (editingBankId === id) setEditingBankId(null);
  };

  const updateLessonsInSection = (updater: (lessons: Lesson[]) => Lesson[]) => {
    if (!activeTrack || !activeSection) return;
    const nextLessons = updater(activeSection.lessons).map((les, idx) => ({
      ...les,
      index: idx + 1,
    }));

    const nextTracks = curriculum.tracks.map((tr) => {
      if (tr.id !== activeTrack.id) return tr;
      return {
        ...tr,
        sections: tr.sections.map((sec) =>
          sec.id === activeSection.id ? { ...sec, lessons: nextLessons } : sec
        ),
      };
    });

    onUpdateCurriculum({ ...curriculum, tracks: nextTracks });
  };

  const handleInsertModuleAt = (insertIndex: number) => {
    if (!activeTrack || !activeSection) return;
    const fresh = createStarterLesson(activeTrack.id, activeSection.id, insertIndex + 1);
    updateLessonsInSection((lessons) => {
      const next = [...lessons];
      next.splice(insertIndex, 0, fresh);
      return next;
    });
    setEditingLessonId(fresh.id);
  };

  const handleMoveModule = (idx: number, dir: -1 | 1) => {
    if (!activeSection) return;
    const target = idx + dir;
    if (target < 0 || target >= activeSection.lessons.length) return;
    updateLessonsInSection((lessons) => {
      const next = [...lessons];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const handleDuplicateModule = (idx: number) => {
    if (!activeTrack || !activeSection) return;
    const src = activeSection.lessons[idx];
    const clone: Lesson = {
      ...(JSON.parse(JSON.stringify(src)) as Lesson),
      id: `${activeTrack.id}:${activeSection.id}:copy-${Date.now().toString(36)}`,
      title: `${src.title} (копия)`,
    };
    updateLessonsInSection((lessons) => {
      const next = [...lessons];
      next.splice(idx + 1, 0, clone);
      return next;
    });
  };

  const handleDeleteModule = (lessonId: string) => {
    updateLessonsInSection((lessons) => lessons.filter((l) => l.id !== lessonId));
    if (editingLessonId === lessonId) {
      setEditingLessonId(null);
    }
  };

  const handleUpdateSingleLesson = (updated: Lesson) => {
    updateLessonsInSection((lessons) =>
      lessons.map((l) => (l.id === updated.id ? updated : l))
    );
  };

  const handleUpdateSectionMeta = (patch: { headerTitle?: string; fullName?: string }) => {
    if (!activeTrack || !activeSection) return;
    const nextTracks = curriculum.tracks.map((tr) => {
      if (tr.id !== activeTrack.id) return tr;
      return {
        ...tr,
        sections: tr.sections.map((sec) =>
          sec.id === activeSection.id ? { ...sec, ...patch } : sec
        ),
      };
    });
    onUpdateCurriculum({ ...curriculum, tracks: nextTracks });
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(curriculum, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `curriculum-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as CurriculumDataset;
      if (!parsed || !Array.isArray(parsed.tracks) || parsed.tracks.length === 0) {
        setImportMsg("Ошибка: файл не содержит корректный массив tracks");
        return;
      }
      onUpdateCurriculum(parsed);
      setImportMsg("Курс импортирован! Нажмите «Сохранить», чтобы записать на диск.");
    } catch {
      setImportMsg("Не удалось прочитать JSON-файл");
    }
  };

  const legacyStudioNode = (
    <div className="admin-panel" data-testid="admin-panel">
      <div className="admin-top-card">
        <div className="admin-top-row">
          <div>
            <h1 className="admin-h1">Админ-студия</h1>
            <div className="admin-status-line">
              <span className={`admin-mode-pill is-${serverMode}`}>
                {serverMode === "server"
                  ? "Сервер · сохранение на диск"
                  : "Локальный режим (браузер)"}
              </span>
              {lastSavedAt && !hasUnsavedChanges && (
                <span className="admin-saved-note">
                  Сохранено в {new Date(lastSavedAt).toLocaleTimeString()}
                </span>
              )}
            </div>
          </div>

          <div className="admin-global-actions">
            <button
              type="button"
              className="mini-chip-btn"
              onClick={handleExportJson}
              title="Скачать JSON всего курса"
            >
              <Download size={14} />
              <span>Экспорт</span>
            </button>
            <button
              type="button"
              className="mini-chip-btn"
              onClick={() => fileInputRef.current?.click()}
              title="Импортировать JSON курса"
            >
              <Upload size={14} />
              <span>Импорт</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: "none" }}
              onChange={(e) => void handleImportJson(e)}
            />
            <button
              type="button"
              className={`mini-chip-btn ${hasUnsavedChanges ? "is-save-hot" : "is-primary"}`}
              disabled={saving}
              onClick={() => void onSaveCourse()}
              data-testid="admin-save-btn"
            >
              <Save size={14} />
              <span>{saving ? "Сохранение…" : hasUnsavedChanges ? "Сохранить*" : "Сохранить"}</span>
            </button>
          </div>
        </div>

        <div className="admin-subtabs is-five">
          <button
            type="button"
            className={`admin-subtab ${subTab === "monitor" ? "is-active" : ""}`}
            data-testid="admin-tab-monitor"
            onClick={() => {
              setMonitorKeyFilter("");
              setSubTab("monitor");
            }}
          >
            <Activity size={16} />
            <span>Наблюдение</span>
          </button>
          <button
            type="button"
            className={`admin-subtab ${subTab === "courses" ? "is-active" : ""}`}
            data-testid="admin-tab-courses"
            onClick={() => setSubTab("courses")}
          >
            <BookOpen size={16} />
            <span>Курсы</span>
          </button>
          <button
            type="button"
            className={`admin-subtab ${subTab === "bank" ? "is-active" : ""}`}
            data-testid="admin-tab-bank"
            onClick={() => setSubTab("bank")}
          >
            <Library size={16} />
            <span>Быстрые ({bankProblems.length})</span>
          </button>
          <button
            type="button"
            className={`admin-subtab ${subTab === "keys" ? "is-active" : ""}`}
            data-testid="admin-tab-keys"
            onClick={() => setSubTab("keys")}
          >
            <KeyRound size={16} />
            <span>Ключи</span>
          </button>
          <button
            type="button"
            className={`admin-subtab ${subTab === "chats" ? "is-active" : ""}`}
            data-testid="admin-tab-chats"
            onClick={() => setSubTab("chats")}
          >
            <MessageCircle size={16} />
            <span>Чат</span>
            {(unreadAdminChats ?? 0) > 0 && (
              <span className="admin-subtab-badge">
                {(unreadAdminChats ?? 0) > 99 ? "99+" : unreadAdminChats}
              </span>
            )}
          </button>
        </div>
      </div>

      {saveError && <div className="auth-error">{saveError}</div>}
      {importMsg && <div className="admin-info-banner">{importMsg}</div>}

      {subTab === "monitor" ? (
        <StudentMonitor
          accessKey={session.code}
          curriculum={curriculum}
          initialKeyFilter={monitorKeyFilter}
          onPreviewLesson={onPreviewLesson}
          onOpenChatForCode={(code) => {
            setChatThreadFilter(code);
            setSubTab("chats");
          }}
        />
      ) : subTab === "chats" ? (
        <AdminChatPanel
          session={session}
          initialThreadCode={chatThreadFilter || undefined}
          onUnreadTotalChange={onUnreadAdminChatsChange}
        />
      ) : subTab === "keys" ? (
        <KeyManager
          accessKey={session.code}
          onInspectKey={(code) => {
            setMonitorKeyFilter(code);
            setSubTab("monitor");
          }}
        />
      ) : subTab === "bank" ? (
        editingBankProblem ? (
          <div className="admin-courses-wrap">
            <div className="ed-card">
              <div className="ed-row-3">
                <label className="ed-field">
                  <span>Раздел банка</span>
                  <select
                    className="ed-select"
                    value={editingBankProblem.section}
                    onChange={(e) => {
                      const nextSec = e.target.value as SectionId;
                      onUpdateCurriculum({
                        ...curriculum,
                        problemBank: bankProblems.map((x) =>
                          x.id === editingBankProblem.id
                            ? {
                                ...x,
                                section: nextSec,
                                inorganicGroup:
                                  nextSec === "inorganic"
                                    ? x.inorganicGroup ?? "s_elements"
                                    : undefined,
                              }
                            : x
                        ),
                      });
                    }}
                  >
                    <option value="general">Общая химия</option>
                    <option value="inorganic">Неорганика (Химэл)</option>
                    <option value="physical">Физхимия</option>
                    <option value="organic">Органика</option>
                    <option value="analytical">Аналитика</option>
                  </select>
                </label>

                {editingBankProblem.section === "inorganic" && (
                  <label className="ed-field">
                    <span>Группа Химэл</span>
                    <select
                      className="ed-select"
                      value={editingBankProblem.inorganicGroup ?? "s_elements"}
                      onChange={(e) =>
                        onUpdateCurriculum({
                          ...curriculum,
                          problemBank: bankProblems.map((x) =>
                            x.id === editingBankProblem.id
                              ? { ...x, inorganicGroup: e.target.value as InorganicGroup }
                              : x
                          ),
                        })
                      }
                    >
                      {INORGANIC_GROUPS.filter((g) => g.id !== "all").map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="ed-field">
                  <span>Класс</span>
                  <select
                    className="ed-select"
                    value={editingBankProblem.gradeLevel ?? "all"}
                    onChange={(e) =>
                      onUpdateCurriculum({
                        ...curriculum,
                        problemBank: bankProblems.map((x) =>
                          x.id === editingBankProblem.id
                            ? { ...x, gradeLevel: e.target.value as GradeLevel }
                            : x
                        ),
                      })
                    }
                  >
                    <option value="all">Все классы</option>
                    <option value="8">8 кл</option>
                    <option value="9">9 кл</option>
                    <option value="10">10 кл</option>
                    <option value="11">11 кл</option>
                  </select>
                </label>
              </div>
            </div>

            <ModuleEditor
              lesson={{
                id: `bank:${editingBankProblem.id}`,
                index: 1,
                title: editingBankProblem.title,
                subtitle: "Задача банка РЭ",
                gradeLevel: editingBankProblem.gradeLevel,
                inorganicGroup: editingBankProblem.inorganicGroup,
                problemCount: 1,
                frequencyPct: 0,
                avgDifficulty: editingBankProblem.difficulty,
                steps: editingBankProblem.step ? [editingBankProblem.step] : [],
              }}
              hasUnsavedChanges={hasUnsavedChanges}
              saving={saving}
              onChange={(nextLes) => handleUpdateBankFromLesson(editingBankProblem, nextLes)}
              onSaveCourse={() => void onSaveCourse()}
              onPreview={onPreviewLesson}
              onBack={() => setEditingBankId(null)}
            />
          </div>
        ) : (
          <div className="admin-courses-wrap">
            <div className="ed-card">
              <div className="ed-subhead">
                <h2 className="ed-card-title">Быстрые задачи ({bankProblems.length})</h2>
                <button
                  type="button"
                  className="mini-chip-btn is-primary"
                  data-testid="admin-add-bank-btn"
                  onClick={handleAddBankProblem}
                >
                  <Plus size={14} />
                  <span>Добавить задачу</span>
                </button>
              </div>
              <p className="bank-sub" style={{ fontSize: 12 }}>
                Здесь редактируются авторские быстрые задачи. 773 реальные задачи олимпиад
                подгружаются из архива SQLite автоматически.
              </p>
              <div className="bank-chips-wrap">
                {(
                  [
                    { id: "all", label: "Все" },
                    { id: "inorganic", label: "Неорганика" },
                    { id: "physical", label: "Физхимия" },
                    { id: "organic", label: "Органика" },
                    { id: "analytical", label: "Аналитика" },
                    { id: "general", label: "Общая химия" },
                  ] as const
                ).map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    className={`mini-chip-btn ${bankSecFilter === ch.id ? "is-selected" : ""}`}
                    onClick={() => setBankSecFilter(ch.id)}
                  >
                    {ch.label}
                  </button>
                ))}
              </div>
            </div>

            {bankProblems
              .filter((b) => bankSecFilter === "all" || b.section === bankSecFilter)
              .map((pb, idx) => (
                <div key={pb.id} className="admin-mod-card">
                  <div className="admin-mod-main">
                    <div className="admin-mod-badge">{idx + 1}</div>
                    <div className="admin-mod-info">
                      <div className="admin-mod-title">{pb.title}</div>
                      <div className="admin-mod-sub">
                        {pb.section} · {pb.inorganicGroup || pb.gradeLevel || "общая"} ·{" "}
                        {pb.difficulty}★ · {pb.step?.exerciseKind || pb.exerciseKind || "choice"}
                      </div>
                    </div>
                  </div>
                  <div className="admin-mod-actions">
                    <button
                      type="button"
                      className="mini-chip-btn is-primary"
                      onClick={() => setEditingBankId(pb.id)}
                    >
                      <Edit3 size={13} />
                      <span>Редактировать</span>
                    </button>
                    <button
                      type="button"
                      className="icon-sq-btn is-danger"
                      onClick={() => handleDeleteBankProblem(pb.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        )
      ) : editingLesson ? (
        <ModuleEditor
          lesson={editingLesson}
          hasUnsavedChanges={hasUnsavedChanges}
          saving={saving}
          onChange={handleUpdateSingleLesson}
          onSaveCourse={() => void onSaveCourse()}
          onPreview={onPreviewLesson}
          onBack={() => setEditingLessonId(null)}
        />
      ) : (
        <div className="admin-courses-wrap">
          <div className="ed-card">
            <div className="ed-row-2">
              <label className="ed-field">
                <span>Олимпиада / трек</span>
                <select
                  className="ed-select"
                  value={activeTrack?.id ?? ""}
                  onChange={(e) => {
                    const nextTr = curriculum.tracks.find((t) => t.id === e.target.value);
                    setTrackId(e.target.value);
                    if (nextTr && !nextTr.sections.some((s) => s.id === sectionId)) {
                      setSectionId(nextTr.sections[0]?.id ?? "inorganic");
                    }
                    setEditingLessonId(null);
                  }}
                >
                  {curriculum.tracks.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.title} — {tr.subtitle}
                    </option>
                  ))}
                </select>
              </label>

              <label className="ed-field">
                <span>Раздел химии</span>
                <select
                  className="ed-select"
                  value={activeSection?.id ?? ""}
                  onChange={(e) => {
                    setSectionId(e.target.value as SectionId);
                    setEditingLessonId(null);
                  }}
                >
                  {(activeTrack?.sections ?? []).map((sec) => (
                    <option key={sec.id} value={sec.id}>
                      {sec.fullName} ({sec.lessons.length} модулей)
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {activeSection && (
              <>
                <button
                  type="button"
                  className="ed-collapse-link"
                  onClick={() => setSectionMetaOpen((v) => !v)}
                >
                  <span>Настроить названия раздела «{activeSection.headerTitle}»</span>
                </button>
                {sectionMetaOpen && (
                  <div className="ed-row-2" style={{ marginTop: 8 }}>
                    <label className="ed-field">
                      <span>Заголовок в шапке карты</span>
                      <input
                        type="text"
                        className="ed-input"
                        value={activeSection.headerTitle}
                        onChange={(e) =>
                          handleUpdateSectionMeta({ headerTitle: e.target.value })
                        }
                      />
                    </label>
                    <label className="ed-field">
                      <span>Полное название раздела</span>
                      <input
                        type="text"
                        className="ed-input"
                        value={activeSection.fullName}
                        onChange={(e) =>
                          handleUpdateSectionMeta({ fullName: e.target.value })
                        }
                      />
                    </label>
                  </div>
                )}
              </>
            )}
          </div>

          {activeSection && (
            <div className="admin-modules-list">
              <div className="insert-module-slot">
                <button
                  type="button"
                  className="insert-module-btn"
                  data-testid="insert-module-0"
                  onClick={() => handleInsertModuleAt(0)}
                >
                  <Plus size={14} />
                  <span>Вставить новый модуль в начало</span>
                </button>
              </div>

              {activeSection.lessons.map((les, idx) => (
                <div key={les.id} className="admin-mod-wrap">
                  <div className="admin-mod-card" data-testid={`admin-module-card-${les.index}`}>
                    <div className="admin-mod-main">
                      <div className="admin-mod-badge">{les.index}</div>
                      <div className="admin-mod-info">
                        <div className="admin-mod-title">{les.title}</div>
                        <div className="admin-mod-sub">{les.subtitle}</div>
                        <div className="admin-mod-ribbon-mini">
                          {les.steps.map((st, sIdx) => (
                            <span
                              key={sIdx}
                              className="mini-step-pill"
                              title={`${sIdx + 1}. ${st.title}`}
                            >
                              <MiniStepIcon icon={st.icon} />
                            </span>
                          ))}
                          <span className="admin-mod-meta-txt">
                            {les.steps.length} шагов · {les.avgDifficulty.toFixed(1)}★
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="admin-mod-actions">
                      <button
                        type="button"
                        className="mini-chip-btn is-primary"
                        data-testid={`edit-module-${les.index}`}
                        onClick={() => setEditingLessonId(les.id)}
                      >
                        <Edit3 size={13} />
                        <span>Редактировать</span>
                      </button>
                      <button
                        type="button"
                        className="mini-chip-btn"
                        onClick={() => onPreviewLesson(les)}
                        title="Предпросмотр"
                      >
                        <Eye size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-sq-btn"
                        disabled={idx === 0}
                        onClick={() => handleMoveModule(idx, -1)}
                        title="Выше в курсе"
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-sq-btn"
                        disabled={idx >= activeSection.lessons.length - 1}
                        onClick={() => handleMoveModule(idx, 1)}
                        title="Ниже в курсе"
                      >
                        <ArrowDown size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-sq-btn"
                        onClick={() => handleDuplicateModule(idx)}
                        title="Дублировать модуль"
                      >
                        <Copy size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-sq-btn is-danger"
                        onClick={() => handleDeleteModule(les.id)}
                        title="Удалить модуль"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="insert-module-slot">
                    <button
                      type="button"
                      className="insert-module-btn"
                      data-testid={`insert-module-${idx + 1}`}
                      onClick={() => handleInsertModuleAt(idx + 1)}
                    >
                      <Plus size={14} />
                      <span>
                        {idx === activeSection.lessons.length - 1
                          ? "Добавить модуль в конец"
                          : `Вставить модуль между #${les.index} и #${les.index + 1}`}
                      </span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  if (flags.adminV2) {
    return (
      <AdminControlView
        session={session}
        curriculum={curriculum}
        unreadAdminChats={unreadAdminChats ?? 0}
        activeTab={controlTab}
        onChangeTab={setControlTab}
        onReturnToApp={() => onReturnToApp?.()}
        onPreviewLesson={onPreviewLesson}
        activeLegacyTool={activeLegacyTool}
        onOpenLegacyTool={(tool) => {
          setSubTab(tool);
          setActiveLegacyTool(tool);
        }}
        onCloseLegacyTool={() => setActiveLegacyTool(null)}
        legacyToolNode={legacyStudioNode}
      />
    );
  }

  return legacyStudioNode;
}
