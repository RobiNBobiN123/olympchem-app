"""Exact SQLite analytics, FTS5 search, and course-blueprint exporter for olympiad chemistry."""

from __future__ import annotations

import argparse
import json
import re
import sqlite3
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from tabulate import tabulate

from .classifier import SECTION_LABELS_RU
from .schema import DB_DEFAULT_PATH, get_connection, init_db

DATA_DIR = Path(__file__).resolve().parent.parent / "data"

OLYMPIAD_LABELS = {
    "vsosh": "ВсОШ",
    "mosh": "МОШ",
    "vsesib": "Всесиб",
}

STAGE_LABELS = {
    "she": "ШЭ",
    "me": "МЭ",
    "re": "РЭ",
    "ze": "ЗЭ",
}

ARCHETYPE_LABELS = {
    "chain": "Цепочки превращений",
    "unknown_x": "Угадайки («неизвестное вещество X»)",
    "calculation": "Расчётные задачи",
    "test": "Тестовые / выбор ответа",
    "prac": "Практика / мысленный эксперимент",
}


def _configure_utf8_stdout() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def _parse_json_list(val: str | None) -> list[str]:
    if not val:
        return []
    try:
        data = json.loads(val)
        return data if isinstance(data, list) else []
    except json.JSONDecodeError:
        return []


def get_summary(conn: sqlite3.Connection) -> dict[str, Any]:
    doc_rows = conn.execute(
        """
        SELECT olympiad, stage, parsed_status, COUNT(*) AS cnt, COALESCE(SUM(page_count), 0) AS pages
        FROM documents
        GROUP BY olympiad, stage, parsed_status
        ORDER BY olympiad, stage, parsed_status
        """
    ).fetchall()

    prob_rows = conn.execute(
        """
        SELECT olympiad, stage, MIN(year) AS min_year, MAX(year) AS max_year,
               COUNT(*) AS cnt,
               SUM(CASE WHEN length(trim(solution_text)) > 0 THEN 1 ELSE 0 END) AS with_solution
        FROM problems
        GROUP BY olympiad, stage
        ORDER BY olympiad, stage
        """
    ).fetchall()

    grade_rows = conn.execute(
        """
        SELECT olympiad, stage, grade, COUNT(*) AS cnt
        FROM problems
        GROUP BY olympiad, stage, grade
        ORDER BY olympiad, stage, grade
        """
    ).fetchall()

    total_docs = sum(r["cnt"] for r in doc_rows)
    total_probs = sum(r["cnt"] for r in prob_rows)
    return {
        "total_documents": total_docs,
        "total_problems": total_probs,
        "documents": [dict(r) for r in doc_rows],
        "problems_by_stage": [dict(r) for r in prob_rows],
        "problems_by_grade": [dict(r) for r in grade_rows],
    }


def print_summary(db_path: Path | str = DB_DEFAULT_PATH, as_json: bool = False) -> dict[str, Any]:
    _configure_utf8_stdout()
    init_db(db_path)
    with get_connection(db_path) as conn:
        data = get_summary(conn)

    if as_json:
        print(json.dumps(data, ensure_ascii=False, indent=2))
        return data

    print(f"=== СВОДКА БАЗЫ ЗНАНИЙ ({db_path}) ===")
    print(f"Всего документов: {data['total_documents']} | Всего задач в базе: {data['total_problems']}\n")

    if data["documents"]:
        doc_table = [
            [
                OLYMPIAD_LABELS.get(r["olympiad"], r["olympiad"]),
                STAGE_LABELS.get(r["stage"], r["stage"]),
                r["parsed_status"],
                r["cnt"],
                r["pages"],
            ]
            for r in data["documents"]
        ]
        print("Документы по статусам:")
        print(tabulate(doc_table, headers=["Олимпиада", "Этап", "Статус", "Файлов", "Страниц"], tablefmt="github"))
        print()

    if data["problems_by_stage"]:
        prob_table = [
            [
                OLYMPIAD_LABELS.get(r["olympiad"], r["olympiad"]),
                STAGE_LABELS.get(r["stage"], r["stage"]),
                f"{r['min_year']}–{r['max_year']}",
                r["cnt"],
                r["with_solution"],
            ]
            for r in data["problems_by_stage"]
        ]
        print("Разобранные задачи по этапам:")
        print(tabulate(prob_table, headers=["Олимпиада", "Этап", "Годы", "Задач", "С решением"], tablefmt="github"))
        print()

        grade_table = [
            [
                OLYMPIAD_LABELS.get(r["olympiad"], r["olympiad"]),
                STAGE_LABELS.get(r["stage"], r["stage"]),
                r["grade"] if r["grade"] else "общий/не ук.",
                r["cnt"],
            ]
            for r in data["problems_by_grade"]
        ]
        print("Задачи по классам:")
        print(tabulate(grade_table, headers=["Олимпиада", "Этап", "Класс", "Задач"], tablefmt="github"))
    else:
        print("Задач пока 0. Запусти `run_harvest.bat` (или положи PDF в `data/manual_drop/` и запусти `python -m chem_db.pipeline --skip-download`).")

    return data


def compute_stats(
    conn: sqlite3.Connection,
    *,
    olympiad: str | None = None,
    stage: str | None = None,
    grade: int | None = None,
    year_from: int | None = None,
    year_to: int | None = None,
    tour: str | None = None,
    elective_only: bool = False,
) -> dict[str, Any]:
    clauses = ["1=1"]
    params: list[Any] = []
    if olympiad:
        clauses.append("olympiad = ?")
        params.append(olympiad)
    if stage:
        clauses.append("stage = ?")
        params.append(stage)
    if grade is not None:
        clauses.append("grade = ?")
        params.append(grade)
    if year_from is not None:
        clauses.append("year >= ?")
        params.append(year_from)
    if year_to is not None:
        clauses.append("year <= ?")
        params.append(year_to)
    if tour:
        clauses.append("tour = ?")
        params.append(tour)
    if elective_only:
        clauses.append("is_elective = 1")

    rows = conn.execute(
        f"SELECT * FROM problems WHERE {' AND '.join(clauses)} ORDER BY year, grade, id",
        params,
    ).fetchall()

    total = len(rows)
    if total == 0:
        return {"total": 0, "sections": [], "topics": [], "archetypes": [], "electives": [], "yearly": []}

    sec_counts: Counter[str] = Counter()
    sec_points: defaultdict[str, list[float]] = defaultdict(list)
    topic_counts: Counter[str] = Counter()
    arch_counts: Counter[str] = Counter()
    elective_counts: Counter[str] = Counter()
    yearly_counts: defaultdict[int, Counter[str]] = defaultdict(Counter)

    total_known_points = 0.0
    for r in rows:
        sec = r["primary_section"]
        sec_counts[sec] += 1
        yearly_counts[r["year"]][sec] += 1
        if r["max_points"] is not None:
            pts = float(r["max_points"])
            sec_points[sec].append(pts)
            total_known_points += pts

        for t in _parse_json_list(r["topics"]):
            topic_counts[t] += 1
        for a in _parse_json_list(r["task_archetypes"]):
            arch_counts[a] += 1
        if r["is_elective"]:
            blk = r["elective_block"] or SECTION_LABELS_RU.get(sec, sec)
            elective_counts[blk] += 1

    sections = []
    for sec, cnt in sec_counts.most_common():
        pts_list = sec_points[sec]
        avg_pts = round(sum(pts_list) / len(pts_list), 1) if pts_list else None
        pts_share = round(100.0 * sum(pts_list) / total_known_points, 1) if total_known_points > 0 and pts_list else None
        sections.append(
            {
                "section": sec,
                "label_ru": SECTION_LABELS_RU.get(sec, sec),
                "count": cnt,
                "pct": round(100.0 * cnt / total, 1),
                "avg_points": avg_pts,
                "points_share_pct": pts_share,
            }
        )

    topics = [
        {"topic": t, "count": cnt, "pct": round(100.0 * cnt / total, 1)}
        for t, cnt in topic_counts.most_common(20)
    ]

    archetypes = [
        {
            "archetype": a,
            "label_ru": ARCHETYPE_LABELS.get(a, a),
            "count": cnt,
            "pct": round(100.0 * cnt / total, 1),
        }
        for a, cnt in arch_counts.most_common()
    ]

    electives = [
        {"elective_block": blk, "count": cnt, "pct": round(100.0 * cnt / sum(elective_counts.values()), 1)}
        for blk, cnt in elective_counts.most_common()
    ]

    yearly = []
    for yr in sorted(yearly_counts.keys()):
        row_dict: dict[str, Any] = {"year": yr}
        for sec in SECTION_LABELS_RU:
            row_dict[sec] = yearly_counts[yr].get(sec, 0)
        row_dict["total"] = sum(yearly_counts[yr].values())
        yearly.append(row_dict)

    return {
        "total": total,
        "sections": sections,
        "topics": topics,
        "archetypes": archetypes,
        "electives": electives,
        "yearly": yearly,
    }


def _print_stats(data: dict[str, Any]) -> None:
    if data["total"] == 0:
        print("По заданным фильтрам задач в базе не найдено.")
        return

    print(f"Найдено задач по фильтру: {data['total']}\n")
    sec_tbl = [
        [
            s["label_ru"],
            s["count"],
            f"{s['pct']}%",
            s["avg_points"] if s["avg_points"] is not None else "—",
            f"{s['points_share_pct']}%" if s["points_share_pct"] is not None else "—",
        ]
        for s in data["sections"]
    ]
    print("1. Распределение по разделам химии:")
    print(tabulate(sec_tbl, headers=["Раздел", "Задач", "Доля", "Ср. балл", "Доля баллов"], tablefmt="github"))
    print()

    if data["topics"]:
        top_tbl = [[t["topic"], t["count"], f"{t['pct']}%"] for t in data["topics"]]
        print("2. Топ-20 конкретных тем:")
        print(tabulate(top_tbl, headers=["Тема", "Задач", "Частота"], tablefmt="github"))
        print()

    if data["archetypes"]:
        arch_tbl = [[a["label_ru"], a["count"], f"{a['pct']}%"] for a in data["archetypes"]]
        print("3. Форматы / архетипы задач:")
        print(tabulate(arch_tbl, headers=["Формат", "Задач", "Доля"], tablefmt="github"))
        print()

    if data["electives"]:
        el_tbl = [[e["elective_block"], e["count"], f"{e['pct']}%"] for e in data["electives"]]
        print("4. Блоки 2-го тура (тур по выбору):")
        print(tabulate(el_tbl, headers=["Блок", "Задач", "Доля"], tablefmt="github"))
        print()

    if data["yearly"]:
        sec_keys = list(SECTION_LABELS_RU.keys())
        short_hdrs = {
            "inorganic": "Неорг",
            "organic": "Орг",
            "physical": "Физхим",
            "analytical": "Аналит",
            "biochem_polymers": "Био/ВМС",
            "general": "Общая",
        }
        yr_tbl = [
            [y["year"], *(y[k] for k in sec_keys), y["total"]]
            for y in data["yearly"]
        ]
        print("5. Динамика по годам:")
        print(tabulate(yr_tbl, headers=["Год", *(short_hdrs[k] for k in sec_keys), "Всего"], tablefmt="github"))


def _sanitize_fts_query(raw: str) -> str:
    # Keep explicit FTS operators if user passed quotes or boolean keywords intentionally
    if any(op in raw for op in ('"', " AND ", " OR ", " NOT ", "*")):
        return raw.strip()
    tokens = re.findall(r"[0-9A-Za-zА-Яа-яЁё]+", raw)
    return " ".join(tokens)


def search_problems(
    conn: sqlite3.Connection,
    query: str,
    *,
    olympiad: str | None = None,
    stage: str | None = None,
    grade: int | None = None,
    section: str | None = None,
    limit: int = 10,
) -> list[dict[str, Any]]:
    extra_clauses: list[str] = []
    extra_params: list[Any] = []
    if olympiad:
        extra_clauses.append("p.olympiad = ?")
        extra_params.append(olympiad)
    if stage:
        extra_clauses.append("p.stage = ?")
        extra_params.append(stage)
    if grade is not None:
        extra_clauses.append("p.grade = ?")
        extra_params.append(grade)
    if section:
        extra_clauses.append("p.primary_section = ?")
        extra_params.append(section)

    where_extra = (" AND " + " AND ".join(extra_clauses)) if extra_clauses else ""
    fts_query = _sanitize_fts_query(query)

    rows = []
    if fts_query:
        try:
            sql = f"""
                SELECT p.*, bm25(problems_fts) AS rank
                FROM problems_fts f
                JOIN problems p ON p.id = f.rowid
                WHERE problems_fts MATCH ? {where_extra}
                ORDER BY rank
                LIMIT ?
            """
            rows = conn.execute(sql, [fts_query, *extra_params, limit]).fetchall()
        except sqlite3.OperationalError:
            rows = []

    if not rows:
        like_pat = f"%{query.strip()}%"
        sql_like = f"""
            SELECT p.*, 0.0 AS rank
            FROM problems p
            WHERE (p.title LIKE ? OR p.topics LIKE ? OR p.statement_text LIKE ? OR p.solution_text LIKE ?)
            {where_extra}
            ORDER BY p.year DESC, p.id DESC
            LIMIT ?
        """
        rows = conn.execute(sql_like, [like_pat, like_pat, like_pat, like_pat, *extra_params, limit]).fetchall()

    out = []
    for r in rows:
        item = dict(r)
        item["topics"] = _parse_json_list(item.get("topics"))
        item["secondary_sections"] = _parse_json_list(item.get("secondary_sections"))
        item["task_archetypes"] = _parse_json_list(item.get("task_archetypes"))
        out.append(item)
    return out


def _count_normalized(lists_iter: list[list[str]], top_n: int, total: int) -> list[dict[str, Any]]:
    counts: Counter[str] = Counter()
    forms: defaultdict[str, Counter[str]] = defaultdict(Counter)
    for lst in lists_iter:
        seen_in_prob: set[str] = set()
        for raw in lst:
            s = str(raw).strip()
            if not s:
                continue
            key = s.lower()
            if key in seen_in_prob:
                continue
            seen_in_prob.add(key)
            counts[key] += 1
            forms[key][s] += 1
    out: list[dict[str, Any]] = []
    for key, cnt in counts.most_common(top_n):
        display = forms[key].most_common(1)[0][0]
        out.append({"name": display, "count": cnt, "pct": round(100.0 * cnt / max(total, 1), 1)})
    return out


def compute_deep_stats(
    conn: sqlite3.Connection,
    *,
    olympiad: str | None = None,
    stage: str | None = None,
    grade: int | None = None,
    section: str | None = None,
    year_from: int | None = None,
    year_to: int | None = None,
) -> dict[str, Any]:
    """Compute deep LLM-enriched olympiad stats from `problem_insights` joined with `problems`."""
    clauses = ["1=1"]
    params: list[Any] = []
    if olympiad:
        clauses.append("p.olympiad = ?")
        params.append(olympiad)
    if stage:
        clauses.append("p.stage = ?")
        params.append(stage)
    if grade is not None:
        clauses.append("p.grade = ?")
        params.append(grade)
    if section:
        clauses.append("pi.primary_section = ?")
        params.append(section)
    if year_from is not None:
        clauses.append("p.year >= ?")
        params.append(year_from)
    if year_to is not None:
        clauses.append("p.year <= ?")
        params.append(year_to)

    rows = conn.execute(
        f"""
        SELECT p.id, p.olympiad, p.stage, p.year, p.grade, p.tour, p.problem_num, p.solution_text,
               pi.model_name, pi.is_valid_problem, pi.primary_section AS ai_section,
               pi.summary_ru, pi.key_concepts, pi.named_reactions, pi.key_substances,
               pi.calc_methods, pi.common_traps, pi.difficulty, pi.course_lesson_title
        FROM problem_insights pi
        JOIN problems p ON p.id = pi.problem_id
        WHERE {' AND '.join(clauses)}
        ORDER BY p.year DESC, p.id
        """,
        params,
    ).fetchall()

    excluded_noise = sum(1 for r in rows if r["is_valid_problem"] == 0)
    valid_rows = [r for r in rows if r["is_valid_problem"] == 1]
    total = len(valid_rows)
    if total == 0:
        return {
            "total": 0,
            "excluded_noise_count": excluded_noise,
            "sections": [],
            "key_concepts": [],
            "named_reactions": [],
            "key_substances": [],
            "calc_methods": [],
            "difficulty_dist": {},
            "sample_cards": [],
        }

    sec_counts: Counter[str] = Counter()
    sec_diffs: defaultdict[str, list[int]] = defaultdict(list)
    diff_counts: Counter[int] = Counter()
    concepts_lists: list[list[str]] = []
    reactions_lists: list[list[str]] = []
    substances_lists: list[list[str]] = []
    calc_lists: list[list[str]] = []

    for r in valid_rows:
        sec = r["ai_section"]
        sec_counts[sec] += 1
        sec_diffs[sec].append(int(r["difficulty"] or 3))
        diff_counts[int(r["difficulty"] or 3)] += 1
        concepts_lists.append(_parse_json_list(r["key_concepts"]))
        reactions_lists.append(_parse_json_list(r["named_reactions"]))
        substances_lists.append(_parse_json_list(r["key_substances"]))
        calc_lists.append(_parse_json_list(r["calc_methods"]))

    sections = [
        {
            "section": sec,
            "label_ru": SECTION_LABELS_RU.get(sec, sec),
            "count": cnt,
            "pct": round(100.0 * cnt / total, 1),
            "avg_difficulty": round(sum(sec_diffs[sec]) / len(sec_diffs[sec]), 2),
        }
        for sec, cnt in sec_counts.most_common()
    ]

    sample_cards = [
        {
            "problem_id": r["id"],
            "olympiad": r["olympiad"],
            "stage": r["stage"],
            "year": r["year"],
            "grade": r["grade"],
            "section": SECTION_LABELS_RU.get(r["ai_section"], r["ai_section"]),
            "difficulty": r["difficulty"],
            "summary_ru": r["summary_ru"],
            "named_reactions": _parse_json_list(r["named_reactions"]),
            "common_traps": r["common_traps"],
        }
        for r in valid_rows[:5]
    ]

    return {
        "total": total,
        "excluded_noise_count": excluded_noise,
        "model": valid_rows[0]["model_name"],
        "sections": sections,
        "key_concepts": _count_normalized(concepts_lists, 25, total),
        "named_reactions": _count_normalized(reactions_lists, 20, total),
        "key_substances": _count_normalized(substances_lists, 20, total),
        "calc_methods": _count_normalized(calc_lists, 15, total),
        "difficulty_dist": {str(d): diff_counts.get(d, 0) for d in range(1, 6)},
        "sample_cards": sample_cards,
    }


def _print_deep_stats(data: dict[str, Any]) -> None:
    if data["total"] == 0:
        print("В базе пока нет размеченных карточек (problem_insights). Запусти `run_enrich.bat` или `python -m chem_db.enricher`.")
        return

    print(
        f"Глубокая статистика (модель: {data.get('model', '?')}): "
        f"{data['total']} валидных задач (отсеяно мусора: {data['excluded_noise_count']})\n"
    )
    sec_tbl = [[s["label_ru"], s["count"], f"{s['pct']}%", s["avg_difficulty"]] for s in data["sections"]]
    print("1. Разделы (уточнённые LLM):")
    print(tabulate(sec_tbl, headers=["Раздел", "Задач", "Доля", "Ср. сложность (1-5)"], tablefmt="github"))
    print()

    if data["key_concepts"]:
        tbl = [[c["name"], c["count"], f"{c['pct']}%"] for c in data["key_concepts"]]
        print("2. Топ-25 реальных тем и навыков:")
        print(tabulate(tbl, headers=["Тема / навык", "Задач", "Частота"], tablefmt="github"))
        print()

    if data["named_reactions"]:
        tbl = [[c["name"], c["count"], f"{c['pct']}%"] for c in data["named_reactions"]]
        print("3. Топ-20 именных и опорных реакций:")
        print(tabulate(tbl, headers=["Реакция / схема", "Задач", "Частота"], tablefmt="github"))
        print()

    if data["key_substances"]:
        tbl = [[c["name"], c["count"], f"{c['pct']}%"] for c in data["key_substances"]]
        print("4. Топ-20 ключевых веществ / элементов / классов:")
        print(tabulate(tbl, headers=["Вещество / класс", "Задач", "Частота"], tablefmt="github"))
        print()

    if data["calc_methods"]:
        tbl = [[c["name"], c["count"], f"{c['pct']}%"] for c in data["calc_methods"]]
        print("5. Топ-15 расчётных методов:")
        print(tabulate(tbl, headers=["Метод / уравнение", "Задач", "Частота"], tablefmt="github"))
        print()

    diff_str = " | ".join(f"{k}★: {v}" for k, v in data["difficulty_dist"].items())
    print(f"6. Распределение по сложности: {diff_str}\n")

    if data["sample_cards"]:
        print("7. Примеры разборов и ловушек:")
        for c in data["sample_cards"]:
            rx = f" | Реакции: {', '.join(c['named_reactions'])}" if c["named_reactions"] else ""
            print(f"  - [{c['olympiad'].upper()} {c['year']} {c['stage'].upper()} {c['grade'] or '?'}кл | {c['difficulty']}★] {c['summary_ru']}{rx}")
            if c["common_traps"]:
                print(f"    Ловушка: {c['common_traps']}")


def search_cards(
    conn: sqlite3.Connection,
    query: str | None = None,
    *,
    olympiad: str | None = None,
    stage: str | None = None,
    grade: int | None = None,
    section: str | None = None,
    limit: int = 10,
) -> list[dict[str, Any]]:
    extra_clauses = ["pi.is_valid_problem = 1"]
    extra_params: list[Any] = []
    if olympiad:
        extra_clauses.append("p.olympiad = ?")
        extra_params.append(olympiad)
    if stage:
        extra_clauses.append("p.stage = ?")
        extra_params.append(stage)
    if grade is not None:
        extra_clauses.append("p.grade = ?")
        extra_params.append(grade)
    if section:
        extra_clauses.append("pi.primary_section = ?")
        extra_params.append(section)

    where_sql = " AND ".join(extra_clauses)
    rows = []

    if query and query.strip():
        fts_q = _sanitize_fts_query(query)
        if fts_q:
            try:
                rows = conn.execute(
                    f"""
                    SELECT p.id, p.olympiad, p.stage, p.year, p.grade, p.tour, p.problem_num,
                           pi.*, bm25(problem_insights_fts) AS rank
                    FROM problem_insights_fts f
                    JOIN problem_insights pi ON pi.problem_id = f.rowid
                    JOIN problems p ON p.id = pi.problem_id
                    WHERE problem_insights_fts MATCH ? AND {where_sql}
                    ORDER BY rank
                    LIMIT ?
                    """,
                    [fts_q, *extra_params, limit],
                ).fetchall()
            except sqlite3.OperationalError:
                rows = []

        if not rows:
            pat = f"%{query.strip()}%"
            rows = conn.execute(
                f"""
                SELECT p.id, p.olympiad, p.stage, p.year, p.grade, p.tour, p.problem_num,
                       pi.*, 0.0 AS rank
                FROM problem_insights pi
                JOIN problems p ON p.id = pi.problem_id
                WHERE (pi.summary_ru LIKE ? OR pi.key_concepts LIKE ? OR pi.named_reactions LIKE ?
                       OR pi.key_substances LIKE ? OR pi.common_traps LIKE ? OR pi.course_lesson_title LIKE ?)
                  AND {where_sql}
                ORDER BY pi.difficulty DESC, p.year DESC
                LIMIT ?
                """,
                [pat, pat, pat, pat, pat, pat, *extra_params, limit],
            ).fetchall()
    else:
        rows = conn.execute(
            f"""
            SELECT p.id, p.olympiad, p.stage, p.year, p.grade, p.tour, p.problem_num, pi.*
            FROM problem_insights pi
            JOIN problems p ON p.id = pi.problem_id
            WHERE {where_sql}
            ORDER BY pi.difficulty DESC, p.year DESC, p.id
            LIMIT ?
            """,
            [*extra_params, limit],
        ).fetchall()

    out = []
    for r in rows:
        item = dict(r)
        for col in ("key_concepts", "named_reactions", "key_substances", "calc_methods"):
            item[col] = _parse_json_list(item.get(col))
        out.append(item)
    return out


def export_course_blueprint(
    db_path: Path | str = DB_DEFAULT_PATH,
    output_path: Path | str = DATA_DIR / "course_blueprint.json",
) -> Path:
    """Export an ROI-ranked curriculum blueprint JSON ready for the future course app."""
    init_db(db_path)
    out = Path(output_path)

    track_defs = [
        ("vsosh_she_me", "ВсОШ: Школьный и муниципальный этапы (база)", "olympiad = 'vsosh' AND stage IN ('she', 'me')"),
        ("vsosh_re", "ВсОШ: Региональный этап", "olympiad = 'vsosh' AND stage = 're'"),
        ("vsosh_ze", "ВсОШ: Заключительный этап", "olympiad = 'vsosh' AND stage = 'ze'"),
        ("perechnevye_ze", "Перечневые 1 уровня: Всесиб и МОШ (ЗЭ)", "olympiad IN ('vsesib', 'mosh') AND stage = 'ze'"),
    ]

    with get_connection(db_path) as conn:
        insights_count = conn.execute(
            "SELECT COUNT(*) FROM problem_insights WHERE is_valid_problem = 1"
        ).fetchone()[0]
        use_insights = insights_count > 0

        total_all = (
            insights_count
            if use_insights
            else conn.execute("SELECT COUNT(*) FROM problems").fetchone()[0]
        )
        tracks_payload: dict[str, Any] = {}

        for track_id, track_title, track_sql in track_defs:
            if use_insights:
                rows = conn.execute(
                    f"""
                    SELECT p.*, pi.primary_section AS eff_section, pi.summary_ru,
                           pi.key_concepts, pi.named_reactions, pi.calc_methods,
                           pi.common_traps, pi.difficulty, pi.course_lesson_title
                    FROM problems p
                    JOIN problem_insights pi ON pi.problem_id = p.id
                    WHERE pi.is_valid_problem = 1 AND ({track_sql})
                    ORDER BY p.year DESC, p.id
                    """
                ).fetchall()
            else:
                rows = conn.execute(
                    f"SELECT *, primary_section AS eff_section FROM problems WHERE {track_sql} ORDER BY year DESC, id"
                ).fetchall()

            # Group into grade buckets plus an 'all' bucket
            buckets: dict[str, list[sqlite3.Row]] = {"all": list(rows)}
            for g in (7, 8, 9, 10, 11):
                g_rows = [r for r in rows if r["grade"] == g]
                if g_rows:
                    buckets[str(g)] = g_rows

            grades_data: dict[str, Any] = {}
            for g_key, g_rows in buckets.items():
                total_g = len(g_rows)
                if total_g == 0:
                    continue

                sec_groups: defaultdict[str, list[sqlite3.Row]] = defaultdict(list)
                for r in g_rows:
                    sec_groups[r["eff_section"]].append(r)

                modules: list[dict[str, Any]] = []
                for sec, sec_rows in sec_groups.items():
                    freq_pct = round(100.0 * len(sec_rows) / total_g, 1)
                    if use_insights:
                        diffs = [float(r["difficulty"] or 3) for r in sec_rows]
                        avg_diff = round(sum(diffs) / len(diffs), 2)
                        module_roi = round(freq_pct * (1.0 + avg_diff / 5.0), 2)
                        avg_pts = None
                    else:
                        pts_vals = [float(r["max_points"]) for r in sec_rows if r["max_points"] is not None]
                        avg_pts = round(sum(pts_vals) / len(pts_vals), 1) if pts_vals else None
                        avg_diff = None
                        module_roi = round(freq_pct * (1.0 + (avg_pts if avg_pts is not None else 15.0) / 25.0), 2)

                    topic_rows: defaultdict[str, list[sqlite3.Row]] = defaultdict(list)
                    topic_display: dict[str, Counter[str]] = defaultdict(Counter)
                    for r in sec_rows:
                        if use_insights:
                            concepts = _parse_json_list(r["key_concepts"])
                            if not concepts and r["course_lesson_title"]:
                                concepts = [r["course_lesson_title"]]
                            if not concepts:
                                concepts = [f"Задачи раздела: {SECTION_LABELS_RU.get(sec, sec)}"]
                            for c_raw in concepts:
                                c_key = c_raw.strip().lower()
                                topic_rows[c_key].append(r)
                                topic_display[c_key][c_raw.strip()] += 1
                        else:
                            tlist = _parse_json_list(r["topics"])
                            if not tlist:
                                lbl = f"Общие задачи: {SECTION_LABELS_RU.get(sec, sec)}"
                                topic_rows[lbl].append(r)
                                topic_display[lbl][lbl] += 1
                            else:
                                for t in tlist:
                                    topic_rows[t].append(r)
                                    topic_display[t][t] += 1

                    lessons: list[dict[str, Any]] = []
                    for t_key, t_rows in topic_rows.items():
                        topic_name = topic_display[t_key].most_common(1)[0][0]
                        t_freq = round(100.0 * len(t_rows) / total_g, 1)
                        sorted_samples = sorted(
                            t_rows,
                            key=lambda r: (1 if (r["solution_text"] or "").strip() else 0, r["year"]),
                            reverse=True,
                        )
                        if use_insights:
                            t_diffs = [float(r["difficulty"] or 3) for r in t_rows]
                            t_avg_diff = round(sum(t_diffs) / len(t_diffs), 2)
                            lesson_roi = round(t_freq * (1.0 + t_avg_diff / 5.0), 2)
                            rx_list = _count_normalized(
                                [_parse_json_list(r["named_reactions"]) for r in t_rows], 5, len(t_rows)
                            )
                            calc_list = _count_normalized(
                                [_parse_json_list(r["calc_methods"]) for r in t_rows], 5, len(t_rows)
                            )
                            traps = [r["common_traps"] for r in sorted_samples if r["common_traps"]][:3]
                            lessons.append(
                                {
                                    "topic": topic_name,
                                    "problem_count": len(t_rows),
                                    "frequency_pct": t_freq,
                                    "avg_difficulty": t_avg_diff,
                                    "roi_score": lesson_roi,
                                    "named_reactions": [x["name"] for x in rx_list],
                                    "calc_methods": [x["name"] for x in calc_list],
                                    "sample_traps": traps,
                                    "sample_problem_ids": [r["id"] for r in sorted_samples[:10]],
                                }
                            )
                        else:
                            t_pts_vals = [float(r["max_points"]) for r in t_rows if r["max_points"] is not None]
                            t_avg_pts = round(sum(t_pts_vals) / len(t_pts_vals), 1) if t_pts_vals else None
                            lesson_roi = round(
                                t_freq * (1.0 + (t_avg_pts if t_avg_pts is not None else 15.0) / 25.0),
                                2,
                            )
                            lessons.append(
                                {
                                    "topic": topic_name,
                                    "problem_count": len(t_rows),
                                    "frequency_pct": t_freq,
                                    "avg_points": t_avg_pts,
                                    "roi_score": lesson_roi,
                                    "sample_problem_ids": [r["id"] for r in sorted_samples[:10]],
                                }
                            )

                    lessons.sort(key=lambda x: x["roi_score"], reverse=True)
                    mod_entry: dict[str, Any] = {
                        "section": sec,
                        "title_ru": SECTION_LABELS_RU.get(sec, sec),
                        "problem_count": len(sec_rows),
                        "frequency_pct": freq_pct,
                        "roi_score": module_roi,
                        "lessons": lessons,
                    }
                    if use_insights:
                        mod_entry["avg_difficulty"] = avg_diff
                    else:
                        mod_entry["avg_points"] = avg_pts
                    modules.append(mod_entry)

                modules.sort(key=lambda x: x["roi_score"], reverse=True)
                grades_data[g_key] = {
                    "problem_count": total_g,
                    "modules": modules,
                }

            tracks_payload[track_id] = {
                "title_ru": track_title,
                "total_problems": len(rows),
                "by_grade": grades_data,
            }

    blueprint = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "source_mode": "llm_insights" if use_insights else "regex_heuristic",
        "total_problems_in_db": total_all,
        "roi_formula": (
            "frequency_pct * (1 + avg_difficulty / 5)"
            if use_insights
            else "frequency_pct * (1 + avg_points / 25)"
        ),
        "tracks": tracks_payload,
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(blueprint, ensure_ascii=False, indent=2), encoding="utf-8")
    return out


def _format_card_markdown(card: dict[str, Any]) -> str:
    ol_lbl = OLYMPIAD_LABELS.get(card["olympiad"], card["olympiad"])
    st_lbl = STAGE_LABELS.get(card["stage"], card["stage"])
    sec_lbl = SECTION_LABELS_RU.get(card["primary_section"], card["primary_section"])
    sol_tag = "с решением" if card["has_solution"] else "без решения"
    lines = [
        f"### [{card['problem_id']}] {ol_lbl} {card['year']} {st_lbl} | {card['grade'] or '?'} кл | Тур {card['tour']} | №{card['problem_num']} | {sec_lbl} | {card['difficulty']}★ ({sol_tag}, {card['statement_len']} зн.)",
    ]
    if card["course_lesson_title"]:
        lines.append(f"- **Урок:** {card['course_lesson_title']}")
    lines.append(f"- **Суть:** {card['summary_ru']}")
    if card["key_concepts"]:
        lines.append(f"- **Навыки:** {', '.join(card['key_concepts'])}")
    if card["named_reactions"]:
        lines.append(f"- **Реакции:** {', '.join(card['named_reactions'])}")
    if card["key_substances"]:
        lines.append(f"- **Вещества:** {', '.join(card['key_substances'])}")
    if card["calc_methods"]:
        lines.append(f"- **Расчёты:** {', '.join(card['calc_methods'])}")
    if card["common_traps"]:
        lines.append(f"- **Ловушка:** {card['common_traps']}")
    return "\n".join(lines)


def _render_cards_markdown_doc(title: str, grouped: dict[str, list[dict[str, Any]]], total_count: int) -> str:
    parts = [f"# {title}", "", f"Всего валидных карточек: **{total_count}**", ""]
    for stage_key, stage_cards in grouped.items():
        if not stage_cards:
            continue
        oly, st = stage_key.split("_", 1)
        sec_hdr = f"{OLYMPIAD_LABELS.get(oly, oly)} — {STAGE_LABELS.get(st, st)} ({len(stage_cards)} задач)"
        parts.append(f"## {sec_hdr}")
        parts.append("")
        for card in stage_cards:
            parts.append(_format_card_markdown(card))
            parts.append("")
    return "\n".join(parts).strip() + "\n"


def export_cards_bundle(
    db_path: Path | str = DB_DEFAULT_PATH,
    out_dir: Path | str = DATA_DIR,
) -> dict[str, Any]:
    """Export all valid LLM-enriched problem cards into portable JSON and Markdown bundles."""
    init_db(db_path)
    target_dir = Path(out_dir)
    target_dir.mkdir(parents=True, exist_ok=True)
    stage_dir = target_dir / "cards_by_stage"
    stage_dir.mkdir(parents=True, exist_ok=True)

    with get_connection(db_path) as conn:
        rows = conn.execute(
            """
            SELECT p.id AS problem_id, p.olympiad, p.stage, p.year, p.grade, p.tour, p.problem_num,
                   CASE WHEN length(trim(COALESCE(p.solution_text, ''))) > 0 THEN 1 ELSE 0 END AS has_solution,
                   length(COALESCE(p.statement_text, '')) AS statement_len,
                   pi.primary_section, pi.difficulty, pi.course_lesson_title, pi.summary_ru,
                   pi.key_concepts, pi.named_reactions, pi.key_substances, pi.calc_methods, pi.common_traps
            FROM problem_insights pi
            JOIN problems p ON p.id = pi.problem_id
            WHERE pi.is_valid_problem = 1
            ORDER BY p.olympiad, p.stage, p.year DESC, p.grade, p.id
            """
        ).fetchall()

    cards: list[dict[str, Any]] = []
    grouped: defaultdict[str, list[dict[str, Any]]] = defaultdict(list)
    counts_by_stage: dict[str, int] = {}

    for r in rows:
        card = {
            "problem_id": r["problem_id"],
            "olympiad": r["olympiad"],
            "stage": r["stage"],
            "year": r["year"],
            "grade": r["grade"],
            "tour": r["tour"],
            "problem_num": r["problem_num"],
            "has_solution": bool(r["has_solution"]),
            "statement_len": int(r["statement_len"] or 0),
            "primary_section": r["primary_section"],
            "difficulty": int(r["difficulty"] or 3),
            "course_lesson_title": r["course_lesson_title"] or "",
            "summary_ru": r["summary_ru"] or "",
            "key_concepts": _parse_json_list(r["key_concepts"]),
            "named_reactions": _parse_json_list(r["named_reactions"]),
            "key_substances": _parse_json_list(r["key_substances"]),
            "calc_methods": _parse_json_list(r["calc_methods"]),
            "common_traps": r["common_traps"] or "",
        }
        cards.append(card)
        stage_key = f"{card['olympiad']}_{card['stage']}"
        grouped[stage_key].append(card)

    for stage_key, stage_cards in grouped.items():
        counts_by_stage[stage_key] = len(stage_cards)
        oly, st = stage_key.split("_", 1)
        title = f"Карточки задач: {OLYMPIAD_LABELS.get(oly, oly)} {STAGE_LABELS.get(st, st)}"
        stage_md = _render_cards_markdown_doc(title, {stage_key: stage_cards}, len(stage_cards))
        (stage_dir / f"{stage_key}.md").write_text(stage_md, encoding="utf-8")

    json_path = target_dir / "olymp_cards.json"
    json_payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_valid_cards": len(cards),
        "counts_by_stage": counts_by_stage,
        "cards": cards,
    }
    json_path.write_text(json.dumps(json_payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    md_path = target_dir / "olymp_cards.md"
    md_text = _render_cards_markdown_doc("Полный каталог карточек олимпиадных задач", grouped, len(cards))
    md_path.write_text(md_text, encoding="utf-8")

    return {
        "total_valid_cards": len(cards),
        "counts_by_stage": counts_by_stage,
        "json_path": str(json_path),
        "md_path": str(md_path),
        "stage_dir": str(stage_dir),
    }


def main() -> None:
    _configure_utf8_stdout()
    ap = argparse.ArgumentParser(description="Analytics & course export CLI for Chemistry Olympiad DB.")
    ap.add_argument("--db", default=str(DB_DEFAULT_PATH), help="Path to SQLite database")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_sum = sub.add_parser("summary", help="Show counts of documents and parsed problems")
    p_sum.add_argument("--json", action="store_true", help="Output JSON")

    p_st = sub.add_parser("stats", help="Show frequency & points breakdown by section/topic/year")
    p_st.add_argument("--olympiad", choices=["vsosh", "mosh", "vsesib"])
    p_st.add_argument("--stage", choices=["she", "me", "re", "ze"])
    p_st.add_argument("--grade", type=int)
    p_st.add_argument("--year-from", type=int)
    p_st.add_argument("--year-to", type=int)
    p_st.add_argument("--tour", choices=["1", "2", "prac"])
    p_st.add_argument("--elective-only", action="store_true")
    p_st.add_argument("--json", action="store_true")

    p_sr = sub.add_parser("search", help="Full-text FTS5 search over tasks and solutions")
    p_sr.add_argument("query", help="Search keywords")
    p_sr.add_argument("--olympiad", choices=["vsosh", "mosh", "vsesib"])
    p_sr.add_argument("--stage", choices=["she", "me", "re", "ze"])
    p_sr.add_argument("--grade", type=int)
    p_sr.add_argument("--section", choices=list(SECTION_LABELS_RU.keys()))
    p_sr.add_argument("--limit", type=int, default=10)
    p_sr.add_argument("--full", action="store_true", help="Print full statement and solution")
    p_sr.add_argument("--json", action="store_true")

    p_exp = sub.add_parser("export-courses", help="Export ROI-ranked course blueprint JSON")
    p_exp.add_argument("--output", default=str(DATA_DIR / "course_blueprint.json"))

    p_ecb = sub.add_parser("export-cards", help="Export portable JSON and Markdown card bundles for all valid problems")
    p_ecb.add_argument("--out-dir", default=str(DATA_DIR))

    p_ds = sub.add_parser("deep-stats", help="Show deep LLM-enriched stats (concepts, named reactions, traps)")
    p_ds.add_argument("--olympiad", choices=["vsosh", "mosh", "vsesib"])
    p_ds.add_argument("--stage", choices=["she", "me", "re", "ze"])
    p_ds.add_argument("--grade", type=int)
    p_ds.add_argument("--section", choices=list(SECTION_LABELS_RU.keys()))
    p_ds.add_argument("--year-from", type=int)
    p_ds.add_argument("--year-to", type=int)
    p_ds.add_argument("--json", action="store_true")

    p_cd = sub.add_parser("cards", help="Search or inspect LLM-enriched olympiad problem cards")
    p_cd.add_argument("query", nargs="?", default="", help="Optional search query")
    p_cd.add_argument("--olympiad", choices=["vsosh", "mosh", "vsesib"])
    p_cd.add_argument("--stage", choices=["she", "me", "re", "ze"])
    p_cd.add_argument("--grade", type=int)
    p_cd.add_argument("--section", choices=list(SECTION_LABELS_RU.keys()))
    p_cd.add_argument("--limit", type=int, default=10)
    p_cd.add_argument("--json", action="store_true")

    args = ap.parse_args()

    if args.cmd == "summary":
        print_summary(args.db, as_json=args.json)
    elif args.cmd == "stats":
        init_db(args.db)
        with get_connection(args.db) as conn:
            data = compute_stats(
                conn,
                olympiad=args.olympiad,
                stage=args.stage,
                grade=args.grade,
                year_from=args.year_from,
                year_to=args.year_to,
                tour=args.tour,
                elective_only=args.elective_only,
            )
        if args.json:
            print(json.dumps(data, ensure_ascii=False, indent=2))
        else:
            _print_stats(data)
    elif args.cmd == "search":
        init_db(args.db)
        with get_connection(args.db) as conn:
            hits = search_problems(
                conn,
                args.query,
                olympiad=args.olympiad,
                stage=args.stage,
                grade=args.grade,
                section=args.section,
                limit=args.limit,
            )
        if args.json:
            print(json.dumps(hits, ensure_ascii=False, indent=2))
        elif not hits:
            print("Ничего не найдено.")
        else:
            for h in hits:
                ol_lbl = OLYMPIAD_LABELS.get(h["olympiad"], h["olympiad"])
                st_lbl = STAGE_LABELS.get(h["stage"], h["stage"])
                sec_lbl = SECTION_LABELS_RU.get(h["primary_section"], h["primary_section"])
                pts_str = f"{h['max_points']} б." if h["max_points"] is not None else "б/о"
                print(
                    f"[ID={h['id']}] {ol_lbl} {h['year']} {st_lbl} | {h['grade'] or '?'} кл | "
                    f"Тур {h['tour']} | Задача {h['problem_num']} ({pts_str}) | {sec_lbl}"
                )
                if h["title"]:
                    print(f"  Заголовок: {h['title']}")
                if h["topics"]:
                    print(f"  Темы: {', '.join(h['topics'])}")
                if args.full:
                    print(f"  --- Условие ---\n{h['statement_text']}\n")
                    if h["solution_text"]:
                        print(f"  --- Решение ---\n{h['solution_text']}\n")
                else:
                    preview = re.sub(r"\s+", " ", h["statement_text"])[:220]
                    print(f"  Фрагмент: {preview}...")
                print("-" * 72)
    elif args.cmd == "export-courses":
        dest = export_course_blueprint(args.db, args.output)
        print(f"План курсов экспортирован: {dest}")
    elif args.cmd == "export-cards":
        res = export_cards_bundle(args.db, args.out_dir)
        print(json.dumps(res, ensure_ascii=False, indent=2))
    elif args.cmd == "deep-stats":
        init_db(args.db)
        with get_connection(args.db) as conn:
            data = compute_deep_stats(
                conn,
                olympiad=args.olympiad,
                stage=args.stage,
                grade=args.grade,
                section=args.section,
                year_from=args.year_from,
                year_to=args.year_to,
            )
        if args.json:
            print(json.dumps(data, ensure_ascii=False, indent=2))
        else:
            _print_deep_stats(data)
    elif args.cmd == "cards":
        init_db(args.db)
        with get_connection(args.db) as conn:
            hits = search_cards(
                conn,
                args.query or None,
                olympiad=args.olympiad,
                stage=args.stage,
                grade=args.grade,
                section=args.section,
                limit=args.limit,
            )
        if args.json:
            print(json.dumps(hits, ensure_ascii=False, indent=2))
        elif not hits:
            print("Карточек по заданным параметрам не найдено.")
        else:
            for c in hits:
                ol_lbl = OLYMPIAD_LABELS.get(c["olympiad"], c["olympiad"])
                st_lbl = STAGE_LABELS.get(c["stage"], c["stage"])
                sec_lbl = SECTION_LABELS_RU.get(c["primary_section"], c["primary_section"])
                print(
                    f"[ID={c['problem_id']}] {ol_lbl} {c['year']} {st_lbl} | {c['grade'] or '?'} кл | "
                    f"Тур {c['tour']} | №{c['problem_num']} | {sec_lbl} | {c['difficulty']}★"
                )
                print(f"  Урок: {c['course_lesson_title']}")
                print(f"  Суть: {c['summary_ru']}")
                if c["key_concepts"]:
                    print(f"  Навыки: {', '.join(c['key_concepts'])}")
                if c["named_reactions"]:
                    print(f"  Реакции: {', '.join(c['named_reactions'])}")
                if c["key_substances"]:
                    print(f"  Вещества: {', '.join(c['key_substances'])}")
                if c["calc_methods"]:
                    print(f"  Расчёты: {', '.join(c['calc_methods'])}")
                if c["common_traps"]:
                    print(f"  Ловушка: {c['common_traps']}")
                print("-" * 72)


if __name__ == "__main__":
    main()
