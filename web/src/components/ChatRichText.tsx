import { Molecule } from "openchemlib";
import { ChemRichText } from "./ChemRichText";
import { MoleculeSvg } from "./MoleculeSvg";

interface ChatRichTextProps {
  text: string;
}

type Segment =
  | { kind: "text"; text: string }
  | { kind: "smiles"; smiles: string; label?: string; raw: string };

function isValidSmiles(smiles: string): boolean {
  const s = smiles.trim();
  if (!s) return false;
  try {
    return Molecule.fromSmiles(s).getAllAtoms() > 0;
  } catch {
    return false;
  }
}

function splitSmilesSegments(input: string): Segment[] {
  const tokenRe =
    /```smiles\s*\r?\n([\s\S]*?)\r?\n```|\[SMILES:([^\]|]+?)(?:\|([^\]]*))?\]/gi;
  const out: Segment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(input)) !== null) {
    if (match.index > lastIndex) {
      out.push({ kind: "text", text: input.slice(lastIndex, match.index) });
    }

    if (match[1] !== undefined) {
      const lines = match[1]
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      for (const line of lines) {
        const pipeIdx = line.indexOf("|");
        const smiles = (pipeIdx >= 0 ? line.slice(0, pipeIdx) : line).trim();
        const label = pipeIdx >= 0 ? line.slice(pipeIdx + 1).trim() : undefined;
        out.push({ kind: "smiles", smiles, label, raw: line });
      }
    } else {
      const smiles = (match[2] || "").trim();
      const label = match[3] ? match[3].trim() : undefined;
      out.push({ kind: "smiles", smiles, label, raw: match[0] });
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < input.length) {
    out.push({ kind: "text", text: input.slice(lastIndex) });
  }
  return out;
}

export function ChatRichText({ text }: ChatRichTextProps) {
  if (!text) return null;
  const segments = splitSmilesSegments(text);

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
      if (isValidSmiles(seg.smiles)) {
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
      // Allow spaces between SMILES tags to keep grouping intact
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
