import { useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  Pencil,
  Play,
  Plus,
  Save,
  Star,
  Trash2,
} from "lucide-react";
import {
  ChainNode,
  ChainSpec,
  GradeLevel,
  InorganicGroup,
  Lesson,
  LessonStep,
  MultiPartItem,
} from "../types";
import { BlockEditor, FriendlyChemInput, FriendlyChemTextarea } from "./BlockEditor";
import { ChemRichText } from "./ChemRichText";
import { ChemSymbolPalette } from "./ChemSymbolPalette";
import { INORGANIC_GROUPS } from "./ProblemBank";

interface SimpleQuickBtn {
  label: string;
  value: string;
  title?: string;
  cursorOffset?: number;
}

const SIMPLE_QUICK_BUTTONS: SimpleQuickBtn[] = [
  { label: "→", value: " → ", title: "Стрелка реакции" },
  { label: "⇄", value: " ⇄ ", title: "Обратимая реакция" },
  { label: "→[t]", value: " →[t] ", title: "Стрелка с условием (нагревание)", cursorOffset: -2 },
  { label: "↓ (осадок)", value: "↓", title: "Выпадение осадка" },
  { label: "↑ (газ)", value: "↑", title: "Выделение газа" },
  { label: "· (гидрат)", value: "·", title: "Точка кристаллогидрата" },
  { label: "°C", value: " °C", title: "Градусы Цельсия" },
  { label: "**жирный**", value: "****", cursorOffset: -2, title: "Выделение жирным" },
  { label: "²⁺", value: "²⁺", title: "Заряд 2+" },
  { label: "³⁺", value: "³⁺", title: "Заряд 3+" },
  { label: "⁺", value: "⁺", title: "Заряд +" },
  { label: "⁻", value: "⁻", title: "Заряд -" },
  { label: "²⁻", value: "²⁻", title: "Заряд 2-" },
];

interface ModuleEditorProps {
  lesson: Lesson;
  hasUnsavedChanges: boolean;
  saving: boolean;
  onChange: (nextLesson: Lesson) => void;
  onSaveCourse: () => void;
  onPreview: (lesson: Lesson) => void;
  onBack: () => void;
}

type StepKindMeta = {
  stepType: LessonStep["stepType"];
  icon: LessonStep["icon"];
  label: string;
  defaultTitle: string;
};

const STEP_KINDS: StepKindMeta[] = [
  { stepType: "theory", icon: "theory", label: "Теория", defaultTitle: "Новый блок теории" },
  { stepType: "warmup", icon: "check", label: "Чек-ин", defaultTitle: "Быстрая проверка" },
  { stepType: "practice", icon: "practice", label: "Практика", defaultTitle: "Тренировочная задача" },
  { stepType: "boss", icon: "boss", label: "Босс / Олимпиада", defaultTitle: "Олимпиадная задача" },
];

function TileIcon({ icon }: { icon: LessonStep["icon"] }) {
  if (icon === "check") return <Check size={16} strokeWidth={3} />;
  if (icon === "practice") return <Pencil size={15} strokeWidth={2.6} />;
  if (icon === "boss") return <Star size={16} strokeWidth={2.6} />;
  return <Play size={15} strokeWidth={2.6} fill="currentColor" />;
}

function createStepTemplate(meta: StepKindMeta): LessonStep {
  if (meta.stepType === "theory") {
    return {
      stepType: "theory",
      icon: "theory",
      title: meta.defaultTitle,
      blocks: [{ type: "paragraph", text: "Введите объяснение темы с формулами $\\ce{H2O}$." }],
    };
  }
  return {
    stepType: meta.stepType,
    icon: meta.icon,
    title: meta.defaultTitle,
    sourceNote: meta.stepType === "boss" ? "Авторский прототип" : undefined,
    blocks: [{ type: "paragraph", text: "Условие задания." }],
    exerciseKind: "choice",
    prompt: "Выберите верный вариант ответа:",
    options: ["Вариант A", "Вариант B", "Вариант C", "Вариант D"],
    correctIndex: 0,
    hint: "",
    explanation: "Краткое пояснение решения.",
    solutionBlocks: [],
  };
}

function createDefaultChain(kind: "organic" | "inorganic"): ChainSpec {
  if (kind === "organic") {
    return {
      kind: "organic",
      nodes: [
        { id: "n1", label: "Старт", role: "given", smiles: "C=CC", formulaText: "Пропен" },
        {
          id: "n2",
          label: "A",
          role: "blank",
          inputMode: "choice_2d",
          options: [
            { label: "2-бромпропан", smiles: "CC(Br)C" },
            { label: "1-бромпропан", smiles: "CCCBr" },
            { label: "1,2-дибромпропан", smiles: "CC(Br)CBr" },
            { label: "пропан", smiles: "CCC" },
          ],
          correctIndex: 0,
          explanation: "Присоединение HBr по правилу Марковникова.",
        },
      ],
      arrows: [{ id: "a1", role: "given", reagent: "$\\ce{HBr}$", conditions: "без пероксидов" }],
    };
  }
  return {
    kind: "inorganic",
    nodes: [
      { id: "n1", label: "Старт", role: "given", formulaText: "$\\ce{FeS2}$" },
      {
        id: "n2",
        label: "X1 (газ)",
        role: "blank",
        inputMode: "formula_input",
        acceptedAnswers: ["SO2"],
        displayAnswer: "$\\ce{SO2}$",
        explanation: "Обжиг пирита даёт оксид железа(III) и сернистый газ.",
      },
    ],
    arrows: [{ id: "a1", role: "given", reagent: "$+\\ce{O2}$", conditions: "обжиг, t" }],
  };
}

function createDefaultMultiPart(): MultiPartItem[] {
  return [
    {
      id: "p1",
      label: "Определите числовое значение расчётной величины:",
      kind: "numeric",
      numericAnswer: 1,
      tolerance: 0.05,
      unit: "моль",
      explanation: "Пояснение первого пункта.",
    },
    {
      id: "p2",
      label: "Выберите верный вывод:",
      kind: "choice",
      options: ["Верный вариант", "Отвлекающий вариант"],
      correctIndex: 0,
      explanation: "Пояснение второго пункта.",
    },
  ];
}

export function ModuleEditor({
  lesson,
  hasUnsavedChanges,
  saving,
  onChange,
  onSaveCourse,
  onPreview,
  onBack,
}: ModuleEditorProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [insertMode, setInsertMode] = useState<"end" | "after" | "before">("after");
  const [metaOpen, setMetaOpen] = useState(false);
  const [solutionOpen, setSolutionOpen] = useState(false);
  const [simpleMode, setSimpleMode] = useState(true);
  const [toolbarToast, setToolbarToast] = useState<string | null>(null);

  const activeFieldRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  const flashToolbarToast = (msg: string) => {
    setToolbarToast(msg);
    window.setTimeout(() => {
      setToolbarToast((curr) => (curr === msg ? null : curr));
    }, 1600);
  };

  const handleSimpleInsert = (btn: SimpleQuickBtn) => {
    const el = activeFieldRef.current;
    if (el && el.isConnected && !el.disabled && !el.readOnly) {
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? el.value.length;
      const nextVal = el.value.slice(0, start) + btn.value + el.value.slice(end);

      const proto =
        el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const nativeSetter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (nativeSetter) {
        nativeSetter.call(el, nextVal);
      } else {
        el.value = nextVal;
      }
      el.dispatchEvent(new Event("input", { bubbles: true }));

      const cursorPos = Math.max(0, start + btn.value.length + (btn.cursorOffset ?? 0));
      requestAnimationFrame(() => {
        try {
          el.focus();
          el.setSelectionRange(cursorPos, cursorPos);
        } catch {
          // ignore input types without setSelectionRange
        }
      });
      flashToolbarToast(`Вставлено: ${btn.label}`);
      return;
    }

    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(btn.value).catch(() => undefined);
    }
    flashToolbarToast(`Скопировано: ${btn.label}`);
  };

  const safeStepIdx = Math.min(Math.max(0, stepIdx), Math.max(0, lesson.steps.length - 1));
  const activeStep = lesson.steps[safeStepIdx];

  const handleFocusCapture = (e: React.FocusEvent<HTMLDivElement>) => {
    const t = e.target;
    if (t instanceof HTMLTextAreaElement) {
      activeFieldRef.current = t;
    } else if (t instanceof HTMLInputElement) {
      const tp = (t.type || "text").toLowerCase();
      if (tp === "text" || tp === "search" || tp === "") {
        activeFieldRef.current = t;
      }
    }
  };

  const updateStep = (patch: Partial<LessonStep>) => {
    if (!activeStep) return;
    const nextSteps = [...lesson.steps];
    nextSteps[safeStepIdx] = { ...activeStep, ...patch };
    onChange({ ...lesson, steps: nextSteps });
  };

  const addStep = (meta: StepKindMeta) => {
    const fresh = createStepTemplate(meta);
    const nextSteps = [...lesson.steps];
    let targetIndex = nextSteps.length;
    if (nextSteps.length > 0) {
      if (insertMode === "before") targetIndex = safeStepIdx;
      else if (insertMode === "after") targetIndex = safeStepIdx + 1;
    }
    nextSteps.splice(targetIndex, 0, fresh);
    onChange({ ...lesson, steps: nextSteps });
    setStepIdx(targetIndex);
  };

  const moveStep = (dir: -1 | 1) => {
    const target = safeStepIdx + dir;
    if (target < 0 || target >= lesson.steps.length) return;
    const nextSteps = [...lesson.steps];
    [nextSteps[safeStepIdx], nextSteps[target]] = [nextSteps[target], nextSteps[safeStepIdx]];
    onChange({ ...lesson, steps: nextSteps });
    setStepIdx(target);
  };

  const duplicateStep = () => {
    if (!activeStep) return;
    const clone = JSON.parse(JSON.stringify(activeStep)) as LessonStep;
    clone.title = `${clone.title} (копия)`;
    const nextSteps = [...lesson.steps];
    nextSteps.splice(safeStepIdx + 1, 0, clone);
    onChange({ ...lesson, steps: nextSteps });
    setStepIdx(safeStepIdx + 1);
  };

  const deleteStep = () => {
    if (lesson.steps.length <= 1) return;
    const nextSteps = lesson.steps.filter((_, i) => i !== safeStepIdx);
    onChange({ ...lesson, steps: nextSteps });
    setStepIdx(Math.max(0, safeStepIdx - 1));
  };

  const exKind = activeStep?.exerciseKind ?? "choice";

  return (
    <div className="module-editor" onFocusCapture={handleFocusCapture}>
      <div className="ed-sticky-bar">
        <button type="button" className="ed-back-btn" onClick={onBack}>
          <ArrowLeft size={16} />
          <span>К модулям</span>
        </button>

        <div className="ed-sticky-actions">
          <button
            type="button"
            className="mini-chip-btn"
            onClick={() => onPreview(lesson)}
            title="Открыть модуль глазами ученика"
          >
            <Eye size={14} />
            <span>Предпросмотр</span>
          </button>

          <button
            type="button"
            className={`mini-chip-btn ${hasUnsavedChanges ? "is-save-hot" : ""}`}
            disabled={saving}
            onClick={onSaveCourse}
            data-testid="module-save-btn"
          >
            <Save size={14} />
            <span>{saving ? "Сохранение…" : hasUnsavedChanges ? "Сохранить*" : "Сохранено"}</span>
          </button>
        </div>
      </div>

      {/* Mode Switcher Bar */}
      <div
        className="ed-mode-switcher"
        data-testid="editor-mode-switcher"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          background: "var(--surface)",
          border: "2px solid var(--border)",
          borderRadius: 14,
          padding: "7px 10px",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          <button
            type="button"
            data-testid="editor-mode-simple"
            aria-pressed={simpleMode}
            onClick={() => setSimpleMode(true)}
            style={{
              padding: "6px 12px",
              borderRadius: 10,
              border: simpleMode ? "1.5px solid #6D28D9" : "1.5px solid var(--border-strong)",
              background: simpleMode ? "#6D28D9" : "var(--surface-subtle)",
              color: simpleMode ? "#FFFFFF" : "var(--ink)",
              fontFamily: "var(--font-display)",
              fontWeight: 800,
              fontSize: 12.5,
              transition: "background-color 120ms ease, border-color 120ms ease",
            }}
          >
            ✨ Простой режим (без \ce и $)
          </button>
          <button
            type="button"
            data-testid="editor-mode-latex"
            aria-pressed={!simpleMode}
            onClick={() => setSimpleMode(false)}
            style={{
              padding: "6px 12px",
              borderRadius: 10,
              border: !simpleMode ? "1.5px solid #6D28D9" : "1.5px solid var(--border-strong)",
              background: !simpleMode ? "#6D28D9" : "var(--surface-subtle)",
              color: !simpleMode ? "#FFFFFF" : "var(--ink)",
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
              fontWeight: 700,
              fontSize: 12,
              transition: "background-color 120ms ease, border-color 120ms ease",
            }}
          >
            {"</>"} Код LaTeX
          </button>
        </div>
      </div>

      <div className="ed-module-head">
        <div className="ed-module-title-row">
          <span className="ed-mod-num">Модуль {lesson.index}</span>
          <input
            type="text"
            className="ed-input is-title"
            value={lesson.title}
            placeholder="Название модуля"
            onChange={(e) => onChange({ ...lesson, title: e.target.value })}
          />
        </div>

        <button
          type="button"
          className="ed-collapse-link"
          onClick={() => setMetaOpen((v) => !v)}
        >
          <span>Параметры модуля (подзаголовок, сложность, статистика)</span>
          {metaOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>

        {metaOpen && (
          <div className="ed-meta-grid">
            <label className="ed-field">
              <span>Подзаголовок / краткое описание</span>
              <input
                type="text"
                className="ed-input"
                value={lesson.subtitle}
                onChange={(e) => onChange({ ...lesson, subtitle: e.target.value })}
              />
            </label>
            <div className="ed-row-2">
              <label className="ed-field">
                <span>Класс / аудитория</span>
                <select
                  className="ed-select"
                  value={lesson.gradeLevel ?? "all"}
                  onChange={(e) =>
                    onChange({
                      ...lesson,
                      gradeLevel: e.target.value as GradeLevel,
                    })
                  }
                >
                  <option value="all">Все классы (8–11)</option>
                  <option value="8">8 класс</option>
                  <option value="9">9 класс</option>
                  <option value="10">10 класс</option>
                  <option value="11">11 класс</option>
                </select>
              </label>

              <label className="ed-field">
                <span>Группа Химэл (для неорганики / банка)</span>
                <select
                  className="ed-select"
                  value={lesson.inorganicGroup ?? ""}
                  onChange={(e) =>
                    onChange({
                      ...lesson,
                      inorganicGroup: (e.target.value || undefined) as
                        | InorganicGroup
                        | undefined,
                    })
                  }
                >
                  <option value="">Не задана</option>
                  {INORGANIC_GROUPS.filter((g) => g.id !== "all").map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="ed-row-3">
              <label className="ed-field">
                <span>Сложность (★)</span>
                <input
                  type="number"
                  step="0.1"
                  min="1"
                  max="5"
                  className="ed-input"
                  value={lesson.avgDifficulty}
                  onChange={(e) =>
                    onChange({ ...lesson, avgDifficulty: Number(e.target.value) || 2.0 })
                  }
                />
              </label>
              <label className="ed-field">
                <span>Задач в карте</span>
                <input
                  type="number"
                  min="0"
                  className="ed-input"
                  value={lesson.problemCount}
                  onChange={(e) =>
                    onChange({ ...lesson, problemCount: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
              </label>
              <label className="ed-field">
                <span>Частота, %</span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="100"
                  className="ed-input"
                  value={lesson.frequencyPct}
                  onChange={(e) =>
                    onChange({ ...lesson, frequencyPct: Math.max(0, Number(e.target.value) || 0) })
                  }
                />
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Sirius Step Ribbon */}
      <div className="ed-ribbon-card" data-testid="admin-step-ribbon">
        <div className="ed-ribbon-caption">
          <span>Лента шагов модуля ({lesson.steps.length})</span>
          <span className="ed-ribbon-sub">Кликни плитку для редактирования шага</span>
        </div>

        <div className="sirius-topbar is-embedded">
          <nav className="sirius-ribbon" aria-label="Редактируемые шаги">
            {lesson.steps.map((st, idx) => (
              <button
                key={idx}
                type="button"
                className={`sirius-tile ${idx === safeStepIdx ? "is-current" : ""}`}
                onClick={() => setStepIdx(idx)}
                title={`${idx + 1}. ${st.title}`}
                data-testid={`admin-step-tile-${idx}`}
              >
                <TileIcon icon={st.icon} />
              </button>
            ))}
          </nav>
        </div>

        <div className="ed-step-controls">
          <button
            type="button"
            className="mini-chip-btn"
            disabled={safeStepIdx === 0}
            onClick={() => moveStep(-1)}
          >
            <ArrowLeft size={13} />
            <span>Влево</span>
          </button>
          <button
            type="button"
            className="mini-chip-btn"
            disabled={safeStepIdx >= lesson.steps.length - 1}
            onClick={() => moveStep(1)}
          >
            <span>Вправо</span>
            <ArrowRight size={13} />
          </button>
          <button type="button" className="mini-chip-btn" onClick={duplicateStep}>
            <Copy size={13} />
            <span>Дублировать шаг</span>
          </button>
          <button
            type="button"
            className="mini-chip-btn is-danger"
            disabled={lesson.steps.length <= 1}
            onClick={deleteStep}
          >
            <Trash2 size={13} />
            <span>Удалить шаг</span>
          </button>
        </div>

        <div className="ed-add-step-bar">
          <div className="ed-insert-mode-row">
            <span className="ed-add-step-label">Добавить плитку:</span>
            <select
              className="ed-select is-compact"
              value={insertMode}
              onChange={(e) => setInsertMode(e.target.value as "end" | "after" | "before")}
            >
              <option value="after">После шага #{safeStepIdx + 1}</option>
              <option value="before">Перед шагом #{safeStepIdx + 1}</option>
              <option value="end">В конец модуля</option>
            </select>
          </div>

          <div className="ed-add-step-btns">
            {STEP_KINDS.map((kind) => (
              <button
                key={kind.stepType}
                type="button"
                className="sirius-add-pill"
                data-testid={`add-step-${kind.stepType}`}
                onClick={() => addStep(kind)}
              >
                <span className="sirius-add-icon">
                  <TileIcon icon={kind.icon} />
                </span>
                <span>+ {kind.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Quick-Insert Toolbar (Simple Mode) or Full LaTeX Symbol Palette */}
      {simpleMode ? (
        <div
          className="ed-simple-toolbar"
          data-testid="ed-simple-toolbar"
          style={{
            background: "var(--surface)",
            border: "2px solid var(--border-strong)",
            borderRadius: 16,
            padding: "10px 12px",
            display: "flex",
            flexDirection: "column",
            gap: 8,
            boxShadow: "0 4px 14px rgba(109, 40, 217, 0.08)",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
            }}
          >
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
              {SIMPLE_QUICK_BUTTONS.map((btn, bIdx) => (
                <button
                  key={bIdx}
                  type="button"
                  className="sym-chip"
                  title={btn.title || btn.value}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleSimpleInsert(btn)}
                >
                  {btn.label}
                </button>
              ))}
            </div>
            {toolbarToast && <span className="palette-toast">{toolbarToast}</span>}
          </div>
          <div className="palette-hint">
            Пиши формулы обычно: H2SO4, Cu(OH)2↓, Fe2+ — редактор сам оформит красиво!
          </div>
        </div>
      ) : (
        <ChemSymbolPalette getActiveField={() => activeFieldRef.current} />
      )}

      {/* Active Step Form */}
      {activeStep && (
        <div className="ed-step-card">
          <div className="ed-step-card-head">
            <strong>
              Шаг {safeStepIdx + 1} из {lesson.steps.length}
            </strong>
            <div className="ed-step-type-pick">
              {STEP_KINDS.map((kind) => (
                <button
                  key={kind.stepType}
                  type="button"
                  className={`mini-chip-btn ${
                    activeStep.stepType === kind.stepType ? "is-selected" : ""
                  }`}
                  onClick={() =>
                    updateStep({ stepType: kind.stepType, icon: kind.icon })
                  }
                >
                  <TileIcon icon={kind.icon} />
                  <span>{kind.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="ed-row-2">
            <label className="ed-field">
              <span>Заголовок шага</span>
              <input
                type="text"
                className="ed-input"
                value={activeStep.title}
                onChange={(e) => updateStep({ title: e.target.value })}
              />
            </label>
            <label className="ed-field">
              <span>Источник / метка (необяз.)</span>
              <input
                type="text"
                className="ed-input"
                placeholder="Напр., Прототип: ВсОШ РЭ 2024"
                value={activeStep.sourceNote ?? ""}
                onChange={(e) =>
                  updateStep({ sourceNote: e.target.value || undefined })
                }
              />
            </label>
          </div>

          <BlockEditor
            title="Блоки шага (текст, формулы, таблицы, 2D-молекулы, схемы)"
            blocks={activeStep.blocks ?? []}
            simpleMode={simpleMode}
            onChange={(nextBlocks) => updateStep({ blocks: nextBlocks })}
          />

          {activeStep.stepType !== "theory" && (
            <div className="ed-exercise-card">
              <div className="ed-subhead">
                <strong>Настройки задания и проверки</strong>
              </div>

              {/* Subquestions */}
              <div className="ed-subq-box">
                <div className="ed-subhead">
                  <span>Подвопросы задачи ({activeStep.subquestions?.length ?? 0})</span>
                  <button
                    type="button"
                    className="mini-chip-btn"
                    onClick={() =>
                      updateStep({
                        subquestions: [...(activeStep.subquestions ?? []), "1. Новый вопрос..."],
                      })
                    }
                  >
                    <Plus size={13} />
                    <span>Подвопрос</span>
                  </button>
                </div>
                {(activeStep.subquestions ?? []).map((sq, sqIdx) => (
                  <div key={sqIdx} className="ed-participant-row">
                    <FriendlyChemInput
                      className="ed-input"
                      value={sq}
                      simpleMode={simpleMode}
                      mode="rich"
                      onChange={(nextVal) => {
                        const next = [...(activeStep.subquestions ?? [])];
                        next[sqIdx] = nextVal;
                        updateStep({ subquestions: next });
                      }}
                    />
                    <button
                      type="button"
                      className="icon-sq-btn is-danger"
                      onClick={() => {
                        const next = (activeStep.subquestions ?? []).filter((_, i) => i !== sqIdx);
                        updateStep({ subquestions: next });
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="ed-row-2">
                <label className="ed-field">
                  <span>Формат проверки</span>
                  <select
                    className="ed-select"
                    value={exKind}
                    onChange={(e) => {
                      const nextKind = e.target.value as NonNullable<
                        LessonStep["exerciseKind"]
                      >;
                      const patch: Partial<LessonStep> = { exerciseKind: nextKind };
                      if (nextKind === "organic_chain" && !activeStep.chain) {
                        patch.chain = createDefaultChain("organic");
                      } else if (nextKind === "inorganic_chain" && !activeStep.chain) {
                        patch.chain = createDefaultChain("inorganic");
                      } else if (
                        nextKind === "multi_part" &&
                        (!activeStep.multiParts || activeStep.multiParts.length === 0)
                      ) {
                        patch.multiParts = createDefaultMultiPart();
                      }
                      updateStep(patch);
                    }}
                  >
                    <option value="choice">Выбор варианта (тест + 2D SMILES)</option>
                    <option value="numeric">Числовой ответ (± погрешность)</option>
                    <option value="short_text">Короткий текст / формула</option>
                    <option value="organic_chain">2D-цепочка органики (выбор структур)</option>
                    <option value="inorganic_chain">Цепочка Химэл (ввод формул)</option>
                    <option value="multi_part">Многопунктовая задача (РЭ)</option>
                  </select>
                </label>

                <label className="ed-field">
                  <span>Подсказка (по кнопке «Подсказка»)</span>
                  <FriendlyChemInput
                    className="ed-input"
                    value={activeStep.hint ?? ""}
                    simpleMode={simpleMode}
                    mode="rich"
                    placeholder={simpleMode ? "Например: вспомни реакцию с H2SO4" : ""}
                    showPreview
                    previewWhenFormattedOnly
                    onChange={(hint) => updateStep({ hint })}
                  />
                </label>
              </div>

              <label className="ed-field">
                <span>Вопрос ученику (prompt)</span>
                <FriendlyChemTextarea
                  rows={2}
                  className="ed-textarea"
                  value={activeStep.prompt ?? ""}
                  simpleMode={simpleMode}
                  mode="rich"
                  placeholder={
                    simpleMode
                      ? "Пиши вопрос и формулы обычно: H2SO4, Cu(OH)2↓, Fe2+"
                      : "Текст вопроса с $\\ce{...}$"
                  }
                  showPreview
                  onChange={(prompt) => updateStep({ prompt })}
                />
              </label>

              {exKind === "choice" && (
                <div className="ed-options-box">
                  <div className="ed-subhead">
                    <span>Варианты ответа (отметь правильный)</span>
                    <button
                      type="button"
                      className="mini-chip-btn"
                      onClick={() => {
                        const options = [...(activeStep.options ?? []), "Новый вариант"];
                        updateStep({ options });
                      }}
                    >
                      <Plus size={13} />
                      <span>Вариант</span>
                    </button>
                  </div>
                  {(activeStep.options ?? []).map((opt, oIdx) => (
                    <div
                      key={oIdx}
                      style={{ display: "flex", flexDirection: "column", gap: 4 }}
                    >
                      <div className="ed-option-row">
                        <input
                          type="radio"
                          name={`correct-${safeStepIdx}`}
                          checked={(activeStep.correctIndex ?? 0) === oIdx}
                          onChange={() => updateStep({ correctIndex: oIdx })}
                          title="Правильный ответ"
                        />
                        <FriendlyChemInput
                          className="ed-input"
                          placeholder={`Вариант ${oIdx + 1}`}
                          value={opt}
                          simpleMode={simpleMode}
                          mode="rich"
                          onChange={(nextOpt) => {
                            const options = [...(activeStep.options ?? [])];
                            options[oIdx] = nextOpt;
                            updateStep({ options });
                          }}
                        />
                        <input
                          type="text"
                          className="ed-input is-mono is-smiles-opt"
                          placeholder="SMILES (необяз.)"
                          value={activeStep.optionSmiles?.[oIdx] ?? ""}
                          onChange={(e) => {
                            const optSmiles = [...(activeStep.optionSmiles ?? [])];
                            while (optSmiles.length < (activeStep.options?.length ?? 0)) {
                              optSmiles.push("");
                            }
                            optSmiles[oIdx] = e.target.value;
                            updateStep({ optionSmiles: optSmiles });
                          }}
                        />
                        <button
                          type="button"
                          className="icon-sq-btn is-danger"
                          disabled={(activeStep.options?.length ?? 0) <= 2}
                          onClick={() => {
                            const options = (activeStep.options ?? []).filter((_, i) => i !== oIdx);
                            const optionSmiles = (activeStep.optionSmiles ?? []).filter(
                              (_, i) => i !== oIdx
                            );
                            let correctIndex = activeStep.correctIndex ?? 0;
                            if (correctIndex >= options.length) correctIndex = 0;
                            updateStep({ options, optionSmiles, correctIndex });
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      {opt.trim() !== "" && /\$|\*\*/.test(opt) && (
                        <div className="ed-preview-box" style={{ padding: "5px 9px", fontSize: 13 }}>
                          <ChemRichText text={opt} />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {exKind === "numeric" && (
                <div className="ed-row-3">
                  <label className="ed-field">
                    <span>Правильное число</span>
                    <input
                      type="number"
                      step="any"
                      className="ed-input"
                      value={activeStep.numericAnswer ?? 0}
                      onChange={(e) =>
                        updateStep({ numericAnswer: Number(e.target.value) })
                      }
                    />
                  </label>
                  <label className="ed-field">
                    <span>Допуск (±)</span>
                    <input
                      type="number"
                      step="any"
                      className="ed-input"
                      value={activeStep.tolerance ?? 0.05}
                      onChange={(e) => updateStep({ tolerance: Number(e.target.value) })}
                    />
                  </label>
                  <label className="ed-field">
                    <span>Ед. изм.</span>
                    <input
                      type="text"
                      className="ed-input"
                      placeholder="кДж, г, моль/л"
                      value={activeStep.unit ?? ""}
                      onChange={(e) => updateStep({ unit: e.target.value })}
                    />
                  </label>
                </div>
              )}

              {exKind === "short_text" && (
                <label className="ed-field">
                  <span>Эталонный короткий ответ (регистр не важен)</span>
                  <input
                    type="text"
                    className="ed-input"
                    value={activeStep.textAnswer ?? ""}
                    onChange={(e) => updateStep({ textAnswer: e.target.value })}
                  />
                </label>
              )}

              {(exKind === "organic_chain" || exKind === "inorganic_chain") &&
                activeStep.chain && (
                  <div className="ed-options-box">
                    <div className="ed-subhead">
                      <span>
                        Звенья цепочки ({activeStep.chain.nodes.length} узлов)
                      </span>
                      <button
                        type="button"
                        className="mini-chip-btn"
                        onClick={() => {
                          const c = activeStep.chain!;
                          const nNum = c.nodes.length + 1;
                          const newNode: ChainNode =
                            exKind === "organic_chain"
                              ? {
                                  id: `n${Date.now().toString(36)}`,
                                  label: `X${nNum - 1}`,
                                  role: "blank",
                                  inputMode: "choice_2d",
                                  options: [
                                    { label: "Продукт 1", smiles: "CCO" },
                                    { label: "Продукт 2", smiles: "CC=O" },
                                  ],
                                  correctIndex: 0,
                                }
                              : {
                                  id: `n${Date.now().toString(36)}`,
                                  label: `X${nNum - 1}`,
                                  role: "blank",
                                  inputMode: "formula_input",
                                  acceptedAnswers: ["H2O"],
                                  displayAnswer: "$\\ce{H2O}$",
                                };
                          const arrows = [...c.arrows];
                          while (arrows.length < c.nodes.length) {
                            arrows.push({
                              id: `a${Date.now().toString(36)}_${arrows.length}`,
                              role: "given",
                              reagent: "$\\ce{H2O}$",
                            });
                          }
                          updateStep({
                            chain: {
                              ...c,
                              nodes: [...c.nodes, newNode],
                              arrows,
                            },
                          });
                        }}
                      >
                        <Plus size={13} />
                        <span>Добавить звено</span>
                      </button>
                    </div>

                    {activeStep.chain.nodes.map((node, nIdx) => {
                      const chain = activeStep.chain!;
                      const arr = nIdx < chain.nodes.length - 1 ? chain.arrows[nIdx] : null;
                      const updateNode = (patch: Partial<ChainNode>) => {
                        const nodes = chain.nodes.map((x, i) =>
                          i === nIdx ? { ...x, ...patch } : x
                        );
                        updateStep({ chain: { ...chain, nodes } });
                      };
                      return (
                        <div key={node.id} className="block-card">
                          <div className="block-card-head">
                            <span className="block-type-badge">
                              Узел #{nIdx + 1}: {node.label}
                            </span>
                            <button
                              type="button"
                              className="icon-sq-btn is-danger"
                              disabled={chain.nodes.length <= 2}
                              onClick={() => {
                                const nodes = chain.nodes.filter((_, i) => i !== nIdx);
                                const arrows = chain.arrows.slice(0, Math.max(0, nodes.length - 1));
                                updateStep({ chain: { ...chain, nodes, arrows } });
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>

                          <div className="ed-row-3">
                            <label className="ed-field">
                              <span>Метка (Старт, A, B…)</span>
                              <input
                                type="text"
                                className="ed-input"
                                value={node.label}
                                onChange={(e) => updateNode({ label: e.target.value })}
                              />
                            </label>
                            <label className="ed-field">
                              <span>Тип звена</span>
                              <select
                                className="ed-select"
                                value={node.role}
                                onChange={(e) =>
                                  updateNode({
                                    role: e.target.value as "given" | "blank",
                                    inputMode:
                                      exKind === "organic_chain" ? "choice_2d" : "formula_input",
                                  })
                                }
                              >
                                <option value="given">Дано (исходное/известное)</option>
                                <option value="blank">Пропуск (задание ученику)</option>
                              </select>
                            </label>
                            {node.role === "given" && (
                              <label className="ed-field">
                                <span>SMILES / формула</span>
                                {exKind === "organic_chain" ? (
                                  <input
                                    type="text"
                                    className="ed-input is-mono"
                                    placeholder="SMILES"
                                    value={node.smiles ?? ""}
                                    onChange={(e) => updateNode({ smiles: e.target.value })}
                                  />
                                ) : (
                                  <FriendlyChemInput
                                    className={`ed-input ${!simpleMode ? "is-mono" : ""}`}
                                    placeholder={simpleMode ? "Формула, напр. FeS2" : "SMILES или формула"}
                                    value={node.formulaText ?? ""}
                                    simpleMode={simpleMode}
                                    mode="rich"
                                    onChange={(formulaText) => updateNode({ formulaText })}
                                  />
                                )}
                              </label>
                            )}
                          </div>

                          {node.role === "blank" &&
                            (node.inputMode === "choice_2d" || exKind === "organic_chain") && (
                              <div className="ed-subq-box">
                                <div className="ed-subhead">
                                  <span>Варианты структур для «{node.label}»</span>
                                  <button
                                    type="button"
                                    className="mini-chip-btn"
                                    onClick={() =>
                                      updateNode({
                                        options: [
                                          ...(node.options ?? []),
                                          { label: "Вариант", smiles: "CC" },
                                        ],
                                      })
                                    }
                                  >
                                    <Plus size={12} />
                                    <span>Вариант</span>
                                  </button>
                                </div>
                                {(node.options ?? []).map((opt, oIdx) => (
                                  <div key={oIdx} className="ed-option-row">
                                    <input
                                      type="radio"
                                      name={`chain-node-${node.id}`}
                                      checked={(node.correctIndex ?? 0) === oIdx}
                                      onChange={() => updateNode({ correctIndex: oIdx })}
                                    />
                                    <input
                                      type="text"
                                      className="ed-input"
                                      placeholder="Подпись"
                                      value={opt.label}
                                      onChange={(e) => {
                                        const opts = [...(node.options ?? [])];
                                        opts[oIdx] = { ...opt, label: e.target.value };
                                        updateNode({ options: opts });
                                      }}
                                    />
                                    <input
                                      type="text"
                                      className="ed-input is-mono is-smiles-opt"
                                      placeholder="SMILES"
                                      value={opt.smiles ?? ""}
                                      onChange={(e) => {
                                        const opts = [...(node.options ?? [])];
                                        opts[oIdx] = { ...opt, smiles: e.target.value };
                                        updateNode({ options: opts });
                                      }}
                                    />
                                    <button
                                      type="button"
                                      className="icon-sq-btn is-danger"
                                      disabled={(node.options?.length ?? 0) <= 2}
                                      onClick={() => {
                                        const opts = (node.options ?? []).filter(
                                          (_, i) => i !== oIdx
                                        );
                                        updateNode({
                                          options: opts,
                                          correctIndex:
                                            (node.correctIndex ?? 0) >= opts.length
                                              ? 0
                                              : node.correctIndex,
                                        });
                                      }}
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}

                          {node.role === "blank" &&
                            node.inputMode !== "choice_2d" &&
                            exKind === "inorganic_chain" && (
                              <div className="ed-row-2">
                                <label className="ed-field">
                                  <span>Принимаемые формулы (через запятую)</span>
                                  <input
                                    type="text"
                                    className="ed-input is-mono"
                                    placeholder="Na2S2O3, Na2S2O3*5H2O"
                                    value={(node.acceptedAnswers ?? []).join(", ")}
                                    onChange={(e) =>
                                      updateNode({
                                        acceptedAnswers: e.target.value
                                          .split(",")
                                          .map((s) => s.trim())
                                          .filter(Boolean),
                                      })
                                    }
                                  />
                                </label>
                                <label className="ed-field">
                                  <span>Красивый показ ответа</span>
                                  <FriendlyChemInput
                                    className="ed-input"
                                    placeholder={simpleMode ? "Na2S2O3" : "$\\ce{Na2S2O3}$"}
                                    value={node.displayAnswer ?? ""}
                                    simpleMode={simpleMode}
                                    mode="rich"
                                    onChange={(displayAnswer) => updateNode({ displayAnswer })}
                                  />
                                </label>
                              </div>
                            )}

                          {arr && (
                            <div className="ed-row-2" style={{ borderTop: "1px dashed #CBD5E1", paddingTop: 8 }}>
                              <label className="ed-field">
                                <span>Стрелка → реагент</span>
                                <FriendlyChemInput
                                  className="ed-input"
                                  value={arr.reagent ?? ""}
                                  simpleMode={simpleMode}
                                  mode="rich"
                                  onChange={(reagent) => {
                                    const arrows = [...chain.arrows];
                                    arrows[nIdx] = { ...arr, reagent };
                                    updateStep({ chain: { ...chain, arrows } });
                                  }}
                                />
                              </label>
                              <label className="ed-field">
                                <span>Стрелка → условия</span>
                                <FriendlyChemInput
                                  className="ed-input"
                                  value={arr.conditions ?? ""}
                                  simpleMode={simpleMode}
                                  mode="rich"
                                  onChange={(conditions) => {
                                    const arrows = [...chain.arrows];
                                    arrows[nIdx] = { ...arr, conditions };
                                    updateStep({ chain: { ...chain, arrows } });
                                  }}
                                />
                              </label>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

              {exKind === "multi_part" && (
                <div className="ed-options-box">
                  <div className="ed-subhead">
                    <span>Пункты задачи ({activeStep.multiParts?.length ?? 0})</span>
                    <button
                      type="button"
                      className="mini-chip-btn"
                      onClick={() =>
                        updateStep({
                          multiParts: [
                            ...(activeStep.multiParts ?? []),
                            {
                              id: `p${Date.now().toString(36)}`,
                              label: "Новый вопрос пункта",
                              kind: "numeric",
                              numericAnswer: 0,
                              tolerance: 0.05,
                            },
                          ],
                        })
                      }
                    >
                      <Plus size={13} />
                      <span>Пункт</span>
                    </button>
                  </div>
                  {(activeStep.multiParts ?? []).map((pt, ptIdx) => {
                    const updatePt = (patch: Partial<MultiPartItem>) => {
                      const next = (activeStep.multiParts ?? []).map((x, i) =>
                        i === ptIdx ? { ...x, ...patch } : x
                      );
                      updateStep({ multiParts: next });
                    };
                    return (
                      <div key={pt.id} className="block-card">
                        <div className="block-card-head">
                          <span className="block-type-badge">Пункт {ptIdx + 1}</span>
                          <button
                            type="button"
                            className="icon-sq-btn is-danger"
                            disabled={(activeStep.multiParts?.length ?? 0) <= 1}
                            onClick={() =>
                              updateStep({
                                multiParts: (activeStep.multiParts ?? []).filter(
                                  (_, i) => i !== ptIdx
                                ),
                              })
                            }
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                        <div className="ed-row-2">
                          <label className="ed-field">
                            <span>Формулировка пункта</span>
                            <FriendlyChemInput
                              className="ed-input"
                              value={pt.label}
                              simpleMode={simpleMode}
                              mode="rich"
                              onChange={(label) => updatePt({ label })}
                            />
                          </label>
                          <label className="ed-field">
                            <span>Тип ответа</span>
                            <select
                              className="ed-select"
                              value={pt.kind}
                              onChange={(e) =>
                                updatePt({
                                  kind: e.target.value as MultiPartItem["kind"],
                                  options:
                                    e.target.value === "choice" && !pt.options
                                      ? ["Вариант A", "Вариант B"]
                                      : pt.options,
                                })
                              }
                            >
                              <option value="numeric">Число</option>
                              <option value="short_text">Текст / формула</option>
                              <option value="choice">Тест / 2D SMILES</option>
                            </select>
                          </label>
                        </div>
                        {pt.kind === "numeric" && (
                          <div className="ed-row-3">
                            <label className="ed-field">
                              <span>Ответ</span>
                              <input
                                type="number"
                                step="any"
                                className="ed-input"
                                value={pt.numericAnswer ?? 0}
                                onChange={(e) =>
                                  updatePt({ numericAnswer: Number(e.target.value) })
                                }
                              />
                            </label>
                            <label className="ed-field">
                              <span>Допуск</span>
                              <input
                                type="number"
                                step="any"
                                className="ed-input"
                                value={pt.tolerance ?? 0.05}
                                onChange={(e) => updatePt({ tolerance: Number(e.target.value) })}
                              />
                            </label>
                            <label className="ed-field">
                              <span>Ед. изм.</span>
                              <input
                                type="text"
                                className="ed-input"
                                value={pt.unit ?? ""}
                                onChange={(e) => updatePt({ unit: e.target.value })}
                              />
                            </label>
                          </div>
                        )}
                        {pt.kind === "short_text" && (
                          <label className="ed-field">
                            <span>Эталонный ответ</span>
                            <input
                              type="text"
                              className="ed-input"
                              value={pt.textAnswer ?? ""}
                              onChange={(e) => updatePt({ textAnswer: e.target.value })}
                            />
                          </label>
                        )}
                        {pt.kind === "choice" && (
                          <div className="ed-subq-box">
                            {(pt.options ?? []).map((o, oIdx) => (
                              <div key={oIdx} className="ed-option-row">
                                <input
                                  type="radio"
                                  name={`mp-${pt.id}`}
                                  checked={(pt.correctIndex ?? 0) === oIdx}
                                  onChange={() => updatePt({ correctIndex: oIdx })}
                                />
                                <FriendlyChemInput
                                  className="ed-input"
                                  value={o}
                                  simpleMode={simpleMode}
                                  mode="rich"
                                  onChange={(nextOpt) => {
                                    const opts = [...(pt.options ?? [])];
                                    opts[oIdx] = nextOpt;
                                    updatePt({ options: opts });
                                  }}
                                />
                                <input
                                  type="text"
                                  className="ed-input is-mono is-smiles-opt"
                                  placeholder="SMILES"
                                  value={pt.optionSmiles?.[oIdx] ?? ""}
                                  onChange={(e) => {
                                    const osm = [...(pt.optionSmiles ?? [])];
                                    while (osm.length < (pt.options?.length ?? 0)) osm.push("");
                                    osm[oIdx] = e.target.value;
                                    updatePt({ optionSmiles: osm });
                                  }}
                                />
                              </div>
                            ))}
                            <button
                              type="button"
                              className="mini-chip-btn"
                              onClick={() =>
                                updatePt({ options: [...(pt.options ?? []), "Вариант"] })
                              }
                            >
                              + Вариант
                            </button>
                          </div>
                        )}
                        <label className="ed-field">
                          <span>Пояснение пункта</span>
                          <FriendlyChemInput
                            className="ed-input"
                            value={pt.explanation ?? ""}
                            simpleMode={simpleMode}
                            mode="rich"
                            showPreview
                            previewWhenFormattedOnly
                            onChange={(explanation) => updatePt({ explanation })}
                          />
                        </label>
                      </div>
                    );
                  })}
                </div>
              )}

              <label className="ed-field">
                <span>Краткое пояснение после проверки (explanation)</span>
                <FriendlyChemTextarea
                  rows={2}
                  className="ed-textarea"
                  value={activeStep.explanation ?? ""}
                  simpleMode={simpleMode}
                  mode="rich"
                  placeholder={
                    simpleMode
                      ? "Пояснение решения: H2SO4, Cu(OH)2↓, Fe2+ оформятся автоматически"
                      : "Пояснение с $\\ce{...}$"
                  }
                  showPreview
                  onChange={(explanation) => updateStep({ explanation })}
                />
              </label>

              <div className="ed-solution-wrap">
                <button
                  type="button"
                  className="ed-collapse-link"
                  onClick={() => setSolutionOpen((v) => !v)}
                >
                  <span>
                    Полное авторское решение ({activeStep.solutionBlocks?.length ?? 0} блоков)
                  </span>
                  {solutionOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </button>
                {solutionOpen && (
                  <div style={{ marginTop: 10 }}>
                    <BlockEditor
                      title="Блоки полного решения"
                      blocks={activeStep.solutionBlocks ?? []}
                      simpleMode={simpleMode}
                      onChange={(nextSol) => updateStep({ solutionBlocks: nextSol })}
                    />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
