import { Fragment, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp } from "lucide-react";
import "../styles/physical-theory.css";
import { ChemRichText, FormulaBlock } from "./ChemRichText";

export interface VariableItem {
  symbol: string;
  formulaDef?: string;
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

const PHYSICAL_WHY_HOOKS: Record<string, string> = {
  "zero_munic:physical:1":
    "Почему воздушный шарик на морозе сдувается, а оставленный на солнце баллон может разорвать — и как по одному давлению узнать массу и состав газа внутри?",
  "zero_munic:physical:2":
    "Почему при растворении одних солей стакан становится ледяным, а от других обжигает руки — и как предсказать теплоту реакции, даже не проводя её в пробирке?",
  "zero_munic:physical:3":
    "Почему при сжатии аммиачного реактора выход продукта растёт, а добавление аргона в жёсткий сосуд вообще ничего не меняет? Учимся безошибочно смещать равновесие.",
  "zero_munic:physical:4":
    "Почему кусочек натрия вспыхивает в воде мгновенно, а ржавчина на железе растёт годами — и как измельчение или нагрев на 20 °C управляют скоростью реакции?",

  "vsosh_re:physical:1":
    "Почему баллон со сжатым газом опасно оставлять на солнце и как по одной плотности газовой смеси над водой восстановить точный состав до молекул?",
  "vsosh_re:physical:2":
    "Почему один и тот же литр топлива даёт разную теплоту сгорания в двигателе и в калориметре — и как найти энергию одной химической связи по теплотам сгорания?",
  "vsosh_re:physical:3":
    "Почему плутониевые батареи десятилетиями греют космические зонды, а нанопорошок сгорает активнее слитка? Считаем радиоактивные цепочки и энергию поверхности.",
  "vsosh_re:physical:4":
    "Почему пары фосфора и оксидов азота сжимаются не так, как предсказывает простая формула, и когда добавка инертного газа всё-таки сдвигает равновесие?",
  "vsosh_re:physical:5":
    "Почему зимой дороги посыпают солью, а при перегонке смеси спиртов первый конденсат всегда богаче летучим компонентом, чем исходная жидкость?",
  "vsosh_re:physical:6":
    "Почему разбавление уксуса и добавка щёлочи в буфер почти не меняют pH, а слабая примесь способна удержать опасный осадок в растворе?",
  "vsosh_re:physical:7":
    "Почему при нагреве одни реакции затухают, а другие внезапно запускаются только выше температуры инверсии — и как предсказывать сдвиг кипения в вакууме?",
  "vsosh_re:physical:8":
    "Почему период полураспада радионуклида не зависит от массы куска, а светящиеся квантовые точки деградируют с постоянной скоростью до полного исчезновения?",
  "vsosh_re:physical:9":
    "Почему быстрая реакция даёт один продукт на холоде, а при нагреве смесь сама перестраивается в другой — и как по механизму вывести скорость фермента?",
  "vsosh_re:physical:10":
    "Сколько CO₂ способен поглотить цеолит в скафандре или вода мирового океана и почему три порции экстрагента вытягивают в разы больше йода, чем одна большая?",
  "vsosh_re:physical:11":
    "Почему при электролизе смеси солей на электроде выстраивается строгая очередь и куда уходят «пропавшие» электроны при выходе по току ниже 100%?",
  "vsosh_re:physical:12":
    "Почему гипохлорит и соли марганца(VI) самопроизвольно распадаются, а диаграммы Фроста позволяют за 10 секунд увидеть самую устойчивую степень окисления элемента?",

  "vsosh_ze:physical:1":
    "До какой реальной температуры раскаляется адиабатический реактор серной кислоты и хватит ли этого тепла, чтобы полностью испарить воду в котле-утилизаторе?",
  "vsosh_ze:physical:2":
    "Почему нерастворимый хлорид серебра исчезает в аммиаке, а две слаборастворимые молекулы внезапно образуют единый сокристалл с другой растворимостью?",
  "vsosh_ze:physical:3":
    "Почему смесь спирта с водой невозможно разделить перегонкой до чистых 100% при атмосферном давлении и как читать линии фазовых диаграмм правилом рычага?",
  "vsosh_ze:physical:4":
    "Почему в тонких порах силикагеля пар конденсируется раньше точки росы, а маленькие нанокристаллы растворяются заметно лучше крупных?",
  "vsosh_ze:physical:5":
    "Как меняется pH раствора амина при пропускании CO₂ и почему оранжевый раствор дихромата нелинейно меняет окраску при простом разбавлении?",
  "vsosh_ze:physical:6":
    "В какой точный момент выход ценного промежуточного вещества B в цепочке A → B → C максимален и как не ошибиться при облучении фотохрома в кювете?",
  "vsosh_ze:physical:7":
    "Почему при избытке субстрата фермент внезапно тормозит и откуда в газовой цепной реакции берутся «невозможные» полуцелые порядки 1.5?",
  "vsosh_ze:physical:8":
    "Почему углерод восстанавливает одни оксиды уже при 700 °C, а для других бесполезен даже в домне — и где проходят границы устойчивости воды на диаграмме Пурбе?",
  "vsosh_ze:physical:9":
    "Почему даже идеальный холодильник или тепловой двигатель не может иметь КПД выше предела Карно и откуда берётся остаточная энтропия кристалла у абсолютного нуля?",

  "perechnevye_ze:physical:1":
    "Как механоактивация в шаровой мельнице запускает реакции без растворителя и превращает твёрдые порошки в дефектные термоэлектрики?",
  "perechnevye_ze:physical:2":
    "Как метод квазистационарных концентраций Боденштейна распутывает сложную многостадийную кинетику без догадок на глаз?",
  "perechnevye_ze:physical:3":
    "Как фазовые превращения и тонкая подстройка дефектов решётки задают КПД современных термоэлектрических материалов?",
};

export function getPhysicalWhyHook(lessonId: string): string | null {
  return PHYSICAL_WHY_HOOKS[lessonId] || null;
}

function countUnescapedDollars(s: string): number {
  let c = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "$" && (i === 0 || s[i - 1] !== "\\")) c++;
  }
  return c;
}

function extractShortSymbolAndDef(rawDollarSym: string): { symbol: string; formulaDef?: string } {
  const trimmed = rawDollarSym.trim();
  if (!trimmed.startsWith("$") || !trimmed.endsWith("$")) {
    return { symbol: trimmed };
  }
  const inner = trimmed.slice(1, -1).trim();

  // Split at the first '=' outside {...} and outside (...)
  let braceDepth = 0;
  let parenDepth = 0;
  let eqIdx = -1;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === "{" && (i === 0 || inner[i - 1] !== "\\")) braceDepth++;
    else if (ch === "}" && (i === 0 || inner[i - 1] !== "\\")) braceDepth = Math.max(0, braceDepth - 1);
    else if (ch === "(") parenDepth++;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === "=" && braceDepth === 0 && parenDepth === 0) {
      eqIdx = i;
      break;
    }
  }

  if (eqIdx <= 0) {
    return { symbol: trimmed };
  }

  const lhs = inner.slice(0, eqIdx).trim();
  if (!lhs || lhs.length > 36) {
    return { symbol: trimmed };
  }

  return {
    symbol: `$${lhs}$`,
    formulaDef: trimmed,
  };
}

function splitDescAndUnit(rawDesc: string): { desc: string; unit?: string } {
  const trimmed = rawDesc.trim();

  // Case 1: "<name> (<unit>), <extra note>" -> short desc, unit + extra note below
  const commaAfterParen = trimmed.match(/^(.+?)\s*\(([^()]+)\)\s*,\s+(.+)$/);
  if (commaAfterParen) {
    const d = commaAfterParen[1].replace(/[,;:\s]+$/, "").trim();
    const u = commaAfterParen[2].replace(/^в\s+(?=\$|[а-яА-ЯёЁA-Za-z])/, "").trim();
    const extra = commaAfterParen[3].trim();
    if (
      d &&
      countUnescapedDollars(d) % 2 === 0 &&
      countUnescapedDollars(u) % 2 === 0 &&
      countUnescapedDollars(extra) % 2 === 0
    ) {
      return { desc: d, unit: `${u} · ${extra}` };
    }
  }

  // Case 2: trailing "(...)" at end of line
  if (!trimmed.endsWith(")")) return { desc: trimmed };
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

  if (!before || inner.length > 64) return { desc: trimmed };
  if (countUnescapedDollars(before) % 2 !== 0 || countUnescapedDollars(inner) % 2 !== 0) {
    return { desc: trimmed };
  }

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

  const firstVar = varIndices[0];
  const lastVar = varIndices[varIndices.length - 1];
  if (lastVar - firstVar + 1 !== varIndices.length) return null;

  const items: VariableItem[] = varIndices.map((idx) => {
    const m = lines[idx].match(VAR_LINE_RE)!;
    const { symbol, formulaDef } = extractShortSymbolAndDef(m[1]);
    const { desc, unit } = splitDescAndUnit(m[2]);
    return { symbol, formulaDef, desc, unit };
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
              <ChemRichText text={item.desc} allowWrap />
            </div>
            {item.formulaDef && (
              <div className="phys-var-def">
                <ChemRichText text={item.formulaDef} allowWrap />
              </div>
            )}
            {item.unit && (
              <div className="phys-var-unit">
                <ChemRichText text={item.unit} allowWrap />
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
      <div className="phys-hero-badge">Ключевая формула</div>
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
          <span className="phys-example-given-lbl">Дано и вопрос</span>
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
          {open ? "Скрыть решение" : `Показать решение · ${pluralStepsRu(parsed.steps.length)}`}
        </span>
        {open ? <ChevronUp size={16} strokeWidth={2.5} /> : <ChevronDown size={16} strokeWidth={2.5} />}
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
                <CheckCircle2 size={15} strokeWidth={2.5} />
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

function shortHeaderLabel(header: string): string {
  const h = header.trim();
  if (/единиц\w*\s+си/i.test(h)) return "СИ";
  if (/лабораторн/i.test(h)) return "Лаб.";
  if (/^соотношен/i.test(h)) return "";
  return h;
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

      {/* Desktop tabular layout (>= 560px container width) */}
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

      {/* Narrow / mobile single-block rows (< 560px container width): zero cutoff */}
      <div className="phys-table-cards">
        {rows.map((row, rIdx) => (
          <div key={rIdx} className="phys-table-card">
            <span className="phys-table-card-head">
              <ChemRichText text={row[0] ?? ""} />
            </span>
            {row.length > 1 && <span className="phys-table-card-sep">→</span>}
            {row.slice(1).map((cell, cOffset) => {
              const rawHdr = headers[cOffset + 1] || "";
              const lbl = shortHeaderLabel(rawHdr);
              return (
                <Fragment key={cOffset}>
                  {cOffset > 0 && <span className="phys-table-card-sep">·</span>}
                  {lbl && (
                    <span className="phys-table-card-lbl">
                      <ChemRichText text={lbl} />:{" "}
                    </span>
                  )}
                  <span className="phys-table-card-val">
                    <ChemRichText text={cell} allowWrap />
                  </span>
                </Fragment>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
