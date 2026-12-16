import { Fragment, ReactNode, useEffect, useRef, useState } from "react";
import katex from "katex";
import "katex/contrib/mhchem";

interface ChemRichTextProps {
  text: string;
  className?: string;
  promoteFractions?: boolean;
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

export function FormulaBlock({ latex }: { latex: string }) {
  const cleaned = (latex || "").replace(/^\$\$|\$\$$/g, "").replace(/^\$|\$$/g, "").trim();
  const html = renderLatex(cleaned, true);
  const wrapRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const wrap = wrapRef.current;
    const inner = innerRef.current;
    if (!wrap || !inner) return;

    const measure = () => {
      inner.style.fontSize = "1em";
      const cs = getComputedStyle(wrap);
      const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const available = wrap.clientWidth - padX;
      const needed = inner.scrollWidth;
      const next =
        available > 0 && needed > available
          ? Math.max(0.76, Math.min(1, available / needed))
          : 1;
      inner.style.fontSize = `${next}em`;
      setScale(next);
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [html]);

  return (
    <div className="formula-block" ref={wrapRef}>
      <div
        className="formula-inner"
        ref={innerRef}
        style={{ fontSize: `${scale}em` }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}

interface MathToken {
  display: boolean;
  expr: string;
}

const NUM_UNIT_RE =
  /(\d+(?:[.,]\d+)?)\s+(?=(?:г\/моль|кДж\/моль|Дж\/моль|моль\/л|ммоль\/л|г\/л|кг\/л|кДж\/К|Дж\/К|кДж|Дж|МПа|кПа|Па|ммоль|моль|мг|кг|мл|л|г|°C|К|с|мин|ч|мВ|В|А|нм|бар|атм|Торр|%)(?![А-ЯЁа-яёA-Za-z]))/g;

function renderInlineFormatted(line: string, mathTokens: MathToken[], keyPrefix: string): ReactNode[] {
  const restoreMath = (segment: string, pfx: string): ReactNode[] => {
    const out: ReactNode[] = [];
    const parts = segment.split(/(__MATH_\d+__)/g);
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!p) continue;
      const m = p.match(/^__MATH_(\d+)__$/);
      if (m) {
        const tok = mathTokens[Number(m[1])];
        if (tok) {
          const mathEl = (
            <span
              className={tok.display ? "chem-display-inline" : "chem-inline"}
              dangerouslySetInnerHTML={{ __html: renderLatex(tok.expr, tok.display) }}
            />
          );
          let trail = "";
          if (!tok.display && i + 1 < parts.length && parts[i + 1]) {
            const tm = parts[i + 1].match(/^([)\]}.,;:!?]+)/);
            if (tm) {
              trail = tm[1];
              parts[i + 1] = parts[i + 1].slice(trail.length);
            }
          }
          if (trail) {
            out.push(
              <span key={`${pfx}-m-${i}`} className="chem-nowrap-run">
                {mathEl}
                {trail}
              </span>
            );
          } else {
            out.push(<Fragment key={`${pfx}-m-${i}`}>{mathEl}</Fragment>);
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

export function ChemRichText({ text, className, promoteFractions = false }: ChemRichTextProps) {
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

  const lines = shielded.split(/\n+/);
  if (lines.length === 1) {
    return <span className={className}>{renderInlineFormatted(lines[0], mathTokens, "s0")}</span>;
  }

  return (
    <span className={className ? `rich-multiline ${className}` : "rich-multiline"}>
      {lines.map((line, lIdx) => {
        const trimmed = line.trim();
        if (!trimmed) return null;
        const bulletMatch = trimmed.match(/^[-•]\s+(.*)$/);
        if (bulletMatch) {
          return (
            <span key={lIdx} className="rich-line rich-bullet">
              <span className="rich-bullet-dot" aria-hidden="true">•</span>
              <span>{renderInlineFormatted(bulletMatch[1], mathTokens, `l${lIdx}`)}</span>
            </span>
          );
        }
        return (
          <span key={lIdx} className="rich-line">
            {renderInlineFormatted(trimmed, mathTokens, `l${lIdx}`)}
          </span>
        );
      })}
    </span>
  );
}
