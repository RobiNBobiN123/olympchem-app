"""PDF text extraction, problem segmentation, solution pairing, and auto-classification."""

from __future__ import annotations

import argparse
import json
import logging
import re
import sys
import time
from pathlib import Path
from typing import Any

logging.getLogger("pypdf").setLevel(logging.ERROR)

from .classifier import classify_problem
from .schema import DB_DEFAULT_PATH, get_connection, init_db

DATA_DIR = Path(__file__).resolve().parent.parent / "data"

PRIMARY_PROBLEM_RE = re.compile(
    r"^\s*(?:Тур\s*\d+[.,]?\s*)?"
    r"(?:"
    r"(?:(?:Авторское\s+)?[Рр]ешение\s+(?:[Зз]адач[аи]|[Зз]адани[ея]|[Пп]роблем[аы]))"
    r"|(?:Задача|ЗАДАЧА|Задание|ЗАДАНИЕ|Проблема|ПРОБЛЕМА|Задачи\s*№)"
    r")"
    r"\s*(?:№\s*)?(\d+(?:[.\-–]\d+)?|[IVX]+[\-–]\d+)(?![.\-–]\d)(?:\s*(?:[.:)—–-]\s*(.*)|(\(.*)))?$"
)

FALLBACK_NUM_RE = re.compile(r"^\s*(\d{1,2})\.\s+([А-ЯЁA-Z«\"].*)$")

COMBINED_SOL_SPLIT_RE = re.compile(
    r"^\s*(?:ОТВЕТЫ\s+И\s+РЕШЕНИЯ|АВТОРСКИЕ\s+РЕШЕНИЯ|РЕШЕНИЯ\s+И\s+КРИТЕРИИ(?:\s+ОЦЕНИВАНИЯ)?|"
    r"РЕШЕНИЕ\s+ЗАДАЧ|РЕШЕНИЯ\s+ЗАДАНИЙ|РЕШЕНИЯ|ОТВЕТЫ)\b[^\n]{0,60}$",
    re.IGNORECASE | re.MULTILINE,
)

INTERLEAVED_SOL_RE = re.compile(
    r"^\s*(?:Авторское\s+решение|Решение(?:\s+задачи)?|Ответ\s+и\s+решение)\s*[:.]?\s*$",
    re.IGNORECASE | re.MULTILINE,
)

GRADE_PROSE_GUARD_RE = re.compile(
    r"ученик|школьник|студент|раствор|навеск|масс|объ[её]м|смес|веществ|реакц|колб|пробирк|опыте|задаче",
    re.IGNORECASE,
)

GRADE_RANGE_GUARD_RE = re.compile(r"\b(7|8|9|10|11)\s*[-–,]\s*(7|8|9|10|11)\b")

GRADE_TOKEN_RE = re.compile(r"\b(7|8|9|10|11)\s*[-–]?\s*класс(?:а|у|ы|ов|е)?\b", re.IGNORECASE)


def _detect_grade_header_line(stripped: str) -> int | None:
    """Detect grade from a standalone header or running page-header line (<= 75 chars)."""
    if not stripped or len(stripped) > 75:
        return None
    if GRADE_RANGE_GUARD_RE.search(stripped):
        return None
    if GRADE_PROSE_GUARD_RE.search(stripped):
        return None
    m = GRADE_TOKEN_RE.search(stripped)
    if m:
        return int(m.group(1))
    return None

TOUR_2_LINE_RE = re.compile(
    r"^\s*(?:(?:ТЕОРЕТИЧЕСКИЙ\s+)?ТУР\s*(?:2|II)\b|ТУР\s+ПО\s+ВЫБОРУ\b)",
    re.IGNORECASE,
)

TOUR_1_LINE_RE = re.compile(
    r"^\s*(?:ТЕОРЕТИЧЕСКИЙ\s+)?ТУР\s*(?:1|I)\b(?!\s*I)",
    re.IGNORECASE,
)

ELECTIVE_LINE_RE = re.compile(
    r"^\s*(?:Блок\s*[«\"]?)?"
    r"(Неорганическая\s+химия|Органическая\s+химия|Физическая\s+химия|"
    r"Аналитическая\s+химия|Химия\s+и\s+жизнь|Науки\s+о\s+жизни|"
    r"Высокомолекулярные\s+соединения|Биохимия)"
    r"[»\"]?\s*(?:\([^)]{1,45}\))?\s*[.:—–-]*\s*$",
    re.IGNORECASE,
)


def _configure_utf8_stdout() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def _sanitize_utf8(s: str) -> str:
    """Recover paired UTF-16 surrogates (e.g. math italics) and drop invalid lone surrogates."""
    if not s:
        return ""
    s = s.encode("utf-16-le", errors="surrogatepass").decode("utf-16-le", errors="ignore")
    return s.encode("utf-8", errors="ignore").decode("utf-8")


def clean_extracted_text(raw: str) -> str:
    """Normalize line breaks, broken Russian hyphenations, spaces, and reaction arrows."""
    text = _sanitize_utf8(raw).replace("\r\n", "\n").replace("\r", "\n")
    text = text.replace("\xa0", " ").replace("\u200b", "").replace("\ufeff", "")
    text = text.replace("\uf0e0", "→").replace("⟶", "→").replace("➜", "→")
    text = re.sub(r"-->|->", "→", text)
    # Fix soft hyphens and Russian line-wrap hyphenation
    text = text.replace("\u00ad", "")
    text = re.sub(r"([а-яёА-ЯЁ])-\n([а-яёА-ЯЁ])", r"\1\2", text)
    lines = [line.rstrip() for line in text.split("\n")]
    text = "\n".join(lines)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def extract_pdf_text(pdf_path: Path | str) -> tuple[str, int]:
    """Extract clean text and page count from a PDF using PyMuPDF (if installed) or pypdf."""
    path = Path(pdf_path)
    pages_text: list[str] = []
    page_count = 0

    try:
        import fitz  # type: ignore

        with fitz.open(str(path)) as doc:
            page_count = len(doc)
            for page in doc:
                pages_text.append(page.get_text("text") or "")
    except ImportError:
        from pypdf import PdfReader

        reader = PdfReader(str(path))
        page_count = len(reader.pages)
        for page in reader.pages:
            pages_text.append(page.extract_text() or "")

    cleaned = clean_extracted_text("\n\n".join(pages_text))
    return cleaned, page_count


def split_tasks_and_solutions_in_combined(text: str) -> tuple[str, str]:
    """Split a combined PDF into (tasks_text, solutions_text) at an explicit Solutions boundary."""
    if not text:
        return "", ""
    min_pos = int(len(text) * 0.20)
    for m in COMBINED_SOL_SPLIT_RE.finditer(text):
        if m.start() >= min_pos:
            tasks_part = text[: m.start()].strip()
            sols_part = text[m.end() :].strip()
            if len(tasks_part) >= 60 and len(sols_part) >= 60:
                return tasks_part, sols_part
    return text, ""


def _extract_points(header_rest: str, body: str) -> float | None:
    m_hdr = re.search(
        r"(\d+(?:[.,]\d+)?)\s*(?:балл(?:а|ов)?|б\.?)\b",
        header_rest,
        re.IGNORECASE,
    )
    if m_hdr:
        return float(m_hdr.group(1).replace(",", "."))

    m_total = re.search(
        r"(?:всего|максимум|итого)\s*[:—–-]?\s*(\d+(?:[.,]\d+)?)\s*(?:балл(?:а|ов)?|б\.?)\b",
        body,
        re.IGNORECASE,
    )
    if m_total:
        return float(m_total.group(1).replace(",", "."))

    m_top = re.search(
        r"\(\s*(\d+(?:[.,]\d+)?)\s*(?:балл(?:а|ов)?|б\.?)\s*\)",
        body[:350],
        re.IGNORECASE,
    )
    if m_top:
        return float(m_top.group(1).replace(",", "."))
    return None


def _clean_short_title(header_rest: str) -> str:
    if not header_rest:
        return ""
    cleaned = re.sub(
        r"\(\s*\d+(?:[.,]\d+)?\s*(?:балл(?:а|ов)?|б\.?)\s*\)",
        "",
        header_rest,
        flags=re.IGNORECASE,
    ).strip(" .:—–-«»\"")
    if len(cleaned) > 120:
        return ""
    return cleaned


def _split_interleaved_solution(body: str) -> tuple[str, str]:
    m = INTERLEAVED_SOL_RE.search(body)
    if not m or m.start() < 40:
        return body.strip(), ""
    stmt = body[: m.start()].strip()
    sol = body[m.end() :].strip()
    if len(sol) < 20:
        return body.strip(), ""
    return stmt, sol


def _parse_grade_from_hint(grade_hint: str) -> int:
    s = str(grade_hint or "").strip()
    if re.fullmatch(r"(7|8|9|10|11)", s):
        return int(s)
    return 0


def _infer_grade_from_problem_num(pnum: str) -> int | None:
    m = re.match(r"^(7|8|9|10|11)[-–.]\d+$", pnum.strip())
    if m:
        return int(m.group(1))
    return None


def _normalize_tour(tour_hint: str) -> str:
    t = str(tour_hint or "").strip().lower()
    if t in ("1", "2", "prac"):
        return t
    return "1"


def segment_problems(text: str, doc_meta: dict[str, Any]) -> list[dict[str, Any]]:
    """Segment extracted text into individual problems/solution blocks with metadata."""
    if not text or len(text.strip()) < 40:
        return []

    default_grade = _parse_grade_from_hint(doc_meta.get("grade_hint", ""))
    default_tour = _normalize_tour(doc_meta.get("tour", "1"))
    allow_interleaved = doc_meta.get("doc_role") == "combined"

    def _run_pass(use_fallback: bool) -> list[dict[str, Any]]:
        current_grade = default_grade
        current_tour = default_tour
        current_elective = ""
        results: list[dict[str, Any]] = []

        active: dict[str, Any] | None = None
        buf: list[str] = []

        def _flush() -> None:
            nonlocal active, buf
            if active is None:
                return
            body = "\n".join(buf).strip()
            if len(body) >= 40:
                stmt, interleaved_sol = (
                    _split_interleaved_solution(body) if allow_interleaved else (body, "")
                )
                max_pts = _extract_points(active["header_rest"], body)
                results.append(
                    {
                        "grade": active["grade"],
                        "tour": active["tour"],
                        "is_elective": 1 if (active["tour"] == "2" or active["elective_block"]) else 0,
                        "elective_block": active["elective_block"],
                        "problem_num": active["problem_num"],
                        "title": active["title"],
                        "max_points": max_pts,
                        "statement_text": stmt,
                        "solution_text": interleaved_sol,
                    }
                )
            active = None
            buf = []

        for line in text.splitlines():
            stripped = line.strip()

            if stripped and len(stripped) <= 75:
                if TOUR_2_LINE_RE.match(stripped):
                    if current_tour != "2":
                        _flush()
                        current_tour = "2"
                    continue
                if TOUR_1_LINE_RE.match(stripped):
                    if current_tour != "1" or current_elective:
                        _flush()
                        current_tour = "1"
                        current_elective = ""
                    continue
                new_g = _detect_grade_header_line(stripped)
                if new_g is not None:
                    if new_g != current_grade:
                        _flush()
                        current_grade = new_g
                    continue

            if stripped and len(stripped) <= 80:
                em = ELECTIVE_LINE_RE.match(stripped)
                if em:
                    new_el = re.sub(r"\s+", " ", em.group(1)).strip()
                    if new_el != current_elective or current_tour != "2":
                        _flush()
                        current_elective = new_el
                        current_tour = "2"
                    continue

            m = FALLBACK_NUM_RE.match(line) if use_fallback else PRIMARY_PROBLEM_RE.match(line)
            if m:
                _flush()
                pnum = m.group(1).strip()
                rest = (
                    (m.group(2) if m.lastindex and m.lastindex >= 2 else None)
                    or (m.group(3) if m.lastindex and m.lastindex >= 3 else None)
                    or ""
                ).strip()
                eff_grade = _infer_grade_from_problem_num(pnum) or current_grade
                title = _clean_short_title(rest)
                active = {
                    "grade": eff_grade,
                    "tour": current_tour,
                    "elective_block": current_elective,
                    "problem_num": pnum,
                    "title": title,
                    "header_rest": rest,
                }
                if rest:
                    buf.append(rest)
                continue

            if active is not None:
                buf.append(line)

        _flush()
        return results

    blocks = _run_pass(use_fallback=False)
    if not blocks:
        # Check if sequential numbered items 1., 2., 3. exist before falling back
        nums = [int(m.group(1)) for line in text.splitlines() if (m := FALLBACK_NUM_RE.match(line))]
        if len(nums) >= 3 and 1 in nums and 2 in nums and 3 in nums:
            blocks = _run_pass(use_fallback=True)

    # Deduplicate problem_num inside identical (grade, tour, elective_block) keys
    seen_keys: dict[tuple[int, str, str, str], int] = {}
    for b in blocks:
        key = (b["grade"], b["tour"], b["elective_block"], b["problem_num"])
        if key in seen_keys:
            seen_keys[key] += 1
            b["problem_num"] = f"{b['problem_num']}_{seen_keys[key]}"
        else:
            seen_keys[key] = 1

    return blocks


def _normalize_pnum(pnum: str) -> str:
    s = pnum.strip().lower().replace("–", "-")
    # Strip grade prefix like "10-4" -> "4", "9.2" -> "2"
    m = re.match(r"^(?:7|8|9|10|11|[ivx]+)[-–.](.+)$", s)
    if m:
        return m.group(1)
    return s


def _match_and_attach_solution(conn: Any, sol_doc: Any, sol_blocks: list[dict[str, Any]]) -> int:
    candidates = conn.execute(
        """
        SELECT id, grade, tour, elective_block, problem_num, title, statement_text, solution_text
        FROM problems
        WHERE olympiad = ? AND year = ? AND stage = ?
        """,
        (sol_doc["olympiad"], sol_doc["year"], sol_doc["stage"]),
    ).fetchall()

    if not candidates:
        return 0

    matched = 0
    is_criteria = sol_doc["doc_role"] == "criteria"
    filled_ids: set[int] = set()

    for sb in sol_blocks:
        s_raw = sb["problem_num"].strip().lower().replace("–", "-")
        s_norm = _normalize_pnum(sb["problem_num"])
        best_row = None
        best_score = -999

        for row in candidates:
            r_raw = row["problem_num"].strip().lower().replace("–", "-")
            r_norm = _normalize_pnum(row["problem_num"])
            if s_raw != r_raw and s_norm != r_norm:
                continue

            score = 10 if s_raw == r_raw else 6
            if sb["grade"] and row["grade"]:
                if sb["grade"] == row["grade"]:
                    score += 10
                else:
                    continue
            elif sb["grade"] == 0 or row["grade"] == 0:
                score += 2

            if sb["tour"] == row["tour"]:
                score += 4
            elif sb["tour"] != row["tour"] and "prac" in (sb["tour"], row["tour"]):
                continue

            if sb["elective_block"] and row["elective_block"]:
                if sb["elective_block"].lower() == row["elective_block"].lower():
                    score += 8
                else:
                    continue

            if not is_criteria and row["id"] not in filled_ids and not (row["solution_text"] or "").strip():
                score += 3

            if score > best_score:
                best_score = score
                best_row = row

        if best_row is not None and best_score > 0:
            new_sol = sb["statement_text"]
            if is_criteria and best_row["solution_text"]:
                if "[Критерии оценивания]" in best_row["solution_text"]:
                    combined_sol = best_row["solution_text"]
                else:
                    combined_sol = f"{best_row['solution_text']}\n\n[Критерии оценивания]\n{new_sol}"
            else:
                combined_sol = new_sol
                filled_ids.add(best_row["id"])

            cls = classify_problem(
                best_row["statement_text"],
                combined_sol,
                elective_hint=best_row["elective_block"],
                tour=best_row["tour"],
            )
            conn.execute(
                """
                UPDATE problems
                SET solution_text = ?,
                    solution_doc_id = ?,
                    primary_section = ?,
                    secondary_sections = ?,
                    topics = ?,
                    task_archetypes = ?,
                    classification_confidence = ?
                WHERE id = ?
                """,
                (
                    _sanitize_utf8(combined_sol),
                    sol_doc["id"],
                    cls["primary_section"],
                    json.dumps(cls["secondary_sections"], ensure_ascii=False),
                    json.dumps(cls["topics"], ensure_ascii=False),
                    json.dumps(cls["task_archetypes"], ensure_ascii=False),
                    cls["confidence"],
                    best_row["id"],
                ),
            )
            matched += 1

    return matched


def export_problems_json(db_path: Path | str = DB_DEFAULT_PATH, out_path: Path | str | None = None) -> Path:
    dest = Path(out_path) if out_path else (Path(db_path).resolve().parent / "problems_export.json")
    with get_connection(db_path) as conn:
        rows = conn.execute(
            """
            SELECT id, olympiad, season, year, stage, grade, tour, is_elective,
                   elective_block, problem_num, title, max_points, primary_section,
                   secondary_sections, topics, task_archetypes,
                   substr(statement_text, 1, 400) AS statement_preview,
                   length(statement_text) AS statement_len,
                   length(solution_text) AS solution_len,
                   classification_confidence
            FROM problems
            ORDER BY olympiad, year DESC, stage, grade, tour, id
            """
        ).fetchall()

    payload = []
    for r in rows:
        item = dict(r)
        for jcol in ("secondary_sections", "topics", "task_archetypes"):
            try:
                item[jcol] = json.loads(item[jcol] or "[]")
            except json.JSONDecodeError:
                item[jcol] = []
        payload.append(item)

    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return dest


def parse_documents(
    db_path: Path | str = DB_DEFAULT_PATH,
    reparse: bool = False,
) -> dict[str, Any]:
    """Extract PDFs, segment tasks/solutions, pair solutions, classify, and export JSON."""
    _configure_utf8_stdout()
    init_db(db_path)
    t_start = time.time()

    with get_connection(db_path) as conn:
        where_clause = "file_ext = 'pdf'" if reparse else "file_ext = 'pdf' AND parsed_status IN ('new', 'error')"
        docs = conn.execute(
            f"SELECT * FROM documents WHERE {where_clause} ORDER BY olympiad, year, stage, doc_role"
        ).fetchall()

        total_docs = len(docs)
        if total_docs == 0:
            print("Новых PDF-документов для разбора нет.")
            export_path = export_problems_json(db_path)
            return {"processed_docs": 0, "inserted_problems": 0, "matched_solutions": 0, "empty_scans": 0, "export_path": str(export_path)}

        print(f"Разбор {total_docs} PDF-документов (примерно ~{max(2, total_docs // 3)} сек)...")

        extracted_cache: dict[int, str] = {}
        empty_scans = 0
        errors = 0

        # Phase A: Extract text
        for idx, doc in enumerate(docs, 1):
            pdf_path = Path(doc["local_path"])
            if not pdf_path.exists():
                conn.execute("UPDATE documents SET parsed_status = 'error' WHERE id = ?", (doc["id"],))
                errors += 1
                continue
            try:
                text, pages = extract_pdf_text(pdf_path)
            except Exception:
                conn.execute("UPDATE documents SET parsed_status = 'error' WHERE id = ?", (doc["id"],))
                errors += 1
                continue

            char_len = len(text)
            if pages > 0 and char_len < 80:
                conn.execute(
                    "UPDATE documents SET page_count = ?, char_count = ?, parsed_status = 'empty_scan' WHERE id = ?",
                    (pages, char_len, doc["id"]),
                )
                empty_scans += 1
                continue

            conn.execute(
                "UPDATE documents SET page_count = ?, char_count = ?, parsed_status = 'extracted' WHERE id = ?",
                (pages, char_len, doc["id"]),
            )
            extracted_cache[doc["id"]] = text

            if idx % 25 == 0 or idx == total_docs:
                print(f"  Извлечён текст: [{idx}/{total_docs}]")

        # Phase B: Segment tasks & combined docs
        inserted_problems = 0
        for doc in docs:
            if doc["id"] not in extracted_cache:
                continue
            if doc["doc_role"] not in ("tasks", "combined"):
                continue

            raw_text = extracted_cache[doc["id"]]
            doc_meta = dict(doc)
            sol_blocks_by_key: dict[tuple[int, str, str], str] = {}

            if doc["doc_role"] == "combined":
                tasks_text, sols_text = split_tasks_and_solutions_in_combined(raw_text)
                if sols_text:
                    for sb in segment_problems(sols_text, {**doc_meta, "doc_role": "solutions"}):
                        k = (sb["grade"], sb["tour"], _normalize_pnum(sb["problem_num"]))
                        sol_blocks_by_key[k] = sb["statement_text"]
            else:
                tasks_text = raw_text

            blocks = segment_problems(tasks_text, doc_meta)
            # Clear prior rows from this document for idempotency
            conn.execute("DELETE FROM problems WHERE document_id = ?", (doc["id"],))

            for b in blocks:
                sol_text = b.get("solution_text", "")
                if not sol_text and sol_blocks_by_key:
                    k = (b["grade"], b["tour"], _normalize_pnum(b["problem_num"]))
                    sol_text = sol_blocks_by_key.get(k, "")
                    if not sol_text:
                        # Fallback match ignoring grade if doc had mixed grade hints
                        for (sg, st, sp), txt in sol_blocks_by_key.items():
                            if sp == _normalize_pnum(b["problem_num"]) and st == b["tour"] and (sg == 0 or b["grade"] == 0):
                                sol_text = txt
                                break

                cls = classify_problem(
                    b["statement_text"],
                    sol_text,
                    elective_hint=b["elective_block"],
                    tour=b["tour"],
                )
                conn.execute(
                    """
                    INSERT INTO problems (
                        document_id, solution_doc_id, olympiad, season, year, stage,
                        grade, tour, is_elective, elective_block, problem_num, title,
                        max_points, primary_section, secondary_sections, topics,
                        task_archetypes, statement_text, solution_text, classification_confidence
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        doc["id"],
                        doc["id"] if sol_text else None,
                        doc["olympiad"],
                        doc["season"],
                        doc["year"],
                        doc["stage"],
                        b["grade"],
                        b["tour"],
                        b["is_elective"],
                        _sanitize_utf8(cls["elective_block"] or b["elective_block"]),
                        _sanitize_utf8(b["problem_num"]),
                        _sanitize_utf8(b["title"]),
                        b["max_points"],
                        cls["primary_section"],
                        json.dumps(cls["secondary_sections"], ensure_ascii=False),
                        json.dumps(cls["topics"], ensure_ascii=False),
                        json.dumps(cls["task_archetypes"], ensure_ascii=False),
                        _sanitize_utf8(b["statement_text"]),
                        _sanitize_utf8(sol_text),
                        cls["confidence"],
                    ),
                )
                inserted_problems += 1

            conn.execute("UPDATE documents SET parsed_status = 'segmented' WHERE id = ?", (doc["id"],))

        # Phase C: Pair separate solutions & criteria documents
        matched_solutions = 0
        for doc in docs:
            if doc["id"] not in extracted_cache:
                continue
            if doc["doc_role"] not in ("solutions", "criteria"):
                continue

            sol_text = extracted_cache[doc["id"]]
            sol_blocks = segment_problems(sol_text, dict(doc))
            matched_solutions += _match_and_attach_solution(conn, doc, sol_blocks)
            conn.execute("UPDATE documents SET parsed_status = 'segmented' WHERE id = ?", (doc["id"],))

        conn.commit()

    export_path = export_problems_json(db_path)
    elapsed = round(time.time() - t_start, 2)
    return {
        "processed_docs": total_docs,
        "inserted_problems": inserted_problems,
        "matched_solutions": matched_solutions,
        "empty_scans": empty_scans,
        "errors": errors,
        "elapsed_sec": elapsed,
        "export_path": str(export_path),
    }


def repair_solutions(db_path: Path | str = DB_DEFAULT_PATH) -> dict[str, Any]:
    """Re-extract and re-pair all solution/criteria PDFs in-place without deleting `problems` rows."""
    _configure_utf8_stdout()
    init_db(db_path)

    with get_connection(db_path) as conn:
        previously_empty_ids = {
            r[0]
            for r in conn.execute(
                "SELECT id FROM problems WHERE length(trim(COALESCE(solution_text, ''))) = 0"
            ).fetchall()
        }
        sol_docs = conn.execute(
            """
            SELECT * FROM documents
            WHERE doc_role IN ('solutions', 'criteria') AND file_ext = 'pdf'
            ORDER BY olympiad, year, stage, CASE WHEN doc_role = 'solutions' THEN 0 ELSE 1 END, id
            """
        ).fetchall()

        matched_blocks = 0
        processed_docs = 0
        for doc in sol_docs:
            pdf_path = Path(doc["local_path"])
            if not pdf_path.exists():
                continue
            try:
                sol_text, _ = extract_pdf_text(pdf_path)
            except Exception:
                continue
            sol_blocks = segment_problems(sol_text, dict(doc))
            matched_blocks += _match_and_attach_solution(conn, doc, sol_blocks)
            conn.execute("UPDATE documents SET parsed_status = 'segmented' WHERE id = ?", (doc["id"],))
            processed_docs += 1

        conn.commit()

        still_empty_ids = {
            r[0]
            for r in conn.execute(
                "SELECT id FROM problems WHERE length(trim(COALESCE(solution_text, ''))) = 0"
            ).fetchall()
        }

    newly_paired_ids = sorted(previously_empty_ids - still_empty_ids)
    return {
        "solution_docs": processed_docs,
        "matched_blocks": matched_blocks,
        "newly_paired_problems": len(newly_paired_ids),
        "newly_paired_ids": newly_paired_ids,
    }


def main() -> None:
    _configure_utf8_stdout()
    ap = argparse.ArgumentParser(description="Parse Olympiad PDFs into SQLite problems & JSON.")
    ap.add_argument("--db", default=str(DB_DEFAULT_PATH), help="Path to SQLite database")
    ap.add_argument("--reparse", action="store_true", help="Re-extract and re-segment all PDFs")
    args = ap.parse_args()

    res = parse_documents(db_path=args.db, reparse=args.reparse)
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
