#!/usr/bin/env python3
"""Export 773 valid real olympiad problems from data/olymp_chem.sqlite
into web/public/data/real_problems.json formatted as structured Sirius blocks
(TheoryBlock[], subquestions[], footnotes[], solutionAuthor, solutionBlocks[]).

Read-only against SQLite; never modifies database schema or contents.
"""

from __future__ import annotations

import json
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DB_PATH = ROOT_DIR / "data" / "olymp_chem.sqlite"
OUT_PATH = ROOT_DIR / "web" / "server_data" / "real_problems.json"

# Windows Symbol-font Private Use Area mappings observed across the 773 PDFs
PUA_CHAR_MAP: dict[int, str] = {
    0xF02B: "+",
    0xF02D: "−",
    0xF02A: "*",
    0xF03D: "=",
    0xF044: "Δ",
    0xF061: "α",
    0xF062: "β",
    0xF063: "χ",
    0xF064: "δ",
    0xF065: "ε",
    0xF067: "γ",
    0xF068: "η",
    0xF06A: "φ",
    0xF06C: "λ",
    0xF06D: "μ",
    0xF06E: "ν",
    0xF06F: "°",
    0xF070: "π",
    0xF072: "ρ",
    0xF073: "σ",
    0xF074: "τ",
    0xF077: "ω",
    0xF0A3: "≤",
    0xF0A5: "∞",
    0xF0AC: "←",
    0xF0AD: "↑",
    0xF0AE: "→",
    0xF0AF: "↓",
    0xF0B0: "°",
    0xF0B1: "±",
    0xF0B3: "≥",
    0xF0B7: "·",
    0xF0B8: "÷",
    0xF0B9: "≠",
    0xF0BB: "≈",
    0xF0BE: "",
    0xF0D7: "·",
    0xF0DE: "⇒",
    0xF0E0: " → ",
}

SUPERSCRIPT_DIGITS = str.maketrans("0123456789", "⁰¹²³⁴⁵⁶⁷⁸⁹")

HEADER_LINE_PATTERNS = [
    re.compile(r"^\s*©\s*ЦПМК.*$", re.IGNORECASE),
    re.compile(r"^\s*ВсОШ по химии.*$", re.IGNORECASE),
    re.compile(r"^\s*Всероссийская олимпиада школьников по химии.*$", re.IGNORECASE),
    re.compile(r"^\s*\d{4}\s*[–—-]\s*\d{4}\s+учебный год\s*$", re.IGNORECASE),
    re.compile(
        r"^\s*(?:Задания|Решения)\s+(?:задач\s+)?(?:теоретического|практического|экспериментального)\s+тура.*$",
        re.IGNORECASE,
    ),
    re.compile(r"^\s*\d+-я\s+Всесибирская открытая олимпиада школьников.*$", re.IGNORECASE),
    re.compile(r"^\s*Московская олимпиада школьников по химии.*$", re.IGNORECASE),
    re.compile(r"^\s*(?:Региональный|Заключительный)\s+этап\s*$", re.IGNORECASE),
    re.compile(r"^\s*Страница\s+\d+(?:\s+из\s+\d+)?\s*$", re.IGNORECASE),
]

QUESTIONS_HEADER_RE = re.compile(
    r"^\s*(?:Вопросы(?:\s+к\s+задаче)?|Задания(?:\s+к\s+задаче)?|Вопросы\s+и\s+задания)\s*:?\s*$",
    re.IGNORECASE,
)

NUMBERED_ITEM_RE = re.compile(r"^\s*(\d{1,2})([.)])\s+(.*\S)\s*$")
FOOTNOTE_LINE_RE = re.compile(r"^\s*(\d{1,2})\s+([А-ЯЁA-Z«\"„(].+)\s*$")
AUTHOR_LINE_RE = re.compile(r"^\s*\((?:автор[ы]?|составител[ьи])\s*[:\s]\s*(.+?)\)\s*:?\s*$", re.IGNORECASE)

KNOWN_CHEM_ELEMENTS = (
    "He|Li|Be|Ne|Na|Mg|Al|Si|Cl|Ar|Ca|Sc|Ti|Cr|Mn|Fe|Co|Ni|Cu|Zn|Ga|Ge|As|Se|Br|Kr|"
    "Rb|Sr|Zr|Nb|Mo|Tc|Ru|Rh|Pd|Ag|Cd|In|Sn|Sb|Te|Xe|Cs|Ba|La|Ce|Pr|Nd|Sm|Eu|Gd|Tb|"
    "Dy|Ho|Er|Tm|Yb|Lu|Hf|Ta|Re|Os|Ir|Pt|Au|Hg|Tl|Pb|Bi|Po|At|Rn|Fr|Ra|Ac|Th|Pa|U|Np|Pu|"
    "H|B|C|N|O|F|P|S|K|V|Y|I|W"
)

# Inline chemical formula with explicit stoichiometry/groups/hydrates/charges
INLINE_CHEM_RE = re.compile(
    rf"(?<![A-Za-zА-ЯЁа-яё0-9_])"
    rf"((?:[A-Z][a-z]?(?:\d+|\((?:[A-Za-z0-9]+)\)\d*)|\((?:[A-Za-z0-9]+)\)\d+)"
    rf"(?:[A-Z][a-z]?\d*|\((?:[A-Za-z0-9]+)\)\d*)*"
    rf"(?:[·*](?:[xmn]|\d+)?H2O)?)"
    rf"(?![A-Za-zА-ЯЁа-яё0-9])"
)

# Unknown indexed substance symbols like X1, X2, A1, Х1 (Cyrillic Х or Latin X)
INDEXED_UNKNOWN_RE = re.compile(r"(?<![A-Za-zА-ЯЁа-яё0-9])([A-ZАВЕКМНОРСТХ])(\d{1,2})(?![A-Za-zА-ЯЁа-яё0-9])")

CYR_TO_LAT_LABEL = {
    "А": "A",
    "В": "B",
    "Е": "E",
    "К": "K",
    "М": "M",
    "Н": "H",
    "О": "O",
    "Р": "P",
    "С": "C",
    "Т": "T",
    "Х": "X",
}

# Weighted keyword patterns for the 8 Inorganic periodic groups.
INORGANIC_GROUP_RULES: list[tuple[str, re.Pattern[str], re.Pattern[str]]] = [
    (
        "complexes_solid",
        re.compile(
            r"(комплексн|координацион|кристаллическ|реш[её]тк|элементарн\w+\s+ячейк|"
            r"шпинел|перовскит|лиганд|хелат|эдта|изомер\w*\s+комплекс|вернеровск|гексациано)",
            re.IGNORECASE,
        ),
        re.compile(r"\[(?:Fe|Co|Ni|Cu|Cr|Pt|Pd|Ag|Zn|Al)\([^\]]+\)\]"),
    ),
    (
        "d_heavy_metals",
        re.compile(
            r"(платин|рутени|роди[йяею]|паллади|осми[йяею]|ириди|золот|серебр|ртут|вольфрам|"
            r"молибден|рени[йяею]|циркони|гафни|ниоби|тантал|лантан|лантаноид|уран|тори[йяею]|"
            r"платиноид|киновар|каломел|сулем)",
            re.IGNORECASE,
        ),
        re.compile(
            r"(?<![A-Za-z])(?:Pt|Pd|Ru|Rh|Os|Ir|Au|Ag|Hg|W|Mo|Re|Zr|Hf|Nb|Ta|La|Ce|U|Th)(?![a-z])"
        ),
    ),
    (
        "d_3d_metals",
        re.compile(
            r"(желез|ферр|марган|хром|бихромат|дихромат|перманганат|манганат|медь|медн|купр|"
            r"цинк|никел|кобальт|титан|ванади|сканди|родонит|родохрозит|купорос|пиролюзит|"
            r"малахит|гематит|магнетит|сидерит)",
            re.IGNORECASE,
        ),
        re.compile(r"(?<![A-Za-z])(?:Fe|Mn|Cr|Cu|Zn|Ni|Co|Ti|V|Sc)(?![a-z])"),
    ),
    (
        "halogens",
        re.compile(
            r"(фтор|хлор|бром|иод|йод|галоген|перхлорат|хлорат|гипохлорит|хлорит|"
            r"иодат|перйодат|бромат|межгалоген|фторид|хлорид\s+(?:фосфора|серы|иода)|"
            r"ксенон|криптон|благородн\w+\s+газ|бертолетов)",
            re.IGNORECASE,
        ),
        re.compile(
            r"(?<![A-Za-z])(?:F2|Cl2|Br2|I2|HF|HCl|HBr|HI|HClO\d*|KClO\d*|NaClO|XeF\d*|XeO\d*|ICl\d*|BrF\d*)(?![a-z])"
        ),
    ),
    (
        "chalcogens",
        re.compile(
            r"(сер[ауеы]|серн|сернист|сульфат|сульфид|сульфит|тиосульфат|тионат|персульфат|"
            r"олеум|селен|теллур|озон|пероксид\s+водорода|пирит|колчедан|халькоген|олеин.*серн)",
            re.IGNORECASE,
        ),
        re.compile(
            r"(?<![A-Za-z])(?:H2S|SO2|SO3|H2SO4|Na2S2O3|S2O8|S2O3|H2O2|O3|Se|Te|FeS2)(?![a-z])"
        ),
    ),
    (
        "pnictogens",
        re.compile(
            r"(азот|аммиак|аммони|нитрат|нитрит|азотн|азотист|гидразин|гидроксиламин|азид|"
            r"фосфор|фосфат|фосфит|гипофосфит|фосфин|мышьяк|арсен|сурьм|стиб|висмут|пниктоген|царск\w+\s+водк)",
            re.IGNORECASE,
        ),
        re.compile(
            r"(?<![A-Za-z])(?:NH3|NH4|HNO3|HNO2|N2O\d*|NO2|N2H4|NH2OH|HN3|P4|P2O5|P4O10|PCl\d*|H3PO4|PH3|As|Sb|Bi)(?![a-z])"
        ),
    ),
    (
        "p_group_3_4",
        re.compile(
            r"(бор[ауе]?|боран|борн|бура|алюмини|глиноз[её]м|корунд|боксит|галли|инди[йяею]|талли|"
            r"углерод|карбид|карбонат|кремни|силикат|силан|германи|олов|свинец|свинц|сурик|глет|галенит)",
            re.IGNORECASE,
        ),
        re.compile(
            r"(?<![A-Za-z])(?:B2O3|NaBH4|H3BO3|BF3|Al|Ga|In|Tl|Si|SiO2|Ge|Sn|Pb|Pb3O4|PbO2|CaC2)(?![a-z])"
        ),
    ),
    (
        "s_elements",
        re.compile(
            r"(лити[йяею]|натри[йяею]|кали[йяею]|рубиди|цези|берилли|магни[йяею]|кальци|стронци|"
            r"бари[йяею]|доломит|извест|мел|гипс|щелочн\w+\s+метал|щёлоч|гидрид|надпероксид|супероксид|сода|поташ)",
            re.IGNORECASE,
        ),
        re.compile(
            r"(?<![A-Za-z])(?:Li|Na|K|Rb|Cs|Be|Mg|Ca|Sr|Ba|KO2|Na2O2|CaH2|LiAlH4)(?![a-z])"
        ),
    ),
]


def decode_symbol_glyphs(text: str | None) -> str:
    if not text:
        return ""
    s = text.replace("\r\n", "\n").replace("\r", "\n")
    out_chars: list[str] = []
    for ch in s:
        code = ord(ch)
        if code in PUA_CHAR_MAP:
            out_chars.append(PUA_CHAR_MAP[code])
        elif 0xE000 <= code <= 0xF8FF:
            # Drop Word Equation Editor bracket fragments / unknown PUA glyphs cleanly
            continue
        elif code < 32 and ch not in "\n\t":
            continue
        elif ch == "□":
            continue
        else:
            out_chars.append(ch)
    s = "".join(out_chars)
    # Fix degree glyph typo like 350°С (Cyrillic С) or bare 
    s = re.sub(r"(\d)\s*°\s*[СC]", r"\1 °C", s)
    # Fix Cyrillic lookalike letters typed inside Latin/mixed chemical formulas (e.g. СaSO4, СO2, Сa(ОН)2)
    homoglyph_map = str.maketrans("АВСЕНКМОРТХаеорсух", "ABCEHKMOPTXaeopcyx")
    s = re.sub(
        r"(?<![А-ЯЁа-яёA-Za-z0-9])([АВЕКМНОРСТХаеорсухA-Za-z0-9()·]+)(?![А-ЯЁа-яёA-Za-z0-9])",
        lambda m: (
            m.group(1).translate(homoglyph_map)
            if (re.search(r"[АВЕКМНОРСТХ]", m.group(1)) and re.search(r"[A-Za-z]", m.group(1)))
            else m.group(1)
        ),
        s,
    )
    # Replace literal $ in raw PDF text so ChemRichText doesn't open unintended math spans
    s = s.replace("$", "＄")
    return s


def strip_pdf_chrome(text: str) -> list[str]:
    raw_lines = text.split("\n")
    filtered: list[str] = []
    for idx, line in enumerate(raw_lines):
        stripped = line.strip()
        if any(pat.match(stripped) for pat in HEADER_LINE_PATTERNS):
            if filtered and re.fullmatch(r"\d{1,3}", filtered[-1].strip()):
                filtered.pop()
            continue
        if re.fullmatch(r"\d{1,3}", stripped):
            prev_blank = idx == 0 or not raw_lines[idx - 1].strip()
            next_blank = idx == len(raw_lines) - 1 or not raw_lines[idx + 1].strip()
            if prev_blank and next_blank:
                continue
        filtered.append(line.rstrip())

    # Trim trailing blank lines and trailing isolated page number
    while filtered and not filtered[-1].strip():
        filtered.pop()
    while filtered and re.fullmatch(r"\d{1,3}", filtered[-1].strip()):
        filtered.pop()
        while filtered and not filtered[-1].strip():
            filtered.pop()
    return filtered


def _looks_like_equation_line(line: str) -> bool:
    s = line.strip()
    if not s or len(s) > 135:
        return False
    if not any(op in s for op in (" = ", " → ", " ⇄ ", " ⇌ ")):
        return False
    # Reject sentences with normal Russian words
    cyr_words = re.findall(r"[а-яёА-ЯЁ]{4,}", s)
    if cyr_words:
        return False
    # Reject variable assignments like T = 298 K or ν(H2O) = 0.116
    lhs = re.split(r"\s*(?:=|→|⇄|⇌)\s*", s, maxsplit=1)[0].strip()
    if re.search(rf"\b(?:{KNOWN_CHEM_ELEMENTS})\b|\b(?:{KNOWN_CHEM_ELEMENTS})\d", lhs) and "+" in s:
        return True
    if (" → " in s or " ⇄ " in s or " ⇌ " in s) and re.search(rf"\b(?:{KNOWN_CHEM_ELEMENTS})", s):
        return True
    # Pure stoichiometric reaction without '+' like CaCO3 = CaO + CO2 or A = B
    rhs = re.split(r"\s*(?:=|→|⇄|⇌)\s*", s, maxsplit=1)[1].strip()
    if (
        re.search(rf"(?:{KNOWN_CHEM_ELEMENTS})(?:\d|\(|[A-Z])", lhs)
        and re.search(rf"(?:{KNOWN_CHEM_ELEMENTS})(?:\d|\(|[A-Z])", rhs)
        and not re.search(r"\b\d+\.\d+\b", s)
    ):
        return True
    return False


def _is_list_start(line: str) -> bool:
    s = line.strip()
    return bool(
        re.match(r"^(?:\d{1,2}[.)]|[а-яa-z]\)|[•\-–—])\s+", s)
        or QUESTIONS_HEADER_RE.match(s)
        or re.match(r"^(?:Дано|Ответ|Примечание|Таблица\s*\d*)\s*[:.]?\s*$", s, re.IGNORECASE)
    )


def _join_hyphen_lines(lines: list[str]) -> list[str]:
    joined: list[str] = []
    for line in lines:
        s = re.sub(r"[ \t]{2,}", " ", line.strip())
        if not s:
            joined.append("")
            continue
        if (
            joined
            and joined[-1]
            and re.search(r"[а-яёА-ЯЁa-zA-Z]{2,}-$", joined[-1])
            and re.match(r"^[а-яёa-z]{2,}", s)
            and not _is_list_start(s)
            and not _looks_like_equation_line(s)
        ):
            joined[-1] = joined[-1][:-1] + s
        else:
            joined.append(s)
    return joined


def reflow_prose(lines: list[str]) -> list[str]:
    """Reflow ragged PDF-wrapped lines into clean semantic blocks (paragraphs/items/equations)."""
    lines = _join_hyphen_lines(lines)
    blocks: list[str] = []
    in_quote_block = False

    for line in lines:
        s = line.strip()
        if not s:
            if blocks and blocks[-1] != "":
                blocks.append("")
            in_quote_block = False
            continue

        is_eq = _looks_like_equation_line(s)
        is_list = _is_list_start(s)
        is_quote_start = s[0] in '"«„'
        is_quote_end = s[-1] in '"»”'

        if not blocks or blocks[-1] == "":
            blocks.append(s)
            in_quote_block = is_quote_start and not is_quote_end
            continue

        prev = blocks[-1]
        prev_is_eq = _looks_like_equation_line(prev)

        # Keep distinct blocks separate
        if is_eq or prev_is_eq or is_list:
            blocks.append(s)
            in_quote_block = False
            continue

        # Keep quoted epigraph/inscription together as one block, then break after closing quote
        if is_quote_start and not prev.endswith((",", "—", "-")):
            blocks.append(s)
            in_quote_block = not is_quote_end
            continue

        if in_quote_block:
            blocks[-1] = f"{prev} {s}"
            if is_quote_end:
                in_quote_block = False
            continue

        if prev[-1] in '"»”' and s[0].isupper():
            blocks.append(s)
            continue

        # New paragraph if previous line clearly ended a short heading/paragraph
        if prev[-1] in ".!?:" and len(prev) < 62 and (s[0].isupper() or s[0] in '"«„'):
            blocks.append(s)
            continue

        # Otherwise unwrap PDF line break cleanly
        blocks[-1] = f"{prev} {s}"

    return [b for b in blocks if b]


def extract_title_and_footnotes(
    raw_title: str,
    lesson_title: str,
    problem_num: str,
    pid: int,
    lines: list[str],
) -> tuple[str, list[str], list[str]]:
    """Resolve clean title, remove duplicate heading line, extract bottom footnotes."""
    clean_lines = list(lines)

    # 1. Extract trailing footnote lines at the bottom of the statement
    # Look backwards past trailing blanks; footnotes have `<digit> <Capital letter...>` WITHOUT dot/paren
    footnotes_raw: list[tuple[int, str]] = []
    while clean_lines:
        tail = clean_lines[-1].strip()
        if not tail:
            clean_lines.pop()
            continue
        m = FOOTNOTE_LINE_RE.match(tail)
        if m and int(m.group(1)) <= 9:
            # Ensure it's not a single-line wrapped continuation unless glued already
            footnotes_raw.append((int(m.group(1)), m.group(2).strip()))
            clean_lines.pop()
        else:
            break
    footnotes_raw.reverse()
    footnotes = [f"{str(num).translate(SUPERSCRIPT_DIGITS)} {txt}" for num, txt in footnotes_raw]

    # 2. Clean raw_title and check line 1 of statement for problem title
    title = re.sub(r"[«»\"„”]", "", raw_title).strip()
    if footnotes_raw and title and re.search(r"\d+$", title):
        fnums = {str(n) for n, _ in footnotes_raw}
        m_dig = re.search(r"(\d+)$", title)
        if m_dig and m_dig.group(1) in fnums:
            title = title[: m_dig.start()].strip()

    first_nonempty_idx = next((i for i, ln in enumerate(clean_lines) if ln.strip()), None)
    if first_nonempty_idx is not None:
        line1 = clean_lines[first_nonempty_idx].strip()
        line1_plain = re.sub(r"[«»\"„”]", "", line1).strip()
        line1_no_fn = line1_plain
        if footnotes_raw:
            m_dig = re.search(r"(\d+)$", line1_plain)
            if m_dig and int(m_dig.group(1)) in {n for n, _ in footnotes_raw}:
                line1_no_fn = line1_plain[: m_dig.start()].strip()

        if title and (
            line1_plain.lower() == title.lower() or line1_no_fn.lower() == title.lower()
        ):
            clean_lines.pop(first_nonempty_idx)
        elif not title:
            # Check if line 1 is a short PDF heading (no period/comma, <= 68 chars, followed by capital start)
            next_ln = ""
            for j in range(first_nonempty_idx + 1, len(clean_lines)):
                if clean_lines[j].strip():
                    next_ln = clean_lines[j].strip()
                    break
            is_short_heading = (
                len(line1_no_fn) <= 68
                and not line1_no_fn.endswith((".", ",", ";", "!", "?", ":", "-"))
                and bool(next_ln)
                and (next_ln[0].isupper() or next_ln[0] in '"«„')
            )
            if is_short_heading:
                title = line1_no_fn
                clean_lines.pop(first_nonempty_idx)

    if not title:
        title = lesson_title or (f"Задача №{problem_num}" if problem_num else f"Задача #{pid}")

    return title, footnotes, clean_lines


def extract_subquestions(blocks: list[str]) -> tuple[list[str], list[str]]:
    """Split statement blocks into narrative blocks and numbered subquestions."""
    if not blocks:
        return [], []

    # Case A: explicit header "Вопросы:" / "Задания:"
    hdr_idx = next((i for i, b in enumerate(blocks) if QUESTIONS_HEADER_RE.match(b)), None)
    if hdr_idx is not None:
        narrative = blocks[:hdr_idx]
        tail = blocks[hdr_idx + 1 :]
        subqs = _parse_numbered_subquestions(tail)
        if subqs:
            return narrative, subqs

    # Case B: trailing sequential numbered items (1. ... 2. ... at the end)
    # Walk backwards over contiguous numbered/sub-bulleted tail
    tail_start: int | None = None
    nums: list[int] = []
    i = len(blocks) - 1
    while i >= 0:
        b = blocks[i].strip()
        m = NUMBERED_ITEM_RE.match(b)
        if m:
            nums.append(int(m.group(1)))
            tail_start = i
            i -= 1
            if int(m.group(1)) == 1:
                break
        elif tail_start is not None and re.match(r"^[а-яa-z]\)\s+", b):
            # Sub-item (а), б) belonging to a numbered question
            tail_start = i
            i -= 1
        else:
            break

    nums.reverse()
    if tail_start is not None and len(nums) >= 2 and nums[0] == 1 and nums == list(range(1, len(nums) + 1)):
        # Also drop immediate "Вопросы:" header if it happens to precede
        narrative = blocks[:tail_start]
        if narrative and QUESTIONS_HEADER_RE.match(narrative[-1]):
            narrative = narrative[:-1]
        subqs = _parse_numbered_subquestions(blocks[tail_start:])
        if subqs:
            return narrative, subqs

    return blocks, []


def _parse_numbered_subquestions(tail: list[str]) -> list[str]:
    subqs: list[str] = []
    for item in tail:
        s = item.strip()
        if not s:
            continue
        m = NUMBERED_ITEM_RE.match(s)
        if m:
            subqs.append(m.group(3).strip())
        elif subqs:
            subqs[-1] = f"{subqs[-1]}\n{s}"
    return subqs


def _is_valid_formula_token(tok: str) -> bool:
    # Must contain at least one known element symbol and a digit/hydrate/paren
    if not re.search(r"\d|\(", tok):
        return False
    # Reject things like K1, A2 (1 letter + digit unless H2, O2, N2, F2, P4, S8, I2, B2, C2)
    if re.fullmatch(r"[A-Z]\d", tok):
        return tok in {"H2", "O2", "N2", "F2", "P4", "S8", "I2", "B2", "C2", "C3", "C4"}
    if not re.match(rf"^(?:\(|\d*|[A-Z])", tok):
        return False
    if not re.search(rf"(?:{KNOWN_CHEM_ELEMENTS})", tok):
        return False
    # Avoid false positive on vitamin names or non-chem codes like B12, D3, M1
    if tok in {"B12", "D3", "K1", "M1", "N1", "C1"}:
        return False
    return True


def format_chem_inline(text: str) -> str:
    if not text:
        return text

    # Normalize Greek nu + formula like ν(H2O) slightly cleanly
    s = text

    # 1. Chemical formulas with stoichiometry (H2O, Bi(NO3)3, CaSO4·xH2O, C6H5COOH)
    def repl_chem(m: re.Match[str]) -> str:
        tok = m.group(1)
        if not _is_valid_formula_token(tok):
            return tok
        ce_tok = tok.replace("·", "*")
        return f"$\\ce{{{ce_tok}}}$"

    s = INLINE_CHEM_RE.sub(repl_chem, s)

    # 2. Avoid breaking inside already created $...$; protect math spans before next transforms
    math_spans: list[str] = []

    def stash(m: re.Match[str]) -> str:
        idx = len(math_spans)
        math_spans.append(m.group(0))
        return f"__MSPAN_{idx}__"

    s = re.sub(r"\$[^$\n]+\$", stash, s)

    # 3. Bold standalone unknown substance symbols in Russian context (вещество А, минерала Х, газ B)
    s = re.sub(
        r"\b(веществ[аоеу]|минерал[аеу]?|сплав[аеу]?|металл[аеу]?|газ[аеу]?|осад[оа]к\w*|раствор[аеу]?|"
        r"кислот[аеуы]|оксид[аеу]?|соль|соли|соединени[ейя])\s+([A-ZАВЕКМНОРСТХЯ])(?![a-zа-яё0-9])\b",
        lambda m: f"{m.group(1)} **{m.group(2)}**",
        s,
    )

    # 4. Indexed unknowns X1, X2, Х1, А1 (normalize Cyrillic to crisp math symbol)
    def repl_idx(m: re.Match[str]) -> str:
        letter, num = m.group(1), m.group(2)
        lat = CYR_TO_LAT_LABEL.get(letter, letter)
        return f"$\\mathbf{{{lat}_{{{num}}}}}$"

    s = INDEXED_UNKNOWN_RE.sub(repl_idx, s)

    # 5. Scientific notation like 10^-5 or 1.2·10^-4 -> KaTeX
    s = re.sub(r"\b10\s*\^\s*([+-]?\d+)\b", r"$10^{\1}$", s)

    # Restore protected math spans
    for idx, val in enumerate(math_spans):
        s = s.replace(f"__MSPAN_{idx}__", val)

    return s


def blocks_to_theory_blocks(raw_blocks: list[str]) -> list[dict]:
    out: list[dict] = []
    for blk in raw_blocks:
        s = blk.strip()
        if not s:
            continue
        if _looks_like_equation_line(s):
            ce_expr = (
                s.replace("→", "->")
                .replace("⇄", "<=>")
                .replace("⇌", "<=>")
                .replace("·", "*")
                .replace("−", "-")
            )
            out.append({"type": "formula", "latex": f"\\ce{{{ce_expr}}}", "raw": s})
        else:
            out.append({"type": "paragraph", "text": format_chem_inline(s)})
    return out


def detect_visual_scheme(text: str, section: str) -> tuple[bool, str | None]:
    has_scheme = bool(re.search(r"(схем[аеуы]|цепочк[аеуи]|рисунк|рис\.\s*\d|график)", text, re.I))
    has_table = bool(re.search(r"(таблиц[аеуы]|табл\.\s*\d)", text, re.I))
    if has_scheme:
        if section == "organic":
            return True, "organic_scheme"
        if section == "inorganic":
            return True, "inorganic_scheme"
        return True, "figure"
    if has_table:
        return True, "table"
    return False, None


def parse_json_str_list(raw: str | None) -> list[str]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return [str(x).strip() for x in parsed if str(x).strip()]
    except Exception:
        pass
    return []


def assign_inorganic_group(
    title: str,
    lesson_title: str,
    summary_ru: str,
    key_substances: list[str],
    key_concepts: list[str],
    statement_text: str,
) -> str | None:
    high_weight_text = " ".join([title, lesson_title, *key_substances])
    mid_weight_text = " ".join([summary_ru, *key_concepts])
    low_weight_text = statement_text[:1400]

    best_group: str | None = None
    best_score = 0

    for group_id, ru_pat, sym_pat in INORGANIC_GROUP_RULES:
        score = 0
        for chunk, weight in ((high_weight_text, 4), (mid_weight_text, 2), (low_weight_text, 1)):
            if not chunk:
                continue
            score += len(ru_pat.findall(chunk)) * weight
            score += len(sym_pat.findall(chunk)) * weight
        if score > best_score:
            best_score = score
            best_group = group_id

    return best_group if best_score > 0 else None


def main() -> None:
    if not DB_PATH.exists():
        raise FileNotFoundError(f"SQLite DB not found: {DB_PATH}")

    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    rows = cur.execute(
        """
        SELECT
            p.id,
            p.olympiad,
            p.stage,
            p.year,
            p.grade,
            p.tour,
            p.problem_num,
            p.title,
            p.statement_text,
            p.solution_text,
            pi.primary_section,
            pi.summary_ru,
            pi.key_concepts,
            pi.named_reactions,
            pi.key_substances,
            pi.calc_methods,
            pi.common_traps,
            pi.difficulty,
            pi.course_lesson_title
        FROM problems p
        JOIN problem_insights pi ON p.id = pi.problem_id
        WHERE pi.is_valid_problem = 1
        ORDER BY p.year DESC, p.olympiad ASC, p.grade DESC, p.id ASC
        """
    ).fetchall()
    conn.close()

    exported: list[dict] = []
    group_counts: dict[str, int] = {}
    section_counts: dict[str, int] = {}
    with_solution = 0
    total_subq = 0
    total_footnotes = 0
    total_visual = 0

    for r in rows:
        raw_title = decode_symbol_glyphs((r["title"] or "").strip())
        lesson_title = decode_symbol_glyphs((r["course_lesson_title"] or "").strip())
        problem_num = str(r["problem_num"] or "").strip()

        st_decoded = decode_symbol_glyphs(r["statement_text"])
        st_lines = strip_pdf_chrome(st_decoded)

        title, footnotes, st_lines_clean = extract_title_and_footnotes(
            raw_title=raw_title,
            lesson_title=lesson_title,
            problem_num=problem_num,
            pid=int(r["id"]),
            lines=st_lines,
        )

        st_reflowed = reflow_prose(st_lines_clean)
        narrative_blocks, subquestions_raw = extract_subquestions(st_reflowed)

        statement_blocks = blocks_to_theory_blocks(narrative_blocks)
        subquestions = [format_chem_inline(q) for q in subquestions_raw]
        footnotes_fmt = [format_chem_inline(fn) for fn in footnotes]

        # Solution processing
        sol_decoded = decode_symbol_glyphs(r["solution_text"])
        sol_lines = strip_pdf_chrome(sol_decoded)
        solution_author: str | None = None
        if sol_lines:
            m_auth = AUTHOR_LINE_RE.match(sol_lines[0])
            if m_auth:
                solution_author = m_auth.group(1).strip().rstrip(":")
                sol_lines = sol_lines[1:]
        sol_reflowed = reflow_prose(sol_lines)
        solution_blocks = blocks_to_theory_blocks(sol_reflowed)

        has_sol = len(solution_blocks) > 0
        if has_sol:
            with_solution += 1
        total_subq += len(subquestions)
        total_footnotes += len(footnotes_fmt)

        section = (r["primary_section"] or "inorganic").strip()
        section_counts[section] = section_counts.get(section, 0) + 1

        has_visual, visual_kind = detect_visual_scheme(st_decoded, section)
        if has_visual:
            total_visual += 1

        key_concepts = parse_json_str_list(r["key_concepts"])
        named_reactions = parse_json_str_list(r["named_reactions"])
        key_substances = parse_json_str_list(r["key_substances"])
        calc_methods = parse_json_str_list(r["calc_methods"])
        summary_ru = format_chem_inline(decode_symbol_glyphs((r["summary_ru"] or "").strip()))
        common_traps = format_chem_inline(decode_symbol_glyphs((r["common_traps"] or "").strip()))

        statement_len = sum(len(b.get("text") or b.get("raw") or "") for b in statement_blocks) + sum(
            len(q) for q in subquestions
        )

        item: dict = {
            "id": int(r["id"]),
            "olympiad": str(r["olympiad"]),
            "stage": str(r["stage"]),
            "olympiadKey": f"{r['olympiad']}_{r['stage']}",
            "year": int(r["year"]),
            "grade": int(r["grade"] or 0),
            "tour": str(r["tour"] or "1"),
            "problemNum": problem_num,
            "title": title,
            "lessonTitle": lesson_title,
            "section": section,
            "difficulty": int(r["difficulty"] or 3),
            "summaryRu": summary_ru,
            "keyConcepts": key_concepts,
            "namedReactions": named_reactions,
            "keySubstances": key_substances,
            "calcMethods": calc_methods,
            "commonTraps": common_traps,
            "statementBlocks": statement_blocks,
            "subquestions": subquestions,
            "footnotes": footnotes_fmt,
            "solutionBlocks": solution_blocks,
            "hasSolution": has_sol,
            "statementLen": statement_len,
        }

        if solution_author:
            item["solutionAuthor"] = solution_author
        if has_visual and visual_kind:
            item["hasVisualScheme"] = True
            item["visualKind"] = visual_kind

        if section == "inorganic":
            grp = assign_inorganic_group(
                title=title,
                lesson_title=lesson_title,
                summary_ru=r["summary_ru"] or "",
                key_substances=key_substances,
                key_concepts=key_concepts,
                statement_text=st_decoded,
            )
            if grp:
                item["inorganicGroup"] = grp
                group_counts[grp] = group_counts.get(grp, 0) + 1
            else:
                group_counts["_unclassified"] = group_counts.get("_unclassified", 0) + 1

        exported.append(item)

    payload = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "total": len(exported),
        "problems": exported,
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    size_mb = OUT_PATH.stat().st_size / (1024 * 1024)
    print(
        f"Exported {len(exported)} formatted real problems ({with_solution} with solution, "
        f"{total_subq} subquestions, {total_footnotes} footnotes, {total_visual} with visual scheme) "
        f"-> {OUT_PATH} ({size_mb:.2f} MB)"
    )
    print("Sections:", section_counts)
    print("Inorganic 8 groups:", group_counts)


if __name__ == "__main__":
    main()
