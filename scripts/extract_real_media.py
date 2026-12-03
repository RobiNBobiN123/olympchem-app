#!/usr/bin/env python3
"""Extract original PDF pages containing drawn schemes, organic chains,
structures, figures, and tables for real olympiad problems.

Outputs trimmed, web-optimized WebP images into `web/public/real_media/`
and attaches `statementImages` / `solutionImages` arrays to
`web/public/data/real_problems.json`.

Read-only against `data/olymp_chem.sqlite`.
"""

from __future__ import annotations

import argparse
import ctypes
import json
import logging
import os
import re
import shutil
import sqlite3
import subprocess
import tempfile
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

from PIL import Image, ImageChops
from pypdf import PdfReader

logging.getLogger("pypdf").setLevel(logging.ERROR)

ROOT_DIR = Path(__file__).resolve().parent.parent
DB_PATH = ROOT_DIR / "data" / "olymp_chem.sqlite"
REAL_JSON_PATH = ROOT_DIR / "web" / "server_data" / "real_problems.json"
MEDIA_DIR = ROOT_DIR / "web" / "server_data" / "real_media"

PDFTOPPM_BIN = shutil.which("pdftoppm") or "pdftoppm"


def get_ascii_safe_pdf_path(pdf_path: Path, tmp_dir: Path) -> Path:
    """Return Windows 8.3 short path (or temp copy) so Poppler handles Cyrillic paths safely."""
    s = str(pdf_path)
    if s.isascii():
        return pdf_path
    if os.name == "nt":
        buf = ctypes.create_unicode_buffer(512)
        res = ctypes.windll.kernel32.GetShortPathNameW(s, buf, 512)
        if res > 0 and buf.value.isascii():
            return Path(buf.value)
    dst = tmp_dir / "src.pdf"
    shutil.copy2(pdf_path, dst)
    return dst


def norm_alnum(text: str | None) -> str:
    if not text:
        return ""
    return re.sub(r"[^a-zа-яё0-9]+", "", text.lower())


def read_pdf_normalized_pages(pdf_path: Path) -> list[str]:
    reader = PdfReader(str(pdf_path))
    return [norm_alnum(pg.extract_text() or "") for pg in reader.pages]


def build_anchors(nt: str) -> list[str]:
    n = len(nt)
    if n < 18:
        return []
    if n < 60:
        span = min(24, n)
        pts = [0, max(0, n - span)]
        return list(dict.fromkeys(nt[p : p + span] for p in pts if len(nt[p : p + span]) >= 16))
    anchor_len = 42 if n >= 180 else 28
    anchors: list[str] = []
    for i in range(9):
        frac = 0.04 + (0.92 - 0.04) * (i / 8.0)
        pos = max(0, min(n - anchor_len, int(n * frac)))
        chunk = nt[pos : pos + anchor_len]
        if len(chunk) >= 20:
            anchors.append(chunk)
    return list(dict.fromkeys(anchors))


def find_problem_pages(
    pages_norm: list[str],
    raw_text: str | None,
    fallback_title: str = "",
    max_span: int = 6,
) -> list[int]:
    if not pages_norm or not raw_text:
        return []
    nt = norm_alnum(raw_text)
    anchors = build_anchors(nt)
    if not anchors and fallback_title:
        ft = norm_alnum(fallback_title)
        if len(ft) >= 12:
            anchors = [ft[:36]]
    if not anchors:
        return []

    scores: list[int] = []
    for pt in pages_norm:
        if not pt:
            scores.append(0)
            continue
        scores.append(sum(1 for a in anchors if a in pt))

    hit_pages = [i + 1 for i, sc in enumerate(scores) if sc > 0]
    if not hit_pages:
        return []

    lo, hi = min(hit_pages), max(hit_pages)
    if hi - lo + 1 <= max_span:
        return list(range(lo, hi + 1))

    # If a noisy anchor collided far away, select the highest-scoring contiguous window <= max_span
    best_sum = -1
    best_range = (hit_pages[0], hit_pages[0])
    total_pages = len(scores)
    for start in range(1, total_pages + 1):
        end = min(total_pages, start + max_span - 1)
        window_sum = sum(scores[start - 1 : end])
        if window_sum > best_sum:
            best_sum = window_sum
            best_range = (start, end)

    r_lo, r_hi = best_range
    trimmed = [p for p in range(r_lo, r_hi + 1) if scores[p - 1] > 0]
    if not trimmed:
        return [int(max(range(total_pages), key=lambda i: scores[i])) + 1]
    return list(range(min(trimmed), max(trimmed) + 1))


def contiguous_runs(pages: set[int]) -> list[tuple[int, int]]:
    if not pages:
        return []
    sorted_p = sorted(pages)
    runs: list[tuple[int, int]] = []
    start = prev = sorted_p[0]
    for p in sorted_p[1:]:
        if p == prev + 1:
            prev = p
        else:
            runs.append((start, prev))
            start = prev = p
    runs.append((start, prev))
    return runs


def trim_and_save_webp(png_path: Path, out_webp: Path, max_width: int = 900) -> None:
    with Image.open(png_path) as im:
        rgb = im.convert("RGB")
        bg = Image.new("RGB", rgb.size, (255, 255, 255))
        diff = ImageChops.difference(rgb, bg).convert("L")
        mask = diff.point(lambda x: 255 if x > 14 else 0)
        bbox = mask.getbbox()
        if bbox:
            pad = 18
            x0 = max(0, bbox[0] - pad)
            y0 = max(0, bbox[1] - pad)
            x1 = min(rgb.width, bbox[2] + pad)
            y1 = min(rgb.height, bbox[3] + pad)
            rgb = rgb.crop((x0, y0, x1, y1))
        if rgb.width > max_width:
            new_h = max(1, round(rgb.height * (max_width / rgb.width)))
            rgb = rgb.resize((max_width, new_h), Image.Resampling.LANCZOS)
        out_webp.parent.mkdir(parents=True, exist_ok=True)
        rgb.save(out_webp, format="WEBP", quality=74, method=3)


def render_doc_pages(
    doc_id: int,
    pdf_path: Path,
    pages_needed: set[int],
    force: bool = False,
) -> tuple[int, int, str | None]:
    """Render requested pages for a single PDF document into WebP files."""
    to_render = {
        p for p in pages_needed if force or not (MEDIA_DIR / f"d{doc_id}_p{p}.webp").exists()
    }
    if not to_render:
        return doc_id, 0, None

    rendered_count = 0
    try:
        with tempfile.TemporaryDirectory(prefix=f"ocr_d{doc_id}_") as tmp:
            tmp_dir = Path(tmp)
            safe_pdf = get_ascii_safe_pdf_path(pdf_path, tmp_dir)
            for first_p, last_p in contiguous_runs(to_render):
                prefix = tmp_dir / f"run_{first_p}_{last_p}"
                cmd = [
                    PDFTOPPM_BIN,
                    "-png",
                    "-r",
                    "130",
                    "-f",
                    str(first_p),
                    "-l",
                    str(last_p),
                    str(safe_pdf),
                    str(prefix),
                ]
                proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
                if proc.returncode != 0:
                    return doc_id, rendered_count, f"pdftoppm failed ({proc.returncode}): {proc.stderr[:200]}"

                for png_file in sorted(tmp_dir.glob(f"run_{first_p}_{last_p}-*.png")):
                    m = re.search(r"-(\d+)\.png$", png_file.name)
                    if not m:
                        continue
                    page_num = int(m.group(1))
                    if page_num not in to_render:
                        png_file.unlink(missing_ok=True)
                        continue
                    out_webp = MEDIA_DIR / f"d{doc_id}_p{page_num}.webp"
                    trim_and_save_webp(png_file, out_webp)
                    png_file.unlink(missing_ok=True)
                    rendered_count += 1
    except Exception as exc:
        return doc_id, rendered_count, str(exc)

    return doc_id, rendered_count, None


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true", help="Re-render existing WebP files")
    parser.add_argument("--dry-run", action="store_true", help="Match pages without rendering")
    args = parser.parse_args()

    if not REAL_JSON_PATH.exists():
        raise FileNotFoundError(f"Missing {REAL_JSON_PATH}. Run export_real_problems.py first.")
    if not DB_PATH.exists():
        raise FileNotFoundError(f"Missing {DB_PATH}")

    dataset = json.loads(REAL_JSON_PATH.read_text(encoding="utf-8"))
    problems = dataset.get("problems", [])

    # Option A target: every problem with visual scheme/table/figure OR section == organic
    target_problems = [
        p for p in problems if p.get("hasVisualScheme") is True or p.get("section") == "organic"
    ]
    target_ids = [int(p["id"]) for p in target_problems]

    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    rows = cur.execute(
        f"""
        SELECT
            p.id, p.document_id, p.solution_doc_id, p.title,
            p.statement_text, p.solution_text,
            d1.local_path AS stmt_pdf, d2.local_path AS sol_pdf
        FROM problems p
        LEFT JOIN documents d1 ON p.document_id = d1.id
        LEFT JOIN documents d2 ON p.solution_doc_id = d2.id
        WHERE p.id IN ({','.join('?' for _ in target_ids)})
        """,
        target_ids,
    ).fetchall()
    conn.close()
    row_by_id = {int(r["id"]): r for r in rows}

    # Cache PDF text pages in parallel
    pdf_pages_cache: dict[int, list[str]] = {}
    doc_paths: dict[int, Path] = {}

    for r in rows:
        if r["document_id"] and r["stmt_pdf"]:
            did = int(r["document_id"])
            p = Path(r["stmt_pdf"])
            if p.exists() and did not in doc_paths:
                doc_paths[did] = p
        if r["solution_doc_id"] and r["sol_pdf"]:
            did = int(r["solution_doc_id"])
            p = Path(r["sol_pdf"])
            if p.exists() and did not in doc_paths:
                doc_paths[did] = p

    def _read_one(item: tuple[int, Path]) -> tuple[int, list[str]]:
        did, pdf_p = item
        try:
            return did, read_pdf_normalized_pages(pdf_p)
        except Exception as exc:
            print(f"Warning: failed reading doc {did} ({pdf_p}): {exc}", flush=True)
            return did, []

    with ThreadPoolExecutor(max_workers=8) as rpool:
        for did, pages_txt in rpool.map(_read_one, doc_paths.items()):
            pdf_pages_cache[did] = pages_txt

    # Match problem statement & solution pages
    needed_by_doc: dict[int, set[int]] = defaultdict(set)
    prob_stmt_refs: dict[int, tuple[int, list[int]]] = {}
    prob_sol_refs: dict[int, tuple[int, list[int]]] = {}

    for pb in target_problems:
        pid = int(pb["id"])
        r = row_by_id.get(pid)
        if not r:
            continue

        stmt_did = int(r["document_id"]) if r["document_id"] else 0
        if stmt_did and stmt_did in pdf_pages_cache:
            st_pages = find_problem_pages(
                pdf_pages_cache[stmt_did],
                r["statement_text"],
                fallback_title=pb.get("title", ""),
                max_span=6,
            )
            if st_pages:
                prob_stmt_refs[pid] = (stmt_did, st_pages)
                needed_by_doc[stmt_did].update(st_pages)

        sol_did = int(r["solution_doc_id"]) if r["solution_doc_id"] else 0
        if sol_did and sol_did in pdf_pages_cache and r["solution_text"]:
            sol_pages = find_problem_pages(
                pdf_pages_cache[sol_did],
                r["solution_text"],
                fallback_title=pb.get("title", ""),
                max_span=8,
            )
            if sol_pages:
                prob_sol_refs[pid] = (sol_did, sol_pages)
                needed_by_doc[sol_did].update(sol_pages)

    print(
        f"Targets={len(target_problems)} | matched stmt={len(prob_stmt_refs)}, "
        f"matched sol={len(prob_sol_refs)} | unique PDFs={len(needed_by_doc)}, "
        f"unique pages={sum(len(v) for v in needed_by_doc.values())}",
        flush=True,
    )
    if args.dry_run:
        return

    MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    rendered_total = 0
    errors: list[str] = []

    with ThreadPoolExecutor(max_workers=8) as pool:
        futures = [
            pool.submit(render_doc_pages, did, doc_paths[did], pages, args.force)
            for did, pages in needed_by_doc.items()
            if did in doc_paths
        ]
        done_docs = 0
        for fut in as_completed(futures):
            did, count, err = fut.result()
            done_docs += 1
            rendered_total += count
            if err:
                errors.append(f"doc {did}: {err}")
            if done_docs % 20 == 0 or done_docs == len(futures):
                print(f"  rendered docs: {done_docs}/{len(futures)} (new pages={rendered_total})", flush=True)

    if errors:
        print(f"Render warnings ({len(errors)}):")
        for e in errors[:10]:
            print(" ", e)

    # Update real_problems.json with existing WebP paths
    stmt_attached = 0
    sol_attached = 0
    for pb in problems:
        pid = int(pb["id"])
        pb.pop("statementImages", None)
        pb.pop("solutionImages", None)

        if pid in prob_stmt_refs:
            did, pages = prob_stmt_refs[pid]
            urls = [
                f"./real_media/d{did}_p{p}.webp"
                for p in pages
                if (MEDIA_DIR / f"d{did}_p{p}.webp").exists()
            ]
            if urls:
                pb["statementImages"] = urls
                stmt_attached += 1

        if pid in prob_sol_refs:
            did, pages = prob_sol_refs[pid]
            urls = [
                f"./real_media/d{did}_p{p}.webp"
                for p in pages
                if (MEDIA_DIR / f"d{did}_p{p}.webp").exists()
            ]
            if urls:
                pb["solutionImages"] = urls
                sol_attached += 1

    REAL_JSON_PATH.write_text(
        json.dumps(dataset, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    webp_files = list(MEDIA_DIR.glob("*.webp"))
    total_bytes = sum(f.stat().st_size for f in webp_files)
    total_mb = total_bytes / (1024 * 1024)
    avg_kb = (total_bytes / len(webp_files) / 1024) if webp_files else 0.0

    print(
        f"Done! Rendered {rendered_total} new WebPs | Attached stmtImages={stmt_attached}/{len(target_problems)}, "
        f"solImages={sol_attached} | Total WebP files={len(webp_files)} ({total_mb:.2f} MB, avg {avg_kb:.1f} KB)"
    )


if __name__ == "__main__":
    main()
