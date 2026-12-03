"""LLM-powered semantic enrichment for Olympiad Chemistry problems using Google GenAI Flash."""

from __future__ import annotations

import argparse
import json
import os
import random
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from google import genai
from google.genai import types

from .classifier import SECTION_LABELS_RU
from .parser import _sanitize_utf8
from .schema import DB_DEFAULT_PATH, get_connection, init_db

ROOT_DIR = Path(__file__).resolve().parent.parent
ENV_PATH = ROOT_DIR / ".env"

VALID_SECTIONS = set(SECTION_LABELS_RU.keys())
CANDIDATE_MODELS = [
    "gemini-flash-lite-latest",
    "gemini-3.5-flash-lite",
    "gemini-flash-latest",
    "gemini-3.8-flash",
    "gemini-4-hydrogen",
]

SEASON_PAIR_MAP: dict[tuple[str, str], int] = {
    ("17", "8"): 2018,
    ("17", "18"): 2018,
    ("18", "9"): 2019,
    ("18", "19"): 2019,
    ("19", "20"): 2020,
    ("20", "21"): 2021,
    ("21", "22"): 2022,
    ("22", "23"): 2023,
    ("23", "24"): 2024,
    ("24", "25"): 2025,
    ("25", "26"): 2026,
}

SYSTEM_PROMPT = """Ты — опытный методист ЦПМК Всероссийской олимпиады школьников по химии и составитель олимпиадных курсов.
Тебе передаётся массив олимпиадных задач по химии (условие и фрагмент решения, если есть).
Твоя задача — для КАЖДОГО `problem_id` составить точную, содержательную методическую карточку в строгом формате JSON-массива.

Формат ответа: строго JSON-массив объектов, по одному на каждый `problem_id`, со следующими полями:
- `problem_id`: целое число (ровно как во входных данных)
- `is_valid_problem`: boolean (`false` ТОЛЬКО если текст — явный технический мусор не являющийся заданием: таблица констант, оглавление, список реактивов без вопросов, пустой обрывок заголовка; `true` для всех реальных теоретических и практических задач/вопросов)
- `primary_section`: одно из `inorganic`, `organic`, `physical`, `analytical`, `biochem_polymers`, `general`
- `summary_ru`: 1–2 ёмких предложения по существу задачи (какой химический сюжет, что дано, какие превращения или законы используются, что требуется найти)
- `key_concepts`: массив 2–5 кратких нормализованных понятий/навыков (напр. `["комплексы d-элементов", "кристаллогидраты", "ОВР в щелочной среде"]`). Не пиши бессмысленные общие теги вроде `"p-элементы"` для органической задачи.
- `named_reactions`: массив именных реакций или ключевых реакционных схем, если они реально используются (напр. `["озонолиз", "альдольная конденсация", "реакция Дильса-Альдера", "реактив Гриньяра", "комплексонометрия ЭДТА", "диспропорционирование галогенов"]`), иначе `[]`
- `key_substances`: массив 1–5 главных веществ, элементов или классов, вокруг которых строится задача (напр. `["рутений", "гексааммиакат кобальта(III)", "ацетилсалициловая кислота"]`)
- `calc_methods`: массив 0–3 конкретных расчётных методов/уравнений, если в задаче есть расчёты (напр. `["уравнение Аррениуса", "закон Гесса", "уравнение Нернста", "расчёт pH буфера", "кристаллохимия ГЦК", "материальный баланс"]`), иначе `[]`
- `common_traps`: 1 краткое предложение о главной ловушке или тонкости, где школьники теряют баллы
- `difficulty`: целое число от 1 до 5 (1 = базовая, 3 = уверенный РЭ ВсОШ, 5 = сложный ЗЭ ВсОШ)
- `course_lesson_title`: краткое название урока для онлайн-курса (3–6 слов в именительном падеже, напр. `"Конденсации карбонильных соединений"`)."""


def _configure_utf8_stdout() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def fix_document_years_and_refs(db_path: Path | str = DB_DEFAULT_PATH) -> dict[str, int]:
    """Clean out reference constant tables (`sp_dan`) and separate seasons like 22-23 vs 23-24."""
    init_db(db_path)
    removed_ref_problems = 0
    marked_ref_docs = 0
    updated_years = 0

    with get_connection(db_path) as conn:
        ref_docs = conn.execute(
            """
            SELECT id FROM documents
            WHERE lower(source_url) LIKE '%sp_dan%'
               OR lower(local_path) LIKE '%sp_dan%'
               OR lower(trim(title)) IN ('таблицы', 'справочные данные')
            """
        ).fetchall()
        for r in ref_docs:
            cur = conn.execute("DELETE FROM problems WHERE document_id = ?", (r["id"],))
            removed_ref_problems += cur.rowcount
            conn.execute("UPDATE documents SET doc_role = 'reference', parsed_status = 'segmented' WHERE id = ?", (r["id"],))
            marked_ref_docs += 1

        docs = conn.execute("SELECT id, year, season, source_url, local_path FROM documents").fetchall()
        for d in docs:
            probe = f"{d['source_url'] or ''} {d['local_path'] or ''}"
            new_year = None
            for m in re.finditer(r"(?:^|[^0-9])(?:20)?(1[7-9]|2[0-5])[-_/](?:20)?(\d{1,2})(?=\D|$)", probe):
                pair = (m.group(1), m.group(2))
                if pair in SEASON_PAIR_MAP:
                    new_year = SEASON_PAIR_MAP[pair]
                    break
            if new_year is not None and new_year != d["year"]:
                new_season = f"{new_year - 1}-{new_year}"
                conn.execute(
                    "UPDATE documents SET year = ?, season = ? WHERE id = ?",
                    (new_year, new_season, d["id"]),
                )
                conn.execute(
                    "UPDATE problems SET year = ?, season = ? WHERE document_id = ?",
                    (new_year, new_season, d["id"]),
                )
                updated_years += 1

        conn.commit()

    return {
        "marked_ref_docs": marked_ref_docs,
        "removed_ref_problems": removed_ref_problems,
        "updated_doc_years": updated_years,
    }


def _strip_json_fences(raw: str) -> str:
    txt = raw.strip()
    if txt.startswith("```"):
        txt = re.sub(r"^```(?:json)?\s*", "", txt, flags=re.IGNORECASE)
        txt = re.sub(r"\s*```$", "", txt)
    return txt.strip()


def _clean_str_list(val: Any, limit: int = 6) -> list[str]:
    if not isinstance(val, list):
        return []
    out: list[str] = []
    seen: set[str] = set()
    for item in val:
        s = _sanitize_utf8(str(item)).strip()
        if not s:
            continue
        low = s.lower()
        if low not in seen:
            seen.add(low)
            out.append(s[:120])
        if len(out) >= limit:
            break
    return out


def parse_batch_response(raw_text: str) -> list[dict[str, Any]]:
    """Parse and normalize JSON array (or wrapped object) returned by Gemini Flash."""
    cleaned = _strip_json_fences(raw_text)
    data = json.loads(cleaned)

    if isinstance(data, dict):
        for k in ("items", "problems", "results", "data"):
            if isinstance(data.get(k), list):
                data = data[k]
                break
        else:
            if "problem_id" in data:
                data = [data]

    if not isinstance(data, list):
        raise ValueError("Expected JSON list of problem insights")

    parsed: list[dict[str, Any]] = []
    for entry in data:
        if not isinstance(entry, dict) or "problem_id" not in entry:
            continue
        try:
            pid = int(entry["problem_id"])
        except (TypeError, ValueError):
            continue

        sec = str(entry.get("primary_section", "general")).strip().lower()
        if sec not in VALID_SECTIONS:
            sec = "general"

        try:
            diff = int(entry.get("difficulty", 3))
        except (TypeError, ValueError):
            diff = 3
        diff = max(1, min(5, diff))

        is_valid = bool(entry.get("is_valid_problem", True))
        summary = _sanitize_utf8(str(entry.get("summary_ru", ""))).strip()[:800]
        if not summary:
            summary = "Олимпиадная задача по химии."

        parsed.append(
            {
                "problem_id": pid,
                "is_valid_problem": 1 if is_valid else 0,
                "primary_section": sec,
                "summary_ru": summary,
                "key_concepts": _clean_str_list(entry.get("key_concepts"), limit=6),
                "named_reactions": _clean_str_list(entry.get("named_reactions"), limit=6),
                "key_substances": _clean_str_list(entry.get("key_substances"), limit=6),
                "calc_methods": _clean_str_list(entry.get("calc_methods"), limit=4),
                "common_traps": _sanitize_utf8(str(entry.get("common_traps", ""))).strip()[:400],
                "difficulty": diff,
                "course_lesson_title": _sanitize_utf8(str(entry.get("course_lesson_title", ""))).strip()[:120],
            }
        )
    return parsed


def _is_fatal_auth_error(msg: str) -> bool:
    low = msg.lower()
    return any(tok in low for tok in ("401", "403", "api_key_invalid", "api key not valid", "permission_denied", "unauthenticated"))


def _is_retryable_error(msg: str) -> bool:
    low = msg.lower()
    return any(tok in low for tok in ("429", "resource_exhausted", "500", "502", "503", "504", "timeout", "timed out", "rate"))


def detect_working_client_and_model(api_key: str) -> tuple[genai.Client, str, bool]:
    """Probe Vertex Express and AI Studio modes with Flash models using a tiny 1-word prompt."""
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY не задан. Проверь файл .env.")

    modes = [False, True]
    errors_seen: list[str] = []

    for use_vertex in modes:
        client = genai.Client(
            vertexai=use_vertex,
            api_key=api_key,
            http_options=types.HttpOptions(timeout=35_000),
        )
        for model_name in CANDIDATE_MODELS:
            try:
                resp = client.models.generate_content(
                    model=model_name,
                    contents="Ответь одним словом: ОК",
                    config=types.GenerateContentConfig(max_output_tokens=256, temperature=0.0),
                )
                if getattr(resp, "text", None):
                    mode_lbl = "Vertex AI Express" if use_vertex else "Google AI Studio"
                    print(f"Подключено к {mode_lbl}, модель: {model_name}", flush=True)
                    return client, model_name, use_vertex
            except Exception as exc:
                safe_msg = str(exc).replace(api_key, "***")
                errors_seen.append(f"vertex={use_vertex} model={model_name}: {type(exc).__name__} ({safe_msg[:140]})")

    raise RuntimeError("Не удалось подключиться к Gemini Flash API:\n  " + "\n  ".join(errors_seen))


def _call_batch(
    client: genai.Client,
    model_name: str,
    batch_rows: list[dict[str, Any]],
    api_key: str,
) -> list[dict[str, Any]]:
    payload = [
        {
            "problem_id": r["id"],
            "olympiad": r["olympiad"],
            "stage": r["stage"],
            "year": r["year"],
            "grade": r["grade"],
            "tour": r["tour"],
            "title": r["title"],
            "statement_text": (r["statement_text"] or "")[:1600],
            "solution_text": (r["solution_text"] or "")[:1800],
        }
        for r in batch_rows
    ]
    user_prompt = (
        f"{SYSTEM_PROMPT}\n\n"
        f"Верни JSON-массив ровно для {len(payload)} задач:\n"
        + json.dumps(payload, ensure_ascii=False)
    )

    valid_ids = {r["id"] for r in batch_rows}
    last_err: Exception | None = None
    backoff_schedule = (2.0, 5.0, 12.0)
    for attempt in range(4):
        try:
            resp = client.models.generate_content(
                model=model_name,
                contents=user_prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    max_output_tokens=4096,
                    temperature=0.1,
                ),
            )
            text = resp.text or ""
            parsed = [x for x in parse_batch_response(text) if x["problem_id"] in valid_ids]
            got_ids = {x["problem_id"] for x in parsed}
            missing = [r for r in batch_rows if r["id"] not in got_ids]
            if missing and len(batch_rows) > 1:
                for single in missing:
                    try:
                        parsed.extend(_call_batch(client, model_name, [single], api_key))
                    except Exception:
                        continue
            return parsed
        except Exception as exc:
            last_err = exc
            msg = str(exc).replace(api_key, "***")
            if _is_fatal_auth_error(msg):
                raise RuntimeError(f"Ошибка авторизации Gemini API: {msg[:200]}") from exc
            if attempt < 3 and (_is_retryable_error(msg) or isinstance(exc, (json.JSONDecodeError, ValueError))):
                sleep_sec = backoff_schedule[attempt] + random.uniform(0.2, 1.0)
                time.sleep(sleep_sec)
                continue
            break

    # Fallback: split failing multi-item batch into singletons so partial data isn't lost
    if len(batch_rows) > 1:
        merged: list[dict[str, Any]] = []
        for single in batch_rows:
            try:
                merged.extend(_call_batch(client, model_name, [single], api_key))
            except Exception:
                continue
        return merged

    safe_err = str(last_err).replace(api_key, "***") if last_err else "Unknown error"
    raise RuntimeError(f"Не удалось разобрать задачу id={batch_rows[0]['id']}: {safe_err[:180]}")


def _save_insight_rows(conn: Any, model_name: str, items: list[dict[str, Any]]) -> tuple[int, int]:
    saved = 0
    invalid = 0
    for item in items:
        conn.execute(
            """
            INSERT OR REPLACE INTO problem_insights (
                problem_id, model_name, is_valid_problem, primary_section, summary_ru,
                key_concepts, named_reactions, key_substances, calc_methods,
                common_traps, difficulty, course_lesson_title
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                item["problem_id"],
                model_name,
                item["is_valid_problem"],
                item["primary_section"],
                item["summary_ru"],
                json.dumps(item["key_concepts"], ensure_ascii=False),
                json.dumps(item["named_reactions"], ensure_ascii=False),
                json.dumps(item["key_substances"], ensure_ascii=False),
                json.dumps(item["calc_methods"], ensure_ascii=False),
                item["common_traps"],
                item["difficulty"],
                item["course_lesson_title"],
            ),
        )
        saved += 1
        if item["is_valid_problem"] == 0:
            invalid += 1
    conn.commit()
    return saved, invalid


def enrich_database(
    db_path: Path | str = DB_DEFAULT_PATH,
    *,
    batch_size: int = 5,
    workers: int = 4,
    limit: int | None = None,
    reenrich: bool = False,
) -> dict[str, Any]:
    """Enrich Olympiad problems with Gemini Flash semantic cards stored in `problem_insights`."""
    _configure_utf8_stdout()
    load_dotenv(ENV_PATH)
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()

    mig = fix_document_years_and_refs(db_path)
    if mig["marked_ref_docs"] or mig["updated_doc_years"]:
        print(
            f"Предочистка базы: таблиц-справочников исключено={mig['marked_ref_docs']} "
            f"(удалено псевдо-задач={mig['removed_ref_problems']}), исправлено дат сезонов={mig['updated_doc_years']}",
            flush=True,
        )

    with get_connection(db_path) as conn:
        sql = """
            SELECT p.id, p.olympiad, p.stage, p.year, p.grade, p.tour, p.title,
                   p.statement_text, p.solution_text
            FROM problems p
        """
        if not reenrich:
            sql += " LEFT JOIN problem_insights pi ON pi.problem_id = p.id WHERE pi.problem_id IS NULL"
        sql += " ORDER BY p.olympiad, p.stage, p.year, p.id"
        if limit is not None:
            sql += f" LIMIT {int(limit)}"
        rows = [dict(r) for r in conn.execute(sql).fetchall()]

    total = len(rows)
    if total == 0:
        print("Все задачи в базе уже имеют нейросетевые карточки (problem_insights).", flush=True)
        return {"total_pending": 0, "enriched": 0, "invalid_noise": 0, "errors": 0}

    client, model_name, is_vertex = detect_working_client_and_model(api_key)
    batches = [rows[i : i + batch_size] for i in range(0, total, batch_size)]
    est_min = max(1.0, round((len(batches) * 4.5) / max(workers, 1) / 60.0, 1))
    print(f"Старт глубокой разметки {total} задач ({len(batches)} батчей, модель {model_name}) — примерно ~{est_min} мин...", flush=True)

    t0 = time.time()
    enriched_count = 0
    invalid_count = 0
    errors_count = 0
    processed_items = 0

    with get_connection(db_path) as conn:
        with ThreadPoolExecutor(max_workers=workers) as pool:
            future_map = {
                pool.submit(_call_batch, client, model_name, b, api_key): b
                for b in batches
            }
            for fut in as_completed(future_map):
                batch = future_map[fut]
                processed_items += len(batch)
                try:
                    items = fut.result()
                    saved, inv = _save_insight_rows(conn, model_name, items)
                    enriched_count += saved
                    invalid_count += inv
                except RuntimeError as exc:
                    if "авторизации" in str(exc):
                        raise
                    errors_count += len(batch)
                    print(f"  [!] Ошибка батча: {exc}", flush=True)
                except Exception as exc:
                    errors_count += len(batch)
                    safe = str(exc).replace(api_key, "***")
                    print(f"  [!] Ошибка батча: {type(exc).__name__}: {safe[:160]}", flush=True)

                elapsed = time.time() - t0
                if processed_items % (batch_size * 4) == 0 or processed_items >= total:
                    rate = elapsed / max(processed_items, 1)
                    rem_sec = int(rate * max(0, total - processed_items))
                    rem_str = f"{rem_sec // 60} мин {rem_sec % 60} сек" if rem_sec >= 60 else f"{rem_sec} сек"
                    print(
                        f"  [{processed_items}/{total}] размечено={enriched_count}, "
                        f"мусор/не задачи={invalid_count}, осталось ~{rem_str}",
                        flush=True,
                    )

    elapsed_total = round(time.time() - t0, 1)
    return {
        "model": model_name,
        "vertexai": is_vertex,
        "total_pending": total,
        "enriched": enriched_count,
        "invalid_noise": invalid_count,
        "errors": errors_count,
        "elapsed_sec": elapsed_total,
    }


def main() -> None:
    _configure_utf8_stdout()
    ap = argparse.ArgumentParser(description="Deep LLM enrichment of Olympiad chemistry tasks using Gemini Flash.")
    ap.add_argument("--db", default=str(DB_DEFAULT_PATH), help="Path to SQLite database")
    ap.add_argument("--batch-size", type=int, default=5)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--limit", type=int)
    ap.add_argument("--reenrich", action="store_true", help="Re-generate insights for all problems")
    args = ap.parse_args()

    res = enrich_database(
        db_path=args.db,
        batch_size=args.batch_size,
        workers=args.workers,
        limit=args.limit,
        reenrich=args.reenrich,
    )
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
