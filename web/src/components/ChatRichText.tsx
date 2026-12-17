import { useEffect, useMemo, useState } from "react";
import { getCachedOpenChemLib, loadOpenChemLib, } from "../utils/openChemLibLoader";
import { ChemRichText } from "./ChemRichText";
import { MoleculeSvg } from "./MoleculeSvg";

interface ChatRichTextProps {
  text: string;
}

export type ChatSegment =
  | { kind: "text"; text: string }
  | { kind: "smiles"; smiles: string; label?: string; raw: string };

function isValidSmiles(
  smiles: string,
  ocl: ReturnType<typeof getCachedOpenChemLib>
): boolean {
  const s = smiles.trim();
  if (!s) return false;
  if (!ocl) return true;
  try {
    return ocl.Molecule.fromSmiles(s).getAllAtoms() > 0;
  } catch {
    return false;
  }
}

function parseSmilesPayload(rawBody: string): { smiles: string; label?: string } {
  const lastPipe = rawBody.lastIndexOf("|");
  const rawSmiles = lastPipe >= 0 ? rawBody.slice(0, lastPipe) : rawBody;
  const smiles = rawSmiles.trim().replace(/^['"`]+|['"`]+$/g, "").trim();
  const label = lastPipe >= 0 ? rawBody.slice(lastPipe + 1).trim() || undefined : undefined;
  return { smiles, label };
}

export function splitSmilesSegments(input: string): ChatSegment[] {
  const out: ChatSegment[] = [];
  let textBuf = "";
  let i = 0;

  const flushText = () => {
    if (textBuf) {
      out.push({ kind: "text", text: textBuf });
      textBuf = "";
    }
  };

  while (i < input.length) {
    // 1. Check fenced ```smiles ... ``` block
    if (input[i] === "`" && input.slice(i, i + 10).toLowerCase().startsWith("```smiles")) {
      const fenceMatch = input.slice(i).match(/^```smiles[ \t]*\r?\n([\s\S]*?)\r?\n```/i);
      if (fenceMatch) {
        flushText();
        const lines = fenceMatch[1]
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        for (const line of lines) {
          const { smiles, label } = parseSmilesPayload(line);
          if (smiles) {
            out.push({ kind: "smiles", smiles, label, raw: line });
          }
        }
        i += fenceMatch[0].length;
        continue;
      }
    }

    // 2. Check [SMILES:...] or `[SMILES:...]` with balanced square brackets
    const startsWithQuotedTag =
      input[i] === "`" && input.slice(i + 1, i + 9).toUpperCase() === "[SMILES:";
    const startsWithTag = input.slice(i, i + 8).toUpperCase() === "[SMILES:";

    if (startsWithQuotedTag || startsWithTag) {
      const tagStart = startsWithQuotedTag ? i + 1 : i;
      let depth = 1;
      let j = tagStart + 8;
      let closingIdx = -1;

      while (j < input.length) {
        const ch = input[j];
        if (ch === "[") {
          depth++;
        } else if (ch === "]") {
          depth--;
          if (depth === 0) {
            closingIdx = j;
            break;
          }
        }
        j++;
      }

      if (closingIdx !== -1) {
        flushText();
        const rawBody = input.slice(tagStart + 8, closingIdx);
        let endIdx = closingIdx + 1;
        if (startsWithQuotedTag && input[endIdx] === "`") {
          endIdx += 1;
        }
        const { smiles, label } = parseSmilesPayload(rawBody);
        out.push({
          kind: "smiles",
          smiles,
          label,
          raw: input.slice(i, endIdx),
        });
        i = endIdx;
        continue;
      }
    }

    textBuf += input[i];
    i++;
  }

  flushText();
  return out;
}

export function ChatRichText({ text }: ChatRichTextProps) {
  const [ocl, setOcl] = useState(() => getCachedOpenChemLib());
  const segments = useMemo(() => (text ? splitSmilesSegments(text) : []), [text]);
  const hasSmiles = segments.some((s) => s.kind === "smiles");

  useEffect(() => {
    if (ocl || !hasSmiles) return;
    let cancelled = false;
    loadOpenChemLib()
      .then((mod) => {
        if (!cancelled) setOcl(mod);
      })
      .catch(() => {
        // ignore transient network errors
      });
    return () => {
      cancelled = true;
    };
  }, [ocl, hasSmiles]);

  if (!text) return null;

  // Group adjacent valid SMILES blocks together into a neat .chat-mol-grid
  const nodes: React.ReactNode[] = [];
  let molBatch: { smiles: string; label?: string }[] = [];

  const flushMols = (keySuffix: string | number) => {
    if (molBatch.length === 0) return;
    const batch = molBatch;
    molBatch = [];
    nodes.push(
      <div key={`mol-grid-${keySuffix}`} className="chat-mol-grid">
        {batch.map((m, i) => (
          <div key={`mol-${i}`} className="chat-mol-card">
            <MoleculeSvg
              smiles={m.smiles}
              name={m.label}
              width={176}
              height={112}
              compact
            />
          </div>
        ))}
      </div>
    );
  };

  segments.forEach((seg, idx) => {
    if (seg.kind === "smiles") {
      if (isValidSmiles(seg.smiles, ocl)) {
        molBatch.push({ smiles: seg.smiles, label: seg.label });
        return;
      }
      flushMols(`pre-${idx}`);
      nodes.push(
        <ChemRichText key={`txt-fb-${idx}`} text={seg.label || seg.raw} />
      );
      return;
    }

    const trimmed = seg.text.trim();
    if (!trimmed) {
      if (molBatch.length === 0) {
        nodes.push(<ChemRichText key={`txt-${idx}`} text={seg.text} />);
      }
      return;
    }

    flushMols(idx);
    nodes.push(<ChemRichText key={`txt-${idx}`} text={trimmed} />);
  });

  flushMols("end");
  return <>{nodes}</>;
}
