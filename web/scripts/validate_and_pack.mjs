import fs from "node:fs";
import path from "node:path";
import katex from "katex";
import "katex/contrib/mhchem";
import { Molecule } from "openchemlib";

const WEB_DIR = path.resolve(import.meta.dirname, "..");
const ROOT_DIR = path.resolve(WEB_DIR, "..");
const MODULES_DIR = path.join(ROOT_DIR, "data", "sirius_modules");
const BLUEPRINT_PATH = path.join(ROOT_DIR, "data", "course_blueprint.json");
const CURRICULUM_PATH = path.join(WEB_DIR, "server_data", "curriculum.json");
const TRAPS_BACKUP_PATH = path.join(MODULES_DIR, "_traps_deck.json");
const BANK_PATH = path.join(MODULES_DIR, "_problem_bank.json");

const TRACK_META = [
  {
    id: "zero_munic",
    shortSuffix: "0→МЭ",
    title: "0 → Муник",
    subtitle: "С самого нуля до победы на муниципальном этапе (8–11 кл)",
    modules: {
      general: 6,
      inorganic: 10,
      analytical: 7,
      physical: 4,
      organic: 15,
      biochem_polymers: 0,
    },
  },
  {
    id: "vsosh_re",
    shortSuffix: "РЭ",
    title: "ВсОШ РЭ",
    subtitle: "От муниципального этапа к победе на регионе (9–11 кл)",
    modules: {
      general: 4,
      inorganic: 22,
      physical: 9,
      organic: 16,
      analytical: 6,
      biochem_polymers: 2,
    },
  },
  {
    id: "vsosh_ze",
    shortSuffix: "ЗЭ",
    title: "ВсОШ ЗЭ",
    subtitle: "Заклютельный этап и туры по выбору",
    modules: {
      general: 0,
      inorganic: 4,
      physical: 4,
      organic: 10,
      analytical: 4,
      biochem_polymers: 4,
    },
  },
  {
    id: "perechnevye_ze",
    shortSuffix: "Всесиб/МОШ",
    title: "Всесиб и МОШ",
    subtitle: "Перечневые олимпиады I уровня (БВИ)",
    modules: {
      general: 0,
      inorganic: 3,
      physical: 3,
      organic: 3,
      analytical: 3,
      biochem_polymers: 3,
    },
  },
];

const SECTION_META = [
  { id: "general", shortName: "Общая база", fullName: "Общая химия (Муник → Рег)" },
  { id: "inorganic", shortName: "Неорганика", fullName: "Неорганическая химия и Химэл" },
  { id: "physical", shortName: "Физхимия", fullName: "Физическая химия" },
  { id: "organic", shortName: "Органика", fullName: "Органическая химия" },
  { id: "analytical", shortName: "Аналитика", fullName: "Аналитика и практур" },
  { id: "biochem_polymers", shortName: "Биохимия", fullName: "Биохимия и полимеры" },
];

let badSmilesCount = 0;
let fixedLatexCount = 0;
let badLatexCount = 0;
let strippedGlyphCount = 0;

function checkSmiles(smiles) {
  if (!smiles || typeof smiles !== "string") return false;
  try {
    const mol = Molecule.fromSmiles(smiles.trim());
    return mol.getAllAtoms() > 0;
  } catch {
    return false;
  }
}

function precleanRichString(str) {
  if (typeof str !== "string") return str;
  let s = str.replace(/\uf0e0/g, " → ").replace(/□/g, "");
  if (s !== str) strippedGlyphCount++;

  s = s.replace(/\\\\([A-Za-z]+)/g, "\\$1");
  s = s.replace(/\\ce\{([^}]*)\}/g, (full, inner) => {
    if (!inner.includes("$")) return full;
    return `\\ce{${inner.replace(/\$/g, "")}}`;
  });
  s = s.replace(/\\text\{((?:[^{}]|\{[^{}]*\})*\^(?:[^{}]|\{[^{}]*\})*)\}/g, "\\ce{$1}");
  s = s.replace(/_\\text\{([^{}]+)\}/g, "_{\\text{$1}}");
  s = s.replace(/\\ce\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g, (_full, inner) => {
    const fixedInner = inner
      .replace(/\s+\^\s*$/g, " \\uparrow")
      .replace(/\s+\^\s*\+/g, " \\uparrow +");
    return `\\ce{${fixedInner}}`;
  });
  return s;
}

function fixMathExpr(expr) {
  let fixed = precleanRichString(expr.trim());
  fixed = fixed.replace(/(^|[^\\])%/g, "$1\\%");
  return fixed;
}

function cleanAndValidateLatex(expr, displayMode, ctx) {
  const fixed = fixMathExpr(expr);
  try {
    katex.renderToString(fixed, { displayMode, throwOnError: true, strict: false });
    if (fixed !== expr.trim()) fixedLatexCount++;
    return fixed;
  } catch (err) {
    badLatexCount++;
    console.warn(`  [KaTeX error @ ${ctx}] ${err.message} :: ${fixed.slice(0, 120)}`);
    return fixed;
  }
}

function sanitizeRichText(str, ctx = "") {
  if (typeof str !== "string") return str;
  let s = precleanRichString(str);
  s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, inner) => `$$${cleanAndValidateLatex(inner, true, ctx)}$$`);
  const shielded = [];
  s = s.replace(/\$\$[\s\S]+?\$\$/g, (m) => {
    const token = `__DISP_${shielded.length}__`;
    shielded.push(m);
    return token;
  });
  s = s.replace(/\$(?!\$)((?:\\.|[^$\n])+?)\$/g, (_, inner) => `$${cleanAndValidateLatex(inner, false, ctx)}$`);
  s = s.replace(/__DISP_(\d+)__/g, (_, i) => shielded[Number(i)]);
  return s;
}

function sanitizeBlocks(blocks, ctx) {
  if (!Array.isArray(blocks)) return [];
  const out = [];
  for (const b of blocks) {
    if (!b || typeof b !== "object") continue;
    const copy = { ...b };
    if (copy.type === "paragraph" && copy.text) {
      copy.text = sanitizeRichText(copy.text, ctx);
    } else if (copy.type === "formula" && copy.latex) {
      const cleaned = copy.latex.replace(/^\$\$|\$\$$/g, "").replace(/^\$|\$$/g, "");
      copy.latex = cleanAndValidateLatex(cleaned, true, ctx);
    } else if (copy.type === "callout") {
      if (copy.title) copy.title = sanitizeRichText(copy.title, ctx);
      if (copy.text) copy.text = sanitizeRichText(copy.text, ctx);
    } else if (copy.type === "table") {
      if (Array.isArray(copy.headers)) copy.headers = copy.headers.map((h) => sanitizeRichText(h, ctx));
      if (Array.isArray(copy.rows)) {
        copy.rows = copy.rows.map((r) => (Array.isArray(r) ? r.map((c) => sanitizeRichText(c, ctx)) : r));
      }
    } else if (copy.type === "molecules" && Array.isArray(copy.items)) {
      const validMols = [];
      for (const m of copy.items) {
        if (checkSmiles(m?.smiles)) {
          validMols.push({
            name: sanitizeRichText(m.name || "", ctx),
            formula: m.formula ? sanitizeRichText(m.formula, ctx) : undefined,
            smiles: m.smiles.trim(),
          });
        } else {
          badSmilesCount++;
          console.warn(`  [Bad SMILES dropped @ ${ctx}] ${m?.smiles}`);
        }
      }
      if (validMols.length === 0) continue;
      copy.items = validMols;
    } else if (copy.type === "reaction_scheme") {
      if (copy.arrowText) copy.arrowText = sanitizeRichText(copy.arrowText, ctx);
      if (copy.conditions) copy.conditions = sanitizeRichText(copy.conditions, ctx);
      const fixPart = (p) => {
        const lbl = sanitizeRichText(p?.label || "", ctx);
        if (p?.smiles && checkSmiles(p.smiles)) {
          return { smiles: p.smiles.trim(), label: lbl };
        }
        if (p?.smiles) {
          badSmilesCount++;
          console.warn(`  [Bad SMILES fallback @ ${ctx}] ${p.smiles}`);
        }
        return { label: lbl };
      };
      copy.reactants = Array.isArray(copy.reactants) ? copy.reactants.map(fixPart) : [];
      copy.products = Array.isArray(copy.products) ? copy.products.map(fixPart) : [];
    }
    out.push(copy);
  }
  return out;
}

function sanitizeChain(chain, ctx) {
  if (!chain || typeof chain !== "object") return chain;
  const out = { ...chain };
  if (Array.isArray(out.nodes)) {
    out.nodes = out.nodes.map((node, nIdx) => {
      const n = { ...node };
      const nCtx = `${ctx}.node[${nIdx}]`;
      if (n.label) n.label = sanitizeRichText(n.label, nCtx);
      if (n.formulaText) n.formulaText = sanitizeRichText(n.formulaText, nCtx);
      if (n.displayAnswer) n.displayAnswer = sanitizeRichText(n.displayAnswer, nCtx);
      if (n.explanation) n.explanation = sanitizeRichText(n.explanation, nCtx);
      if (n.smiles) {
        if (checkSmiles(n.smiles)) {
          n.smiles = n.smiles.trim();
        } else {
          badSmilesCount++;
          console.warn(`  [Bad SMILES in chain node @ ${nCtx}] ${n.smiles}`);
          delete n.smiles;
        }
      }
      if (Array.isArray(n.options)) {
        n.options = n.options.map((opt, oIdx) => {
          const o = { ...opt };
          if (o.label) o.label = sanitizeRichText(o.label, `${nCtx}.opt[${oIdx}]`);
          if (o.smiles) {
            if (checkSmiles(o.smiles)) {
              o.smiles = o.smiles.trim();
            } else {
              badSmilesCount++;
              console.warn(`  [Bad SMILES in chain opt @ ${nCtx}.opt[${oIdx}]] ${o.smiles}`);
              delete o.smiles;
            }
          }
          return o;
        });
      }
      return n;
    });
  }
  if (Array.isArray(out.arrows)) {
    out.arrows = out.arrows.map((arr, aIdx) => {
      const a = { ...arr };
      const aCtx = `${ctx}.arrow[${aIdx}]`;
      if (a.reagent) a.reagent = sanitizeRichText(a.reagent, aCtx);
      if (a.conditions) a.conditions = sanitizeRichText(a.conditions, aCtx);
      if (a.explanation) a.explanation = sanitizeRichText(a.explanation, aCtx);
      if (Array.isArray(a.options)) {
        a.options = a.options.map((o) => sanitizeRichText(o, aCtx));
      }
      return a;
    });
  }
  return out;
}

function sanitizeMultiParts(parts, ctx) {
  if (!Array.isArray(parts)) return parts;
  return parts.map((p, idx) => {
    const out = { ...p };
    const pCtx = `${ctx}.part[${idx}]`;
    if (out.label) out.label = sanitizeRichText(out.label, pCtx);
    if (Array.isArray(out.options)) out.options = out.options.map((o) => sanitizeRichText(o, pCtx));
    if (Array.isArray(out.optionSmiles)) {
      out.optionSmiles = out.optionSmiles.map((sm) => {
        if (!sm) return "";
        if (checkSmiles(sm)) return sm.trim();
        badSmilesCount++;
        console.warn(`  [Bad SMILES cleared in multiPart optionSmiles @ ${pCtx}] ${sm}`);
        return "";
      });
    }
    if (out.explanation) out.explanation = sanitizeRichText(out.explanation, pCtx);
    return out;
  });
}

function sanitizeStep(st, ctx) {
  const s = { ...st };
  s.title = sanitizeRichText(s.title, ctx);
  if (s.sourceNote) s.sourceNote = sanitizeRichText(s.sourceNote, ctx);
  if (s.blocks) s.blocks = sanitizeBlocks(s.blocks, ctx);
  if (s.solutionBlocks) s.solutionBlocks = sanitizeBlocks(s.solutionBlocks, ctx);
  if (Array.isArray(s.subquestions)) s.subquestions = s.subquestions.map((q) => sanitizeRichText(q, ctx));
  if (s.prompt) s.prompt = sanitizeRichText(s.prompt, ctx);
  if (Array.isArray(s.options)) s.options = s.options.map((o) => sanitizeRichText(o, ctx));
  if (Array.isArray(s.optionSmiles)) {
    s.optionSmiles = s.optionSmiles.map((sm) => {
      if (!sm) return "";
      if (checkSmiles(sm)) return sm.trim();
      badSmilesCount++;
      console.warn(`  [Bad SMILES cleared in optionSmiles @ ${ctx}] ${sm}`);
      return "";
    });
  }
  if (s.chain) s.chain = sanitizeChain(s.chain, ctx);
  if (s.multiParts) s.multiParts = sanitizeMultiParts(s.multiParts, ctx);
  if (s.hint) s.hint = sanitizeRichText(s.hint, ctx);
  if (s.explanation) s.explanation = sanitizeRichText(s.explanation, ctx);
  return s;
}

function sanitizeModule(mod) {
  const out = { ...mod };
  const mid = out.id || "mod";
  out.title = sanitizeRichText(out.title, mid);
  out.subtitle = sanitizeRichText(out.subtitle, mid);
  out.steps = (out.steps || []).map((st, idx) => sanitizeStep(st, `${mid}#${idx}`));
  return out;
}

function lessonsCountSum(sections) {
  return sections.reduce(
    (acc, sec) => acc + sec.lessons.reduce((a, l) => a + (l.problemCount || 0), 0),
    0
  );
}

function main() {
  let trapsDeck = [];
  if (fs.existsSync(TRAPS_BACKUP_PATH)) {
    trapsDeck = JSON.parse(fs.readFileSync(TRAPS_BACKUP_PATH, "utf-8"));
  } else if (fs.existsSync(CURRICULUM_PATH)) {
    const prev = JSON.parse(fs.readFileSync(CURRICULUM_PATH, "utf-8"));
    trapsDeck = prev.trapsDeck || [];
    fs.writeFileSync(TRAPS_BACKUP_PATH, JSON.stringify(trapsDeck, null, 2), "utf-8");
  }
  trapsDeck = trapsDeck.map((t) => ({
    ...t,
    trap: sanitizeRichText(t.trap, t.id),
    summary: sanitizeRichText(t.summary, t.id),
  }));

  let problemBank = [];
  if (fs.existsSync(BANK_PATH)) {
    const rawBank = JSON.parse(fs.readFileSync(BANK_PATH, "utf-8"));
    if (Array.isArray(rawBank)) {
      problemBank = rawBank
        .filter((pb) => (pb.exerciseKind ?? pb.step?.exerciseKind) !== "organic_chain")
        .map((pb) => ({
          ...pb,
          title: sanitizeRichText(pb.title, pb.id),
          step: sanitizeStep(pb.step, `bank:${pb.id}`),
        }));
    }
  }
  const chainBankFiles = [
    "_organic_chains_zm.json",
    "_organic_chains_re_1.json",
    "_organic_chains_re_2.json",
    "_organic_chains_ze_1.json",
    "_organic_chains_ze_2.json",
  ];
  for (const cf of chainBankFiles) {
    const cfPath = path.join(MODULES_DIR, cf);
    if (!fs.existsSync(cfPath)) {
      throw new Error(`Missing organic chains bank file: ${cfPath}`);
    }
    const rawChains = JSON.parse(fs.readFileSync(cfPath, "utf-8"));
    if (Array.isArray(rawChains)) {
      for (const pb of rawChains) {
        const cleanStep = sanitizeStep(pb.step, `bank:${pb.id}`);
        const arrowCount = cleanStep?.chain?.arrows?.length ?? pb.stageCount ?? 0;
        problemBank.push({
          ...pb,
          stageCount: arrowCount,
          title: sanitizeRichText(pb.title, pb.id),
          step: cleanStep,
        });
      }
    }
  }

  const bp = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, "utf-8"));
  const tracks = [];
  let loadedModules = 0;

  for (const tr of TRACK_META) {
    const bpTrack = bp.tracks?.[tr.id];
    const bpModules = Object.fromEntries(
      (bpTrack?.by_grade?.all?.modules || []).map((m) => [m.section, m])
    );

    const sections = [];
    for (const sec of SECTION_META) {
      const expectedCount = tr.modules[sec.id] || 0;
      if (expectedCount === 0) continue;

      const lessons = [];
      for (let i = 1; i <= expectedCount; i++) {
        const modFile = path.join(MODULES_DIR, `${tr.id}__${sec.id}__${i}.json`);
        if (!fs.existsSync(modFile)) {
          throw new Error(`Missing module file: ${modFile}`);
        }
        const rawMod = JSON.parse(fs.readFileSync(modFile, "utf-8"));
        const cleanMod = sanitizeModule(rawMod);
        cleanMod.index = i;
        lessons.push(cleanMod);
        loadedModules++;
      }
      const bpMod = bpModules[sec.id] || {};
      sections.push({
        id: sec.id,
        shortName: sec.shortName,
        fullName: sec.fullName,
        headerTitle: `${sec.shortName} ${tr.shortSuffix}`,
        problemCount: bpMod.problem_count || lessons.reduce((a, b) => a + (b.problemCount || 0), 0),
        frequencyPct: bpMod.frequency_pct || 0,
        avgDifficulty: bpMod.avg_difficulty || 3.5,
        lessons,
      });
    }

    tracks.push({
      id: tr.id,
      shortSuffix: tr.shortSuffix,
      title: tr.title,
      subtitle: tr.subtitle,
      totalProblems: bpTrack?.total_problems || lessonsCountSum(sections),
      sections,
    });
  }

  const out = {
    generatedAt: new Date().toISOString(),
    totalValidProblems: bp.total_problems_in_db || 773,
    tracks,
    trapsDeck,
    problemBank,
  };

  const jsonStr = JSON.stringify(out);
  fs.mkdirSync(path.dirname(CURRICULUM_PATH), { recursive: true });
  fs.writeFileSync(CURRICULUM_PATH, jsonStr, "utf-8");

  console.log(
    `Packed ${loadedModules} Sirius modules + ${problemBank.length} bank problems -> ${CURRICULUM_PATH} (${Buffer.byteLength(jsonStr, "utf-8").toLocaleString()} bytes)`
  );
  console.log(
    `Validation report: badSmiles=${badSmilesCount}, fixedLatex=${fixedLatexCount}, badLatex=${badLatexCount}, strippedGlyphs=${strippedGlyphCount}`
  );
}

main();
