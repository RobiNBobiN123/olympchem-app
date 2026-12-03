"""Export compact, verified mobile-curriculum JSON from olymp_chem.sqlite & course_blueprint.json."""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from chem_db.schema import DB_DEFAULT_PATH, get_connection

BLUEPRINT_PATH = ROOT / "data" / "course_blueprint.json"
WEB_DATA_OUT = ROOT / "web" / "src" / "data" / "curriculum.json"

TRACK_META = [
    ("vsosh_re", "РЭ", "ВсОШ РЭ", "Региональный этап (200 задач)"),
    ("vsosh_ze", "ЗЭ", "ВсОШ ЗЭ", "Заключительный этап (437 задач)"),
    ("perechnevye_ze", "Всесиб/МОШ", "Всесиб и МОШ", "Перечневые I уровня (136 задач)"),
]

SECTION_META = [
    ("inorganic", "Неорганика", "Неорганическая химия"),
    ("physical", "Физхимия", "Физическая химия"),
    ("organic", "Органика", "Органическая химия"),
    ("analytical", "Аналитика", "Аналитическая химия"),
    ("biochem_polymers", "Биохимия", "Биохимия и полимеры"),
]

OLY_LABELS = {"vsosh": "ВсОШ", "vsesib": "Всесиб", "mosh": "МОШ"}
STAGE_LABELS = {"re": "РЭ", "ze": "ЗЭ", "she": "ШЭ", "me": "МЭ"}

UPPER_TOKENS = {"ОВР", "ЯМР", "ЭДТА", "ТСХ", "ДНК", "РНК", "ПВХ", "РСА", "ФХМ"}


def smart_capitalize(text: str) -> str:
    s = (text or "").strip()
    if not s:
        return s
    first_word = s.split()[0]
    if first_word.upper() in UPPER_TOKENS or first_word in ("pH", "m/z"):
        return s
    return s[0].upper() + s[1:]


def clean_clip(text: str, limit: int) -> str:
    s = (text or "").strip()
    if len(s) <= limit:
        return s
    cut = s[:limit]
    for sep in ("\n\n", ". ", "\n"):
        pos = cut.rfind(sep)
        if pos >= int(limit * 0.65):
            return cut[: pos + (1 if sep == ". " else 0)].rstrip() + "…"
    return cut.rstrip() + "…"


def stable_shuffle(items: list[Any], seed_str: str) -> list[Any]:
    return sorted(items, key=lambda x: hashlib.md5(f"{seed_str}:{x}".encode("utf-8")).hexdigest())


def pick_lessons(raw_lessons: list[dict[str, Any]], max_lessons: int = 8) -> list[dict[str, Any]]:
    chosen: list[dict[str, Any]] = []
    seen_titles: set[str] = set()
    used_id_sets: list[set[int]] = []

    for les in raw_lessons:
        title = smart_capitalize(les["topic"])
        low = title.lower()
        if low in seen_titles:
            continue
        pids = set(les.get("sample_problem_ids") or [])
        # Skip lessons whose sample problem set is almost completely covered by an already-selected bigger lesson
        if pids and any(len(pids - prev) == 0 for prev in used_id_sets):
            continue
        overlap_too_high = False
        if pids and len(pids) >= 2:
            for prev in used_id_sets:
                if len(pids & prev) / len(pids) >= 0.75:
                    overlap_too_high = True
                    break
        if overlap_too_high and len(chosen) >= 4:
            continue

        seen_titles.add(low)
        used_id_sets.append(pids)
        chosen.append(les)
        if len(chosen) >= max_lessons:
            break

    # Order progressively: foundational / easier difficulty at bottom (Node 1) -> harder at top (Node N)
    chosen.sort(key=lambda l: (round(float(l.get("avg_difficulty") or 3.0), 1), -int(l.get("problem_count") or 1)))
    return chosen


def build_quiz_questions(
    lesson_id: str,
    section: str,
    problems: list[dict[str, Any]],
    traps_pool_by_sec: dict[str, list[str]],
    rx_pool_by_sec: dict[str, list[str]],
    calc_pool_by_sec: dict[str, list[str]],
) -> list[dict[str, Any]]:
    questions: list[dict[str, Any]] = []

    # Question 1: Jury Trap identification from real problem
    trap_probs = [p for p in problems if p["trap"] and len(p["trap"]) >= 24]
    if trap_probs:
        tp = trap_probs[0]
        correct = clean_clip(tp["trap"], 150)
        other_traps = [
            clean_clip(t, 150)
            for s, tlist in traps_pool_by_sec.items()
            if s != section
            for t in tlist
            if t.lower() != tp["trap"].lower()
        ]
        other_traps = list(dict.fromkeys(other_traps))
        picked_distractors = stable_shuffle(other_traps, f"{lesson_id}:trap")[:3]
        if len(picked_distractors) == 3:
            options = stable_shuffle([correct, *picked_distractors], f"{lesson_id}:opt1")
            sum_clean = clean_clip(tp["summary"], 170).rstrip(".")
            questions.append(
                {
                    "id": f"{lesson_id}-q1",
                    "badge": "Анти-ловушка жюри",
                    "prompt": f"Задача {tp['sourceLabel']}: «{sum_clean}». На чём здесь чаще всего теряют баллы?",
                    "options": options,
                    "correctIndex": options.index(correct),
                    "explanation": f"Верный ориентир для {tp['sourceLabel']}: {tp['trap']}",
                }
            )

    # Question 2: Named reaction or calc method match (masked inside summary)
    for p in problems:
        candidate_list = p["reactions"] if p["reactions"] else p["calcMethods"]
        is_rx = bool(p["reactions"])
        if not candidate_list:
            continue
        target_item = candidate_list[0]
        pool = rx_pool_by_sec if is_rx else calc_pool_by_sec
        distractors = [
            item
            for s, ilist in pool.items()
            if s != section
            for item in ilist
            if item.lower() != target_item.lower()
        ]
        distractors = list(dict.fromkeys(distractors))
        picked = stable_shuffle(distractors, f"{lesson_id}:m2")[:3]
        if len(picked) == 3:
            masked_summary = clean_clip(
                re.sub(re.escape(target_item), "[…]", p["summary"], flags=re.IGNORECASE),
                180,
            ).rstrip(".")
            options = stable_shuffle([target_item, *picked], f"{lesson_id}:opt2")
            questions.append(
                {
                    "id": f"{lesson_id}-q2",
                    "badge": "Именная реакция" if is_rx else "Расчётный метод",
                    "prompt": (
                        f"Для задачи ({p['sourceLabel']}): «{masked_summary}» — "
                        + ("какая реакция лежит в основе схемы?" if is_rx else "какой расчётный приём здесь ключевой?")
                    ),
                    "options": options,
                    "correctIndex": options.index(target_item),
                    "explanation": f"В авторском разборе используется «{target_item}».",
                }
            )
            break

    # Fallback if neither trap nor reaction produced 2 questions
    if not questions and problems:
        p = problems[0]
        correct = f"{p['difficulty']}★ — {clean_clip(p['summary'], 120)}"
        other_traps = [
            clean_clip(t, 120)
            for s, tlist in traps_pool_by_sec.items()
            if s != section
            for t in tlist
        ]
        picked = stable_shuffle(list(dict.fromkeys(other_traps)), f"{lesson_id}:fb")[:3]
        if len(picked) == 3:
            options = stable_shuffle([correct, *picked], f"{lesson_id}:fbopt")
            questions.append(
                {
                    "id": f"{lesson_id}-q1",
                    "badge": "Проверка темы",
                    "prompt": f"Какое описание соответствует реальному прототипу {p['sourceLabel']}?",
                    "options": options,
                    "correctIndex": options.index(correct),
                    "explanation": p["trap"] or p["summary"],
                }
            )

    return questions[:2]


def main() -> None:
    bp = json.loads(BLUEPRINT_PATH.read_text(encoding="utf-8"))

    with get_connection(DB_DEFAULT_PATH) as conn:
        rows = conn.execute(
            """
            SELECT p.id, p.olympiad, p.stage, p.year, p.grade, p.tour, p.problem_num,
                   p.statement_text, p.solution_text,
                   pi.primary_section, pi.difficulty, pi.course_lesson_title,
                   pi.summary_ru, pi.key_concepts, pi.named_reactions,
                   pi.key_substances, pi.calc_methods, pi.common_traps
            FROM problems p
            JOIN problem_insights pi ON pi.problem_id = p.id
            WHERE pi.is_valid_problem = 1
            ORDER BY p.year DESC, pi.difficulty DESC, p.id
            """
        ).fetchall()

    problems_by_id: dict[int, dict[str, Any]] = {}
    traps_pool_by_sec: defaultdict[str, list[str]] = defaultdict(list)
    rx_pool_by_sec: defaultdict[str, list[str]] = defaultdict(list)
    calc_pool_by_sec: defaultdict[str, list[str]] = defaultdict(list)
    traps_deck_raw: list[dict[str, Any]] = []

    for r in rows:
        sec = r["primary_section"]
        rx = json.loads(r["named_reactions"] or "[]")
        subs = json.loads(r["key_substances"] or "[]")
        calc = json.loads(r["calc_methods"] or "[]")
        concepts = json.loads(r["key_concepts"] or "[]")
        trap = (r["common_traps"] or "").strip()

        ol_lbl = OLY_LABELS.get(r["olympiad"], r["olympiad"])
        st_lbl = STAGE_LABELS.get(r["stage"], r["stage"])
        tour_lbl = "прак" if r["tour"] == "prac" else f"тур {r['tour']}"
        src_lbl = f"{ol_lbl} {r['year']} {st_lbl}, {r['grade'] or '?'} кл ({tour_lbl})"

        p_obj = {
            "id": r["id"],
            "olympiad": r["olympiad"],
            "stage": r["stage"],
            "year": r["year"],
            "grade": r["grade"],
            "tour": r["tour"],
            "problemNum": r["problem_num"],
            "sourceLabel": src_lbl,
            "difficulty": int(r["difficulty"] or 3),
            "lessonTitle": r["course_lesson_title"] or "",
            "summary": (r["summary_ru"] or "").strip(),
            "statement": clean_clip(r["statement_text"] or "", 1350),
            "solution": clean_clip(r["solution_text"] or "", 1350),
            "trap": trap,
            "concepts": concepts[:4],
            "reactions": rx[:4],
            "substances": subs[:4],
            "calcMethods": calc[:3],
        }
        problems_by_id[r["id"]] = p_obj

        if trap and 25 <= len(trap) <= 170:
            traps_pool_by_sec[sec].append(trap)
        for item in rx:
            if len(item) >= 4:
                rx_pool_by_sec[sec].append(item)
        for item in calc:
            if len(item) >= 4:
                calc_pool_by_sec[sec].append(item)

        if trap and len(trap) >= 30 and p_obj["difficulty"] >= 3:
            traps_deck_raw.append(
                {
                    "id": f"trap-{r['id']}",
                    "problemId": r["id"],
                    "section": sec,
                    "sourceLabel": src_lbl,
                    "difficulty": p_obj["difficulty"],
                    "lessonTitle": p_obj["lessonTitle"],
                    "summary": clean_clip(p_obj["summary"], 210),
                    "trap": trap,
                    "substances": subs[:3],
                }
            )

    tracks_out: list[dict[str, Any]] = []
    for track_id, short_suffix, short_title, subtitle in TRACK_META:
        tr = bp["tracks"].get(track_id)
        if not tr or not tr.get("total_problems"):
            continue
        raw_modules = {m["section"]: m for m in tr["by_grade"].get("all", {}).get("modules", [])}
        sections_out: list[dict[str, Any]] = []

        for sec_id, sec_short, sec_full in SECTION_META:
            mod = raw_modules.get(sec_id)
            if not mod or not mod.get("lessons"):
                continue
            selected = pick_lessons(mod["lessons"], max_lessons=8)
            lessons_out: list[dict[str, Any]] = []
            for idx, les in enumerate(selected, start=1):
                les_id = f"{track_id}:{sec_id}:{idx}"
                pids = les.get("sample_problem_ids") or []
                attached_probs = [problems_by_id[pid] for pid in pids if pid in problems_by_id]
                # Prefer problems that have both statement & solution
                attached_probs.sort(key=lambda x: (1 if x["solution"] else 0, x["difficulty"], x["year"]), reverse=True)
                attached_probs = attached_probs[:3]

                subs_agg = list(dict.fromkeys(s for p in attached_probs for s in p["substances"]))[:6]
                rx_agg = list(dict.fromkeys([*(les.get("named_reactions") or []), *(rx for p in attached_probs for rx in p["reactions"])]))[:5]
                calc_agg = list(dict.fromkeys([*(les.get("calc_methods") or []), *(c for p in attached_probs for c in p["calcMethods"])]))[:4]
                traps_agg = list(dict.fromkeys([*(les.get("sample_traps") or []), *(p["trap"] for p in attached_probs if p["trap"])]))[:3]
                concepts_agg = list(dict.fromkeys(c for p in attached_probs for c in p["concepts"]))[:5]

                quiz = build_quiz_questions(
                    les_id,
                    sec_id,
                    attached_probs,
                    traps_pool_by_sec,
                    rx_pool_by_sec,
                    calc_pool_by_sec,
                )

                lessons_out.append(
                    {
                        "id": les_id,
                        "index": idx,
                        "title": smart_capitalize(les["topic"]),
                        "problemCount": les["problem_count"],
                        "frequencyPct": les["frequency_pct"],
                        "avgDifficulty": round(float(les.get("avg_difficulty") or 3.0), 1),
                        "roiScore": les["roi_score"],
                        "concepts": concepts_agg,
                        "namedReactions": rx_agg,
                        "keySubstances": subs_agg,
                        "calcMethods": calc_agg,
                        "traps": traps_agg,
                        "problems": attached_probs,
                        "quiz": quiz,
                    }
                )

            sections_out.append(
                {
                    "id": sec_id,
                    "shortName": sec_short,
                    "fullName": sec_full,
                    "headerTitle": f"{sec_short} {short_suffix}",
                    "problemCount": mod["problem_count"],
                    "frequencyPct": mod["frequency_pct"],
                    "avgDifficulty": round(float(mod.get("avg_difficulty") or 3.5), 1),
                    "roiScore": mod["roi_score"],
                    "lessons": lessons_out,
                }
            )

        tracks_out.append(
            {
                "id": track_id,
                "shortSuffix": short_suffix,
                "title": short_title,
                "subtitle": subtitle,
                "totalProblems": tr["total_problems"],
                "sections": sections_out,
            }
        )

    # Curate balanced trapsDeck across all 5 sections (~12 per section = up to 60 cards)
    seen_trap_text: set[str] = set()
    traps_deck: list[dict[str, Any]] = []
    sec_counts: defaultdict[str, int] = defaultdict(int)
    for item in traps_deck_raw:
        low = item["trap"].lower()
        if low in seen_trap_text:
            continue
        sec = item["section"]
        if sec not in {s[0] for s in SECTION_META} or sec_counts[sec] >= 12:
            continue
        seen_trap_text.add(low)
        sec_counts[sec] += 1
        traps_deck.append(item)

    payload = {
        "generatedAt": bp.get("generated_at"),
        "totalValidProblems": bp.get("total_problems_in_db"),
        "tracks": tracks_out,
        "trapsDeck": traps_deck,
    }

    WEB_DATA_OUT.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    WEB_DATA_OUT.write_text(raw, encoding="utf-8")
    print(f"Exported web curriculum: {WEB_DATA_OUT} ({len(raw.encode('utf-8')):,} bytes)")
    for t in tracks_out:
        sec_summary = [(s["headerTitle"], len(s["lessons"])) for s in t["sections"]]
        print(f"  Track {t['id']}: {sec_summary}")
    print(f"  trapsDeck: {len(traps_deck)} cards across {dict(sec_counts)}")


if __name__ == "__main__":
    main()
