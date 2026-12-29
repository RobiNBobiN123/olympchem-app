import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  Image as ImageIcon,
  Maximize2,
  Sparkles,
  UserCheck,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { TaskFrame } from "../taskUi/TaskFrame";
import { ToolsPanePage } from "../taskUi/TaskToolsPane";
import { useTaskUi } from "../taskUi/TaskUiContext";
import { RealProblem } from "../types";
import { getGroupLabel, getOlympiadLabel, getSectionLabel, getTourLabel } from "./bankMeta";
import { ChemRichText } from "./ChemRichText";
import { AiChatFooterButton } from "./SupportChatWidget";
import { TheoryBlocks } from "./TheoryBlocks";

interface RealProblemModalProps {
  problem: RealProblem;
  solved: boolean;
  positionLabel?: string;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onToggleSolved: (id: number) => void;
  onOpenChat?: () => void;
  chatUnreadCount?: number;
  blindMode?: boolean;
  onClose: () => void;
}

interface LightboxState {
  images: string[];
  index: number;
  title: string;
}

function visualNoticeText(kind?: RealProblem["visualKind"]): string {
  if (kind === "organic_scheme") {
    return "В оригинальном PDF этой задачи есть графическая схема превращений / 2D-структуры.";
  }
  if (kind === "inorganic_scheme") {
    return "В оригинальном PDF этой задачи приведена графическая схема превращений.";
  }
  if (kind === "table") {
    return "В оригинальном PDF этой задачи данные оформлены в виде таблицы.";
  }
  return "В оригинальном PDF этой задачи есть рисунок / график / схема.";
}

export function RealProblemModal({
  problem,
  solved,
  positionLabel,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onToggleSolved,
  onOpenChat,
  chatUnreadCount = 0,
  blindMode = false,
  onClose,
}: RealProblemModalProps) {
  const { taskUiV4, registerEscapeLayer } = useTaskUi();
  const [trapsOpen, setTrapsOpen] = useState(false);
  const [solutionOpen, setSolutionOpen] = useState(false);
  const [editorialOpen, setEditorialOpen] = useState(false);
  const [toolsPage, setToolsPage] = useState<ToolsPanePage>(null);
  const [stmtMediaOpen, setStmtMediaOpen] = useState(true);
  const [solMediaOpen, setSolMediaOpen] = useState(problem.section === "organic");
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [zoom, setZoom] = useState(1);

  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTrapsOpen(false);
    setSolutionOpen(false);
    setEditorialOpen(false);
    setStmtMediaOpen(true);
    setSolMediaOpen(problem.section === "organic");
    setLightbox(null);
    setZoom(1);
    bodyRef.current?.scrollTo({ top: 0, behavior: "auto" });
  }, [problem.id, problem.section]);

  useEffect(() => {
    if (taskUiV4) {
      return registerEscapeLayer("vt-real-modal", 10, onClose);
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (lightbox) {
        setLightbox(null);
      } else {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [taskUiV4, registerEscapeLayer, lightbox, onClose]);

  useEffect(() => {
    if (!taskUiV4 || !lightbox) return;
    return registerEscapeLayer("vt-real-lightbox", 95, () => setLightbox(null));
  }, [taskUiV4, lightbox, registerEscapeLayer]);

  const olyLabel = getOlympiadLabel(problem.olympiadKey);
  const secLabel = getSectionLabel(problem.section);
  const grpLabel = getGroupLabel(problem.inorganicGroup);
  const tourLabel = getTourLabel(problem.tour);
  const gradeOrTour = problem.grade > 0 ? `${problem.grade} кл` : tourLabel;

  const stmtImages = problem.statementImages ?? [];
  const solImages = problem.solutionImages ?? [];

  const hasHintInfo =
    Boolean(problem.commonTraps) ||
    problem.calcMethods.length > 0 ||
    problem.keyConcepts.length > 0 ||
    problem.namedReactions.length > 0;

  const hideEditorial = blindMode && !solutionOpen;
  const displayTitle = hideEditorial
    ? problem.problemNum
      ? `Задача №${problem.problemNum}`
      : "Задача"
    : problem.title;

  const openLightbox = (images: string[], index: number, title: string) => {
    setZoom(1);
    setLightbox({ images, index, title });
  };

  if (taskUiV4) {
    const hasEditorial =
      !hideEditorial &&
      Boolean(
        (problem.lessonTitle && problem.lessonTitle !== problem.title) ||
          problem.summaryRu ||
          problem.keySubstances.length > 0 ||
          problem.namedReactions.length > 0
      );

    return (
      <TaskFrame
        sectionKey="real"
        mode="real"
        ariaLabel={displayTitle}
        testId="real-problem-modal"
        headerTitle={
          <>
            <span className="vt-oly-pill">{olyLabel}</span>
            <span className="vt-real-meta">
              {problem.year} · {gradeOrTour}
              {problem.problemNum ? ` · №${problem.problemNum}` : ""}
            </span>
          </>
        }
        headerPos={positionLabel ? `${positionLabel}` : undefined}
        headerRight={
          <>
            <span className="vt-real-diff">{problem.difficulty}★</span>
            {solved && <CheckCircle2 size={18} style={{ color: "var(--vt-deep)" }} />}
          </>
        }
        heroLabel={
          <>
            <span>{hideEditorial ? tourLabel : `${secLabel}${grpLabel ? ` · ${grpLabel}` : ""} · ${tourLabel}`}</span>
            {solved && <span className="vt-solved-badge">Решено ✓</span>}
          </>
        }
        heroTitle={hideEditorial ? displayTitle : <ChemRichText text={problem.title} />}
        bodyRef={bodyRef}
        toolsPage={toolsPage}
        onChangeToolsPage={setToolsPage}
        showToolsButton={true}
        showAiButton={Boolean(onOpenChat)}
        chatUnreadCount={chatUnreadCount}
        onRequestClose={onClose}
        footerLeft={
          <button
            type="button"
            className="vt-press vt-real-nav"
            disabled={!hasPrev}
            onClick={onPrev}
            aria-label="Предыдущая задача"
            data-testid="real-prev-btn"
          >
            <ArrowLeft size={18} />
          </button>
        }
        footerRight={
          <>
            <button
              type="button"
              className={`vt-press vt-prime vt-real-solve ${solved ? "is-done" : ""}`}
              onClick={() => onToggleSolved(problem.id)}
              data-testid="real-toggle-solved"
            >
              <CircleCheck size={17} />
              <span>{solved ? "Решено ✓" : "Решено"}</span>
            </button>
            <button
              type="button"
              className="vt-press vt-real-nav"
              disabled={!hasNext}
              onClick={onNext}
              aria-label="Следующая задача"
              data-testid="real-next-btn"
            >
              <ArrowRight size={18} />
            </button>
          </>
        }
        dialogs={
          lightbox ? (
            <div
              className="real-lightbox-overlay"
              role="dialog"
              aria-modal="true"
              aria-label={lightbox.title}
              data-testid="real-image-lightbox"
              style={{ zIndex: 980 }}
            >
              <div className="real-lightbox-bar">
                <button
                  type="button"
                  className="real-lb-btn"
                  aria-label="Уменьшить"
                  onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                >
                  <ZoomOut size={18} />
                </button>
                <span className="real-lb-zoom">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  className="real-lb-btn"
                  aria-label="Увеличить"
                  onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.5).toFixed(1))))}
                >
                  <ZoomIn size={18} />
                </button>
                {lightbox.images.length > 1 && (
                  <span className="real-lb-page">
                    {lightbox.index + 1} / {lightbox.images.length}
                  </span>
                )}
                <button
                  type="button"
                  className="real-lb-btn is-close"
                  aria-label="Закрыть просмотр"
                  onClick={() => setLightbox(null)}
                >
                  <X size={20} />
                </button>
              </div>
              <div className="real-lightbox-stage">
                <img
                  src={lightbox.images[lightbox.index]}
                  alt={`${lightbox.title} (${lightbox.index + 1})`}
                  className="real-lightbox-img"
                  style={{ width: `${zoom * 100}%`, maxWidth: "none" }}
                />
              </div>
              {lightbox.images.length > 1 && (
                <div className="real-lightbox-nav">
                  <button
                    type="button"
                    className="btn-3d is-secondary real-nav-btn"
                    disabled={lightbox.index <= 0}
                    onClick={() =>
                      setLightbox((lb) => (lb ? { ...lb, index: lb.index - 1 } : null))
                    }
                    aria-label="Предыдущая страница"
                  >
                    <ArrowLeft size={18} />
                  </button>
                  <button
                    type="button"
                    className="btn-3d is-secondary real-nav-btn"
                    disabled={lightbox.index >= lightbox.images.length - 1}
                    onClick={() =>
                      setLightbox((lb) => (lb ? { ...lb, index: lb.index + 1 } : null))
                    }
                    aria-label="Следующая страница"
                  >
                    <ArrowRight size={18} />
                  </button>
                </div>
              )}
            </div>
          ) : null
        }
      >
        <div data-testid="real-modal-body">
          <div className="real-statement-card" data-testid="real-statement-card">
            <div className="real-card-section-title">Условие олимпиадной задачи</div>

            {stmtImages.length > 0 ? (
              <div className="real-media-box" data-testid="real-statement-media">
                <button
                  type="button"
                  className="real-media-head"
                  onClick={() => setStmtMediaOpen((v) => !v)}
                >
                  <span className="real-media-title">
                    <ImageIcon size={15} />
                    <span>Оригинал условий и схем (PDF · {stmtImages.length} стр.)</span>
                  </span>
                  {stmtMediaOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                {stmtMediaOpen && (
                  <>
                    <div className="real-media-hint">Нажмите на схему, чтобы открыть и приблизить</div>
                    <div className="real-media-list">
                      {stmtImages.map((src, idx) => (
                        <button
                          key={src}
                          type="button"
                          className="real-media-thumb-btn"
                          data-testid={`real-stmt-img-${idx}`}
                          onClick={() =>
                            openLightbox(stmtImages, idx, `${displayTitle} — условие (PDF)`)
                          }
                        >
                          <img
                            src={src}
                            loading="lazy"
                            alt={`${displayTitle} — схема ${idx + 1}`}
                            className="real-media-img"
                          />
                          <span className="real-media-zoom-badge">
                            <Maximize2 size={12} />
                            <span>
                              {stmtImages.length > 1 ? `Стр. ${idx + 1}/${stmtImages.length}` : "Увеличить"}
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            ) : (
              problem.hasVisualScheme && (
                <div className="real-visual-note" data-testid="real-visual-note">
                  <ImageIcon size={15} />
                  <span>{visualNoticeText(problem.visualKind)}</span>
                </div>
              )
            )}

            {problem.statementBlocks && problem.statementBlocks.length > 0 ? (
              <TheoryBlocks blocks={problem.statementBlocks} />
            ) : (
              <p className="real-text-para">Текст условия отсутствует.</p>
            )}

            {problem.subquestions && problem.subquestions.length > 0 && (
              <div className="subq-card real-subq-card" data-testid="real-subquestions">
                <div className="subq-title">Вопросы задачи:</div>
                <ol className="subq-list">
                  {problem.subquestions.map((q, qIdx) => (
                    <li key={qIdx}>
                      <ChemRichText text={q} />
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {problem.footnotes && problem.footnotes.length > 0 && (
              <div className="real-footnotes-box" data-testid="real-footnotes">
                {problem.footnotes.map((fn, fIdx) => (
                  <div key={fIdx} className="real-footnote-line">
                    <ChemRichText text={fn} />
                  </div>
                ))}
              </div>
            )}
          </div>

          {hasEditorial && (
            <details
              className="vt-editorial-details"
              data-testid="vt-editorial-details"
              open={editorialOpen}
              onToggle={(e) => setEditorialOpen((e.currentTarget as HTMLDetailsElement).open)}
            >
              <summary>
                <Sparkles size={15} />
                <span>Справка, тема и ключевые вещества</span>
              </summary>
              <div className="vt-editorial-body">
                {problem.lessonTitle && problem.lessonTitle !== problem.title && (
                  <div className="real-lesson-subtitle" style={{ marginBottom: 8 }}>
                    {problem.lessonTitle}
                  </div>
                )}
                {problem.summaryRu && (
                  <p className="real-summary-text" style={{ marginBottom: 10 }}>
                    <ChemRichText text={problem.summaryRu} />
                  </p>
                )}
                {(problem.keySubstances.length > 0 || problem.namedReactions.length > 0) && (
                  <div className="real-chip-row">
                    {problem.keySubstances.slice(0, 6).map((s, idx) => (
                      <span key={`sub-${idx}`} className="real-meta-chip">
                        {s}
                      </span>
                    ))}
                    {problem.namedReactions.slice(0, 4).map((nr, idx) => (
                      <span key={`nr-${idx}`} className="real-meta-chip is-reaction">
                        {nr}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </details>
          )}

          {hasHintInfo && (
            <div className="real-accordion-wrap">
              <button
                type="button"
                className="accordion-btn real-acc-btn is-trap"
                data-testid="real-traps-toggle"
                onClick={() => setTrapsOpen((v) => !v)}
              >
                <span className="real-acc-label">
                  <AlertTriangle size={16} />
                  <span>Ловушка жюри и ключевые идеи</span>
                </span>
                {trapsOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
              </button>
              {trapsOpen && (
                <div className="accordion-body real-acc-body" data-testid="real-traps-body">
                  {problem.commonTraps && (
                    <div className="real-acc-block">
                      <div className="real-acc-sub">Где теряют баллы:</div>
                      <p className="real-text-para">
                        <ChemRichText text={problem.commonTraps} />
                      </p>
                    </div>
                  )}
                  {problem.calcMethods.length > 0 && (
                    <div className="real-acc-block">
                      <div className="real-acc-sub">Методы расчёта и анализа:</div>
                      <div className="real-chip-row">
                        {problem.calcMethods.map((m, i) => (
                          <span key={i} className="real-meta-chip">
                            {m}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {problem.keyConcepts.length > 0 && (
                    <div className="real-acc-block">
                      <div className="real-acc-sub">Ключевые понятия:</div>
                      <div className="real-chip-row">
                        {problem.keyConcepts.map((c, i) => (
                          <span key={i} className="real-meta-chip">
                            {c}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="real-accordion-wrap">
            <button
              type="button"
              className="accordion-btn real-acc-btn"
              data-testid="real-solution-toggle"
              onClick={() => setSolutionOpen((v) => !v)}
            >
              <span className="real-acc-label">
                <BookOpen size={16} />
                <span>
                  {problem.hasSolution
                    ? "Официальное решение и разбор"
                    : "Решение в архиве отсутствует"}
                </span>
              </span>
              {solutionOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>
            {solutionOpen && (
              <div className="accordion-body real-acc-body" data-testid="real-solution-body">
                {problem.solutionAuthor && (
                  <div className="real-author-pill" data-testid="real-solution-author">
                    <UserCheck size={13} />
                    <span>Автор: {problem.solutionAuthor}</span>
                  </div>
                )}
                {solImages.length > 0 && (
                  <div className="real-media-box is-solution" data-testid="real-solution-media">
                    <button
                      type="button"
                      className="real-media-head"
                      onClick={() => setSolMediaOpen((v) => !v)}
                    >
                      <span className="real-media-title">
                        <ImageIcon size={15} />
                        <span>Оригинал разбора и структур из PDF ({solImages.length} стр.)</span>
                      </span>
                      {solMediaOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>
                    {solMediaOpen && (
                      <>
                        <div className="real-media-hint">
                          Нажмите, чтобы приблизить формулы и схемы разбора
                        </div>
                        <div className="real-media-list">
                          {solImages.map((src, idx) => (
                            <button
                              key={src}
                              type="button"
                              className="real-media-thumb-btn"
                              data-testid={`real-sol-img-${idx}`}
                              onClick={() =>
                                openLightbox(solImages, idx, `${problem.title} — решение (PDF)`)
                              }
                            >
                              <img
                                src={src}
                                loading="lazy"
                                alt={`${problem.title} — решение ${idx + 1}`}
                                className="real-media-img"
                              />
                              <span className="real-media-zoom-badge">
                                <Maximize2 size={12} />
                                <span>
                                  {solImages.length > 1
                                    ? `Стр. ${idx + 1}/${solImages.length}`
                                    : "Увеличить"}
                                </span>
                              </span>
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}
                {problem.hasSolution && problem.solutionBlocks && problem.solutionBlocks.length > 0 ? (
                  <TheoryBlocks blocks={problem.solutionBlocks} />
                ) : (
                  <p className="real-text-para" style={{ color: "var(--vt-mid)" }}>
                    Для этого варианта (тур {tourLabel}, {problem.year} г.) в исходном сборнике ЦПМК
                    опубликовано только условие без официального авторского разбора.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </TaskFrame>
    );
  }

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={displayTitle}
      data-testid="real-problem-modal"
    >
      <div className="sirius-topbar real-modal-topbar">
        <button
          type="button"
          className="sirius-close-btn"
          onClick={onClose}
          aria-label="Закрыть задачу"
          data-testid="real-modal-close"
        >
          <X size={20} strokeWidth={2.75} />
        </button>

        <div className="real-modal-head-info">
          <div className="real-modal-head-line">
            <span className={`oly-pill is-${problem.olympiadKey} is-on-dark`}>{olyLabel}</span>
            <span className="real-head-meta">
              {problem.year} · {gradeOrTour}
              {problem.problemNum ? ` · №${problem.problemNum}` : ""}
            </span>
          </div>
          {positionLabel && <span className="real-head-pos">Задача {positionLabel}</span>}
        </div>

        <div className="real-head-right">
          <span className="real-head-diff">{problem.difficulty}★</span>
          {solved && <CheckCircle2 size={18} className="real-head-solved-ic" />}
        </div>
      </div>

      <div className="modal-body" ref={bodyRef} data-testid="real-modal-body">
        <div className="step-kicker">
          <span>
            {hideEditorial
              ? tourLabel
              : `${secLabel}${grpLabel ? ` · ${grpLabel}` : ""} · ${tourLabel}`}
          </span>
          {solved && <span className="step-done-badge">Решено ✓</span>}
        </div>

        <h1 className="lesson-h1" style={{ marginBottom: 6 }}>
          {hideEditorial ? displayTitle : <ChemRichText text={problem.title} />}
        </h1>

        {!hideEditorial && problem.lessonTitle && problem.lessonTitle !== problem.title && (
          <div className="real-lesson-subtitle">{problem.lessonTitle}</div>
        )}

        {!hideEditorial && problem.summaryRu && (
          <div className="real-summary-box">
            <div className="real-summary-kicker">
              <Sparkles size={14} />
              <span>Суть задачи</span>
            </div>
            <p className="real-summary-text">
              <ChemRichText text={problem.summaryRu} />
            </p>
          </div>
        )}

        {!hideEditorial && (problem.keySubstances.length > 0 || problem.namedReactions.length > 0) && (
          <div className="real-chip-row">
            {problem.keySubstances.slice(0, 6).map((s, idx) => (
              <span key={`sub-${idx}`} className="real-meta-chip">
                {s}
              </span>
            ))}
            {problem.namedReactions.slice(0, 4).map((nr, idx) => (
              <span key={`nr-${idx}`} className="real-meta-chip is-reaction">
                {nr}
              </span>
            ))}
          </div>
        )}

        <div className="real-statement-card" data-testid="real-statement-card">
          <div className="real-card-section-title">Условие олимпиадной задачи</div>

          {stmtImages.length > 0 ? (
            <div className="real-media-box" data-testid="real-statement-media">
              <button
                type="button"
                className="real-media-head"
                onClick={() => setStmtMediaOpen((v) => !v)}
              >
                <span className="real-media-title">
                  <ImageIcon size={15} />
                  <span>Оригинал условий и схем (PDF · {stmtImages.length} стр.)</span>
                </span>
                {stmtMediaOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>

              {stmtMediaOpen && (
                <>
                  <div className="real-media-hint">
                    Нажмите на схему, чтобы открыть и приблизить
                  </div>
                  <div className="real-media-list">
                    {stmtImages.map((src, idx) => (
                      <button
                        key={src}
                        type="button"
                        className="real-media-thumb-btn"
                        data-testid={`real-stmt-img-${idx}`}
                        onClick={() =>
                          openLightbox(stmtImages, idx, `${displayTitle} — условие (PDF)`)
                        }
                      >
                        <img
                          src={src}
                          loading="lazy"
                          alt={`${displayTitle} — схема ${idx + 1}`}
                          className="real-media-img"
                        />
                        <span className="real-media-zoom-badge">
                          <Maximize2 size={12} />
                          <span>
                            {stmtImages.length > 1 ? `Стр. ${idx + 1}/${stmtImages.length}` : "Увеличить"}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            problem.hasVisualScheme && (
              <div className="real-visual-note" data-testid="real-visual-note">
                <ImageIcon size={15} />
                <span>{visualNoticeText(problem.visualKind)}</span>
              </div>
            )
          )}

          {problem.statementBlocks && problem.statementBlocks.length > 0 ? (
            <TheoryBlocks blocks={problem.statementBlocks} />
          ) : (
            <p className="real-text-para">Текст условия отсутствует.</p>
          )}

          {problem.subquestions && problem.subquestions.length > 0 && (
            <div className="subq-card real-subq-card" data-testid="real-subquestions">
              <div className="subq-title">Вопросы задачи:</div>
              <ol className="subq-list">
                {problem.subquestions.map((q, qIdx) => (
                  <li key={qIdx}>
                    <ChemRichText text={q} />
                  </li>
                ))}
              </ol>
            </div>
          )}

          {problem.footnotes && problem.footnotes.length > 0 && (
            <div className="real-footnotes-box" data-testid="real-footnotes">
              {problem.footnotes.map((fn, fIdx) => (
                <div key={fIdx} className="real-footnote-line">
                  <ChemRichText text={fn} />
                </div>
              ))}
            </div>
          )}
        </div>

        {hasHintInfo && (
          <div className="real-accordion-wrap">
            <button
              type="button"
              className="accordion-btn real-acc-btn is-trap"
              data-testid="real-traps-toggle"
              onClick={() => setTrapsOpen((v) => !v)}
            >
              <span className="real-acc-label">
                <AlertTriangle size={16} />
                <span>Ловушка жюри и ключевые идеи</span>
              </span>
              {trapsOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>

            {trapsOpen && (
              <div className="accordion-body real-acc-body" data-testid="real-traps-body">
                {problem.commonTraps && (
                  <div className="real-acc-block">
                    <div className="real-acc-sub">Где теряют баллы:</div>
                    <p className="real-text-para">
                      <ChemRichText text={problem.commonTraps} />
                    </p>
                  </div>
                )}
                {problem.calcMethods.length > 0 && (
                  <div className="real-acc-block">
                    <div className="real-acc-sub">Методы расчёта и анализа:</div>
                    <div className="real-chip-row">
                      {problem.calcMethods.map((m, i) => (
                        <span key={i} className="real-meta-chip">
                          {m}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {problem.keyConcepts.length > 0 && (
                  <div className="real-acc-block">
                    <div className="real-acc-sub">Ключевые понятия:</div>
                    <div className="real-chip-row">
                      {problem.keyConcepts.map((c, i) => (
                        <span key={i} className="real-meta-chip">
                          {c}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="real-accordion-wrap">
          <button
            type="button"
            className="accordion-btn real-acc-btn"
            data-testid="real-solution-toggle"
            onClick={() => setSolutionOpen((v) => !v)}
          >
            <span className="real-acc-label">
              <BookOpen size={16} />
              <span>
                {problem.hasSolution
                  ? "Официальное решение и разбор"
                  : "Решение в архиве отсутствует"}
              </span>
            </span>
            {solutionOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>

          {solutionOpen && (
            <div className="accordion-body real-acc-body" data-testid="real-solution-body">
              {problem.solutionAuthor && (
                <div className="real-author-pill" data-testid="real-solution-author">
                  <UserCheck size={13} />
                  <span>Автор: {problem.solutionAuthor}</span>
                </div>
              )}

              {solImages.length > 0 && (
                <div className="real-media-box is-solution" data-testid="real-solution-media">
                  <button
                    type="button"
                    className="real-media-head"
                    onClick={() => setSolMediaOpen((v) => !v)}
                  >
                    <span className="real-media-title">
                      <ImageIcon size={15} />
                      <span>Оригинал разбора и структур из PDF ({solImages.length} стр.)</span>
                    </span>
                    {solMediaOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>

                  {solMediaOpen && (
                    <>
                      <div className="real-media-hint">
                        Нажмите, чтобы приблизить формулы и схемы разбора
                      </div>
                      <div className="real-media-list">
                        {solImages.map((src, idx) => (
                          <button
                            key={src}
                            type="button"
                            className="real-media-thumb-btn"
                            data-testid={`real-sol-img-${idx}`}
                            onClick={() =>
                              openLightbox(solImages, idx, `${problem.title} — решение (PDF)`)
                            }
                          >
                            <img
                              src={src}
                              loading="lazy"
                              alt={`${problem.title} — решение ${idx + 1}`}
                              className="real-media-img"
                            />
                            <span className="real-media-zoom-badge">
                              <Maximize2 size={12} />
                              <span>
                                {solImages.length > 1
                                  ? `Стр. ${idx + 1}/${solImages.length}`
                                  : "Увеличить"}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {problem.hasSolution && problem.solutionBlocks && problem.solutionBlocks.length > 0 ? (
                <TheoryBlocks blocks={problem.solutionBlocks} />
              ) : (
                <p className="real-text-para" style={{ color: "var(--ink-muted)" }}>
                  Для этого варианта (тур {tourLabel}, {problem.year} г.) в исходном сборнике ЦПМК
                  опубликовано только условие без официального авторского разбора.
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      <div className={`modal-footer real-modal-footer ${onOpenChat ? "has-ai-btn" : ""}`}>
        <button
          type="button"
          className="btn-3d is-secondary real-nav-btn"
          disabled={!hasPrev}
          onClick={onPrev}
          aria-label="Предыдущая задача"
          data-testid="real-prev-btn"
        >
          <ArrowLeft size={18} />
        </button>

        {onOpenChat && (
          <AiChatFooterButton
            unreadCount={chatUnreadCount}
            onClick={onOpenChat}
            testId="real-ai-chat-btn"
          />
        )}

        <button
          type="button"
          className={`btn-3d real-solve-btn ${solved ? "is-done" : ""}`}
          onClick={() => onToggleSolved(problem.id)}
          data-testid="real-toggle-solved"
        >
          <CircleCheck size={18} />
          <span>{solved ? "Решено ✓" : "Отметить решённой"}</span>
        </button>

        <button
          type="button"
          className="btn-3d is-secondary real-nav-btn"
          disabled={!hasNext}
          onClick={onNext}
          aria-label="Следующая задача"
          data-testid="real-next-btn"
        >
          <ArrowRight size={18} />
        </button>
      </div>

      {lightbox && (
        <div
          className="real-lightbox-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.title}
          data-testid="real-image-lightbox"
        >
          <div className="real-lightbox-bar">
            <button
              type="button"
              className="real-lb-btn"
              onClick={() => setLightbox(null)}
              aria-label="Закрыть просмотр"
              data-testid="real-lightbox-close"
            >
              <X size={18} />
            </button>

            <div className="real-lb-title">
              <span>{lightbox.images.length > 1 ? `${lightbox.index + 1} / ${lightbox.images.length}` : "PDF"}</span>
            </div>

            <div className="real-lb-zoom-group">
              <button
                type="button"
                className="real-lb-btn"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                disabled={zoom <= 1}
                aria-label="Уменьшить"
                data-testid="real-lightbox-zoom-out"
              >
                <ZoomOut size={16} />
              </button>
              <span className="real-lb-zoom-val">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                className="real-lb-btn"
                onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.5).toFixed(1))))}
                disabled={zoom >= 2.5}
                aria-label="Увеличить"
                data-testid="real-lightbox-zoom-in"
              >
                <ZoomIn size={16} />
              </button>
            </div>
          </div>

          <div className="real-lightbox-stage">
            <div className="real-lightbox-canvas" style={{ width: `${zoom * 100}%` }}>
              <img
                src={lightbox.images[lightbox.index]}
                alt={lightbox.title}
                className="real-lightbox-img"
              />
            </div>
          </div>

          {lightbox.images.length > 1 && (
            <div className="real-lightbox-nav">
              <button
                type="button"
                className="real-lb-nav-btn"
                disabled={lightbox.index === 0}
                onClick={() => {
                  setZoom(1);
                  setLightbox((prev) =>
                    prev ? { ...prev, index: Math.max(0, prev.index - 1) } : null
                  );
                }}
              >
                <ArrowLeft size={16} />
                <span>Пред. стр.</span>
              </button>
              <button
                type="button"
                className="real-lb-nav-btn"
                disabled={lightbox.index >= lightbox.images.length - 1}
                onClick={() => {
                  setZoom(1);
                  setLightbox((prev) =>
                    prev
                      ? { ...prev, index: Math.min(prev.images.length - 1, prev.index + 1) }
                      : null
                  );
                }}
              >
                <span>След. стр.</span>
                <ArrowRight size={16} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
