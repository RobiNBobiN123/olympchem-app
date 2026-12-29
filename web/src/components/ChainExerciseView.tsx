import { Fragment, useState } from "react";
import { ArrowDown, Check, ChevronDown, ChevronUp, Maximize2, Sparkles, X } from "lucide-react";
import { useTaskUi } from "../taskUi/TaskUiContext";
import { ChainSpec } from "../types";
import { ChemRichText } from "./ChemRichText";
import { MoleculeSvg } from "./MoleculeSvg";

export function normalizeFormula(raw: string): string {
  const subMap: Record<string, string> = {
    "₀": "0",
    "₁": "1",
    "₂": "2",
    "₃": "3",
    "₄": "4",
    "₅": "5",
    "₆": "6",
    "₇": "7",
    "₈": "8",
    "₉": "9",
    "⁰": "0",
    "¹": "1",
    "²": "2",
    "³": "3",
    "⁴": "4",
    "⁵": "5",
    "⁶": "6",
    "⁷": "7",
    "⁸": "8",
    "⁹": "9",
    "⁺": "+",
    "⁻": "-",
  };
  let out = (raw || "").trim();
  out = out.replace(/[₀₁₂₃₄₅₆₇₈₉⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]/g, (ch) => subMap[ch] ?? ch);
  out = out.replace(/[·•*]/g, ".").replace(/[−–—]/g, "-").replace(/\s+/g, "");
  return out.toUpperCase();
}

export interface ChainEvalResult {
  totalBlanks: number;
  filledCount: number;
  correctCount: number;
  allCorrect: boolean;
  nodeOk: Record<string, boolean>;
  arrowOk: Record<string, boolean>;
}

export function evaluateChain(
  chain: ChainSpec,
  values: Record<string, string | number>
): ChainEvalResult {
  let totalBlanks = 0;
  let filledCount = 0;
  let correctCount = 0;
  const nodeOk: Record<string, boolean> = {};
  const arrowOk: Record<string, boolean> = {};

  for (const node of chain.nodes) {
    if (node.role !== "blank") continue;
    totalBlanks++;
    const rawVal = values[node.id];
    const mode = node.inputMode ?? (chain.kind === "organic" ? "choice_2d" : "formula_input");
    if (mode === "choice_2d") {
      if (typeof rawVal === "number") {
        filledCount++;
        const ok = rawVal === (node.correctIndex ?? 0);
        nodeOk[node.id] = ok;
        if (ok) correctCount++;
      } else {
        nodeOk[node.id] = false;
      }
    } else {
      const txt = typeof rawVal === "string" ? rawVal.trim() : "";
      if (txt.length > 0) filledCount++;
      const normUser = normalizeFormula(txt);
      const accepted = [
        ...(node.acceptedAnswers ?? []),
        ...(node.displayAnswer ? [node.displayAnswer] : []),
      ]
        .map((a) => normalizeFormula(a))
        .filter(Boolean);
      const ok = Boolean(normUser) && accepted.includes(normUser);
      nodeOk[node.id] = ok;
      if (ok) correctCount++;
    }
  }

  for (const arr of chain.arrows) {
    if (arr.role !== "blank") continue;
    totalBlanks++;
    const rawVal = values[arr.id];
    if (typeof rawVal === "number") {
      filledCount++;
      const ok = rawVal === (arr.correctIndex ?? 0);
      arrowOk[arr.id] = ok;
      if (ok) correctCount++;
    } else {
      arrowOk[arr.id] = false;
    }
  }

  return {
    totalBlanks,
    filledCount,
    correctCount,
    allCorrect: totalBlanks > 0 && correctCount === totalBlanks,
    nodeOk,
    arrowOk,
  };
}

interface ChainExerciseViewProps {
  chain: ChainSpec;
  checked: boolean;
  locked?: boolean;
  checkedValues?: Record<string, string | number>;
  showAnswers?: boolean;
  values: Record<string, string | number>;
  onChange: (next: Record<string, string | number>) => void;
}

export function ChainExerciseView({
  chain,
  checked,
  locked,
  checkedValues,
  showAnswers = false,
  values,
  onChange,
}: ChainExerciseViewProps) {
  const { taskUiV4, openMoleculeZoom } = useTaskUi();
  const [openSlotId, setOpenSlotId] = useState<string | null>(null);
  const isLocked = locked ?? checked;
  const evalRes = checked ? evaluateChain(chain, checkedValues ?? values) : null;
  const isSlotEvaluated = (id: string) =>
    checked && (isLocked || !checkedValues || values[id] === checkedValues[id]);

  const setSlotVal = (slotId: string, val: string | number) => {
    onChange({ ...values, [slotId]: val });
  };

  return (
    <div className="chain-wrap" data-testid="chain-exercise-view">
      {chain.nodes.map((node, idx) => {
        const arrow = idx < chain.nodes.length - 1 ? chain.arrows[idx] : undefined;
        const mode = node.inputMode ?? (chain.kind === "organic" ? "choice_2d" : "formula_input");
        const isBlank = node.role === "blank";
        const isOk = evalRes?.nodeOk[node.id];
        const nodeEval = isBlank && isSlotEvaluated(node.id);
        const isOpen = openSlotId === node.id;

        const chosenIdx = typeof values[node.id] === "number" ? (values[node.id] as number) : null;
        const chosenOpt =
          chosenIdx !== null && node.options?.[chosenIdx] ? node.options[chosenIdx] : null;
        const correctOpt =
          isBlank && mode === "choice_2d" && node.options?.[node.correctIndex ?? 0]
            ? node.options[node.correctIndex ?? 0]
            : null;

        return (
          <Fragment key={node.id}>
            <div
              className={`chain-node-card ${isBlank ? "is-blank" : "is-given"} ${
                nodeEval ? (isOk ? "is-ok" : "is-err") : ""
              }`}
              data-testid={`chain-node-${node.id}`}
            >
              <div className="chain-node-head">
                <span className={`chain-badge ${isBlank ? "is-blank" : ""}`}>
                  {node.label}
                </span>
                {nodeEval && (
                  <span className={`chain-status-pill ${isOk ? "is-ok" : "is-err"}`}>
                    {isOk ? (
                      <>
                        <Check size={13} strokeWidth={3} /> Верно
                      </>
                    ) : (
                      <>
                        <X size={13} strokeWidth={3} /> Ошибка
                      </>
                    )}
                  </span>
                )}
              </div>

              {!isBlank && (
                <div className="chain-given-body">
                  {node.smiles && (
                    <MoleculeSvg
                      smiles={node.smiles}
                      name={node.formulaText || node.label}
                      width={168}
                      height={110}
                      compact
                    />
                  )}
                  {!node.smiles && node.formulaText && (
                    <div className="chain-formula-pill">
                      <ChemRichText text={node.formulaText} />
                    </div>
                  )}
                </div>
              )}

              {isBlank && mode === "choice_2d" && (
                <div className="chain-blank-2d">
                  <button
                    type="button"
                    className={`chain-slot-btn ${chosenOpt ? "is-filled" : ""}`}
                    disabled={isLocked}
                    data-testid={`chain-slot-${node.id}`}
                    onClick={() => setOpenSlotId(isOpen ? null : node.id)}
                  >
                    {chosenOpt ? (
                      <div className="chain-slot-chosen">
                        {chosenOpt.smiles && (
                          <MoleculeSvg smiles={chosenOpt.smiles} width={144} height={92} compact disableZoom />
                        )}
                        <span className="chain-opt-label">
                          <ChemRichText text={chosenOpt.label} />
                        </span>
                      </div>
                    ) : (
                      <div className="chain-slot-placeholder">
                        <Sparkles size={16} />
                        <span>Выбрать структуру для «{node.label}»</span>
                      </div>
                    )}
                    {!isLocked && (isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />)}
                  </button>

                  {isOpen && !isLocked && node.options && (
                    <div className="chain-picker-grid" data-testid={`chain-picker-${node.id}`}>
                      {node.options.map((opt, oIdx) => {
                        const cardBtn = (
                          <button
                            key={oIdx}
                            type="button"
                            className={`chain-opt-card ${chosenIdx === oIdx ? "is-selected" : ""}`}
                            data-testid={`chain-opt-${node.id}-${oIdx}`}
                            onClick={() => {
                              setSlotVal(node.id, oIdx);
                              setOpenSlotId(null);
                            }}
                          >
                            {opt.smiles && (
                              <MoleculeSvg smiles={opt.smiles} width={132} height={86} compact disableZoom />
                            )}
                            <span className="chain-opt-label">
                              <ChemRichText text={opt.label} />
                            </span>
                          </button>
                        );
                        if (taskUiV4 && opt.smiles) {
                          return (
                            <div key={oIdx} className="vt-smile-opt-wrap">
                              {cardBtn}
                              <button
                                type="button"
                                className="vt-mol-zoom-btn"
                                aria-label={`Увеличить вариант ${oIdx + 1} для ${node.label}`}
                                onClick={() => openMoleculeZoom({ smiles: opt.smiles!, name: opt.label })}
                              >
                                <Maximize2 size={13} />
                              </button>
                            </div>
                          );
                        }
                        return cardBtn;
                      })}
                    </div>
                  )}

                  {checked && !isOk && showAnswers && correctOpt && (
                    <div className="chain-correct-box">
                      <span className="chain-correct-title">Правильная структура ({node.label}):</span>
                      <div className="chain-correct-inner">
                        {correctOpt.smiles && (
                          <MoleculeSvg smiles={correctOpt.smiles} width={132} height={86} compact />
                        )}
                        <span className="chain-opt-label">
                          <ChemRichText text={correctOpt.label} />
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {isBlank && mode === "formula_input" && (
                <div className="chain-blank-input">
                  <input
                    type="text"
                    className={`numeric-input is-chain-formula ${
                      nodeEval ? (isOk ? "is-ok" : "is-err") : ""
                    }`}
                    data-testid={`chain-input-${node.id}`}
                    placeholder="Введите формулу, напр. Na2S2O3"
                    value={typeof values[node.id] === "string" ? (values[node.id] as string) : ""}
                    disabled={isLocked}
                    onChange={(e) => setSlotVal(node.id, e.target.value)}
                  />
                  {checked && !isOk && showAnswers && (node.displayAnswer || node.acceptedAnswers?.[0]) && (
                    <div className="chain-correct-line">
                      Верная формула:{" "}
                      <strong>
                        <ChemRichText text={node.displayAnswer || node.acceptedAnswers?.[0] || ""} />
                      </strong>
                    </div>
                  )}
                </div>
              )}

              {nodeEval && (isOk || showAnswers) && node.explanation && (
                <div className="chain-node-expl">
                  <ChemRichText text={node.explanation} />
                </div>
              )}
            </div>

            {arrow && (
              <div className="chain-arrow-step">
                <div className="chain-arrow-shaft">
                  <span className="scheme-vert-shaft" />
                  <ArrowDown size={18} strokeWidth={2.75} />
                </div>

                {arrow.role === "blank" ? (() => {
                  const arrowEval = isSlotEvaluated(arrow.id);
                  return (
                  <div className="chain-arrow-blank-wrap">
                    <button
                      type="button"
                      className={`chain-arrow-slot ${
                        typeof values[arrow.id] === "number" ? "is-filled" : ""
                      } ${arrowEval ? (evalRes?.arrowOk[arrow.id] ? "is-ok" : "is-err") : ""}`}
                      disabled={isLocked}
                      data-testid={`chain-arrow-${arrow.id}`}
                      onClick={() => setOpenSlotId(openSlotId === arrow.id ? null : arrow.id)}
                    >
                      <span>
                        {typeof values[arrow.id] === "number" &&
                        arrow.options?.[values[arrow.id] as number] ? (
                          <ChemRichText text={arrow.options[values[arrow.id] as number]} />
                        ) : (
                          "? Выберите условия / реагент"
                        )}
                      </span>
                      {!isLocked &&
                        (openSlotId === arrow.id ? (
                          <ChevronUp size={15} />
                        ) : (
                          <ChevronDown size={15} />
                        ))}
                    </button>

                    {openSlotId === arrow.id && !isLocked && arrow.options && (
                      <div className="chain-arrow-options">
                        {arrow.options.map((opt, oIdx) => (
                          <button
                            key={oIdx}
                            type="button"
                            className={`quiz-opt is-compact ${
                              values[arrow.id] === oIdx ? "is-selected" : ""
                            }`}
                            onClick={() => {
                              setSlotVal(arrow.id, oIdx);
                              setOpenSlotId(null);
                            }}
                          >
                            <ChemRichText text={opt} />
                          </button>
                        ))}
                      </div>
                    )}

                    {checked && !evalRes?.arrowOk[arrow.id] && showAnswers && arrow.options && (
                      <div className="chain-correct-line">
                        Верные условия:{" "}
                        <strong>
                          <ChemRichText text={arrow.options[arrow.correctIndex ?? 0] ?? ""} />
                        </strong>
                      </div>
                    )}
                    {arrowEval && (evalRes?.arrowOk[arrow.id] || showAnswers) && arrow.explanation && (
                      <div className="chain-node-expl">
                        <ChemRichText text={arrow.explanation} />
                      </div>
                    )}
                  </div>
                  );
                })() : (
                  (arrow.reagent || arrow.conditions) && (
                    <div className="chain-arrow-labels">
                      {arrow.reagent && (
                        <div className="scheme-cond-top">
                          <ChemRichText text={arrow.reagent} />
                        </div>
                      )}
                      {arrow.conditions && (
                        <div className="scheme-cond-bot">
                          <ChemRichText text={arrow.conditions} />
                        </div>
                      )}
                    </div>
                  )
                )}
              </div>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}
