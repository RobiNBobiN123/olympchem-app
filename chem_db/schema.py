"""SQLite schema and helpers for the Chemistry Olympiad Knowledge Base & Course Dataset."""

from __future__ import annotations

import sqlite3
from pathlib import Path

DB_DEFAULT_PATH = Path(__file__).resolve().parent.parent / "data" / "olymp_chem.sqlite"


SCHEMA_SQL = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    olympiad TEXT NOT NULL,          -- 'vsosh', 'vsesib', 'mosh'
    season TEXT NOT NULL,            -- e.g. '2023-2024'
    year INTEGER NOT NULL,           -- spring year of season, e.g. 2024 (2017..2026)
    stage TEXT NOT NULL,             -- 'she' (ШЭ), 'me' (МЭ), 're' (РЭ), 'ze' (ЗЭ)
    tour TEXT DEFAULT 'theory',      -- '1', '2', 'prac', 'theory', 'combined'
    grade_hint TEXT DEFAULT '',      -- e.g. '8', '9', '10', '11', '9-11'
    doc_role TEXT NOT NULL,          -- 'tasks', 'solutions', 'combined', 'criteria'
    title TEXT DEFAULT '',
    source_url TEXT UNIQUE,
    local_path TEXT NOT NULL,
    file_ext TEXT DEFAULT 'pdf',
    page_count INTEGER DEFAULT 0,
    char_count INTEGER DEFAULT 0,
    parsed_status TEXT DEFAULT 'new', -- 'new', 'extracted', 'segmented', 'empty_scan', 'error'
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS problems (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id INTEGER REFERENCES documents(id) ON DELETE CASCADE,
    solution_doc_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
    olympiad TEXT NOT NULL,          -- 'vsosh', 'vsesib', 'mosh'
    season TEXT NOT NULL,            -- e.g. '2023-2024'
    year INTEGER NOT NULL,           -- 2017..2026
    stage TEXT NOT NULL,             -- 'she', 'me', 're', 'ze'
    grade INTEGER DEFAULT 0,         -- 7, 8, 9, 10, 11 (0 = multi-grade / unspecified)
    tour TEXT DEFAULT '1',           -- '1', '2', 'prac'
    is_elective INTEGER DEFAULT 0,   -- 1 for Tour 2 'тур по выбору' on VsOSh ZE
    elective_block TEXT DEFAULT '',  -- e.g. 'Неорганическая химия', 'Органическая химия', 'Физическая химия', 'Химия и жизнь'
    problem_num TEXT NOT NULL,       -- e.g. '1', '10-4', 'II-3'
    title TEXT DEFAULT '',
    max_points REAL,
    primary_section TEXT NOT NULL,   -- 'inorganic', 'organic', 'physical', 'analytical', 'biochem_polymers', 'general'
    secondary_sections TEXT DEFAULT '[]', -- JSON list of sections
    topics TEXT DEFAULT '[]',        -- JSON list of specific subtopics for course curriculum
    task_archetypes TEXT DEFAULT '[]', -- JSON list: 'chain' (цепочка), 'unknown_x' (угадайка), 'calculation' (расчётная), 'test', 'mechanism', 'prac'
    statement_text TEXT NOT NULL,
    solution_text TEXT DEFAULT '',
    classification_confidence REAL DEFAULT 0.0,
    UNIQUE(document_id, grade, tour, elective_block, problem_num)
);

CREATE INDEX IF NOT EXISTS idx_problems_filter
    ON problems(olympiad, stage, year, grade, primary_section);

CREATE INDEX IF NOT EXISTS idx_documents_filter
    ON documents(olympiad, stage, year, doc_role);

CREATE VIRTUAL TABLE IF NOT EXISTS problems_fts USING fts5(
    title,
    primary_section,
    topics,
    statement_text,
    solution_text,
    content='problems',
    content_rowid='id',
    tokenize='unicode61'
);

CREATE TRIGGER IF NOT EXISTS problems_ai AFTER INSERT ON problems BEGIN
    INSERT INTO problems_fts(rowid, title, primary_section, topics, statement_text, solution_text)
    VALUES (new.id, new.title, new.primary_section, new.topics, new.statement_text, new.solution_text);
END;

CREATE TRIGGER IF NOT EXISTS problems_ad AFTER DELETE ON problems BEGIN
    INSERT INTO problems_fts(problems_fts, rowid, title, primary_section, topics, statement_text, solution_text)
    VALUES ('delete', old.id, old.title, old.primary_section, old.topics, old.statement_text, old.solution_text);
END;

CREATE TRIGGER IF NOT EXISTS problems_au AFTER UPDATE ON problems BEGIN
    INSERT INTO problems_fts(problems_fts, rowid, title, primary_section, topics, statement_text, solution_text)
    VALUES ('delete', old.id, old.title, old.primary_section, old.topics, old.statement_text, old.solution_text);
    INSERT INTO problems_fts(rowid, title, primary_section, topics, statement_text, solution_text)
    VALUES (new.id, new.title, new.primary_section, new.topics, new.statement_text, new.solution_text);
END;

CREATE TABLE IF NOT EXISTS problem_insights (
    problem_id INTEGER PRIMARY KEY REFERENCES problems(id) ON DELETE CASCADE,
    model_name TEXT NOT NULL,
    is_valid_problem INTEGER DEFAULT 1,
    primary_section TEXT NOT NULL,
    summary_ru TEXT NOT NULL,
    key_concepts TEXT DEFAULT '[]',
    named_reactions TEXT DEFAULT '[]',
    key_substances TEXT DEFAULT '[]',
    calc_methods TEXT DEFAULT '[]',
    common_traps TEXT DEFAULT '',
    difficulty INTEGER DEFAULT 3,
    course_lesson_title TEXT DEFAULT '',
    enriched_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE VIRTUAL TABLE IF NOT EXISTS problem_insights_fts USING fts5(
    summary_ru,
    key_concepts,
    named_reactions,
    key_substances,
    calc_methods,
    common_traps,
    course_lesson_title,
    content='problem_insights',
    content_rowid='problem_id',
    tokenize='unicode61'
);

CREATE TRIGGER IF NOT EXISTS pi_ai AFTER INSERT ON problem_insights BEGIN
    INSERT INTO problem_insights_fts(
        rowid, summary_ru, key_concepts, named_reactions,
        key_substances, calc_methods, common_traps, course_lesson_title
    ) VALUES (
        new.problem_id, new.summary_ru, new.key_concepts, new.named_reactions,
        new.key_substances, new.calc_methods, new.common_traps, new.course_lesson_title
    );
END;

CREATE TRIGGER IF NOT EXISTS pi_ad AFTER DELETE ON problem_insights BEGIN
    INSERT INTO problem_insights_fts(
        problem_insights_fts, rowid, summary_ru, key_concepts, named_reactions,
        key_substances, calc_methods, common_traps, course_lesson_title
    ) VALUES (
        'delete', old.problem_id, old.summary_ru, old.key_concepts, old.named_reactions,
        old.key_substances, old.calc_methods, old.common_traps, old.course_lesson_title
    );
END;

CREATE TRIGGER IF NOT EXISTS pi_au AFTER UPDATE ON problem_insights BEGIN
    INSERT INTO problem_insights_fts(
        problem_insights_fts, rowid, summary_ru, key_concepts, named_reactions,
        key_substances, calc_methods, common_traps, course_lesson_title
    ) VALUES (
        'delete', old.problem_id, old.summary_ru, old.key_concepts, old.named_reactions,
        old.key_substances, old.calc_methods, old.common_traps, old.course_lesson_title
    );
    INSERT INTO problem_insights_fts(
        rowid, summary_ru, key_concepts, named_reactions,
        key_substances, calc_methods, common_traps, course_lesson_title
    ) VALUES (
        new.problem_id, new.summary_ru, new.key_concepts, new.named_reactions,
        new.key_substances, new.calc_methods, new.common_traps, new.course_lesson_title
    );
END;
"""


def get_connection(db_path: Path | str = DB_DEFAULT_PATH) -> sqlite3.Connection:
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path))
    conn.row_factory = sqlite3.Row
    return conn


def init_db(db_path: Path | str = DB_DEFAULT_PATH) -> Path:
    path = Path(db_path)
    with get_connection(path) as conn:
        conn.executescript(SCHEMA_SQL)
        conn.commit()
    return path


if __name__ == "__main__":
    p = init_db()
    print(f"Database initialized at {p}")
