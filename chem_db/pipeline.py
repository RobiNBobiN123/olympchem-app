"""End-to-end orchestrator: init DB -> ingest/download PDFs -> parse -> analytics & course export."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .analytics import DATA_DIR, export_course_blueprint, print_summary
from .downloader import MANUAL_DROP_DIR, download_all, ingest_local_folder
from .parser import parse_documents
from .schema import DB_DEFAULT_PATH, init_db


def _configure_utf8_stdout() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def run_pipeline(
    db_path: Path | str = DB_DEFAULT_PATH,
    *,
    only: str | None = None,
    skip_download: bool = False,
    reparse: bool = False,
    delay: float = 0.2,
) -> None:
    _configure_utf8_stdout()

    print("\n[Стадия 1/4] Инициализация базы SQLite (примерно ~1 сек)...")
    init_db(db_path)

    print("\n[Стадия 2/4] Сбор PDF: локальная папка + скачивание с архивов (примерно ~2–5 мин при полном скачивании)...")
    local_res = ingest_local_folder(MANUAL_DROP_DIR, db_path=db_path)
    print(
        f"  Локальные файлы (manual_drop): найдено PDF={local_res['found_pdfs']}, "
        f"добавлено новых={local_res['registered_new']}"
    )
    if not skip_download:
        dl_res = download_all(db_path=db_path, only=only, delay=delay)
        print(
            f"  Сеть: найдено ссылок={dl_res['discovered']}, скачано={dl_res['downloaded']}, "
            f"из кэша={dl_res['skipped_existing']}, зарегистрировано={dl_res['registered_docs']}, "
            f"ошибок={dl_res['errors_count']} ({dl_res['elapsed_sec']} сек)"
        )
    else:
        print("  Сетевое скачивание пропущено (--skip-download).")

    print("\n[Стадия 3/4] Извлечение текста из PDF, нарезка на задачи и разметка (примерно ~20–60 сек)...")
    parse_res = parse_documents(db_path=db_path, reparse=reparse)
    print(
        f"  Обработано PDF={parse_res['processed_docs']}, "
        f"задач={parse_res['inserted_problems']}, "
        f"склеено решений={parse_res['matched_solutions']}, "
        f"пустых сканов={parse_res['empty_scans']}"
    )

    print("\n[Стадия 4/4] Сводка статистики и экспорт карты курсов (примерно ~2 сек)...")
    print_summary(db_path=db_path)
    bp_path = export_course_blueprint(db_path=db_path, output_path=DATA_DIR / "course_blueprint.json")
    print(f"\nГотово! Карта тем для будущего приложения курсов сохранена в: {bp_path}")


def main() -> None:
    _configure_utf8_stdout()
    ap = argparse.ArgumentParser(description="Run full Chemistry Olympiad DB harvest & parsing pipeline.")
    ap.add_argument("--db", default=str(DB_DEFAULT_PATH), help="Path to SQLite database")
    ap.add_argument("--only", choices=["vsosh", "vsesib", "mosh"], help="Download only one olympiad")
    ap.add_argument("--skip-download", action="store_true", help="Skip web download; only ingest local PDFs & parse")
    ap.add_argument("--reparse", action="store_true", help="Force re-parsing already segmented PDFs")
    ap.add_argument("--delay", type=float, default=0.2, help="Delay between web requests (sec)")
    args = ap.parse_args()

    run_pipeline(
        db_path=args.db,
        only=args.only,
        skip_download=args.skip_download,
        reparse=args.reparse,
        delay=args.delay,
    )


if __name__ == "__main__":
    main()
