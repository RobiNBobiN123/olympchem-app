import fs from "node:fs";
import path from "node:path";
import katex from "katex";
import "katex/contrib/mhchem";

const WEB_DIR = path.resolve(import.meta.dirname, "..");
const REAL_PATH = path.join(WEB_DIR, "server_data", "real_problems.json");

let formulaCount = 0;
let formulaFallbackCount = 0;
let inlineKatexCount = 0;
let inlineUnwrappedCount = 0;
let remainingBadLatex = 0;

function unwrapLatexFallback(expr) {
  let plain = expr.trim();
  const ceMatch = plain.match(/^\\ce\{([\s\S]*)\}$/);
  if (ceMatch) {
    plain = ceMatch[1];
  }
  plain = plain
    .replace(/\\mathbf\{([^{}]+)\}/g, "$1")
    .replace(/\{([^{}]+)\}/g, "$1")
    .replace(/<=>/g, " ⇄ ")
    .replace(/->/g, " → ")
    .replace(/\*/g, "·");
  return plain;
}

function sanitizeInlineText(text, ctx) {
  if (typeof text !== "string" || !text.includes("$")) return text;
  return text.replace(/\$(?!\$)((?:\\.|[^$\n])+?)\$/g, (full, expr) => {
    inlineKatexCount++;
    try {
      katex.renderToString(expr.trim(), {
        displayMode: false,
        throwOnError: true,
        strict: false,
      });
      return full;
    } catch (err) {
      inlineUnwrappedCount++;
      const fallback = unwrapLatexFallback(expr);
      if (fallback.includes("$")) remainingBadLatex++;
      return fallback;
    }
  });
}

function sanitizeBlocks(blocks, ctx) {
  if (!Array.isArray(blocks)) return [];
  return blocks.map((blk, idx) => {
    if (!blk || typeof blk !== "object") return blk;
    if (blk.type === "formula" && typeof blk.latex === "string") {
      formulaCount++;
      try {
        katex.renderToString(blk.latex.trim(), {
          displayMode: true,
          throwOnError: true,
          strict: false,
        });
        // Strip raw helper field to keep real_problems.json compact
        return { type: "formula", latex: blk.latex.trim() };
      } catch {
        formulaFallbackCount++;
        const plain = typeof blk.raw === "string" ? blk.raw : unwrapLatexFallback(blk.latex);
        return { type: "paragraph", text: plain };
      }
    }
    if (blk.type === "paragraph" && typeof blk.text === "string") {
      return { ...blk, text: sanitizeInlineText(blk.text, `${ctx}#${idx}`) };
    }
    return blk;
  });
}

function main() {
  if (!fs.existsSync(REAL_PATH)) {
    throw new Error(`Missing ${REAL_PATH}`);
  }
  const dataset = JSON.parse(fs.readFileSync(REAL_PATH, "utf8"));
  if (!dataset || !Array.isArray(dataset.problems)) {
    throw new Error("Invalid real_problems.json format");
  }

  let totalStmtBlocks = 0;
  let totalSolBlocks = 0;
  let totalSubq = 0;
  let totalFootnotes = 0;

  for (const pb of dataset.problems) {
    pb.statementBlocks = sanitizeBlocks(pb.statementBlocks, `stmt:${pb.id}`);
    pb.solutionBlocks = sanitizeBlocks(pb.solutionBlocks, `sol:${pb.id}`);
    pb.subquestions = Array.isArray(pb.subquestions)
      ? pb.subquestions.map((q, idx) => sanitizeInlineText(q, `subq:${pb.id}#${idx}`))
      : [];
    pb.footnotes = Array.isArray(pb.footnotes)
      ? pb.footnotes.map((fn, idx) => sanitizeInlineText(fn, `fn:${pb.id}#${idx}`))
      : [];
    if (pb.summaryRu) pb.summaryRu = sanitizeInlineText(pb.summaryRu, `sum:${pb.id}`);
    if (pb.commonTraps) pb.commonTraps = sanitizeInlineText(pb.commonTraps, `trap:${pb.id}`);

    totalStmtBlocks += pb.statementBlocks.length;
    totalSolBlocks += pb.solutionBlocks.length;
    totalSubq += pb.subquestions.length;
    totalFootnotes += pb.footnotes.length;
  }

  // Final strict pass across all formula blocks and inline $...$
  for (const pb of dataset.problems) {
    for (const blk of [...pb.statementBlocks, ...pb.solutionBlocks]) {
      if (blk.type === "formula") {
        try {
          katex.renderToString(blk.latex, { displayMode: true, throwOnError: true, strict: false });
        } catch {
          remainingBadLatex++;
        }
      } else if (blk.type === "paragraph" && blk.text.includes("$")) {
        blk.text.replace(/\$(?!\$)((?:\\.|[^$\n])+?)\$/g, (_, expr) => {
          try {
            katex.renderToString(expr.trim(), { displayMode: false, throwOnError: true, strict: false });
          } catch {
            remainingBadLatex++;
          }
          return _;
        });
      }
    }
  }

  fs.writeFileSync(REAL_PATH, JSON.stringify(dataset), "utf8");
  const sizeMb = (fs.statSync(REAL_PATH).size / (1024 * 1024)).toFixed(2);
  console.log(
    `Validated ${dataset.problems.length} real problems -> ${REAL_PATH} (${sizeMb} MB) | ` +
      `stmtBlocks=${totalStmtBlocks}, solBlocks=${totalSolBlocks}, subq=${totalSubq}, footnotes=${totalFootnotes} | ` +
      `formulas=${formulaCount} (fallback=${formulaFallbackCount}), inlineKatex=${inlineKatexCount} (unwrapped=${inlineUnwrappedCount}), badLatex=${remainingBadLatex}`
  );
  if (remainingBadLatex > 0) {
    process.exitCode = 1;
  }
}

main();
