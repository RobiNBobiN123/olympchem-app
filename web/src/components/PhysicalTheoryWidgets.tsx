import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, Sparkles } from "lucide-react";
import { ChemRichText, FormulaBlock } from "./ChemRichText";

export interface VariableItem {
  symbol: string;
  desc: string;
  unit?: string;
}

export interface ParsedVariableParagraph {
  introLines: string[];
  items: VariableItem[];
  trailingLines: string[];
}

export interface ParsedExampleParagraph {
  num: string;
  title: string;
  conditionLines: string[];
  steps: { num: string; text: string }[];
}

function splitTrailingParenUnit(rawDesc: string): { desc: string; unit?: string } {
  const trimmed = rawDesc.trim();
  if (!trimmed.endsWith(")")) return { desc: trimmed };

  // Walk backwards matching parentheses outside $...$ or cleanly balancing parens
  let depth = 0;
  let openIdx = -1;
  for (let i = trimmed.length - 1; i >= 0; i--) {
    const ch = trimmed[i];
    if (ch === ")") depth++;
    else if (ch === "(") {
      depth--;
      if (depth === 0) {
        openIdx = i;
        break;
      }
    }
  }
  if (openIdx <= 0) return { desc: trimmed };

  const before = trimmed.slice(0, openIdx).replace(/[,;:\s]+$/, "").trim();
  let inner = trimmed.slice(openIdx + 1, -1).trim();

  // Only treat as unit/scope badge if it's reasonably short and before is non-empty
  if (!before || inner.length > 52) return { desc: trimmed };
  // Ensure balanced $ inside both halves
  const countDollars = (s: string) => {
    let c = 0;
    for (let i = 0; i < s.length; i++) if (s[i] === "$" && (i === 0 || s[i - 1] !== "\\")) c++;
    return c;
  };
  if (countDollars(before) % 2 !== 0 || countDollars(inner) % 2 !== 0) {
    return { desc: trimmed };
  }

  // Strip optional leading "в " for cleaner pill display if unit follows
  inner = inner.replace(/^в\s+(?=\$|[а-яА-ЯёЁA-Za-z])/, "");
  return { desc: before, unit: inner };
}

const VAR_LINE_RE = /^[-•]\s+(\$(?:\\.|[^$\n])+?\$)\s+[—–-]\s+(.+)$/;

export function parseVariableParagraph(text: string): ParsedVariableParagraph | null {
  const lines = (text || "")
    .split("\n")
    .map((ln) => ln.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  const varIndices: number[] = [];
  lines.forEach((ln, idx) => {
    if (VAR_LINE_RE.test(ln)) varIndices.push(idx);
  });
  if (varIndices.length < 2) return null;

  // Ensure matched variable lines form one contiguous block
  const firstVar = varIndices[0];
  const lastVar = varIndices[varIndices.length - 1];
  if (lastVar - firstVar + 1 !== varIndices.length) return null;

  const items: VariableItem[] = varIndices.map((idx) => {
    const m = lines[idx].match(VAR_LINE_RE)!;
    const { desc, unit } = splitTrailingParenUnit(m[2]);
    return { symbol: m[1].trim(), desc, unit };
  });

  return {
    introLines: lines.slice(0, firstVar),
    items,
    trailingLines: lines.slice(lastVar + 1),
  };
}

export function VariableCardsGrid({ parsed }: { parsed: ParsedVariableParagraph }) {
  return (
    <div className="phys-var-section">
      {parsed.introLines.length > 0 && (
        <p className="theory-p">
          <ChemRichText text={parsed.introLines.join("\n")} promoteFractions />
        </p>
      )}
      <div className="phys-var-grid">
        {parsed.items.map((item, idx) => (
          <div key={idx} className="phys-var-card">
            <div className="phys-var-sym">
              <ChemRichText text={item.symbol} />
            </div>
            <div className="phys-var-desc">
              <ChemRichText text={item.desc} />
            </div>
            {item.unit && (
              <div className="phys-var-unit">
                <ChemRichText text={item.unit} />
              </div>
            )}
          </div>
        ))}
      </div>
      {parsed.trailingLines.length > 0 && (
        <p className="theory-p">
          <ChemRichText text={parsed.trailingLines.join("\n")} promoteFractions />
        </p>
      )}
    </div>
  );
}

export function HeroFormulaBlock({ latex, title }: { latex: string; title?: string }) {
  return (
    <div className="phys-hero-formula">
      <div className="phys-hero-badge">
        <Sparkles size={13} strokeWidth={2.5} />
        <span>Ключевая формула</span>
      </div>
      <FormulaBlock latex={latex} />
      {title && (
        <div className="phys-hero-caption">
          <ChemRichText text={title} />
        </div>
      )}
    </div>
  );
}

export function SecondaryFormulaBlock({ latex, title }: { latex: string; title?: string }) {
  return (
    <div className="phys-secondary-formula">
      <FormulaBlock latex={latex} />
      {title && (
        <div className="phys-formula-caption">
          <ChemRichText text={title} />
        </div>
      )}
    </div>
  );
}

const EXAMPLE_HEAD_RE = /^\*\*Пример\s+(\d+)(?:\s*[:.—–-]\s*(.+?))?\*\*$/i;
const STEP_LINE_RE = /^(\d+)\.\s+(.+)$/;

export function parseExampleParagraph(text: string): ParsedExampleParagraph | null {
  const lines = (text || "")
    .split("\n")
    .map((ln) => ln.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  const headMatch = lines[0].match(EXAMPLE_HEAD_RE);
  if (!headMatch) return null;

  const conditionLines: string[] = [];
  const steps: { num: string; text: string }[] = [];
  let inSteps = false;

  for (let i = 1; i < lines.length; i++) {
    const sm = lines[i].match(STEP_LINE_RE);
    if (sm) {
      inSteps = true;
      steps.push({ num: sm[1], text: sm[2] });
    } else if (!inSteps) {
      conditionLines.push(lines[i]);
    } else if (steps.length > 0) {
      steps[steps.length - 1].text += "\n" + lines[i];
    }
  }

  if (steps.length === 0) return null;

  return {
    num: headMatch[1],
    title: (headMatch[2] || "").trim(),
    conditionLines,
    steps,
  };
}

function pluralStepsRu(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} шаг`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} шага`;
  return `${n} шагов`;
}

export function PhysicalExampleCard({ parsed }: { parsed: ParsedExampleParagraph }) {
  const [open, setOpen] = useState(false);
  const hasAnswerStep = parsed.steps.length >= 2;
  const bodySteps = hasAnswerStep ? parsed.steps.slice(0, -1) : parsed.steps;
  const answerStep = hasAnswerStep ? parsed.steps[parsed.steps.length - 1] : null;

  return (
    <div className={`phys-example-card ${open ? "is-open" : ""}`}>
      <div className="phys-example-head">
        <span className="phys-example-pill">Пример {parsed.num}</span>
        {parsed.title && (
          <span className="phys-example-title">
            <ChemRichText text={parsed.title} />
          </span>
        )}
      </div>

      {parsed.conditionLines.length > 0 && (
        <div className="phys-example-given">
          <span className="phys-example-given-lbl">Дано и вопрос:</span>
          <div className="phys-example-given-text">
            <ChemRichText text={parsed.conditionLines.join("\n")} promoteFractions />
          </div>
        </div>
      )}

      <button
        type="button"
        className={`phys-example-toggle ${open ? "is-open" : ""}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span>
          {open
            ? "Скрыть решение"
            : `Попробуй сам · Показать решение (${pluralStepsRu(parsed.steps.length)})`}
        </span>
        {open ? <ChevronUp size={17} strokeWidth={2.5} /> : <ChevronDown size={17} strokeWidth={2.5} />}
      </button>

      {open && (
        <div className="phys-example-solution">
          <div className="phys-steps-list">
            {bodySteps.map((st, idx) => (
              <div key={idx} className="phys-step-row">
                <span className="phys-step-circle">{st.num}</span>
                <div className="phys-step-text">
                  <ChemRichText text={st.text} promoteFractions />
                </div>
              </div>
            ))}
          </div>

          {answerStep && (
            <div className="phys-answer-box">
              <div className="phys-answer-head">
                <CheckCircle2 size={16} strokeWidth={2.6} />
                <span>Ответ (шаг {answerStep.num})</span>
              </div>
              <div className="phys-answer-body">
                <ChemRichText text={answerStep.text} promoteFractions />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function AdaptiveChemTable({
  headers,
  rows,
  title,
}: {
  headers: string[];
  rows: string[][];
  title?: string;
}) {
  return (
    <div className="phys-adaptive-table">
      {title && (
        <div className="phys-table-caption">
          <ChemRichText text={title} />
        </div>
      )}

      {/* Desktop tabular layout (>= 640px) */}
      <div className="chem-table-wrap phys-table-desktop">
        <table className="chem-table">
          <thead>
            <tr>
              {headers.map((h, hIdx) => (
                <th key={hIdx}>
                  <ChemRichText text={h} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rIdx) => (
              <tr key={rIdx}>
                {row.map((cell, cIdx) => (
                  <td key={cIdx}>
                    <ChemRichText text={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile stacked cards (< 640px): zero cutoff */}
      <div className="phys-table-cards">
        {rows.map((row, rIdx) => (
          <div key={rIdx} className="phys-table-card">
            <div className="phys-table-card-title">
              <ChemRichText text={row[0] ?? ""} />
            </div>
            {row.slice(1).map((cell, cOffset) => {
              const hdr = headers[cOffset + 1];
              return (
                <div key={cOffset} className="phys-table-card-row">
                  {hdr && (
                    <span className="phys-table-card-lbl">
                      <ChemRichText text={hdr} />:
                    </span>
                  )}
                  <span className="phys-table-card-val">
                    <ChemRichText text={cell} />
                  </span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
