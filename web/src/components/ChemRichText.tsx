import { Fragment, ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import katex from "katex";
import "katex/contrib/mhchem";

interface ChemRichTextProps {
  text: string;
  className?: string;
  promoteFractions?: boolean;
  allowWrap?: boolean;
}

function renderLatex(expr: string, displayMode: boolean): string {
  try {
    return katex.renderToString(expr.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return expr;
  }
}

function splitByQuad(latex: string): string | null {
  if (/\\\\|\\begin\{/.test(latex)) return null;
  const splitPoints: { start: number; end: number }[] = [];
  let braceDepth = 0;

  for (let i = 0; i < latex.length; i++) {
    const ch = latex[i];
    const escaped = i > 0 && latex[i - 1] === "\\";
    if (ch === "{" && !escaped) braceDepth++;
    else if (ch === "}" && !escaped) braceDepth = Math.max(0, braceDepth - 1);
    else if (braceDepth === 0 && ch === "\\") {
      const rest = latex.slice(i);
      const m = rest.match(/^\\q?quad(?![A-Za-z])/);
      if (m) {
        splitPoints.push({ start: i, end: i + m[0].length });
        i += m[0].length - 1;
      }
    }
  }

  if (splitPoints.length === 0) return null;
  const chunks: string[] = [];
  let prev = 0;
  for (const sp of splitPoints) {
    const part = latex.slice(prev, sp.start).trim();
    if (part) chunks.push(part);
    prev = sp.end;
  }
  const tail = latex.slice(prev).trim();
  if (tail) chunks.push(tail);
  if (chunks.length < 2) return null;
  return `\\begin{gathered}${chunks.join(" \\\\ ")}\\end{gathered}`;
}

function findTopLevelRelations(latex: string): number[] {
  const ops: number[] = [];
  let braceDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;

  const patterns = [
    /^\\rightleftharpoons(?![A-Za-z])/,
    /^\\Longleftrightarrow(?![A-Za-z])/,
    /^\\iff(?![A-Za-z])/,
    /^\\implies(?![A-Za-z])/,
    /^\\Rightarrow(?![A-Za-z])/,
    /^\\approx(?![A-Za-z])/,
    /^\\equiv(?![A-Za-z])/,
    /^\\neq(?![A-Za-z])/,
    /^\\le(?![A-Za-z])/,
    /^\\ge(?![A-Za-z])/,
    /^\\to(?![A-Za-z])/,
  ];

  for (let i = 0; i < latex.length; i++) {
    const ch = latex[i];
    const escaped = i > 0 && latex[i - 1] === "\\";
    if (ch === "{" && !escaped) { braceDepth++; continue; }
    if (ch === "}" && !escaped) { braceDepth = Math.max(0, braceDepth - 1); continue; }
    if (ch === "(" && !escaped) { parenDepth++; continue; }
    if (ch === ")" && !escaped) { parenDepth = Math.max(0, parenDepth - 1); continue; }
    if (ch === "[" && !escaped) { bracketDepth++; continue; }
    if (ch === "]" && !escaped) { bracketDepth = Math.max(0, bracketDepth - 1); continue; }

    if (braceDepth !== 0 || parenDepth !== 0 || bracketDepth !== 0) continue;

    if (ch === "\\" && !escaped) {
      const rest = latex.slice(i);
      const hit = patterns.find((re) => re.test(rest));
      if (hit) {
        ops.push(i);
        i += rest.match(hit)![0].length - 1;
      }
    } else if (ch === "=" && !escaped) {
      const prev = i > 0 ? latex[i - 1] : "";
      const next = i + 1 < latex.length ? latex[i + 1] : "";
      if (prev !== "<" && prev !== ">" && prev !== "!" && prev !== ":" && next !== "=") {
        ops.push(i);
      }
    }
  }
  return ops;
}

function splitEqualityChain(latex: string, targetLines = 2): string | null {
  if (/\\\\|\\begin\{/.test(latex)) return null;
  const ops = findTopLevelRelations(latex);
  if (ops.length < 2) return null;

  const usable = ops.slice(1); // Never split right after the initial LHS variable if avoidable
  if (targetLines === 2) {
    const mid = latex.length * 0.5;
    let best = usable[0];
    let bestDist = Math.abs(best - mid);
    for (const pos of usable) {
      const d = Math.abs(pos - mid);
      if (d < bestDist) {
        best = pos;
        bestDist = d;
      }
    }
    const left = latex.slice(0, best).trim();
    const right = latex.slice(best).trim();
    if (!left || !right) return null;
    return `\\begin{gathered}${left} \\\\ ${right}\\end{gathered}`;
  }

  if (usable.length < 2) return null;
  const p1Target = latex.length * 0.36;
  const p2Target = latex.length * 0.68;
  let b1 = usable[0];
  for (const pos of usable) {
    if (Math.abs(pos - p1Target) < Math.abs(b1 - p1Target)) b1 = pos;
  }
  const rem = usable.filter((p) => p > b1);
  if (rem.length === 0) return null;
  let b2 = rem[0];
  for (const pos of rem) {
    if (Math.abs(pos - p2Target) < Math.abs(b2 - p2Target)) b2 = pos;
  }
  const c1 = latex.slice(0, b1).trim();
  const c2 = latex.slice(b1, b2).trim();
  const c3 = latex.slice(b2).trim();
  if (!c1 || !c2 || !c3) return null;
  return `\\begin{gathered}${c1} \\\\ ${c2} \\\\ ${c3}\\end{gathered}`;
}

export function ResponsiveDisplayMath({
  latex,
  inline = false,
}: {
  latex: string;
  inline?: boolean;
}) {
  const cleaned = useMemo(
    () => (latex || "").replace(/^\$\$|\$\$$/g, "").replace(/^\$|\$$/g, "").trim(),
    [latex]
  );

  const candidates = useMemo(() => {
    const list: string[] = [cleaned];
    const quad = splitByQuad(cleaned);
    if (quad) list.push(quad);
    const eq2 = splitEqualityChain(cleaned, 2);
    if (eq2) list.push(eq2);
    const eq3 = splitEqualityChain(cleaned, 3);
    if (eq3) list.push(eq3);
    return list;
  }, [cleaned]);

  const renderedCandidates = useMemo(
    () => candidates.map((c) => renderLatex(c, true)),
    [candidates]
  );

  const wrapRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ html: string; scale: number }>(() => ({
    html: renderedCandidates[0] || "",
    scale: 1,
  }));

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const inner = innerRef.current;
    if (!wrap || !inner || renderedCandidates.length === 0) return;

    const measure = () => {
      const cs = getComputedStyle(wrap);
      const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const available = wrap.clientWidth - padX;
      if (available <= 0) return;

      let chosenHtml = renderedCandidates[renderedCandidates.length - 1];
      let chosenScale = 1;

      for (const candidateHtml of renderedCandidates) {
        inner.style.fontSize = "1em";
        inner.innerHTML = candidateHtml;
        const katexEl = inner.firstElementChild as HTMLElement | null;
        const needed = Math.max(inner.scrollWidth, katexEl?.scrollWidth ?? 0);
        if (needed <= available + 1) {
          chosenHtml = candidateHtml;
          chosenScale = 1;
          break;
        }
        chosenHtml = candidateHtml;
        chosenScale = Math.max(0.58, Math.min(1, (available - 2) / needed));
      }

      inner.style.fontSize = `${chosenScale}em`;
      setLayout((prev) => {
        if (prev.html === chosenHtml && Math.abs(prev.scale - chosenScale) < 0.005) {
          if (inner.innerHTML !== prev.html) inner.innerHTML = prev.html;
          return prev;
        }
        return { html: chosenHtml, scale: chosenScale };
      });
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [renderedCandidates]);

  if (inline) {
    return (
      <span className="chem-display-inline" ref={wrapRef as React.RefObject<HTMLSpanElement>}>
        <span
          className="formula-inner"
          ref={innerRef as React.RefObject<HTMLSpanElement>}
          style={{ fontSize: `${layout.scale}em` }}
          dangerouslySetInnerHTML={{ __html: layout.html }}
        />
      </span>
    );
  }

  return (
    <div className="formula-block" ref={wrapRef}>
      <div
        className="formula-inner"
        ref={innerRef}
        style={{ fontSize: `${layout.scale}em` }}
        dangerouslySetInnerHTML={{ __html: layout.html }}
      />
    </div>
  );
}

export function FormulaBlock({ latex }: { latex: string }) {
  return <ResponsiveDisplayMath latex={latex} />;
}

interface MathToken {
  display: boolean;
  expr: string;
}

const NUM_UNIT_RE =
  /(\d+(?:[.,]\d+)?)\s+(?=(?:г\/моль|кДж\/моль|Дж\/моль|моль\/л|ммоль\/л|г\/л|кг\/л|кДж\/К|Дж\/К|кДж|Дж|МПа|кПа|Па|ммоль|моль|мг|кг|мл|л|г|°C|К|с|мин|ч|мВ|В|А|нм|бар|атм|Торр|%)(?![А-ЯЁа-яёA-Za-z]))/g;

function renderInlineFormatted(line: string, mathTokens: MathToken[], keyPrefix: string, allowWrap = false): ReactNode[] {
  const restoreMath = (segment: string, pfx: string): ReactNode[] => {
    const out: ReactNode[] = [];
    const parts = segment.split(/(__MATH_\d+__)/g);
    const leads: Record<number, string> = {};
    const trails: Record<number, string> = {};
    const displayExprs: Record<number, string> = {};

    for (let i = 0; i < parts.length; i++) {
      const m = parts[i]?.match(/^__MATH_(\d+)__$/);
      if (!m) continue;
      const tok = mathTokens[Number(m[1])];
      if (!tok) continue;
      if (tok.display) {
        let expr = tok.expr.trim();
        if (i + 1 < parts.length && parts[i + 1]) {
          const pm = parts[i + 1].match(/^([.!?]+)(?=\s|$)/);
          if (pm) {
            expr = `${expr}\\text{${pm[1]}}`;
            parts[i + 1] = parts[i + 1].slice(pm[1].length);
          }
        }
        displayExprs[i] = expr;
        continue;
      }
      if (i > 0 && parts[i - 1]) {
        const lm = parts[i - 1].match(/([(\[]+)$/);
        if (lm) {
          leads[i] = lm[1];
          parts[i - 1] = parts[i - 1].slice(0, parts[i - 1].length - lm[1].length);
        }
      }
      if (i + 1 < parts.length && parts[i + 1]) {
        const tm = parts[i + 1].match(/^([)\]}.,;:!?]+)/);
        if (tm) {
          trails[i] = tm[1];
          parts[i + 1] = parts[i + 1].slice(tm[1].length);
        }
      }
    }

    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!p) continue;
      const m = p.match(/^__MATH_(\d+)__$/);
      if (m) {
        const tok = mathTokens[Number(m[1])];
        if (tok) {
          if (tok.display) {
            out.push(<ResponsiveDisplayMath key={`${pfx}-m-${i}`} latex={displayExprs[i] ?? tok.expr} inline />);
            continue;
          }
          const mathEl = (
            <span
              className="chem-inline"
              dangerouslySetInnerHTML={{ __html: renderLatex(tok.expr, false) }}
            />
          );
          const lead = leads[i] || "";
          const trail = trails[i] || "";
          if (!allowWrap && tok.expr.length <= 32 && (lead || trail)) {
            out.push(
              <span key={`${pfx}-m-${i}`} className="chem-nowrap-run">
                {lead}
                {mathEl}
                {trail}
              </span>
            );
          } else if (!allowWrap && tok.expr.length <= 32) {
            out.push(
              <span key={`${pfx}-m-${i}`} className="chem-nowrap-run">
                {mathEl}
              </span>
            );
          } else {
            out.push(
              <Fragment key={`${pfx}-m-${i}`}>
                {lead}
                {mathEl}
                {trail}
              </Fragment>
            );
          }
          continue;
        }
      }
      out.push(<Fragment key={`${pfx}-t-${i}`}>{p}</Fragment>);
    }
    return out;
  };

  // Format **bold** and *italic* safely after math tokens are shielded
  const nodes: ReactNode[] = [];
  const mdRe = /(\*\*[^*]+\*\*|\*[^*\n]+?\*)/g;
  const chunks = line.split(mdRe);
  chunks.forEach((chunk, i) => {
    if (!chunk) return;
    if (chunk.startsWith("**") && chunk.endsWith("**") && chunk.length > 4) {
      nodes.push(<strong key={`${keyPrefix}-b-${i}`}>{restoreMath(chunk.slice(2, -2), `${keyPrefix}-bi-${i}`)}</strong>);
    } else if (chunk.startsWith("*") && chunk.endsWith("*") && chunk.length > 2) {
      nodes.push(<em key={`${keyPrefix}-e-${i}`}>{restoreMath(chunk.slice(1, -1), `${keyPrefix}-ei-${i}`)}</em>);
    } else {
      nodes.push(...restoreMath(chunk, `${keyPrefix}-r-${i}`));
    }
  });
  return nodes;
}

export function ChemRichText({
  text,
  className,
  promoteFractions = false,
  allowWrap = false,
}: ChemRichTextProps) {
  if (!text) return null;

  // 1. Shield $$...$$ and $...$ math expressions so inner * (like NH3*H2O) never collide with italic parsing
  const mathTokens: MathToken[] = [];
  let shielded = text.replace(/\$\$([\s\S]+?)\$\$/g, (_, inner: string) => {
    const idx = mathTokens.length;
    mathTokens.push({ display: true, expr: inner });
    return `__MATH_${idx}__`;
  });
  shielded = shielded.replace(/\$(?!\$)((?:\\.|[^$\n])+?)\$/g, (_, inner: string) => {
    const idx = mathTokens.length;
    const isLargeFrac =
      promoteFractions && /\\d?frac\b/.test(inner) && (inner.includes("=") || inner.length > 42);
    mathTokens.push({ display: isLargeFrac, expr: inner });
    return `__MATH_${idx}__`;
  });

  // Glue numbers with trailing units via non-breaking space so units do not wrap onto a new line
  shielded = shielded.replace(NUM_UNIT_RE, "$1\u00A0");

  // Break inline numbered runs like "...моль. 2. Найдём..." cleanly onto new lines (only after sentence punctuation)
  shielded = shielded.replace(/([.!?:;»”)])\s+(?=(?:[2-9]|\d{2})\.\s+(?:\*\*)?[А-ЯЁA-Z])/g, "$1\n");

  const wrapCls = allowWrap ? "chem-allow-wrap" : "";
  const lines = shielded.split(/\n+/);
  if (lines.length === 1) {
    const cls = [className, wrapCls].filter(Boolean).join(" ") || undefined;
    return <span className={cls}>{renderInlineFormatted(lines[0], mathTokens, "s0", allowWrap)}</span>;
  }

  return (
    <span className={["rich-multiline", className, wrapCls].filter(Boolean).join(" ")}>
      {lines.map((line, lIdx) => {
        const trimmed = line.trim();
        if (!trimmed) return null;
        const bulletMatch = trimmed.match(/^[-•]\s+(.*)$/);
        if (bulletMatch) {
          return (
            <span key={lIdx} className="rich-line rich-bullet">
              <span className="rich-bullet-dot" aria-hidden="true">•</span>
              <span>{renderInlineFormatted(bulletMatch[1], mathTokens, `l${lIdx}`, allowWrap)}</span>
            </span>
          );
        }
        return (
          <span key={lIdx} className="rich-line">
            {renderInlineFormatted(trimmed, mathTokens, `l${lIdx}`, allowWrap)}
          </span>
        );
      })}
    </span>
  );
}
