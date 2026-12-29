import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Eye,
  FlaskConical,
  HelpCircle,
  ListChecks,
  Maximize2,
  Moon,
  Pencil,
  PencilLine,
  Play,
  RotateCcw,
  Star,
  Sun,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import { lessonIdToSectionKey } from "../taskUi/TaskArt";
import { TaskFrame } from "../taskUi/TaskFrame";
import { ToolsPanePage } from "../taskUi/TaskToolsPane";
import { useTaskUi } from "../taskUi/TaskUiContext";
import { tgHapticNotification } from "../telegram";
import { Lesson, LessonStep } from "../types";
import { ChainExerciseView, evaluateChain } from "./ChainExerciseView";
import { ChemRichText } from "./ChemRichText";
import { MoleculeSvg } from "./MoleculeSvg";
import { evaluateMultiPart, MultiPartExerciseView } from "./MultiPartExerciseView";
import {
  getPhysicalWhyHook,
} from "./PhysicalTheoryWidgets";
import { AiChatFooterButton } from "./SupportChatWidget";
import { TheoryBlocks } from "./TheoryBlocks";

interface LessonModalProps {
  lesson: Lesson;
  initialCompletedSteps: number[];
  initialStepIndex?: number;
  previewMode?: boolean;
  allowReveal?: boolean;
  onCompleteStep: (lessonId: string, stepIndex: number) => void;
  onCompleteAllSteps?: (lessonId: string, totalSteps: number) => void;
  onStepChange?: (info: {
    stepIndex: number;
    totalSteps: number;
    stepTitle: string;
    testOutMode: boolean;
  }) => void;
  onExerciseEvent?: (ev: {
    type: "answer_correct" | "answer_wrong" | "answer_revealed" | "hint_used" | "theory_done";
    stepIndex: number;
    stepTitle: string;
    detail?: string;
    runId?: string;
    attemptId?: string;
    isCorrect?: boolean;
  }) => void;
  cleanRetryMode?: boolean;
  onOpenChat?: () => void;
  chatUnreadCount?: number;
  onClose: () => void;
}

interface StepAnswerState {
  selectedOpt: number | null;
  textInput: string;
  compositeValues: Record<string, string | number>;
  checkedSelectedOpt?: number | null;
  checkedTextInput?: string;
  checkedCompositeValues?: Record<string, string | number>;
  checked: boolean;
  isCorrect: boolean;
  revealed?: boolean;
  scoreDetail?: string;
}

function StepIcon({ icon }: { icon: LessonStep["icon"] }) {
  if (icon === "check") return <Check size={16} strokeWidth={3} />;
  if (icon === "practice") return <Pencil size={15} strokeWidth={2.6} />;
  if (icon === "boss") return <Star size={16} strokeWidth={2.6} />;
  return <Play size={15} strokeWidth={2.6} fill="currentColor" />;
}

function VtStepIcon({ step }: { step: LessonStep }) {
  if (step.stepType === "theory") return <BookOpen size={19} strokeWidth={2.1} aria-hidden="true" />;
  if (step.stepType === "warmup") return <ListChecks size={19} strokeWidth={2.1} aria-hidden="true" />;
  if (step.stepType === "boss") return <Trophy size={19} strokeWidth={2.1} aria-hidden="true" />;
  if (step.exerciseKind === "organic_chain" || step.exerciseKind === "inorganic_chain") {
    return <FlaskConical size={19} strokeWidth={2.1} aria-hidden="true" />;
  }
  return <PencilLine size={19} strokeWidth={2.1} aria-hidden="true" />;
}

function stepTypeLabel(step: LessonStep): string {
  if (step.stepType === "theory") return "Теория";
  if (step.stepType === "warmup") return "Разминка";
  if (step.stepType === "boss") return "Итоговая задача";
  return "Практика";
}

export function LessonModal({
  lesson,
  initialCompletedSteps,
  initialStepIndex,
  previewMode = false,
  allowReveal,
  onCompleteStep,
  onCompleteAllSteps,
  onStepChange,
  onExerciseEvent,
  cleanRetryMode = false,
  onOpenChat,
  chatUnreadCount = 0,
  onClose,
}: LessonModalProps) {
  const {
    taskUiV4,
    effectiveTheme,
    onChangeTheme,
    openMoleculeZoom,
    registerEscapeLayer,
  } = useTaskUi();
  const totalSteps = lesson.steps.length;
  const [toolsPage, setToolsPage] = useState<ToolsPanePage>(null);
  const [contentsOpen, setContentsOpen] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);

  const [stepIdx, setStepIdx] = useState<number>(() => {
    if (typeof initialStepIndex === "number" && Number.isInteger(initialStepIndex) && totalSteps > 0) {
      return Math.max(0, Math.min(totalSteps - 1, initialStepIndex));
    }
    if (previewMode || totalSteps === 0) return 0;
    const doneSet = new Set(initialCompletedSteps);
    // If module is 100% completed, start on Step 0 so user can review from the start
    if (doneSet.size >= totalSteps) return 0;
    const firstTodo = lesson.steps.findIndex((_, idx) => !doneSet.has(idx));
    return firstTodo >= 0 ? firstTodo : 0;
  });

  const [answers, setAnswers] = useState<Record<number, StepAnswerState>>({});
  const [hintOpen, setHintOpen] = useState<Record<number, boolean>>({});
  const [bossSolOpen, setBossSolOpen] = useState(false);

  const [testOutMode, setTestOutMode] = useState(false);
  const [testOutPos, setTestOutPos] = useState(0);
  const [testOutAnswers, setTestOutAnswers] = useState<Record<number, StepAnswerState>>({});
  const [testOutPassed, setTestOutPassed] = useState(false);

  const testOutIndices = useMemo(() => {
    const exIndices: number[] = [];
    lesson.steps.forEach((st, idx) => {
      if (
        st.stepType !== "theory" &&
        (st.prompt || st.chain || (st.multiParts && st.multiParts.length > 0))
      ) {
        exIndices.push(idx);
      }
    });
    if (exIndices.length <= 3) return exIndices;
    return Array.from(
      new Set([
        exIndices[0],
        exIndices[Math.floor(exIndices.length / 2)],
        exIndices[exIndices.length - 1],
      ])
    ).sort((a, b) => a - b);
  }, [lesson.steps]);

  const runIdByStepRef = useRef<Record<number, string>>({});
  const getStepRunId = (idx: number): string => {
    if (!runIdByStepRef.current[idx]) {
      runIdByStepRef.current[idx] = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    }
    return runIdByStepRef.current[idx];
  };
  useEffect(() => {
    runIdByStepRef.current = {};
  }, [lesson.id, cleanRetryMode]);

  const feedbackRef = useRef<HTMLDivElement | null>(null);
  const modalBodyRef = useRef<HTMLDivElement | null>(null);
  const ribbonRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    modalBodyRef.current?.scrollTo({ top: 0, behavior: "auto" });
    setBossSolOpen(false);
  }, [stepIdx, testOutMode, testOutPos, testOutPassed]);

  useEffect(() => {
    if (testOutMode) return;
    const activeTile = ribbonRef.current?.querySelector<HTMLElement>(
      taskUiV4 ? ".vt-seg-btn.is-current" : ".sirius-tile.is-current"
    );
    activeTile?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [stepIdx, testOutMode, taskUiV4]);

  // Unified v4 Escape & Telegram Back stack
  useEffect(() => {
    if (!taskUiV4) return;
    return registerEscapeLayer("vt-lesson-modal", 10, onClose);
  }, [taskUiV4, registerEscapeLayer, onClose]);

  useEffect(() => {
    if (!taskUiV4 || !contentsOpen) return;
    return registerEscapeLayer("vt-lesson-contents", 70, () => setContentsOpen(false));
  }, [taskUiV4, contentsOpen, registerEscapeLayer]);

  useEffect(() => {
    if (!taskUiV4 || !finishOpen) return;
    return registerEscapeLayer("vt-lesson-finish", 70, () => setFinishOpen(false));
  }, [taskUiV4, finishOpen, registerEscapeLayer]);

  const isPhysical = lesson.id.includes(":physical:");
  const activeRealIdx = testOutMode ? (testOutIndices[testOutPos] ?? 0) : stepIdx;
  const activeStep = lesson.steps[activeRealIdx];

  const onStepChangeRef = useRef(onStepChange);
  onStepChangeRef.current = onStepChange;

  useEffect(() => {
    onStepChangeRef.current?.({
      stepIndex: activeRealIdx,
      totalSteps,
      stepTitle: activeStep?.title || "",
      testOutMode,
    });
  }, [lesson.id, activeRealIdx, totalSteps, activeStep?.title, testOutMode]);
  const completedSet = new Set(initialCompletedSteps);
  const emptyAnswer: StepAnswerState = {
    selectedOpt: null,
    textInput: "",
    compositeValues: {},
    checked: false,
    isCorrect: false,
    revealed: false,
  };
  const currAnswer: StepAnswerState = testOutMode
    ? testOutAnswers[testOutPos] ?? emptyAnswer
    : answers[stepIdx] ?? emptyAnswer;
  const isBankLesson = allowReveal ?? lesson.id.startsWith("bank:");
  const canRevealAnswer = Boolean(isBankLesson) && !testOutMode;
  const showSolution =
    currAnswer.checked && (currAnswer.isCorrect || (canRevealAnswer && Boolean(currAnswer.revealed)));
  const isLocked =
    currAnswer.checked &&
    (currAnswer.isCorrect || (canRevealAnswer && Boolean(currAnswer.revealed)) || testOutMode);

  const setCurrAnswer = (patch: Partial<StepAnswerState>) => {
    if (testOutMode) {
      setTestOutAnswers((prev) => ({
        ...prev,
        [testOutPos]: { ...(prev[testOutPos] ?? emptyAnswer), ...patch },
      }));
    } else {
      setAnswers((prev) => ({
        ...prev,
        [stepIdx]: { ...(prev[stepIdx] ?? emptyAnswer), ...patch },
      }));
    }
  };

  const isTheory = !testOutMode && activeStep?.stepType === "theory";
  const exKind = activeStep?.exerciseKind ?? "choice";

  const hasChangedSinceCheck = (() => {
    if (!currAnswer.checked) return true;
    if (exKind === "choice") {
      return currAnswer.selectedOpt !== currAnswer.checkedSelectedOpt;
    }
    if (exKind === "numeric" || exKind === "short_text") {
      return currAnswer.textInput.trim() !== (currAnswer.checkedTextInput ?? "").trim();
    }
    if (exKind === "organic_chain" || exKind === "inorganic_chain" || exKind === "multi_part") {
      const prev = currAnswer.checkedCompositeValues ?? {};
      const curr = currAnswer.compositeValues ?? {};
      const keys = new Set([...Object.keys(prev), ...Object.keys(curr)]);
      for (const k of keys) {
        if (prev[k] !== curr[k]) return true;
      }
      return false;
    }
    return false;
  })();

  const canCheck = (() => {
    if (!activeStep || isTheory || isLocked) return false;
    if (currAnswer.checked && !hasChangedSinceCheck) return false;
    if (exKind === "choice") return currAnswer.selectedOpt !== null;
    if (exKind === "organic_chain" || exKind === "inorganic_chain") {
      if (!activeStep.chain) return false;
      const ev = evaluateChain(activeStep.chain, currAnswer.compositeValues);
      return ev.totalBlanks > 0 && ev.filledCount === ev.totalBlanks;
    }
    if (exKind === "multi_part") {
      if (!activeStep.multiParts?.length) return false;
      const ev = evaluateMultiPart(activeStep.multiParts, currAnswer.compositeValues);
      return ev.total > 0 && ev.filledCount === ev.total;
    }
    return currAnswer.textInput.trim().length > 0;
  })();

  const handleCheck = () => {
    if (!canCheck || !activeStep) return;
    let isCorrect = false;
    let scoreDetail: string | undefined;

    if (exKind === "choice") {
      isCorrect = currAnswer.selectedOpt === (activeStep.correctIndex ?? 0);
    } else if (exKind === "numeric") {
      const normalized = currAnswer.textInput.replace(",", ".").replace(/\s+/g, "");
      const val = Number(normalized);
      const target = Number(activeStep.numericAnswer ?? 0);
      const tol = Math.max(Number(activeStep.tolerance ?? 0.05), Math.abs(target) * 0.025);
      isCorrect = Number.isFinite(val) && Math.abs(val - target) <= tol;
    } else if ((exKind === "organic_chain" || exKind === "inorganic_chain") && activeStep.chain) {
      const ev = evaluateChain(activeStep.chain, currAnswer.compositeValues);
      isCorrect = ev.allCorrect;
      scoreDetail = `Верно звеньев: ${ev.correctCount} из ${ev.totalBlanks}`;
    } else if (exKind === "multi_part" && activeStep.multiParts) {
      const ev = evaluateMultiPart(activeStep.multiParts, currAnswer.compositeValues);
      isCorrect = ev.allCorrect;
      scoreDetail = `Верно пунктов: ${ev.correctCount} из ${ev.total}`;
    } else {
      const a = currAnswer.textInput.trim().toLowerCase().replace(/\s+/g, " ");
      const b = (activeStep.textAnswer ?? "").trim().toLowerCase().replace(/\s+/g, " ");
      isCorrect = Boolean(b) && a === b;
    }

    setCurrAnswer({
      checked: true,
      isCorrect,
      revealed: false,
      scoreDetail,
      checkedSelectedOpt: currAnswer.selectedOpt,
      checkedTextInput: currAnswer.textInput,
      checkedCompositeValues: { ...currAnswer.compositeValues },
    });
    tgHapticNotification(isCorrect ? "success" : "error");
    const runId = getStepRunId(activeRealIdx);
    const attemptId = `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    if (testOutMode) {
      if (isCorrect && testOutPos === testOutIndices.length - 1) {
        onCompleteAllSteps?.(lesson.id, totalSteps);
        setTestOutPassed(true);
      }
      if (!previewMode) {
        onExerciseEvent?.({
          type: isCorrect ? "answer_correct" : "answer_wrong",
          stepIndex: activeRealIdx,
          stepTitle: activeStep.title || "",
          detail: scoreDetail || "Зачёт",
          runId,
          attemptId,
          isCorrect,
        });
      }
    } else if (isCorrect && !previewMode) {
      if (!cleanRetryMode) onCompleteStep(lesson.id, stepIdx);
      onExerciseEvent?.({
        type: "answer_correct",
        stepIndex: activeRealIdx,
        stepTitle: activeStep.title || "",
        detail: scoreDetail,
        runId,
        attemptId,
        isCorrect: true,
      });
    } else if (!isCorrect && !previewMode) {
      onExerciseEvent?.({
        type: "answer_wrong",
        stepIndex: activeRealIdx,
        stepTitle: activeStep.title || "",
        detail: scoreDetail,
        runId,
        attemptId,
        isCorrect: false,
      });
    }
    requestAnimationFrame(() => {
      feedbackRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  };

  const startTestOut = () => {
    setTestOutAnswers({});
    setTestOutPos(0);
    setTestOutPassed(false);
    setTestOutMode(true);
  };

  const handleRetry = () => {
    // Generate a fresh runId for the new independent attempt
    runIdByStepRef.current[activeRealIdx] = `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    setCurrAnswer({
      selectedOpt: null,
      textInput: "",
      compositeValues: {},
      checkedSelectedOpt: undefined,
      checkedTextInput: undefined,
      checkedCompositeValues: undefined,
      checked: false,
      isCorrect: false,
      revealed: false,
      scoreDetail: undefined,
    });
  };

  const handleNext = () => {
    if (isTheory && !previewMode) {
      if (!cleanRetryMode) onCompleteStep(lesson.id, stepIdx);
      onExerciseEvent?.({
        type: "theory_done",
        stepIndex: stepIdx,
        stepTitle: activeStep?.title || "",
      });
    }
    if (stepIdx < totalSteps - 1) {
      setStepIdx((v) => v + 1);
    } else if (taskUiV4 && !isBankLesson && !previewMode) {
      setFinishOpen(true);
    } else {
      onClose();
    }
  };

  const handlePrev = () => {
    if (stepIdx > 0) {
      setStepIdx((v) => v - 1);
    }
  };

  const isKnownExerciseKind =
    exKind === "choice" ||
    exKind === "numeric" ||
    exKind === "short_text" ||
    exKind === "organic_chain" ||
    exKind === "inorganic_chain" ||
    exKind === "multi_part";

  const maskedStepTitle = activeStep
    ? activeStep.stepType === "theory" ||
      previewMode ||
      showSolution ||
      completedSet.has(activeRealIdx)
      ? activeStep.title
      : activeStep.stepType === "boss"
      ? "Задача-босс"
      : activeStep.stepType === "warmup"
      ? "Разминка"
      : "Практика"
    : lesson.title;

  const canStartTestOut =
    !testOutMode &&
    !previewMode &&
    !isBankLesson &&
    completedSet.size < totalSteps &&
    testOutIndices.length >= 2 &&
    Boolean(onCompleteAllSteps);

  const renderExerciseAndBody = (isV4: boolean) => (
    <>
      {testOutMode && testOutPassed ? (
        <div className="testout-success-card" data-testid="testout-success-card">
          <div className="testout-success-icon">
            <Award size={36} />
          </div>
          <h2 className="lesson-h1" style={{ textAlign: "center", marginBottom: 6 }}>
            Зачёт по теме сдан!
          </h2>
          <p className="prob-summary" style={{ textAlign: "center", marginBottom: 0 }}>
            Все {testOutIndices.length} контрольные задачи решены с первой попытки. Модуль{" "}
            <strong>«{lesson.title}»</strong> полностью закрыт на 100%!
          </p>
        </div>
      ) : !activeStep ? (
        <div className="editor-empty" style={{ marginTop: 24 }}>
          В этом модуле пока нет шагов. Добавьте шаги в админ-панели.
        </div>
      ) : (
        <>
          {activeStep.sourceNote && (
            <div className="boss-source-note">
              <ChemRichText text={activeStep.sourceNote} />
            </div>
          )}

          {isPhysical && isTheory && activeRealIdx === 0 && (
            (() => {
              const hook = getPhysicalWhyHook(lesson.id) || lesson.subtitle;
              return hook ? (
                <div className="phys-why-banner">
                  <span className="phys-why-label">Зачем эта тема</span>
                  <div className="phys-why-text">
                    <ChemRichText text={hook} />
                  </div>
                </div>
              ) : null;
            })()
          )}

          {activeStep.blocks && activeStep.blocks.length > 0 && (
            <TheoryBlocks
              blocks={activeStep.blocks}
              variant={isPhysical ? "physical" : "default"}
              stepKey={`${lesson.id}:${activeRealIdx}`}
            />
          )}

          {activeStep.subquestions && activeStep.subquestions.length > 0 && (
            <div className="subq-card">
              <div className="subq-title">Вопросы задачи:</div>
              <ol className="subq-list">
                {activeStep.subquestions.map((q, qIdx) => (
                  <li key={qIdx}>
                    <ChemRichText text={q} />
                  </li>
                ))}
              </ol>
            </div>
          )}

          {!isTheory &&
            (activeStep.prompt ||
              activeStep.chain ||
              (activeStep.multiParts && activeStep.multiParts.length > 0)) && (
            <div className="exercise-box">
              {activeStep.prompt && (
                <p className="quiz-prompt">
                  <ChemRichText text={activeStep.prompt} />
                </p>
              )}

              {activeStep.hint && !testOutMode && (
                <div className="hint-wrap">
                  <button
                    type="button"
                    className="hint-toggle"
                    onClick={() => {
                      const willOpen = !hintOpen[activeRealIdx];
                      setHintOpen((p) => ({ ...p, [activeRealIdx]: willOpen }));
                      if (willOpen && !previewMode) {
                        onExerciseEvent?.({
                          type: "hint_used",
                          stepIndex: activeRealIdx,
                          stepTitle: activeStep.title || "",
                          runId: getStepRunId(activeRealIdx),
                        });
                      }
                    }}
                  >
                    <HelpCircle size={15} />
                    <span>{hintOpen[activeRealIdx] ? "Скрыть подсказку" : "Подсказка"}</span>
                  </button>
                  {hintOpen[activeRealIdx] && (
                    <div className="hint-body">
                      <ChemRichText text={activeStep.hint} />
                    </div>
                  )}
                </div>
              )}

              {!isKnownExerciseKind && (
                <div className="quiz-feedback is-err" role="alert">
                  Формат задания «{String(exKind)}» не поддерживается в новом интерфейсе. Вы можете переключить интерфейс на прежний вид.
                </div>
              )}

              {exKind === "choice" && activeStep.options && (() => {
                const hasSmilesGrid =
                  Array.isArray(activeStep.optionSmiles) &&
                  activeStep.optionSmiles.some((s) => Boolean(s));
                const letters = ["А", "Б", "В", "Г", "Д", "Е"];
                return (
                  <div className={`quiz-options ${hasSmilesGrid ? "is-smiles-grid" : ""}`}>
                    {activeStep.options.map((opt, idx) => {
                      const smiles = activeStep.optionSmiles?.[idx];
                      let cls = hasSmilesGrid ? "quiz-opt is-smile-card" : "quiz-opt";
                      if (currAnswer.checked && idx === activeStep.correctIndex && showSolution) {
                        cls += " is-correct";
                      } else if (
                        currAnswer.checked &&
                        !currAnswer.isCorrect &&
                        idx === currAnswer.checkedSelectedOpt
                      ) {
                        cls += " is-wrong";
                      } else if (idx === currAnswer.selectedOpt) {
                        cls += " is-selected";
                      }
                      const optBtn = (
                        <button
                          key={idx}
                          type="button"
                          className={cls}
                          disabled={isLocked}
                          data-testid={`quiz-opt-${idx}`}
                          onClick={() => setCurrAnswer({ selectedOpt: idx })}
                        >
                          {hasSmilesGrid ? (
                            <div className="quiz-opt-smile-inner">
                              {smiles && (
                                <MoleculeSvg
                                  smiles={smiles}
                                  width={142}
                                  height={92}
                                  compact
                                  disableZoom
                                />
                              )}
                              <span className="quiz-opt-text">
                                <ChemRichText text={opt} />
                              </span>
                            </div>
                          ) : (
                            <div className="quiz-opt-inner">
                              {isV4 && (
                                <span className="quiz-opt-letter" aria-hidden="true">
                                  {letters[idx] ?? idx + 1}
                                </span>
                              )}
                              <span className="quiz-opt-text">
                                <ChemRichText text={opt} />
                              </span>
                            </div>
                          )}
                        </button>
                      );
                      if (isV4 && hasSmilesGrid && smiles) {
                        return (
                          <div key={idx} className="vt-smile-opt-wrap">
                            {optBtn}
                            <button
                              type="button"
                              className="vt-mol-zoom-btn"
                              aria-label={`Увеличить вариант ${idx + 1}`}
                              data-testid={`quiz-opt-zoom-${idx}`}
                              onClick={() => openMoleculeZoom({ smiles, name: opt })}
                            >
                              <Maximize2 size={13} />
                            </button>
                          </div>
                        );
                      }
                      return optBtn;
                    })}
                  </div>
                );
              })()}

              {(exKind === "organic_chain" || exKind === "inorganic_chain") && activeStep.chain && (
                <ChainExerciseView
                  chain={activeStep.chain}
                  checked={currAnswer.checked}
                  locked={isLocked}
                  checkedValues={currAnswer.checkedCompositeValues}
                  showAnswers={showSolution}
                  values={currAnswer.compositeValues}
                  onChange={(compositeValues) => setCurrAnswer({ compositeValues })}
                />
              )}

              {exKind === "multi_part" && activeStep.multiParts && (
                <MultiPartExerciseView
                  parts={activeStep.multiParts}
                  checked={currAnswer.checked}
                  locked={isLocked}
                  checkedValues={currAnswer.checkedCompositeValues}
                  showAnswers={showSolution}
                  values={currAnswer.compositeValues}
                  onChange={(compositeValues) => setCurrAnswer({ compositeValues })}
                />
              )}

              {(exKind === "numeric" || exKind === "short_text") && (
                <div className="numeric-wrap">
                  <div className="numeric-input-row">
                    <input
                      type="text"
                      inputMode={exKind === "numeric" ? "decimal" : "text"}
                      className={`numeric-input ${
                        currAnswer.checked
                          ? currAnswer.isCorrect
                            ? "is-ok"
                            : currAnswer.textInput === currAnswer.checkedTextInput
                            ? "is-err"
                            : ""
                          : ""
                      }`}
                      data-testid="exercise-text-input"
                      placeholder={exKind === "numeric" ? "Введите число…" : "Введите ответ…"}
                      value={currAnswer.textInput}
                      disabled={isLocked}
                      onChange={(e) => setCurrAnswer({ textInput: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && canCheck) handleCheck();
                      }}
                    />
                    {activeStep.unit && <span className="numeric-unit">{activeStep.unit}</span>}
                  </div>
                </div>
              )}

              {currAnswer.checked && (
                <div
                  ref={feedbackRef}
                  className={`quiz-feedback ${currAnswer.isCorrect ? "is-ok" : "is-err"}`}
                  data-testid="quiz-feedback"
                  role="status"
                >
                  <div className="quiz-feedback-head">
                    <strong>
                      {currAnswer.isCorrect ? (
                        currAnswer.scoreDetail ? `Верно! (${currAnswer.scoreDetail})` : "Верно!"
                      ) : !showSolution ? (
                        currAnswer.scoreDetail
                          ? `Не всё верно · ${currAnswer.scoreDetail}. Исправь ошибки и нажми «Проверить»`
                          : "Неверно — исправь ответ и нажми «Проверить»"
                      ) : exKind === "numeric" && activeStep.numericAnswer !== undefined ? (
                        <>
                          Правильный ответ:{" "}
                          <span className="nowrap-ans">
                            {activeStep.numericAnswer} {activeStep.unit || ""}
                          </span>
                        </>
                      ) : exKind === "short_text" && activeStep.textAnswer ? (
                        <>
                          Правильный ответ:{" "}
                          <span className="nowrap-ans">{activeStep.textAnswer}</span>
                        </>
                      ) : currAnswer.scoreDetail ? (
                        `Правильный ответ и разбор · ${currAnswer.scoreDetail}`
                      ) : (
                        "Правильный ответ и разбор:"
                      )}
                    </strong>
                  </div>

                  {!currAnswer.isCorrect && canRevealAnswer && (
                    <div className="quiz-feedback-actions">
                      {currAnswer.revealed ? (
                        <button
                          type="button"
                          className="retry-pill"
                          data-testid="retry-exercise-btn"
                          onClick={handleRetry}
                        >
                          <RotateCcw size={13} />
                          <span>Решить заново</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="reveal-pill"
                          data-testid="reveal-answer-btn"
                          onClick={() => {
                            setCurrAnswer({ revealed: true });
                            if (!previewMode) {
                              onExerciseEvent?.({
                                type: "answer_revealed",
                                stepIndex: activeRealIdx,
                                stepTitle: activeStep.title || "",
                                runId: getStepRunId(activeRealIdx),
                              });
                            }
                          }}
                        >
                          <Eye size={13} />
                          <span>Показать правильный ответ</span>
                        </button>
                      )}
                    </div>
                  )}

                  {showSolution && activeStep.explanation && (
                    <div style={{ marginTop: 8 }}>
                      <ChemRichText text={activeStep.explanation} />
                    </div>
                  )}
                </div>
              )}

              {activeStep.solutionBlocks &&
                activeStep.solutionBlocks.length > 0 &&
                (canRevealAnswer || previewMode || (currAnswer.checked && currAnswer.isCorrect)) && (
                <div style={{ marginTop: 14 }}>
                  <button
                    type="button"
                    className="accordion-btn"
                    onClick={() => setBossSolOpen((v) => !v)}
                  >
                    <span>Полное авторское решение</span>
                    {bossSolOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                  </button>
                  {bossSolOpen && (
                    <div className="accordion-body">
                      <TheoryBlocks
                        blocks={activeStep.solutionBlocks}
                        variant={isPhysical ? "physical" : "default"}
                        stepKey={`${lesson.id}:${activeRealIdx}:sol`}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </>
  );

  if (taskUiV4) {
    const sectionKey = lessonIdToSectionKey(lesson.id);
    const frameMode = previewMode
      ? "preview"
      : testOutMode
      ? "exam"
      : isBankLesson
      ? "quick"
      : "course";
    const doneCount = completedSet.size;
    const firstTodoIdx = lesson.steps.findIndex((_, i) => !completedSet.has(i));

    const ribbonNode =
      isBankLesson ? null : testOutMode ? (
        <nav className="vt-segments" aria-label="Вопросы зачёта" ref={ribbonRef}>
          {testOutIndices.map((realI, k) => {
            const st = lesson.steps[realI];
            const passed = k < testOutPos || testOutPassed;
            const here = k === testOutPos && !testOutPassed;
            return (
              <button
                key={realI}
                type="button"
                disabled
                className={`vt-seg-btn ${passed ? "is-done" : ""} ${here ? "is-current" : ""}`}
                aria-current={here ? "step" : undefined}
                aria-label={`Вопрос ${k + 1}: ${st ? stepTypeLabel(st) : "Задание"}${passed ? ", пройдено" : ""}`}
              >
                {st ? <VtStepIcon step={st} /> : <PencilLine size={18} />}
              </button>
            );
          })}
        </nav>
      ) : (
        <nav className="vt-segments" aria-label="Шаги модуля" ref={ribbonRef}>
          {lesson.steps.map((st, idx) => {
            const isDone = completedSet.has(idx);
            const isCurr = idx === stepIdx;
            const isBoss = st.stepType === "boss";
            const aria = `Шаг ${idx + 1}, ${stepTypeLabel(st)}${isDone ? ", пройдено" : ""}`;
            return (
              <button
                key={idx}
                type="button"
                data-testid={`sirius-step-${idx}`}
                className={`vt-seg-btn ${isDone ? "is-done" : ""} ${isCurr ? "is-current" : ""} ${isBoss ? "is-boss" : ""}`}
                onClick={() => setStepIdx(idx)}
                aria-label={aria}
                aria-current={isCurr ? "step" : undefined}
              >
                <VtStepIcon step={st} />
              </button>
            );
          })}
        </nav>
      );

    const footerLeft = isBankLesson ? null : testOutMode ? (
      testOutPassed ? null : !currAnswer.checked ? (
        <button
          type="button"
          className="vt-press vt-back-btn"
          onClick={() => setTestOutMode(false)}
        >
          <ArrowLeft size={17} />
          <span>К уроку</span>
        </button>
      ) : !currAnswer.isCorrect ? (
        <button
          type="button"
          className="vt-press vt-back-btn"
          onClick={() => {
            setTestOutMode(false);
            setStepIdx(0);
          }}
        >
          <ArrowLeft size={17} />
          <span>К теории</span>
        </button>
      ) : null
    ) : (
      <button
        type="button"
        className="vt-press vt-back-btn"
        data-testid="lesson-prev-btn"
        disabled={stepIdx === 0 || !activeStep}
        onClick={handlePrev}
      >
        <ArrowLeft size={18} />
        <span>Назад</span>
      </button>
    );

    const footerRight = testOutMode ? (
      testOutPassed ? (
        <button
          type="button"
          className="vt-press vt-prime vt-next-btn"
          data-testid="testout-finish-btn"
          onClick={onClose}
        >
          Вернуться к пути
        </button>
      ) : !currAnswer.checked ? (
        <button
          type="button"
          className="vt-press vt-prime vt-next-btn"
          data-testid="quiz-check-btn"
          disabled={!canCheck}
          onClick={handleCheck}
        >
          Проверить
        </button>
      ) : !currAnswer.isCorrect ? (
        <button
          type="button"
          className="vt-press vt-prime vt-next-btn"
          onClick={startTestOut}
        >
          Зачёт заново
        </button>
      ) : (
        <button
          type="button"
          className="vt-press vt-prime vt-next-btn"
          data-testid="testout-next-btn"
          onClick={() => setTestOutPos((p) => Math.min(testOutIndices.length - 1, p + 1))}
        >
          <span>Следующий</span>
          <ArrowRight size={17} />
        </button>
      )
    ) : !activeStep ? (
      <button type="button" className="vt-press vt-prime vt-next-btn" onClick={onClose}>
        Закрыть
      </button>
    ) : !isTheory && !isLocked ? (
      <button
        type="button"
        className="vt-press vt-prime vt-next-btn"
        data-testid="quiz-check-btn"
        disabled={!canCheck}
        onClick={handleCheck}
      >
        Проверить
      </button>
    ) : (
      <button
        type="button"
        className="vt-press vt-prime vt-next-btn"
        data-testid="lesson-next-btn"
        onClick={handleNext}
      >
        <span>
          {isBankLesson
            ? "Закрыть"
            : stepIdx < totalSteps - 1
            ? "Далее"
            : "Завершить"}
        </span>
        {!isBankLesson && stepIdx < totalSteps - 1 && <ArrowRight size={17} />}
      </button>
    );

    return (
      <TaskFrame
        sectionKey={sectionKey}
        mode={frameMode}
        ariaLabel={lesson.title}
        testId="lesson-modal-v4"
        headerTitle={
          testOutMode
            ? "Зачёт"
            : isBankLesson
            ? "Быстрая задача"
            : `Модуль ${lesson.index}`
        }
        headerPos={
          isBankLesson
            ? undefined
            : testOutMode
            ? `Вопрос ${testOutPos + 1} из ${testOutIndices.length}`
            : `Шаг ${stepIdx + 1} из ${totalSteps}`
        }
        headerRight={
          isBankLesson ? undefined : testOutMode ? (
            <button
              type="button"
              className="vt-outline-btn"
              onClick={() => {
                setTestOutMode(false);
                setTestOutPassed(false);
              }}
            >
              Выйти
            </button>
          ) : (
            <button
              type="button"
              className="vt-outline-btn"
              data-testid="vt-contents-btn"
              onClick={() => setContentsOpen(true)}
            >
              <ListChecks size={16} aria-hidden="true" />
              <span>Все шаги</span>
            </button>
          )
        }
        ribbon={ribbonNode}
        heroLabel={
          <>
            {testOutMode ? (
              <Zap size={17} aria-hidden="true" />
            ) : activeStep ? (
              <VtStepIcon step={activeStep} />
            ) : null}
            <span>
              {testOutMode
                ? "Зачёт"
                : previewMode
                ? "Предпросмотр"
                : activeStep
                ? stepTypeLabel(activeStep)
                : "Модуль"}
            </span>
            {!testOutMode && !previewMode && completedSet.has(stepIdx) && (
              <span className="vt-solved-badge">Пройдено</span>
            )}
          </>
        }
        heroTitle={
          testOutMode && testOutPassed ? (
            "Зачёт сдан"
          ) : (
            <ChemRichText text={maskedStepTitle} />
          )
        }
        bodyRef={modalBodyRef}
        toolsPage={toolsPage}
        onChangeToolsPage={setToolsPage}
        showToolsButton={true}
        showAiButton={Boolean(onOpenChat)}
        chatUnreadCount={chatUnreadCount}
        footerLeft={footerLeft}
        footerRight={footerRight}
        onRequestClose={onClose}
        dialogs={
          <>
            {contentsOpen && (
              <div
                className="vt-dialog-backdrop"
                onClick={() => setContentsOpen(false)}
                data-testid="vt-contents-dialog"
              >
                <div className="vt-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
                  <div className="vt-bar">
                    <h2>Модуль {lesson.index}</h2>
                    <button
                      type="button"
                      className="vt-round"
                      aria-label="Закрыть список шагов"
                      onClick={() => setContentsOpen(false)}
                    >
                      <X size={18} />
                    </button>
                  </div>
                  <button
                    type="button"
                    className="vt-night-btn"
                    onClick={() => onChangeTheme(effectiveTheme === "dark" ? "light" : "dark")}
                  >
                    {effectiveTheme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
                    <span>{effectiveTheme === "dark" ? "Светлая тема" : "Тёмная тема"}</span>
                  </button>
                  <p className="vt-muted-p" style={{ marginBottom: 12 }}>
                    <ChemRichText text={lesson.title} />
                  </p>
                  {lesson.steps.map((st, idx) => {
                    const isDone = completedSet.has(idx);
                    const safeTitle =
                      st.stepType === "theory" || isDone || previewMode
                        ? st.title
                        : stepTypeLabel(st);
                    return (
                      <button
                        key={idx}
                        type="button"
                        className={`vt-pick ${isDone ? "is-done" : ""}`}
                        aria-current={idx === stepIdx}
                        onClick={() => {
                          setStepIdx(idx);
                          setContentsOpen(false);
                        }}
                      >
                        <b className="vt-pick-num">
                          {isDone ? <Check size={16} strokeWidth={3} /> : <VtStepIcon step={st} />}
                        </b>
                        <span className="vt-pick-body">
                          <small>
                            Шаг {idx + 1} · {stepTypeLabel(st)}
                          </small>
                          <ChemRichText text={safeTitle} />
                        </span>
                        <ChevronRight size={17} aria-hidden="true" />
                      </button>
                    );
                  })}
                  {canStartTestOut && (
                    <button
                      type="button"
                      className="vt-exam-btn"
                      data-testid="lesson-testout-btn"
                      onClick={() => {
                        setContentsOpen(false);
                        startTestOut();
                      }}
                    >
                      <Zap size={16} />
                      <span>Сдать зачёт</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {finishOpen && (
              <div className="vt-dialog-backdrop" onClick={() => setFinishOpen(false)}>
                <div className="vt-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
                  <div className="vt-bar">
                    <h2>{doneCount >= totalSteps ? "Модуль пройден!" : "Остались шаги"}</h2>
                    <button
                      type="button"
                      className="vt-round"
                      aria-label="Закрыть"
                      onClick={() => setFinishOpen(false)}
                    >
                      <X size={18} />
                    </button>
                  </div>
                  <p className="vt-muted-p" style={{ marginBottom: 16 }}>
                    Готово {doneCount} из {totalSteps} шагов.{" "}
                    {doneCount >= totalSteps
                      ? "Можешь вернуться к любому шагу или закрыть модуль."
                      : "Продолжи с первого пропущенного шага."}
                  </p>
                  {firstTodoIdx >= 0 ? (
                    <button
                      type="button"
                      className="vt-press vt-prime vt-full-btn"
                      onClick={() => {
                        setFinishOpen(false);
                        setStepIdx(firstTodoIdx);
                      }}
                    >
                      К шагу {firstTodoIdx + 1}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="vt-press vt-prime vt-full-btn"
                      onClick={() => {
                        setFinishOpen(false);
                        onClose();
                      }}
                    >
                      Вернуться к пути
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        }
      >
        <div data-testid="lesson-modal-body">{renderExerciseAndBody(true)}</div>
      </TaskFrame>
    );
  }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={lesson.title}>
      <div className="sirius-topbar">
        <button type="button" className="sirius-close-btn" onClick={onClose} aria-label="Закрыть модуль">
          <X size={20} strokeWidth={2.75} />
        </button>

        {testOutMode ? (
          <div className="testout-topbar" data-testid="testout-topbar">
            <div className="testout-topbar-title">
              <Zap size={15} />
              <span>
                Зачёт · {testOutPos + 1} / {testOutIndices.length}
              </span>
            </div>
            <button
              type="button"
              className="testout-exit-btn"
              onClick={() => {
                setTestOutMode(false);
                setTestOutPassed(false);
              }}
            >
              Обычный режим
            </button>
          </div>
        ) : (
          <nav className="sirius-ribbon" aria-label="Шаги модуля" ref={ribbonRef}>
            {lesson.steps.map((st, idx) => {
              const isDone = completedSet.has(idx);
              const isCurr = idx === stepIdx;
              const safeTitle =
                st.stepType === "theory" || isDone || previewMode
                  ? `${idx + 1}. ${st.title}`
                  : `${idx + 1}. Задание`;
              return (
                <button
                  key={idx}
                  type="button"
                  data-testid={`sirius-step-${idx}`}
                  className={`sirius-tile ${isDone ? "is-done" : ""} ${isCurr ? "is-current" : ""}`}
                  onClick={() => setStepIdx(idx)}
                  title={safeTitle}
                  aria-label={`Шаг ${safeTitle}${isDone ? " (пройдено)" : ""}`}
                  aria-current={isCurr ? "step" : undefined}
                >
                  <StepIcon icon={st.icon} />
                </button>
              );
            })}
          </nav>
        )}
      </div>

      <div className="modal-body" ref={modalBodyRef} data-testid="lesson-modal-body">
        {testOutMode && testOutPassed ? (
          <div className="testout-success-card" data-testid="testout-success-card">
            <div className="testout-success-icon">
              <Award size={36} />
            </div>
            <h2 className="lesson-h1" style={{ textAlign: "center", marginBottom: 6 }}>
              Зачёт по теме сдан!
            </h2>
            <p className="prob-summary" style={{ textAlign: "center", marginBottom: 0 }}>
              Все {testOutIndices.length} контрольные задачи решены с первой попытки. Модуль{" "}
              <strong>«{lesson.title}»</strong> полностью закрыт на 100%!
            </p>
          </div>
        ) : !activeStep ? (
          <div className="editor-empty" style={{ marginTop: 24 }}>
            В этом модуле пока нет шагов. Добавьте шаги в админ-панели.
          </div>
        ) : (
          <>
        <div className="step-kicker">
          <span>
            {testOutMode
              ? `Зачёт · Вопрос ${testOutPos + 1} из ${testOutIndices.length}`
              : `Модуль ${lesson.index} · Шаг ${stepIdx + 1} из ${totalSteps}`}
          </span>
          {!testOutMode &&
            !previewMode &&
            completedSet.size < totalSteps &&
            testOutIndices.length >= 2 &&
            onCompleteAllSteps && (
              <button
                type="button"
                className="testout-btn"
                data-testid="lesson-testout-btn"
                onClick={startTestOut}
              >
                <Zap size={13} />
                <span>Сдать зачёт</span>
              </button>
            )}
          {previewMode ? (
            <span className="step-done-badge">Предпросмотр</span>
          ) : (
            !testOutMode &&
            completedSet.has(stepIdx) && <span className="step-done-badge">Пройдено</span>
          )}
        </div>

        <h1 className="lesson-h1">
          <ChemRichText
            text={
              activeStep.stepType === "theory" ||
              previewMode ||
              showSolution ||
              completedSet.has(activeRealIdx)
                ? activeStep.title
                : activeStep.stepType === "boss"
                ? "Задача-босс"
                : activeStep.stepType === "warmup"
                ? "Разминка"
                : "Практика"
            }
          />
        </h1>

        {activeStep.sourceNote && (
          <div className="boss-source-note">
            <ChemRichText text={activeStep.sourceNote} />
          </div>
        )}

        {isPhysical && isTheory && activeRealIdx === 0 && (
          (() => {
            const hook = getPhysicalWhyHook(lesson.id) || lesson.subtitle;
            return hook ? (
              <div className="phys-why-banner">
                <span className="phys-why-label">Зачем эта тема</span>
                <div className="phys-why-text">
                  <ChemRichText text={hook} />
                </div>
              </div>
            ) : null;
          })()
        )}

        {activeStep.blocks && activeStep.blocks.length > 0 && (
          <TheoryBlocks
            blocks={activeStep.blocks}
            variant={isPhysical ? "physical" : "default"}
            stepKey={`${lesson.id}:${activeRealIdx}`}
          />
        )}

        {activeStep.subquestions && activeStep.subquestions.length > 0 && (
          <div className="subq-card">
            <div className="subq-title">Вопросы задачи:</div>
            <ol className="subq-list">
              {activeStep.subquestions.map((q, qIdx) => (
                <li key={qIdx}>
                  <ChemRichText text={q} />
                </li>
              ))}
            </ol>
          </div>
        )}

        {!isTheory &&
          (activeStep.prompt ||
            activeStep.chain ||
            (activeStep.multiParts && activeStep.multiParts.length > 0)) && (
          <div className="exercise-box">
            {activeStep.prompt && (
              <p className="quiz-prompt">
                <ChemRichText text={activeStep.prompt} />
              </p>
            )}

            {activeStep.hint && (
              <div className="hint-wrap">
                <button
                  type="button"
                  className="hint-toggle"
                  onClick={() => {
                    const willOpen = !hintOpen[activeRealIdx];
                    setHintOpen((p) => ({ ...p, [activeRealIdx]: willOpen }));
                    if (willOpen && !previewMode) {
                      onExerciseEvent?.({
                        type: "hint_used",
                        stepIndex: activeRealIdx,
                        stepTitle: activeStep.title || "",
                        runId: getStepRunId(activeRealIdx),
                      });
                    }
                  }}
                >
                  <HelpCircle size={15} />
                  <span>{hintOpen[activeRealIdx] ? "Скрыть подсказку" : "Подсказка"}</span>
                </button>
                {hintOpen[activeRealIdx] && (
                  <div className="hint-body">
                    <ChemRichText text={activeStep.hint} />
                  </div>
                )}
              </div>
            )}

            {exKind === "choice" && activeStep.options && (() => {
              const hasSmilesGrid =
                Array.isArray(activeStep.optionSmiles) &&
                activeStep.optionSmiles.some((s) => Boolean(s));
              return (
                <div className={`quiz-options ${hasSmilesGrid ? "is-smiles-grid" : ""}`}>
                  {activeStep.options.map((opt, idx) => {
                    const smiles = activeStep.optionSmiles?.[idx];
                    let cls = hasSmilesGrid ? "quiz-opt is-smile-card" : "quiz-opt";
                    if (currAnswer.checked && idx === activeStep.correctIndex && showSolution) {
                      cls += " is-correct";
                    } else if (
                      currAnswer.checked &&
                      !currAnswer.isCorrect &&
                      idx === currAnswer.checkedSelectedOpt
                    ) {
                      cls += " is-wrong";
                    } else if (idx === currAnswer.selectedOpt) {
                      cls += " is-selected";
                    }
                    return (
                      <button
                        key={idx}
                        type="button"
                        className={cls}
                        disabled={isLocked}
                        data-testid={`quiz-opt-${idx}`}
                        onClick={() => setCurrAnswer({ selectedOpt: idx })}
                      >
                        {hasSmilesGrid ? (
                          <div className="quiz-opt-smile-inner">
                            {smiles && (
                              <MoleculeSvg smiles={smiles} width={142} height={92} compact />
                            )}
                            <span className="quiz-opt-text">
                              <ChemRichText text={opt} />
                            </span>
                          </div>
                        ) : (
                          <div className="quiz-opt-inner">
                            <span className="quiz-opt-text">
                              <ChemRichText text={opt} />
                            </span>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })()}

            {(exKind === "organic_chain" || exKind === "inorganic_chain") && activeStep.chain && (
              <ChainExerciseView
                chain={activeStep.chain}
                checked={currAnswer.checked}
                locked={isLocked}
                checkedValues={currAnswer.checkedCompositeValues}
                showAnswers={showSolution}
                values={currAnswer.compositeValues}
                onChange={(compositeValues) => setCurrAnswer({ compositeValues })}
              />
            )}

            {exKind === "multi_part" && activeStep.multiParts && (
              <MultiPartExerciseView
                parts={activeStep.multiParts}
                checked={currAnswer.checked}
                locked={isLocked}
                checkedValues={currAnswer.checkedCompositeValues}
                showAnswers={showSolution}
                values={currAnswer.compositeValues}
                onChange={(compositeValues) => setCurrAnswer({ compositeValues })}
              />
            )}

            {(exKind === "numeric" || exKind === "short_text") && (
              <div className="numeric-wrap">
                <div className="numeric-input-row">
                  <input
                    type="text"
                    inputMode={exKind === "numeric" ? "decimal" : "text"}
                    className={`numeric-input ${
                      currAnswer.checked
                        ? currAnswer.isCorrect
                          ? "is-ok"
                          : currAnswer.textInput === currAnswer.checkedTextInput
                          ? "is-err"
                          : ""
                        : ""
                    }`}
                    data-testid="exercise-text-input"
                    placeholder={exKind === "numeric" ? "Введите число…" : "Введите ответ…"}
                    value={currAnswer.textInput}
                    disabled={isLocked}
                    onChange={(e) => setCurrAnswer({ textInput: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && canCheck) handleCheck();
                    }}
                  />
                  {activeStep.unit && <span className="numeric-unit">{activeStep.unit}</span>}
                </div>
              </div>
            )}

            {currAnswer.checked && (
              <div
                ref={feedbackRef}
                className={`quiz-feedback ${currAnswer.isCorrect ? "is-ok" : "is-err"}`}
                data-testid="quiz-feedback"
              >
                <div className="quiz-feedback-head">
                  <strong>
                    {currAnswer.isCorrect ? (
                      currAnswer.scoreDetail ? `Верно! (${currAnswer.scoreDetail})` : "Верно!"
                    ) : !showSolution ? (
                      currAnswer.scoreDetail
                        ? `Не всё верно · ${currAnswer.scoreDetail}. Исправь ошибки и нажми «Проверить»`
                        : "Неверно — исправь ответ и нажми «Проверить»"
                    ) : exKind === "numeric" && activeStep.numericAnswer !== undefined ? (
                      <>
                        Правильный ответ:{" "}
                        <span className="nowrap-ans">
                          {activeStep.numericAnswer} {activeStep.unit || ""}
                        </span>
                      </>
                    ) : exKind === "short_text" && activeStep.textAnswer ? (
                      <>
                        Правильный ответ:{" "}
                        <span className="nowrap-ans">{activeStep.textAnswer}</span>
                      </>
                    ) : currAnswer.scoreDetail ? (
                      `Правильный ответ и разбор · ${currAnswer.scoreDetail}`
                    ) : (
                      "Правильный ответ и разбор:"
                    )}
                  </strong>
                </div>

                {!currAnswer.isCorrect && canRevealAnswer && (
                  <div className="quiz-feedback-actions">
                    {currAnswer.revealed ? (
                      <button
                        type="button"
                        className="retry-pill"
                        data-testid="retry-exercise-btn"
                        onClick={handleRetry}
                      >
                        <RotateCcw size={13} />
                        <span>Решить заново</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="reveal-pill"
                        data-testid="reveal-answer-btn"
                        onClick={() => {
                          setCurrAnswer({ revealed: true });
                          if (!previewMode) {
                            onExerciseEvent?.({
                              type: "answer_revealed",
                              stepIndex: activeRealIdx,
                              stepTitle: activeStep.title || "",
                              runId: getStepRunId(activeRealIdx),
                            });
                          }
                        }}
                      >
                        <Eye size={13} />
                        <span>Показать правильный ответ</span>
                      </button>
                    )}
                  </div>
                )}

                {showSolution && activeStep.explanation && (
                  <div style={{ marginTop: 8 }}>
                    <ChemRichText text={activeStep.explanation} />
                  </div>
                )}
              </div>
            )}

            {activeStep.solutionBlocks &&
              activeStep.solutionBlocks.length > 0 &&
              (canRevealAnswer || previewMode || (currAnswer.checked && currAnswer.isCorrect)) && (
              <div style={{ marginTop: 14 }}>
                <button
                  type="button"
                  className="accordion-btn"
                  onClick={() => setBossSolOpen((v) => !v)}
                >
                  <span>Полное авторское решение</span>
                  {bossSolOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                </button>
                {bossSolOpen && (
                  <div className="accordion-body">
                    <TheoryBlocks
                      blocks={activeStep.solutionBlocks}
                      variant={isPhysical ? "physical" : "default"}
                      stepKey={`${lesson.id}:${activeRealIdx}:sol`}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
          </>
        )}
      </div>

      {testOutMode ? (
        <div className="modal-footer modal-footer-dual">
          {testOutPassed ? (
            <>
              {onOpenChat && (
                <AiChatFooterButton
                  unreadCount={chatUnreadCount}
                  onClick={onOpenChat}
                  testId="lesson-ai-chat-btn"
                />
              )}
              <button
                type="button"
                className="btn-3d btn-forward"
                style={{ flex: 1 }}
                data-testid="testout-finish-btn"
                onClick={onClose}
              >
                Вернуться к пути
              </button>
            </>
          ) : !currAnswer.checked ? (
            <>
              <button
                type="button"
                className="btn-3d is-secondary btn-back"
                onClick={() => setTestOutMode(false)}
              >
                <ArrowLeft size={18} />
                <span>К уроку</span>
              </button>
              {onOpenChat && (
                <AiChatFooterButton
                  unreadCount={chatUnreadCount}
                  onClick={onOpenChat}
                  testId="lesson-ai-chat-btn"
                />
              )}
              <button
                type="button"
                className="btn-3d btn-forward"
                data-testid="quiz-check-btn"
                disabled={!canCheck}
                onClick={handleCheck}
              >
                Проверить
              </button>
            </>
          ) : !currAnswer.isCorrect ? (
            <>
              <button
                type="button"
                className="btn-3d is-secondary btn-back"
                onClick={() => {
                  setTestOutMode(false);
                  setStepIdx(0);
                }}
              >
                К теории
              </button>
              {onOpenChat && (
                <AiChatFooterButton
                  unreadCount={chatUnreadCount}
                  onClick={onOpenChat}
                  testId="lesson-ai-chat-btn"
                />
              )}
              <button
                type="button"
                className="btn-3d btn-forward"
                onClick={startTestOut}
              >
                Зачёт заново
              </button>
            </>
          ) : (
            <>
              {onOpenChat && (
                <AiChatFooterButton
                  unreadCount={chatUnreadCount}
                  onClick={onOpenChat}
                  testId="lesson-ai-chat-btn"
                />
              )}
              <button
                type="button"
                className="btn-3d btn-forward"
                style={{ flex: 1 }}
                data-testid="testout-next-btn"
                onClick={() => setTestOutPos((p) => Math.min(testOutIndices.length - 1, p + 1))}
              >
                <span>Следующий вопрос</span>
                <ArrowRight size={18} />
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="modal-footer modal-footer-dual">
          <button
            type="button"
            className="btn-3d is-secondary btn-back"
            data-testid="lesson-prev-btn"
            disabled={stepIdx === 0 || !activeStep}
            onClick={handlePrev}
          >
            <ArrowLeft size={18} />
            <span>Назад</span>
          </button>

          {onOpenChat && (
            <AiChatFooterButton
              unreadCount={chatUnreadCount}
              onClick={onOpenChat}
              testId="lesson-ai-chat-btn"
            />
          )}

          {!activeStep ? (
            <button type="button" className="btn-3d btn-forward" onClick={onClose}>
              Закрыть
            </button>
          ) : !isTheory && !isLocked ? (
            <button
              type="button"
              className="btn-3d btn-forward"
              data-testid="quiz-check-btn"
              disabled={!canCheck}
              onClick={handleCheck}
            >
              Проверить
            </button>
          ) : (
            <button
              type="button"
              className="btn-3d btn-forward"
              data-testid="lesson-next-btn"
              onClick={handleNext}
            >
              <span>{stepIdx < totalSteps - 1 ? "Далее" : "Завершить модуль"}</span>
              {stepIdx < totalSteps - 1 && <ArrowRight size={18} />}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
