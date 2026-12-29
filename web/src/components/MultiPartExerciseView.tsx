import { Check, Maximize2, X } from "lucide-react";
import { useTaskUi } from "../taskUi/TaskUiContext";
import { MultiPartItem } from "../types";
import { normalizeFormula } from "./ChainExerciseView";
import { ChemRichText } from "./ChemRichText";
import { MoleculeSvg } from "./MoleculeSvg";

export interface MultiPartEvalResult {
  total: number;
  filledCount: number;
  correctCount: number;
  allCorrect: boolean;
  perPartOk: Record<string, boolean>;
}

export function evaluateMultiPart(
  parts: MultiPartItem[],
  values: Record<string, string | number>
): MultiPartEvalResult {
  let filledCount = 0;
  let correctCount = 0;
  const perPartOk: Record<string, boolean> = {};

  for (const part of parts) {
    const val = values[part.id];
    let ok = false;

    if (part.kind === "choice") {
      if (typeof val === "number") {
        filledCount++;
        ok = val === (part.correctIndex ?? 0);
      }
    } else if (part.kind === "numeric") {
      const rawStr = typeof val === "string" ? val.trim() : "";
      if (rawStr.length > 0) filledCount++;
      const num = Number(rawStr.replace(",", ".").replace(/\s+/g, ""));
      const target = Number(part.numericAnswer ?? 0);
      const tol = Math.max(Number(part.tolerance ?? 0.05), Math.abs(target) * 0.025);
      ok = rawStr.length > 0 && Number.isFinite(num) && Math.abs(num - target) <= tol;
    } else {
      const rawStr = typeof val === "string" ? val.trim() : "";
      if (rawStr.length > 0) filledCount++;
      if (Array.isArray(part.acceptedAnswers) && part.acceptedAnswers.length > 0) {
        const norm = normalizeFormula(rawStr);
        ok =
          Boolean(norm) &&
          part.acceptedAnswers.some((a) => normalizeFormula(a) === norm);
      } else {
        const a = rawStr.toLowerCase().replace(/\s+/g, " ");
        const b = (part.textAnswer ?? "").trim().toLowerCase().replace(/\s+/g, " ");
        ok = Boolean(b) && a === b;
      }
    }

    perPartOk[part.id] = ok;
    if (ok) correctCount++;
  }

  return {
    total: parts.length,
    filledCount,
    correctCount,
    allCorrect: parts.length > 0 && correctCount === parts.length,
    perPartOk,
  };
}

interface MultiPartExerciseViewProps {
  parts: MultiPartItem[];
  checked: boolean;
  locked?: boolean;
  checkedValues?: Record<string, string | number>;
  showAnswers?: boolean;
  values: Record<string, string | number>;
  onChange: (next: Record<string, string | number>) => void;
}

export function MultiPartExerciseView({
  parts,
  checked,
  locked,
  checkedValues,
  showAnswers = false,
  values,
  onChange,
}: MultiPartExerciseViewProps) {
  const { taskUiV4, openMoleculeZoom } = useTaskUi();
  const isLocked = locked ?? checked;
  const evalRes = checked ? evaluateMultiPart(parts, checkedValues ?? values) : null;

  const setPartVal = (partId: string, val: string | number) => {
    onChange({ ...values, [partId]: val });
  };

  return (
    <div className="multipart-list" data-testid="multipart-exercise-view">
      {parts.map((part, pIdx) => {
        const val = values[part.id];
        const ok = evalRes?.perPartOk[part.id];
        const isPartEval =
          checked && (isLocked || !checkedValues || values[part.id] === checkedValues[part.id]);
        const hasSmilesGrid =
          part.kind === "choice" &&
          Array.isArray(part.optionSmiles) &&
          part.optionSmiles.some((s) => Boolean(s));

        return (
          <div
            key={part.id}
            className={`multipart-card ${isPartEval ? (ok ? "is-ok" : "is-err") : ""}`}
            data-testid={`multipart-item-${pIdx}`}
          >
            <div className="multipart-head">
              <span className="multipart-num">Пункт {pIdx + 1}</span>
              {isPartEval && (
                <span className={`chain-status-pill ${ok ? "is-ok" : "is-err"}`}>
                  {ok ? (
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

            <div className="multipart-label">
              <ChemRichText text={part.label} />
            </div>

            {part.kind === "choice" && part.options && (
              <div className={`quiz-options ${hasSmilesGrid ? "is-smiles-grid" : ""}`}>
                {part.options.map((opt, oIdx) => {
                  const smiles = part.optionSmiles?.[oIdx];
                  let cls = hasSmilesGrid ? "quiz-opt is-smile-card" : "quiz-opt";
                  if (isPartEval) {
                    if (oIdx === (part.correctIndex ?? 0) && (ok || showAnswers)) cls += " is-correct";
                    else if (oIdx === val && !ok) cls += " is-wrong";
                  } else if (checked && showAnswers && oIdx === (part.correctIndex ?? 0)) {
                    cls += " is-correct";
                  } else if (oIdx === val) {
                    cls += " is-selected";
                  }
                  const optBtn = (
                    <button
                      key={oIdx}
                      type="button"
                      className={cls}
                      disabled={isLocked}
                      data-testid={`multipart-opt-${pIdx}-${oIdx}`}
                      onClick={() => setPartVal(part.id, oIdx)}
                    >
                      {hasSmilesGrid ? (
                        <div className="quiz-opt-smile-inner">
                          {smiles && (
                            <MoleculeSvg smiles={smiles} width={132} height={88} compact disableZoom />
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
                  if (taskUiV4 && hasSmilesGrid && smiles) {
                    return (
                      <div key={oIdx} className="vt-smile-opt-wrap">
                        {optBtn}
                        <button
                          type="button"
                          className="vt-mol-zoom-btn"
                          aria-label={`Увеличить вариант ${oIdx + 1}`}
                          data-testid={`multipart-opt-zoom-${pIdx}-${oIdx}`}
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
            )}

            {(part.kind === "numeric" || part.kind === "short_text") && (
              <div className="numeric-input-row">
                <input
                  type="text"
                  inputMode={part.kind === "numeric" ? "decimal" : "text"}
                  className={`numeric-input ${isPartEval ? (ok ? "is-ok" : "is-err") : ""}`}
                  data-testid={`multipart-input-${pIdx}`}
                  placeholder={part.kind === "numeric" ? "Число…" : "Ответ…"}
                  value={typeof val === "string" ? val : ""}
                  disabled={isLocked}
                  onChange={(e) => setPartVal(part.id, e.target.value)}
                />
                {part.unit && <span className="numeric-unit">{part.unit}</span>}
              </div>
            )}

            {checked && !ok && showAnswers && part.kind !== "choice" && (
              <div className="chain-correct-line">
                Ожидалось:{" "}
                <strong>
                  {part.kind === "numeric"
                    ? `${part.numericAnswer ?? ""} ${part.unit ?? ""}`
                    : part.textAnswer || part.acceptedAnswers?.[0] || ""}
                </strong>
              </div>
            )}

            {isPartEval && (ok || showAnswers) && part.explanation && (
              <div className="chain-node-expl">
                <ChemRichText text={part.explanation} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
