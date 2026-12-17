// Bidirectional helpers for zero-\ce / zero-$ human-friendly chemistry editing

const ELEMENTS = new Set<string>([
  "H", "He", "Li", "Be", "B", "C", "N", "O", "F", "Ne",
  "Na", "Mg", "Al", "Si", "P", "S", "Cl", "Ar",
  "K", "Ca", "Sc", "Ti", "V", "Cr", "Mn", "Fe", "Co", "Ni", "Cu", "Zn",
  "Ga", "Ge", "As", "Se", "Br", "Kr",
  "Rb", "Sr", "Y", "Zr", "Nb", "Mo", "Tc", "Ru", "Rh", "Pd", "Ag", "Cd",
  "In", "Sn", "Sb", "Te", "I", "Xe",
  "Cs", "Ba", "La", "Ce", "Pr", "Nd", "Pm", "Sm", "Eu", "Gd", "Tb", "Dy",
  "Ho", "Er", "Tm", "Yb", "Lu",
  "Hf", "Ta", "W", "Re", "Os", "Ir", "Pt", "Au", "Hg", "Tl", "Pb", "Bi",
  "Po", "At", "Rn",
  "Fr", "Ra", "Ac", "Th", "Pa", "U", "Np", "Pu", "Am", "Cm", "Bk", "Cf",
  "Es", "Fm", "Md", "No", "Lr",
  "Rf", "Db", "Sg", "Bh", "Hs", "Mt", "Ds", "Rg", "Cn", "Nh", "Fl", "Mc",
  "Lv", "Ts", "Og",
]);

// Non-metals that can form homonuclear polyatomic +1 cations (O2+, H2+, N2+, I2+, etc.)
const POLYATOMIC_POS_NONMETALS = new Set<string>([
  "H", "O", "N", "F", "Cl", "Br", "I",
]);

// Common non-formula abbreviations, acronyms, organic shorthands, and Roman numerals
const NON_FORMULA_BLOCKLIST = new Set<string>([
  "pH", "pOH", "pKa", "pKb", "pKw", "pI",
  "UV", "IR", "NMR", "ESR", "EPR", "XRD", "SEM", "TEM", "AFM", "DFT", "HPLC", "GC", "MS",
  "THF", "DCM", "DMF", "DMSO", "EtOH", "MeOH", "AcOH", "PhH", "Et2O", "EDTA",
  "DNA", "RNA", "mRNA", "tRNA", "rRNA", "ATP", "ADP", "AMP", "GTP", "NAD", "NADH", "NADP", "NADPH", "FAD", "FADH2", "PCR",
  "SN1", "SN2", "E1", "E2", "SE2", "SNi", "E1cb",
  "VSEPR", "IUPAC", "MO", "AO", "HOMO", "LUMO", "SOMO",
  "PDF", "VPS", "APK", "API", "URL", "ID", "OK", "CPU", "GPU", "RAM", "USB", "SSH", "PHP", "IOS", "VIP", "VPN", "UPS", "WHO", "SOS",
  "IS", "IN", "ON", "OF", "UP", "US", "BY", "SO", "PC", "VS", "CS", "PI", "SP",
  "COS", "SIN", "PSI", "PHI", "CHI", "CIS",
  "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII",
  "Ph", "Me", "Et", "Pr", "Bu", "Ac", "Ar", "Bz", "Ts", "Ms", "Tf", "Boc", "Bn", "Py", "Cy", "Nu", "El", "Cat", "Alk", "Hal",
]);

// Valid 2-character formulas made of two 1-letter elements (without digits/charges/arrows)
const VALID_TWO_CHAR_FORMULAS = new Set<string>([
  "HF", "HI", "CO", "NO", "KI", "KF", "KH", "BN", "WC", "VC", "UC", "UN",
]);

// Valid single-element homonuclear molecules with subscript digits (e.g. O2, H2, P4, S8)
const VALID_HOMONUCLEAR = new Set<string>([
  "H2", "N2", "O2", "O3", "F2", "Cl2", "Br2", "I2", "At2",
  "P4", "S2", "S6", "S8", "Se8", "As4", "Sb4", "C60", "C70",
]);

const VALID_STATE_SUFFIXES = new Set<string>([
  "ж", "г", "тв", "т", "р-р", "aq", "s", "l", "g",
]);

const ROMAN_OXIDATION_RE = /^(?:I|II|III|IV|V|VI|VII|VIII|IX|X|0)$/;

const PURE_CHEM_FORBIDDEN_RE =
  /\\(?:frac|dfrac|tfrac|sum|int|iint|oint|sqrt|Delta|begin|end|lim|partial|prod)(?![A-Za-z])/;

const RAW_LATEX_MATH_RE =
  /\\(?:frac|dfrac|tfrac|sum|int|iint|oint|sqrt|Delta|begin|end|lim|partial|prod|alpha|beta|gamma|mu|lambda|theta)(?![A-Za-z])/;

const SUB_TO_ASCII: Record<string, string> = {
  "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4",
  "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9",
};

const SUP_TO_ASCII: Record<string, string> = {
  "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
  "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
  "⁺": "+", "⁻": "-",
};

function extractOuterCeBody(trimmed: string): string | null {
  if (!trimmed.startsWith("\\ce{")) return null;
  let depth = 1;
  for (let i = 4; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "\\" && i + 1 < trimmed.length) {
      i++;
      continue;
    }
    if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return i === trimmed.length - 1 ? trimmed.slice(4, -1) : null;
      }
    }
  }
  return null;
}

function unwrapLatexCommand(input: string, cmd: string): string {
  const needle = `\\${cmd}{`;
  let out = input;
  let guard = 0;
  while (guard++ < 30) {
    const start = out.indexOf(needle);
    if (start === -1) break;
    let depth = 1;
    let end = -1;
    for (let i = start + needle.length; i < out.length; i++) {
      const ch = out[i];
      if (ch === "\\" && i + 1 < out.length) {
        i++;
        continue;
      }
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end === -1) break;
    const inner = out.slice(start + needle.length, end);
    out = out.slice(0, start) + inner + out.slice(end + 1);
  }
  return out;
}

function cleanArrowBracketContent(raw: string): string {
  let s = unwrapLatexCommand(raw, "text");
  s = unwrapLatexCommand(s, "ce");
  s = s.replace(/\^\{\s*\\circ\s*\}/g, "°");
  s = s.replace(/\^\\circ/g, "°");
  s = s.replace(/\\downarrow/g, "↓");
  s = s.replace(/\\uparrow/g, "↑");
  s = s.replace(/\\cdot/g, "·");
  s = s.replace(/\\,/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  return s;
}

function readBracketGroup(str: string, startIdx: number): { content: string; endIdx: number } | null {
  if (str[startIdx] !== "[") return null;
  let braceDepth = 0;
  let bracketDepth = 1;
  for (let i = startIdx + 1; i < str.length; i++) {
    const ch = str[i];
    if (ch === "\\" && i + 1 < str.length) {
      i++;
      continue;
    }
    if (ch === "{") braceDepth++;
    else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
    else if (braceDepth === 0) {
      if (ch === "[") bracketDepth++;
      else if (ch === "]") {
        bracketDepth--;
        if (bracketDepth === 0) {
          return { content: str.slice(startIdx + 1, i), endIdx: i };
        }
      }
    }
  }
  return null;
}

function convertMhchemArrowsToSimple(input: string): string {
  let out = "";
  let i = 0;
  while (i < input.length) {
    let arrow = "";
    let sym = "";
    if (input.startsWith("<=>", i)) {
      arrow = "<=>";
      sym = "⇄";
    } else if (input.startsWith("<->", i)) {
      arrow = "<->";
      sym = "↔";
    } else if (input.startsWith("->", i)) {
      arrow = "->";
      sym = "→";
    } else if (input.startsWith("<-", i)) {
      arrow = "<-";
      sym = "←";
    }

    if (arrow) {
      i += arrow.length;
      let suffix = "";
      // Handle up to 2 optional bracket groups: ->[above][below]
      for (let k = 0; k < 2; k++) {
        if (input[i] === "[") {
          const grp = readBracketGroup(input, i);
          if (grp) {
            suffix += `[${cleanArrowBracketContent(grp.content)}]`;
            i = grp.endIdx + 1;
            continue;
          }
        }
        break;
      }
      out += sym + suffix;
      continue;
    }

    out += input[i];
    i++;
  }
  return out;
}

function convertSimpleArrowsToMhchem(input: string): string {
  let out = "";
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    let mhArrow = "";
    if (ch === "→") mhArrow = "->";
    else if (ch === "⇄" || ch === "⇌") mhArrow = "<=>";
    else if (ch === "↔") mhArrow = "<->";
    else if (ch === "←") mhArrow = "<-";

    if (mhArrow) {
      i++;
      let suffix = "";
      for (let k = 0; k < 2; k++) {
        if (input[i] === "[") {
          const grp = readBracketGroup(input, i);
          if (grp) {
            suffix += `[${grp.content.trim()}]`;
            i = grp.endIdx + 1;
            continue;
          }
        }
        break;
      }
      out += ` ${mhArrow}${suffix} `;
      continue;
    }

    out += ch;
    i++;
  }
  return out;
}

/**
 * Returns true if latex is empty or is a single balanced \ce{...} expression
 * without math-only commands (\frac, \sum, \int, \sqrt, \Delta, \begin, \lim, \partial).
 */
export function isPureChemLatex(latex: string): boolean {
  const trimmed = (latex || "").trim();
  if (!trimmed) return true;
  const body = extractOuterCeBody(trimmed);
  if (body === null) return false;
  if (PURE_CHEM_FORBIDDEN_RE.test(body)) return false;
  return true;
}

/**
 * Converts a pure \ce{...} LaTeX expression into clean human-readable chemistry.
 * Non-pure / mathematical LaTeX is returned untouched.
 */
export function latexFormulaToSimple(latex: string): string {
  if (!isPureChemLatex(latex)) return latex;
  const trimmed = (latex || "").trim();
  if (!trimmed) return "";

  let s = (extractOuterCeBody(trimmed) ?? "").trim();

  // Arrows (with optional [conditions])
  s = convertMhchemArrowsToSimple(s);

  // Unwrap remaining \text{...} (e.g. H2O(\text{ж}) -> H2O(ж))
  s = unwrapLatexCommand(s, "text");

  // Precipitate & gas arrows
  s = s.replace(/\\downarrow/g, "↓");
  s = s.replace(/\\uparrow/g, "↑");
  s = s.replace(/([A-Za-z0-9)\]}])\s+v(?=$|[\s+,;.)])/g, "$1↓");
  s = s.replace(/([A-Za-z0-9)\]}])\s+\^(?=$|[\s+,;.)])/g, "$1↑");

  // Hydrate dots
  s = s.replace(/([A-Za-z0-9)\]}])\s*(?:\\cdot|\*)\s*(?=[0-9A-Za-z([\\])/g, "$1·");
  s = s.replace(/\\cdot/g, "·");

  // Charges: ^{2+} -> ^2+, ^{-} -> ^-
  s = s.replace(/\^\{(\d*[+-])\}/g, "^$1");

  // Pure numeric braced subscripts after atoms/brackets: Fe_{3}O_{4} -> Fe3O4
  s = s.replace(/([A-Za-z)\]])_\{(\d+)\}/g, "$1$2");

  // Clean spacing
  s = s.replace(/\s+([↓↑])/g, "$1");
  s = s.replace(/\s{2,}/g, " ").trim();
  return s;
}

function normalizeUnicodeScriptsAndCharges(raw: string): string {
  // 1. Unicode subscripts ₀..₉ -> 0..9
  let s = raw.replace(/[₀-₉]/g, (ch) => SUB_TO_ASCII[ch] ?? ch);

  // 2. Unicode superscript charges: ²⁺ -> ^{2+}, ⁺ -> ^{+}, ²⁻ -> ^{2-}
  s = s.replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹]*)([⁺⁻])/g, (_, digits: string, sign: string) => {
    const asciiDigits = digits.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (d) => SUP_TO_ASCII[d] ?? d);
    const asciiSign = SUP_TO_ASCII[sign] ?? sign;
    const cleanDigits = asciiDigits === "1" ? "" : asciiDigits;
    return `^{${cleanDigits}${asciiSign}}`;
  });

  // 3. Unbraced ASCII caret charges: ^2+ -> ^{2+}, ^- -> ^{-}
  s = s.replace(/(^|\S)\^(\d*[+-])(?![}])/g, "$1^{$2}");

  // 4. Complex bracket charges without caret: [Cu(NH3)4]2+ -> [Cu(NH3)4]^{2+}
  s = s.replace(/(\])([2-9][+-])(?=$|[\s+,;.)↓↑])/g, "$1^{$2}");

  // 5. Monatomic metal/element positive charges without caret: Fe2+ -> Fe^{2+}, 2Fe3+ -> 2Fe^{3+}
  s = s.replace(
    /(^|[\s+(=])(\d*)([A-Z][a-z]?)([2-7]\+)(?=$|[\s+,;.)↓↑])/g,
    (full, lead: string, coef: string, elem: string, charge: string) => {
      if (ELEMENTS.has(elem) && !POLYATOMIC_POS_NONMETALS.has(elem)) {
        return `${lead}${coef}${elem}^{${charge}}`;
      }
      return full;
    }
  );

  return s;
}

/**
 * Converts clean human-written chemistry into valid \ce{...} LaTeX.
 * Leaves already-\ce or raw math LaTeX untouched.
 */
export function simpleFormulaToLatex(simple: string): string {
  const trimmed = (simple || "").trim();
  if (!trimmed) return "";

  if (trimmed.startsWith("\\ce{") || RAW_LATEX_MATH_RE.test(trimmed)) {
    return trimmed;
  }

  let s = normalizeUnicodeScriptsAndCharges(trimmed);

  // Convert arrows (→, ⇄, ⇌, ↔, ←) with optional [conditions]
  s = convertSimpleArrowsToMhchem(s);

  // Precipitate, gas, hydrate dot
  s = s.replace(/\s*↓/g, " v");
  s = s.replace(/\s*↑/g, " ^");
  s = s.replace(/·/g, "*");

  // Collapse multiple spaces
  s = s.replace(/\s+/g, " ").trim();
  return `\\ce{${s}}`;
}

/**
 * Unwraps inline $\ce{...}$ spans (only pure balanced \ce without math commands)
 * into clean human-readable chemistry. All other $...$ and $$...$$ math spans are preserved untouched.
 */
export function richTextToFriendly(text: string): string {
  if (!text) return "";

  let out = "";
  let i = 0;
  const len = text.length;

  while (i < len) {
    // Preserve $$...$$ display math untouched
    if (text[i] === "$" && text[i + 1] === "$") {
      const end = text.indexOf("$$", i + 2);
      if (end !== -1) {
        out += text.slice(i, end + 2);
        i = end + 2;
        continue;
      }
      out += text.slice(i);
      break;
    }

    // Inline $...$
    if (text[i] === "$") {
      let end = -1;
      for (let j = i + 1; j < len; j++) {
        if (text[j] === "\n") break;
        if (text[j] === "\\" && j + 1 < len) {
          j++;
          continue;
        }
        if (text[j] === "$") {
          end = j;
          break;
        }
      }

      if (end !== -1) {
        const inner = text.slice(i + 1, end);
        const trimmedInner = inner.trim();
        if (trimmedInner.startsWith("\\ce{") && isPureChemLatex(trimmedInner)) {
          out += latexFormulaToSimple(trimmedInner);
        } else {
          out += text.slice(i, end + 1);
        }
        i = end + 1;
        continue;
      }
    }

    out += text[i];
    i++;
  }

  return out;
}

// ==================== Formula Validation for friendlyTextToRich ====================

interface FormulaAnalysis {
  valid: boolean;
  elementCount: number;
  hasDigit: boolean;
  hasCharge: boolean;
  hasBracket: boolean;
  hasHydrate: boolean;
  hasArrow: boolean;
  hasState: boolean;
  normalizedCore: string;
}

/**
 * Validates that a single formula segment (without hydrate dots, charge, state, or arrows)
 * consists strictly of balanced () / [] groups, valid IUPAC element symbols, and optional numeric subscripts.
 */
function parseFormulaPart(
  part: string,
  allowLeadingCoef: boolean
): { valid: boolean; elementCount: number; hasDigit: boolean; hasBracket: boolean } {
  const s = part.replace(/[₀-₉]/g, (c) => SUB_TO_ASCII[c] ?? c);
  if (!s) return { valid: false, elementCount: 0, hasDigit: false, hasBracket: false };

  let i = 0;
  let elementCount = 0;
  let hasDigit = false;
  let hasBracket = false;
  const stack: string[] = [];

  if (allowLeadingCoef) {
    while (i < s.length && s[i] >= "0" && s[i] <= "9") {
      hasDigit = true;
      i++;
    }
    if (i >= s.length) return { valid: false, elementCount: 0, hasDigit: false, hasBracket: false };
  }

  while (i < s.length) {
    const ch = s[i];

    if (ch === "(" || ch === "[") {
      // Reject oxidation-state parentheses like Fe(II), Mn(VII), Cr(VI)
      if (ch === "(") {
        const closePos = s.indexOf(")", i + 1);
        if (closePos !== -1) {
          const inner = s.slice(i + 1, closePos);
          if (ROMAN_OXIDATION_RE.test(inner)) {
            return { valid: false, elementCount: 0, hasDigit: false, hasBracket: false };
          }
        }
      }
      stack.push(ch);
      hasBracket = true;
      i++;
      // Disallow empty brackets () or []
      if (i < s.length && (s[i] === ")" || s[i] === "]")) {
        return { valid: false, elementCount: 0, hasDigit: false, hasBracket: false };
      }
      continue;
    }

    if (ch === ")" || ch === "]") {
      const expected = ch === ")" ? "(" : "[";
      if (stack.length === 0 || stack[stack.length - 1] !== expected) {
        return { valid: false, elementCount: 0, hasDigit: false, hasBracket: false };
      }
      stack.pop();
      i++;
      // Optional subscript digits after closing bracket
      while (i < s.length && s[i] >= "0" && s[i] <= "9") {
        hasDigit = true;
        i++;
      }
      continue;
    }

    if (ch >= "A" && ch <= "Z") {
      // Try 2-letter element first if next char is lowercase a-z
      if (i + 1 < s.length && s[i + 1] >= "a" && s[i + 1] <= "z") {
        const two = s.slice(i, i + 2);
        if (ELEMENTS.has(two)) {
          elementCount++;
          i += 2;
        } else {
          // Next char is lowercase, so a 1-letter element cannot be followed by lowercase
          return { valid: false, elementCount: 0, hasDigit: false, hasBracket: false };
        }
      } else if (ELEMENTS.has(ch)) {
        elementCount++;
        i += 1;
      } else {
        return { valid: false, elementCount: 0, hasDigit: false, hasBracket: false };
      }

      // Optional subscript digits
      while (i < s.length && s[i] >= "0" && s[i] <= "9") {
        hasDigit = true;
        i++;
      }
      continue;
    }

    // Any other character (lowercase outside element, symbols, Cyrillic, etc.) fails
    return { valid: false, elementCount: 0, hasDigit: false, hasBracket: false };
  }

  if (stack.length !== 0 || elementCount === 0) {
    return { valid: false, elementCount: 0, hasDigit: false, hasBracket: false };
  }

  return { valid: true, elementCount, hasDigit, hasBracket };
}

function analyzeChemToken(rawToken: string, allowLeadingCoef: boolean): FormulaAnalysis {
  const invalid: FormulaAnalysis = {
    valid: false,
    elementCount: 0,
    hasDigit: false,
    hasCharge: false,
    hasBracket: false,
    hasHydrate: false,
    hasArrow: false,
    hasState: false,
    normalizedCore: "",
  };

  if (!rawToken) return invalid;

  let s = rawToken;
  let hasArrow = false;
  let hasState = false;
  let hasCharge = false;

  // Strip trailing precipitate/gas arrow
  if (s.endsWith("↓") || s.endsWith("↑")) {
    hasArrow = true;
    s = s.slice(0, -1);
  }

  // Strip trailing state of matter: (ж), (г), (тв), (т), (р-р), (aq), (s), (l), (g)
  const stateMatch = s.match(/\(([^()]+)\)$/);
  if (stateMatch && VALID_STATE_SUFFIXES.has(stateMatch[1])) {
    hasState = true;
    s = s.slice(0, -stateMatch[0].length);
  }

  if (!s) return invalid;

  // Check blocklist before stripping charge/digits on plain token
  const asciiForBlock = s.replace(/[₀-₉]/g, (c) => SUB_TO_ASCII[c] ?? c);
  if (NON_FORMULA_BLOCKLIST.has(asciiForBlock) || NON_FORMULA_BLOCKLIST.has(rawToken)) {
    return invalid;
  }

  // Strip trailing charge
  // 1) Unicode superscript charge: ²⁺, ³⁺, ⁺, ⁻, ²⁻
  const uniSupMatch = s.match(/([⁰¹²³⁴⁵⁶⁷⁸⁹]*[⁺⁻])$/);
  if (uniSupMatch) {
    hasCharge = true;
    s = s.slice(0, -uniSupMatch[0].length);
  } else {
    // 2) Caret charge: ^2+, ^{2+}, ^-, ^4-
    const caretMatch = s.match(/\^(?:\{\d*[+-]\}|\d*[+-])$/);
    if (caretMatch) {
      hasCharge = true;
      s = s.slice(0, -caretMatch[0].length);
    } else {
      // 3) Direct bracket + digit + sign: [Cu(NH3)4]2+
      const brChargeMatch = s.match(/\]([2-9][+-])$/);
      if (brChargeMatch) {
        hasCharge = true;
        s = s.slice(0, -brChargeMatch[1].length);
      } else {
        // 4) Direct monatomic positive charge: Fe2+, Fe3+, Cu2+, Cr3+
        const monoPosMatch = s.match(/^(\d*)([A-Z][a-z]?)([2-7]\+)$/);
        if (
          monoPosMatch &&
          (allowLeadingCoef || monoPosMatch[1] === "") &&
          ELEMENTS.has(monoPosMatch[2]) &&
          !POLYATOMIC_POS_NONMETALS.has(monoPosMatch[2])
        ) {
          hasCharge = true;
          s = monoPosMatch[1] + monoPosMatch[2];
        } else if (s.endsWith("+") || s.endsWith("-")) {
          // 5) Trailing single + or - charge: H+, Cl-, OH-, MnO4-, NH4+, NO3-
          hasCharge = true;
          s = s.slice(0, -1);
        }
      }
    }
  }

  if (!s) return invalid;

  const coreAscii = s.replace(/[₀-₉]/g, (c) => SUB_TO_ASCII[c] ?? c);
  if (NON_FORMULA_BLOCKLIST.has(coreAscii)) {
    return invalid;
  }

  // Split hydrate parts by · or *
  const parts = s.split(/[·*]/);
  const hasHydrate = parts.length > 1;

  let totalElements = 0;
  let anyDigit = false;
  let anyBracket = false;

  for (let idx = 0; idx < parts.length; idx++) {
    const p = parts[idx];
    if (!p) return invalid;
    const res = parseFormulaPart(p, idx > 0 || allowLeadingCoef);
    if (!res.valid) return invalid;
    totalElements += res.elementCount;
    if (res.hasDigit) anyDigit = true;
    if (res.hasBracket) anyBracket = true;
  }

  return {
    valid: true,
    elementCount: totalElements,
    hasDigit: anyDigit,
    hasCharge,
    hasBracket: anyBracket,
    hasHydrate,
    hasArrow,
    hasState,
    normalizedCore: coreAscii,
  };
}

function shouldWrapStandaloneToken(rawToken: string): boolean {
  const info = analyzeChemToken(rawToken, false);
  if (!info.valid) return false;

  // Coordination complex, hydrate, charged ion, gas/precipitate, or phase-tagged formula -> always wrap
  if (info.hasCharge || info.hasHydrate || info.hasArrow || info.hasState) {
    return true;
  }

  // Single element without charge/arrow/state:
  if (info.elementCount === 1) {
    // Only wrap well-known homonuclear molecules like O2, H2, N2, Cl2, P4, S8
    return info.hasDigit && VALID_HOMONUCLEAR.has(info.normalizedCore);
  }

  // 2-element formula of length 2 (two 1-letter elements without digits/brackets)
  if (info.elementCount === 2 && !info.hasDigit && !info.hasBracket && info.normalizedCore.length === 2) {
    return VALID_TWO_CHAR_FORMULAS.has(info.normalizedCore);
  }

  // Multi-element formula (>= 2 elements, e.g. H2SO4, NaOH, HCl, NaCl, Cu(OH)2, K3[Fe(CN)6], CH3COOH)
  return true;
}

function isReactionParticipant(raw: string): { valid: boolean; strong: boolean } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: false, strong: false };
  const info = analyzeChemToken(trimmed, true);
  if (!info.valid) return { valid: false, strong: false };
  const strong =
    info.elementCount >= 2 ||
    info.hasDigit ||
    info.hasCharge ||
    info.hasBracket ||
    info.hasHydrate ||
    info.hasArrow ||
    info.hasState;
  return { valid: true, strong };
}

function isChemicalEquationSide(side: string): { valid: boolean; hasStrong: boolean } {
  const parts = side.split(/\s+\+\s+/);
  if (parts.length === 0) return { valid: false, hasStrong: false };
  let hasStrong = false;
  for (const p of parts) {
    const res = isReactionParticipant(p);
    if (!res.valid) return { valid: false, hasStrong: false };
    if (res.strong) hasStrong = true;
  }
  return { valid: true, hasStrong };
}

// Safari < 16.4 lacks regex lookbehind (?<!...), so we check the preceding character manually.
const CHEM_PREV_FORBIDDEN_RE = /[A-Za-zА-Яа-яЁё0-9_\\]/;

function replaceWithPrevBoundary(
  input: string,
  pattern: RegExp,
  replacer: (match: RegExpExecArray, src: string) => string
): string {
  const re = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`);
  let out = "";
  let cursor = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex = m.index + 1;
      continue;
    }
    const prevChar = m.index > 0 ? input[m.index - 1] : "";
    if (prevChar && CHEM_PREV_FORBIDDEN_RE.test(prevChar)) {
      out += input.slice(cursor, m.index + 1);
      cursor = m.index + 1;
      re.lastIndex = m.index + 1;
      continue;
    }
    out += input.slice(cursor, m.index);
    out += replacer(m, input);
    cursor = m.index + m[0].length;
  }
  out += input.slice(cursor);
  return out;
}

// Candidate token in plain text (starts with Uppercase, [, or (, never ends its core on '(' or '[')
const CHEM_CORE_PART =
  "[A-Z[(](?:[A-Za-z0-9₀-₉()[\\]·*^⁺⁻⁰¹²³⁴⁵⁶⁷⁸⁹+-]*[A-Za-z0-9₀-₉)\\]⁺⁻⁰¹²³⁴⁵⁶⁷⁸⁹+-])?(?:\\((?:ж|г|тв|т|р-р|aq|s|l|g)\\))?[↓↑]?";

const CHEM_CANDIDATE_RE = new RegExp(`(?:${CHEM_CORE_PART})`, "g");

// Inline equation segment around a Unicode reaction arrow
const EQ_PARTICIPANT = `[0-9]*${CHEM_CORE_PART}`;
const INLINE_EQ_RE = new RegExp(
  `(${EQ_PARTICIPANT}(?:\\s+\\+\\s+${EQ_PARTICIPANT})*)\\s*((?:→|⇄|⇌|↔)(?:\\[[^\\]]*\\]){0,2})\\s*(${EQ_PARTICIPANT}(?:\\s+\\+\\s+${EQ_PARTICIPANT})*)`,
  "g"
);

/**
 * Preserves existing $...$ and $$...$$ spans untouched, and automatically wraps
 * recognizable chemical formulas, ions, coordination complexes, hydrates, and
 * inline reaction equations in $\ce{...}$.
 */
export function friendlyTextToRich(text: string): string {
  if (!text) return "";

  const shielded: string[] = [];
  const shield = (raw: string): string => {
    const idx = shielded.length;
    shielded.push(raw);
    return `\uE000SHIELD_${idx}\uE001`;
  };

  // 1. Shield existing $$...$$ and $...$ spans so they are never modified
  let work = text.replace(/\$\$[\s\S]+?\$\$/g, (m) => shield(m));
  work = work.replace(/\$(?!\$)(?:\\.|[^$\n])+?\$/g, (m) => shield(m));

  // 2. Wrap inline chemical equations (e.g. CuSO4 + 2NaOH → Cu(OH)2↓ + Na2SO4)
  work = replaceWithPrevBoundary(work, INLINE_EQ_RE, (m, src) => {
    const [full, lhs, arrow, rhs] = m;
    const afterChar = src[m.index + full.length] ?? "";
    // Do not match if immediately glued to a letter (e.g. Russian word)
    if (afterChar && /[A-Za-zА-Яа-яЁё]/.test(afterChar)) {
      return full;
    }
    const leftCheck = isChemicalEquationSide(lhs);
    const rightCheck = isChemicalEquationSide(rhs);
    if (leftCheck.valid && rightCheck.valid && (leftCheck.hasStrong || rightCheck.hasStrong)) {
      return shield(`$${simpleFormulaToLatex(`${lhs} ${arrow} ${rhs}`)}$`);
    }
    return full;
  });

  // 3. Wrap standalone chemical formulas, ions, complexes, and hydrates
  work = replaceWithPrevBoundary(work, CHEM_CANDIDATE_RE, (m, src) => {
    const match = m[0];
    const offset = m.index;
    let lead = "";
    let trail = "";
    let core = match;

    // Strip trailing markdown asterisks (** or *) that are NOT hydrate dots
    while (core.endsWith("*")) {
      trail = "*" + trail;
      core = core.slice(0, -1);
    }

    // If trailing + or - is immediately followed by a letter or digit (e.g. H-связь, C-H, Cu-соль),
    // treat it as a hyphen/separator rather than an ionic charge.
    const nextChar = src[offset + match.length] ?? "";
    if (!trail && (core.endsWith("-") || core.endsWith("+")) && /[A-Za-zА-Яа-яЁё0-9]/.test(nextChar)) {
      trail = core.slice(-1) + trail;
      core = core.slice(0, -1);
    }

    // Strip wrapping outer parentheses like (H2SO4) -> ( + H2SO4 + ),
    // while preserving real formula groups like (NH4)2SO4!
    while (core.startsWith("(") && core.endsWith(")")) {
      // Check if opening '(' matches the very last ')'
      let depth = 0;
      let matchesEnd = false;
      for (let i = 0; i < core.length; i++) {
        if (core[i] === "(") depth++;
        else if (core[i] === ")") {
          depth--;
          if (depth === 0) {
            matchesEnd = i === core.length - 1;
            break;
          }
        }
      }
      if (matchesEnd) {
        lead += "(";
        trail = ")" + trail;
        core = core.slice(1, -1);
      } else {
        break;
      }
    }

    // Strip unmatched trailing ')' (e.g. "в растворе H2SO4)")
    while (core.endsWith(")")) {
      let openCount = 0;
      let closeCount = 0;
      for (const ch of core) {
        if (ch === "(") openCount++;
        else if (ch === ")") closeCount++;
      }
      if (closeCount > openCount) {
        trail = ")" + trail;
        core = core.slice(0, -1);
      } else {
        break;
      }
    }

    // Strip unmatched leading '(' (e.g. "(H2SO4, ...")
    while (core.startsWith("(")) {
      let openCount = 0;
      let closeCount = 0;
      for (const ch of core) {
        if (ch === "(") openCount++;
        else if (ch === ")") closeCount++;
      }
      if (openCount > closeCount) {
        lead += "(";
        core = core.slice(1);
      } else {
        break;
      }
    }

    // Strip unmatched trailing ']'
    while (core.endsWith("]")) {
      let openCount = 0;
      let closeCount = 0;
      for (const ch of core) {
        if (ch === "[") openCount++;
        else if (ch === "]") closeCount++;
      }
      if (closeCount > openCount) {
        trail = "]" + trail;
        core = core.slice(0, -1);
      } else {
        break;
      }
    }

    // If immediately followed by a letter (without trailing separator), do not partially wrap inside a word
    if (!trail && nextChar && /[A-Za-zА-Яа-яЁё]/.test(nextChar)) {
      return match;
    }

    if (!core || !shouldWrapStandaloneToken(core)) {
      return match;
    }

    return `${lead}$${simpleFormulaToLatex(core)}$${trail}`;
  });

  // 4. Restore shielded math/equation spans
  work = work.replace(/\uE000SHIELD_(\d+)\uE001/g, (_, idxStr: string) => shielded[Number(idxStr)] ?? "");
  return work;
}
