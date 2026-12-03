"""Polite multi-source downloader & local ingester for Russian Chemistry Olympiad PDFs/ZIPs."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import time
import zipfile
from collections import deque
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urljoin, urlparse

import requests
from bs4 import BeautifulSoup, Tag

from .schema import DB_DEFAULT_PATH, get_connection, init_db

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
RAW_DIR = DATA_DIR / "raw"
MANUAL_DROP_DIR = DATA_DIR / "manual_drop"

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0.0.0 Safari/537.36"
)

TRUSTED_SUBPAGE_HOSTS = {
    "olimpiada.ru",
    "vos.olimpiada.ru",
    "moschem.olimpiada.ru",
    "mos.olimpiada.ru",
    "files.olimpiada.ru",
    "sesc.nsu.ru",
    "siriusolymp.ru",
    "chem.msu.ru",
    "www.chem.msu.ru",
    "xn--l1afu.xn--p1ai",
    "cpm.moscow",
    "vserosolimp.edsoo.ru",
    "olymp.hse.ru",
}

TARGETS: dict[str, dict[str, Any]] = {
    "vsosh": {
        "name": "Всероссийская олимпиада школьников по химии (ВсОШ)",
        "activity_id": 76,
        "years": list(range(2017, 2027)),  # 2017..2026
        "allowed_stages": {"re", "ze"},     # без ШЭ и МЭ
        "grade_tabs": [9, 10, 11],
        "hub_urls": [],
    },
    "mosh": {
        "name": "Московская олимпиада школьников по химии (МОШ)",
        "activity_id": None,  # автопоиск и строгая проверка заголовка
        "years": list(range(2023, 2027)),  # последние 4 года
        "allowed_stages": {"ze"},          # только заключительный этап
        "grade_tabs": [8, 9, 10, 11],
        "hub_urls": [],
    },
    "vsesib": {
        "name": "Всесибирская олимпиада школьников по химии",
        "activity_id": 317,
        "years": list(range(2023, 2027)),  # последние 4 года
        "allowed_stages": {"ze"},          # только заключительный этап
        "grade_tabs": [8, 9, 10, 11],
        "hub_urls": [
            "https://sesc.nsu.ru/olymp-vsesib/sections/chemistry/",
        ],
    },
}

FILE_EXTENSIONS = (".pdf", ".zip", ".docx", ".doc")

OTHER_SUBJECT_RE = re.compile(
    r"физик|биолог|математик|астроном|информатик|истори|литератур|географ|"
    r"экономик|обществознан|эколог|праву|право\b|русск|английск|немецк|французск",
    re.IGNORECASE,
)

NON_TASK_PDF_RE = re.compile(
    r"протокол|список|победител|призер|призёр|результат|приказ|положени|регламент|"
    r"инструкц|требовани|программ|график|жюри|апелляц|проходн|согласи|заявк|"
    r"диплом|расписани|памятк",
    re.IGNORECASE,
)

TASK_POSITIVE_RE = re.compile(
    r"задан|решен|услови|вариант|критер|ответ|(?<![a-z])(?:tasks?|ans|sol)(?![a-z])|_t(?:\.|_|$)|_s(?:\.|_|$)",
    re.IGNORECASE,
)


def _is_non_task_admin_file(link_text: str, url: str) -> bool:
    fname = Path(unquote(urlparse(url).path)).name
    probe = f"{link_text} {fname}"
    return bool(NON_TASK_PDF_RE.search(probe)) and not bool(TASK_POSITIVE_RE.search(probe))


def _configure_utf8_stdout() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def season_from_year(year: int) -> str:
    return f"{year - 1}-{year}"


def detect_stage_from_text(text: str) -> str | None:
    """Detect olympiad stage from Russian text or filename tokens."""
    if not text:
        return None
    t = text.lower()
    if re.search(r"отборочн|заочн|дистанционн|пригласительн|онлайн[-_\s]*этап|(?<![a-z])otbor(?![a-z])", t):
        return "otbor"
    if re.search(r"заключительн|финал|очн[а-я]+\s+этап|(?<![a-zа-я])зэ(?![a-zа-я])|(?<![a-z])(?:ze|final)(?![a-z])", t):
        return "ze"
    if re.search(r"региональн|(?<![a-zа-я])рэ(?![a-zа-я])|(?<![a-z])reg(?:ion)?(?![a-z])", t):
        return "re"
    if re.search(r"муниципальн|окружн|(?<![a-zа-я])мэ(?![a-zа-я])|(?<![a-z])(?:me|mun(?:ic)?)(?![a-z])", t):
        return "me"
    if re.search(r"школьн(?:ый|ого|ому|ом|ым)(?![а-я])|(?<![a-zа-я])шэ(?![a-zа-я])|(?<![a-z])(?:she|sch|school)(?![a-z])", t):
        return "she"
    return None


def detect_year_from_text(text: str, allowed_years: list[int] | None = None) -> int | None:
    """Extract academic spring year from seasons (e.g. 2023/2024 -> 2024) or standalone year."""
    if not text:
        return None
    combined = unquote(text)

    # Academic season ranges: 2023-2024, 2023/24, 2023_2024
    for m in re.finditer(r"(20\d{2})\s*[-/_–]\s*(?:20)?(\d{2})(?!\d)", combined):
        start_y = int(m.group(1))
        end_yy = int(m.group(2))
        end_y = (start_y // 100) * 100 + end_yy
        if end_y < start_y:
            end_y += 100
        if allowed_years is None or end_y in allowed_years:
            return end_y

    years = [int(y) for y in re.findall(r"(?<!\d)(201\d|202\d)(?!\d)", combined)]
    for y in reversed(years):
        if allowed_years is None or y in allowed_years:
            return y
    return None


def _extract_grade_hint(text: str) -> str:
    range_m = re.search(r"\b(7|8|9|10|11)\s*[-–]\s*(7|8|9|10|11)\s*(?:класс|кл\b)", text, re.I)
    if range_m:
        return f"{range_m.group(1)}-{range_m.group(2)}"

    dash_range_m = re.search(r"-(7|8|9|10|11)-(7|8|9|10|11)-", text)
    if dash_range_m:
        return f"{dash_range_m.group(1)}-{dash_range_m.group(2)}"

    grades = re.findall(r"(?:\b|_)(7|8|9|10|11)\s*(?:класс|кл\b|_кл|kl\b)", text, re.I)
    if not grades:
        grades = re.findall(r"(?:^|[^0-9])(7|8|9|10|11)(?:[-_]?kl|[-_]?klass|[-_]?класс)", text, re.I)
    if not grades:
        grades = re.findall(r"-(?:chem|him)-(7|8|9|10|11)(?=-|_|\.)", text, re.I)
    unique = sorted({int(g) for g in grades})
    if not unique:
        return ""
    if len(unique) == 1:
        return str(unique[0])
    if unique == list(range(unique[0], unique[-1] + 1)):
        return f"{unique[0]}-{unique[-1]}"
    return ",".join(str(g) for g in unique)


def infer_doc_meta(link_text: str, context_text: str, url: str) -> dict[str, str]:
    """Infer doc_role, tour, grade_hint, and readable title from link + context + URL."""
    fname = Path(unquote(urlparse(url).path)).name
    primary = f"{link_text} {fname}".strip()
    combined = f"{primary} {context_text}".strip()
    p_low = primary.lower()
    c_low = combined.lower()

    has_tasks = bool(re.search(r"задани|услови|вариант|комплект\s+задач|(?<![a-z])tasks?(?![a-z])|_t(?:\.|_|$)", p_low))
    has_solutions = bool(
        re.search(
            r"решени|разбор|ответ|(?<![a-z])(?:ans(?:wers?)?|sol(?:utions?)?|otvet|resh)(?![a-z])|_s(?:\.|_|$)",
            p_low,
        )
    )
    has_criteria = bool(re.search(r"критери|разбалловк|оцениван|схем[аы]\s+проверк", p_low))

    if not (has_tasks or has_solutions or has_criteria):
        has_tasks = bool(re.search(r"задани|услови|вариант|(?<![a-z])tasks?(?![a-z])", c_low))
        has_solutions = bool(
            re.search(r"решени|разбор|ответ|(?<![a-z])(?:ans(?:wers?)?|sol(?:utions?)?|otvet|resh)(?![a-z])", c_low)
        )
        has_criteria = bool(re.search(r"критери|разбалловк|оцениван", c_low))

    if has_tasks and (has_solutions or has_criteria):
        doc_role = "combined"
    elif has_criteria and not has_solutions:
        doc_role = "criteria"
    elif has_solutions:
        doc_role = "solutions"
    else:
        doc_role = "tasks"

    if re.search(r"практич|эксперимент|\bпракт\b|(?<![a-z])pr[au][kc](?![a-z])", c_low):
        tour = "prac"
    elif re.search(r"(?:тур\s*2|2[-.\s]*й?\s*тур|второй\s+тур|по\s+выбору|tour\s*2|teor2)", c_low):
        tour = "2"
    elif re.search(r"(?:тур\s*1|1[-.\s]*й?\s*тур|первый\s+тур|обязательн|tour\s*1|teor1)", c_low):
        tour = "1"
    else:
        tour = "theory"

    grade_hint = _extract_grade_hint(primary) or _extract_grade_hint(context_text)
    title = re.sub(r"\s+", " ", link_text).strip()[:220]
    if not title or title.lower() in ("открыть", "скачать", "pdf"):
        ctx_clean = re.sub(r"\s+", " ", context_text).strip()
        title = (ctx_clean if len(ctx_clean) > len(title) else Path(fname).stem)[:220]

    return {
        "doc_role": doc_role,
        "tour": tour,
        "grade_hint": grade_hint,
        "title": title,
    }


def _is_file_url(url: str) -> bool:
    parsed = urlparse(url)
    path = parsed.path.lower()
    if any(path.endswith(ext) for ext in FILE_EXTENSIONS):
        return True
    if any(ext in parsed.query.lower() for ext in FILE_EXTENSIONS):
        return True
    return False


def _is_trusted_subpage(url: str) -> bool:
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        return False
    host = (parsed.hostname or "").lower()
    if not any(host == h or host.endswith("." + h) for h in TRUSTED_SUBPAGE_HOSTS):
        return False
    if _is_file_url(url):
        return False
    path = parsed.path.lower()
    if path.endswith((".jpg", ".jpeg", ".png", ".gif", ".svg", ".css", ".js", ".ico", ".xml", ".json")):
        return False
    return True


def _get_row_context(tag: Tag, max_len: int = 280) -> str:
    for parent in tag.parents:
        if parent.name in ("tr", "li", "p", "td", "div", "article", "section"):
            txt = re.sub(r"\s+", " ", parent.get_text(" ", strip=True))
            if 0 < len(txt) <= max_len:
                return txt
            if parent.name in ("tr", "li", "p"):
                return txt[:max_len]
    return re.sub(r"\s+", " ", tag.get_text(" ", strip=True))[:max_len]


def _has_skipped_ancestor(elem: Tag) -> bool:
    for node in (elem, *elem.parents):
        if getattr(node, "name", None) in ("nav", "footer", "script", "style", "noscript"):
            return True
    return False


def _extract_heading_label(elem: Tag) -> str:
    """Safely extract concise heading/label text from a DOM node without swallowing whole containers."""
    if elem.name in ("h1", "h2", "h3", "h4", "h5", "h6", "th", "dt", "summary", "caption"):
        txt = re.sub(r"\s+", " ", elem.get_text(" ", strip=True))
        return txt if 3 <= len(txt) <= 140 else ""

    if elem.name in ("div", "p", "td", "strong", "b", "span", "li"):
        if not elem.find("a"):
            txt = re.sub(r"\s+", " ", elem.get_text(" ", strip=True))
            if 3 <= len(txt) <= 110:
                return txt
        direct = " ".join(s.strip() for s in elem.find_all(string=True, recursive=False) if s.strip())
        direct = re.sub(r"\s+", " ", direct)
        if 3 <= len(direct) <= 120:
            return direct
    return ""


def _detect_olympiad_hint(text: str) -> str | None:
    t = text.lower()
    if re.search(r"всероссийск|всош|всеросс", t):
        return "vsosh"
    if re.search(r"московск|мош\b", t):
        return "mosh"
    if re.search(r"всесибирск|всесиб", t):
        return "vsesib"
    if re.search(
        r"ломоносов|менделеев|всекитай|международн|\bicho\b|турнир\s+ломоносов|"
        r"нанотехнолог|роснефт|росатом|будущее\s+сибири|покори\s+воробь",
        t,
    ):
        return "other"
    return None


def _is_chemistry_page(soup: BeautifulSoup, url: str) -> bool:
    """Verify page is actually about Chemistry (critical guard against wrong olimpiada.ru activity IDs)."""
    title_txt = soup.title.get_text(" ", strip=True) if soup.title else ""
    h1_txt = " ".join(h.get_text(" ", strip=True) for h in soup.find_all("h1")[:2])
    hdr = f"{title_txt} {h1_txt}".lower()

    if not hdr.strip():
        return True

    if "хими" in hdr or "chem" in hdr:
        return True

    if "olimpiada.ru/activity/" in url.lower():
        return False

    if OTHER_SUBJECT_RE.search(hdr):
        return False
    return True


def _get_page_title(soup: BeautifulSoup) -> str:
    if soup.title:
        return re.sub(r"\s+", " ", soup.title.get_text(" ", strip=True))[:160]
    h1 = soup.find("h1")
    if h1:
        return re.sub(r"\s+", " ", h1.get_text(" ", strip=True))[:160]
    return ""


MOSCOW_CITY_RE = re.compile(
    r"москв[аыеуой](?!\s+област)|г\.\s*москв|(?<![a-z])(?:msk|moscow)(?![a-z])",
    re.IGNORECASE,
)

MOSOBL_RE = re.compile(
    r"московск[а-я]+\s+област|подмосков|мособл|[-_]mo[-_]|"
    r"(?<![a-z])(?:mosobl|podmosk[a-z]*)(?![a-z])|olympmo\.ru",
    re.IGNORECASE,
)

ME_OTHER_5_RE = re.compile(
    r"санкт[- ]петербург|петербург|\bспб\b|(?<![a-z])(?:spb|piter|peterburg)(?![a-z])|"
    r"челябинск|челяб|(?<![a-z])chel(?:yab[a-z]*)?(?![a-z])|"
    r"башкортостан|башкир|\bуф[аеуы]\b|(?<![a-z])(?:bash[a-z]*|ufa)(?![a-z])|"
    r"мордови[яиюей]|саранск|(?<![a-z])(?:mord[a-z]*|saransk)(?![a-z])|"
    r"татарстан|казан[ьи]|(?<![a-z])(?:tat(?:ar[a-z]*)?|kazan)(?![a-z])",
    re.IGNORECASE,
)

SIRIUS_1_4_RE = re.compile(
    r"сириус|sirius|"
    r"(?:[1-4](?:\s*[-–,]\s*[1-4])?|перв[а-я]+|втор[а-я]+|треть[а-я]+|четв[её]рт[а-я]+)"
    r"\s*(?:-?[яйех]{0,2}\s*)?групп[а-я]*|"
    r"групп[а-я]*(?:\s+регион[а-я]*)?\s*№?\s*[1-4]\b|"
    r"(?<![a-z0-9])(?:gr|group)[-_]?[1-4](?![0-9])",
    re.IGNORECASE,
)

SIRIUS_5_PLUS_RE = re.compile(
    r"(?:\b[5-9]|пят[а-я]+|шест[а-я]+|седьм[а-я]+|восьм[а-я]+|девят[а-я]+)"
    r"\s*(?:-?[яйех]{0,2}\s*)?групп[а-я]*|"
    r"групп[а-я]*(?:\s+регион[а-я]*)?\s*№?\s*[5-9]\b|"
    r"(?<![a-z0-9])(?:gr|group)[-_]?[5-9](?![0-9])",
    re.IGNORECASE,
)

OTHER_REGIONS_RE = re.compile(
    r"архангельск|кемеров|хакаси|курск|нижегород|нижн[а-я]+\s+новгород|краснодар|кубан|пермск|"
    r"ставропол|ямал|свердлов|екатеринбург|омск|ярослав|калининград|калуж|краснояр|тамбов|"
    r"саратов|смоленск|владимир|воронеж|ростов|самар|новосибир|иркутск|тульск|тверск|рязан|"
    r"пензен|ульянов|удмурт|чуваш|коми\b|карел|мурман|вологод|костром|иванов|брянск|белгород|"
    r"липецк|орлов|астрахан|волгоград|курган|тюмен|томск|алтай|бурят|забайкал|амурск|"
    r"примор|хабаров|сахалин|магадан|ленинградск|крым|севастопол|дагестан|чечен|ингуш|"
    r"кабардин|карача|осети|адыге|калмык|марий|тыва|якут|чукот|ненец|ханты|"
    r"(?<![a-z])(?:arch|kemer|khak|kursk|nnovg|krdar|perm|stav|yamn|sverd|omsk|yarik|"
    r"kalin|kalug|kryarsk|tamb|sarat|smol|vlad|voron|rost|sam|novosib|irk|tula|tver|ryaz|"
    r"penz|uln|udm|chuv|komi|karel|murm|volog|kost|ivan|bryansk|belg|lip|orel|ast|volg|"
    r"kurgan|tyum|tomsk|alt(?:ai|ay)?|bur|zab|amur|prim|khab|sakh|mag|lenobl|krim|crimea|"
    r"sevast|dag|chech|ing|kab|karach|oset|adyg|kalm|mari|tyva|hak|yakut|chuk|nen|khant)(?![a-z])",
    re.IGNORECASE,
)


def is_allowed_vsosh_subset(
    stage: str,
    link_text: str,
    context_text: str,
    subheader_text: str,
    url: str,
) -> bool:
    """Enforce exact regional/group filters for VsOSh ШЭ and МЭ."""
    if stage in ("re", "ze"):
        return True

    own_blob = f"{link_text} {context_text} {unquote(urlparse(url).path)}".lower()
    full_blob = f"{own_blob} {subheader_text}".lower()
    # If the link/row itself names a region or Sirius group, ignore any earlier stale subheader
    blob = own_blob if _is_region_or_group_label(own_blob) else full_blob
    host = (urlparse(url).hostname or "").lower()

    if stage == "me":
        if MOSCOW_CITY_RE.search(blob) or MOSOBL_RE.search(blob) or ME_OTHER_5_RE.search(blob) or host == "vos.olimpiada.ru":
            return True
        if OTHER_REGIONS_RE.search(blob):
            return False
        # Unlabelled default ЦПМ / Москва archive files on olimpiada.ru
        if host.endswith("olimpiada.ru"):
            return True
        return False

    if stage == "she":
        if SIRIUS_5_PLUS_RE.search(blob):
            return False
        if MOSOBL_RE.search(blob) or ME_OTHER_5_RE.search(blob) or OTHER_REGIONS_RE.search(blob):
            return False
        if SIRIUS_1_4_RE.search(blob) or "sirius" in host:
            return True
        if MOSCOW_CITY_RE.search(blob) or host == "vos.olimpiada.ru":
            return True
        if host.endswith("olimpiada.ru"):
            return True
        return False

    return True


def _is_region_or_group_label(label: str) -> bool:
    return bool(
        MOSCOW_CITY_RE.search(label)
        or MOSOBL_RE.search(label)
        or ME_OTHER_5_RE.search(label)
        or OTHER_REGIONS_RE.search(label)
        or SIRIUS_1_4_RE.search(label)
        or SIRIUS_5_PLUS_RE.search(label)
    )


def discover_mosh_activity_id(session: requests.Session) -> int | None:
    """Find and strictly verify the olimpiada.ru activity ID for Moscow Chemistry Olympiad (МОШ по химии)."""
    candidates: list[int] = [109]
    probe_urls = (
        "https://olimpiada.ru/search?q=%D0%9C%D0%BE%D1%81%D0%BA%D0%BE%D0%B2%D1%81%D0%BA%D0%B0%D1%8F+%D0%BE%D0%BB%D0%B8%D0%BC%D0%BF%D0%B8%D0%B0%D0%B4%D0%B0+%D0%BF%D0%BE+%D1%85%D0%B8%D0%BC%D0%B8%D0%B8",
        "https://olimpiada.ru/activities",
        "https://mos.olimpiada.ru/",
    )
    for probe_url in probe_urls:
        try:
            r = session.get(probe_url, timeout=10)
            if not r.ok:
                continue
            r.encoding = r.apparent_encoding or "utf-8"
            soup = BeautifulSoup(r.text, "html.parser")
            is_mos = "mos.olimpiada.ru" in probe_url
            for a in soup.find_all("a", href=True):
                href = a["href"]
                m = re.search(r"/activity/(\d+)", href)
                if not m:
                    continue
                aid = int(m.group(1))
                ctx = _get_row_context(a, 200).lower()
                txt = a.get_text(" ", strip=True).lower()
                blob = f"{txt} {ctx}"
                if ("хими" in blob) and (is_mos or "московск" in blob or "мош" in blob):
                    if aid not in candidates:
                        candidates.append(aid)
        except Exception:
            continue

    for aid in candidates:
        check_url = f"https://olimpiada.ru/activity/{aid}/tasks"
        try:
            r = session.get(check_url, timeout=10)
            if not r.ok:
                continue
            r.encoding = r.apparent_encoding or "utf-8"
            soup = BeautifulSoup(r.text, "html.parser")
            title_txt = soup.title.get_text(" ", strip=True) if soup.title else ""
            h1_txt = " ".join(h.get_text(" ", strip=True) for h in soup.find_all("h1")[:2])
            hdr = f"{title_txt} {h1_txt}".lower()
            if "хими" in hdr and ("московск" in hdr or "мош" in hdr):
                print(f"  [МОШ] Подтверждено olimpiada.ru/activity/{aid} ({(title_txt or h1_txt)[:70]})")
                return aid
        except Exception:
            continue
    return None


def extract_links_from_olimpiada_html(
    html: str,
    page_url: str,
    olympiad: str,
    year: int,
    allowed_stages: set[str],
    default_stage: str | None = None,
    allowed_years: list[int] | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """
    Parse an olimpiada.ru / vos / moschem / chem.msu archive page (or linked task subpage).
    Returns (file_items, subpage_items) filtered strictly by allowed_stages (and allowed_years if set).
    """
    soup = BeautifulSoup(html, "html.parser")
    if not _is_chemistry_page(soup, page_url):
        return [], []

    # Never select a div by broad class regex (header/nav divs often match `main`/`page`/`content`)
    root = soup.find("main") or soup.body or soup
    is_multi_olymp_site = "chem.msu.ru" in (urlparse(page_url).hostname or "").lower()

    current_stage: str | None = default_stage
    current_year: int | None = detect_year_from_text(page_url, allowed_years)
    current_olymp_hint: str | None = None
    current_subheader: str = ""

    file_items: list[dict[str, Any]] = []
    subpage_items: list[dict[str, Any]] = []
    seen_files: set[str] = set()
    seen_pages: set[str] = set()

    for elem in root.descendants:
        if not isinstance(elem, Tag):
            continue
        if _has_skipped_ancestor(elem):
            continue

        label = _extract_heading_label(elem)
        if label:
            st = detect_stage_from_text(label)
            if st:
                if st != current_stage:
                    current_subheader = ""
                current_stage = st
            yr = detect_year_from_text(label, allowed_years=None)
            if yr is not None:
                if yr != current_year:
                    current_subheader = ""
                current_year = yr
            if is_multi_olymp_site:
                oh = _detect_olympiad_hint(label)
                if oh:
                    current_olymp_hint = oh
            if _is_region_or_group_label(label):
                current_subheader = label

        if elem.name == "a" and elem.get("href"):
            href = elem["href"].strip()
            if not href or href.startswith(("#", "javascript:", "mailto:", "tel:")):
                continue

            full_url = urljoin(page_url, href)
            link_text = re.sub(r"\s+", " ", elem.get_text(" ", strip=True))
            context_text = _get_row_context(elem)

            # Check multi-olympiad page filter (e.g. chem.msu.ru lists Lomonosov, Mendeleev, VsOSh, MOSH)
            explicit_olymp = _detect_olympiad_hint(f"{link_text} {context_text}")
            if is_multi_olymp_site:
                eff_olymp = explicit_olymp or current_olymp_hint
                if eff_olymp and eff_olymp != olympiad:
                    continue
            elif explicit_olymp == "other":
                continue

            explicit_stage = detect_stage_from_text(link_text) or detect_stage_from_text(context_text)
            if not explicit_stage and _is_file_url(full_url):
                explicit_stage = detect_stage_from_text(unquote(urlparse(full_url).path))

            effective_stage = explicit_stage or current_stage
            if effective_stage is None and len(allowed_stages) == 1 and "ze" in allowed_stages:
                if re.search(r"задан|решен|вариант|хими|критер|ответ", f"{link_text} {context_text}", re.I):
                    effective_stage = "ze"

            # Resolve year when crawling multi-year hub pages
            explicit_year = detect_year_from_text(f"{link_text} {context_text} {full_url}", allowed_years=None)
            eff_year = explicit_year if explicit_year is not None else (current_year if current_year is not None else year)

            if allowed_years is not None:
                if eff_year not in allowed_years:
                    # Still allow top-level stage/archive hub subpages whose year isn't fixed yet
                    if _is_file_url(full_url) or explicit_year is not None:
                        continue

            meta = infer_doc_meta(link_text, context_text, full_url)
            if _is_file_url(full_url):
                if _is_non_task_admin_file(link_text, full_url):
                    continue
                if effective_stage not in allowed_stages:
                    continue
                if olympiad == "vsosh" and effective_stage in ("she", "me"):
                    if not is_allowed_vsosh_subset(effective_stage, link_text, context_text, current_subheader, full_url):
                        continue
                if full_url in seen_files:
                    continue
                seen_files.add(full_url)
                file_items.append(
                    {
                        "olympiad": olympiad,
                        "year": eff_year,
                        "season": season_from_year(eff_year),
                        "stage": effective_stage,
                        "url": full_url,
                        **meta,
                    }
                )
            elif _is_trusted_subpage(full_url):
                # Never follow links to a different olimpiada.ru activity ID (sidebar other subjects)
                cur_aid_m = re.search(r"/activity/(\d+)", page_url)
                tgt_aid_m = re.search(r"/activity/(\d+)", full_url)
                if cur_aid_m and tgt_aid_m and cur_aid_m.group(1) != tgt_aid_m.group(1):
                    if "хими" not in link_text.lower():
                        continue
                if OTHER_SUBJECT_RE.search(link_text) and "хими" not in link_text.lower():
                    continue
                # Allow stage-matching subpages OR multi-stage year archive subpages when stage is unknown
                if effective_stage is not None and effective_stage not in allowed_stages:
                    continue
                if olympiad == "vsosh" and effective_stage in ("she", "me"):
                    if not is_allowed_vsosh_subset(effective_stage, link_text, context_text, current_subheader, full_url):
                        continue
                url_low = full_url.lower()
                combined_hint = f"{link_text} {context_text} {url_low}".lower()
                looks_relevant = bool(
                    re.search(
                        r"задан|решен|разбор|ответ|критер|архив|этап|тур|материал|"
                        r"task|chem|хими|класс|class=|201[7-9]|202[0-6]",
                        combined_hint,
                    )
                )
                looks_noise = bool(
                    re.search(
                        r"результат|победител|призер|апелляц|проходн|новост|регистрац|войти|контакты|диплом",
                        link_text.lower(),
                    )
                ) and not re.search(r"задан|решен|вариант|архив|материал", link_text.lower())
                if looks_relevant and not looks_noise and full_url not in seen_pages:
                    seen_pages.add(full_url)
                    subpage_items.append(
                        {
                            "url": full_url,
                            "stage": effective_stage,
                            "year": eff_year,
                            "title": link_text or context_text[:100],
                        }
                    )

    return file_items, subpage_items


def _detect_sesc_filename_stage(url: str) -> str | None:
    path = unquote(urlparse(url).path).lower()
    m = re.search(r"(?:^|[_/.-])20\d{2}_([123])_[ts](?:[_.]|$)", path)
    if m:
        return "ze" if m.group(1) == "3" else "otbor"
    return None


def _detect_year_from_sesc(text: str, url: str, target_years: list[int]) -> int | None:
    yr = detect_year_from_text(f"{text} {url}", allowed_years=None)
    if yr is None:
        return None
    return yr if yr in target_years else None


def extract_sesc_links_and_subpages(
    html: str,
    page_url: str,
    years: list[int],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Extract Vsesib final-stage PDF/ZIP links and relevant archive subpages from sesc.nsu.ru."""
    soup = BeautifulSoup(html, "html.parser")
    root = soup.find("main") or soup.body or soup
    current_stage: str | None = None
    current_year: int | None = detect_year_from_text(page_url, allowed_years=None)
    items: list[dict[str, Any]] = []
    subpages: list[dict[str, Any]] = []
    seen_files: set[str] = set()
    seen_subs: set[str] = set()

    for elem in root.descendants:
        if not isinstance(elem, Tag):
            continue
        if _has_skipped_ancestor(elem):
            continue

        label = _extract_heading_label(elem)
        if label:
            st = detect_stage_from_text(label)
            if st:
                current_stage = st
            yr = detect_year_from_text(label, allowed_years=None)
            if yr is not None:
                current_year = yr

        if elem.name == "a" and elem.get("href"):
            href = elem["href"].strip()
            if not href or href.startswith(("#", "javascript:", "mailto:", "tel:")):
                continue

            full_url = urljoin(page_url, href)
            link_text = re.sub(r"\s+", " ", elem.get_text(" ", strip=True))
            context_text = _get_row_context(elem, max_len=320)

            if _is_file_url(full_url):
                if full_url in seen_files:
                    continue
                if _is_non_task_admin_file(link_text, full_url):
                    continue
                explicit_stage = (
                    detect_stage_from_text(link_text)
                    or detect_stage_from_text(context_text)
                    or detect_stage_from_text(unquote(urlparse(full_url).path))
                    or _detect_sesc_filename_stage(full_url)
                )
                effective_stage = explicit_stage or current_stage
                if effective_stage != "ze":
                    continue

                explicit_year = detect_year_from_text(f"{link_text} {context_text} {full_url}", allowed_years=None)
                eff_year = explicit_year if explicit_year is not None else current_year
                if eff_year is None or eff_year not in years:
                    continue

                seen_files.add(full_url)
                meta = infer_doc_meta(link_text, context_text, full_url)
                items.append(
                    {
                        "olympiad": "vsesib",
                        "year": eff_year,
                        "season": season_from_year(eff_year),
                        "stage": "ze",
                        "url": full_url,
                        **meta,
                    }
                )
            elif _is_trusted_subpage(full_url):
                hint = f"{link_text} {context_text} {urlparse(full_url).path}".lower()
                if (
                    "sesc.nsu.ru" in full_url.lower()
                    and re.search(r"chem|хими|архив|задан|решен|202[3-6]|2022[-_/]23", hint)
                    and not re.search(r"победител|призер|результат|регистрац|состав\s+жюри", link_text.lower())
                    and full_url not in seen_subs
                ):
                    seen_subs.add(full_url)
                    subpages.append({"url": full_url, "stage": "ze", "year": current_year or max(years), "title": link_text})

    return items, subpages


def extract_links_from_sesc_html(
    html: str,
    page_url: str,
    years: list[int],
) -> list[dict[str, Any]]:
    """Extract Vsesib final-stage PDF/ZIP links for the requested years from sesc.nsu.ru."""
    items, _ = extract_sesc_links_and_subpages(html, page_url, years)
    return items


def _safe_filename_from_url(url: str) -> str:
    parsed = urlparse(url)
    name = Path(unquote(parsed.path)).name
    if not name or "." not in name:
        ext = ".pdf"
        for candidate in FILE_EXTENSIONS:
            if candidate in url.lower():
                ext = candidate
                break
        digest = hashlib.md5(url.encode("utf-8")).hexdigest()[:10]
        name = f"doc_{digest}{ext}"
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", name).strip(" .")
    if len(name) > 120:
        stem, suf = Path(name).stem[:95], Path(name).suffix
        digest = hashlib.md5(url.encode("utf-8")).hexdigest()[:6]
        name = f"{stem}_{digest}{suf}"
    return name


def _decode_zip_filename(info: zipfile.ZipInfo) -> str:
    name = info.filename
    if not (info.flag_bits & 0x800):
        try:
            raw = name.encode("cp437")
            for enc in ("cp866", "cp1251", "utf-8"):
                try:
                    name = raw.decode(enc)
                    break
                except UnicodeDecodeError:
                    continue
        except UnicodeEncodeError:
            pass
    return name


def unpack_zip_to_pdfs(zip_path: Path, target_dir: Path) -> list[Path]:
    """Safely unpack PDFs from a ZIP archive, fixing Windows CP866 filenames."""
    extracted: list[Path] = []
    target_dir.mkdir(parents=True, exist_ok=True)
    try:
        with zipfile.ZipFile(zip_path, "r") as zf:
            for info in zf.infolist():
                if info.is_dir():
                    continue
                decoded = _decode_zip_filename(info)
                suffix = Path(decoded).suffix.lower()
                if suffix != ".pdf":
                    continue
                safe_parts = [
                    re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", part)
                    for part in Path(decoded).parts
                    if part not in ("", ".", "..")
                ]
                if not safe_parts:
                    continue
                dest = target_dir.joinpath(*safe_parts)
                dest.parent.mkdir(parents=True, exist_ok=True)
                if not dest.exists() or dest.stat().st_size == 0:
                    with zf.open(info, "r") as src, open(dest, "wb") as dst:
                        dst.write(src.read())
                extracted.append(dest)
    except zipfile.BadZipFile:
        return []
    return extracted


def _is_valid_binary_payload(ext: str, content_type: str, head: bytes) -> bool:
    ctype = (content_type or "").lower()
    if ext == ".pdf":
        if b"%PDF" in head[:64]:
            return True
        if "text/html" in ctype or head.lstrip().lower().startswith((b"<!doctype", b"<html")):
            return False
        return False
    if ext == ".zip":
        return head.startswith(b"PK")
    if "text/html" in ctype or head.lstrip().lower().startswith((b"<!doctype", b"<html")):
        return False
    return True


def _register_document(
    conn: Any,
    *,
    olympiad: str,
    season: str,
    year: int,
    stage: str,
    tour: str,
    grade_hint: str,
    doc_role: str,
    title: str,
    source_url: str,
    local_path: Path,
) -> bool:
    ext = local_path.suffix.lstrip(".").lower() or "pdf"
    cur = conn.execute(
        """
        INSERT OR IGNORE INTO documents (
            olympiad, season, year, stage, tour, grade_hint,
            doc_role, title, source_url, local_path, file_ext, parsed_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new')
        """,
        (
            olympiad,
            season,
            year,
            stage,
            tour,
            grade_hint,
            doc_role,
            title,
            source_url,
            str(local_path),
            ext,
        ),
    )
    return cur.rowcount > 0


def download_all(
    db_path: Path | str = DB_DEFAULT_PATH,
    raw_dir: Path | str = RAW_DIR,
    only: str | None = None,
    delay: float = 0.2,
) -> dict[str, Any]:
    """
    Crawl archive hubs & subpages (up to 2 hops) and download PDF/ZIP files respectfully.
    Uses standard requests.Session() respecting system proxy configuration.
    """
    _configure_utf8_stdout()
    init_db(db_path)
    raw_root = Path(raw_dir)
    raw_root.mkdir(parents=True, exist_ok=True)

    target_keys = [only] if only and only in TARGETS else list(TARGETS.keys())
    session = requests.Session()
    session.headers.update({"User-Agent": USER_AGENT})

    discovered: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []
    diagnostics: list[dict[str, Any]] = []
    proxy_blocked = False
    t_start = time.time()

    print("Разведка страниц заданий (ВсОШ РЭ+ЗЭ 2017–2026, МОШ и Всесиб ЗЭ 2023–2026) — примерно ~20–40 сек...")

    for olymp in target_keys:
        cfg = TARGETS[olymp]
        years: list[int] = cfg["years"]
        allowed_stages: set[str] = cfg["allowed_stages"]
        grade_tabs: list[int] = cfg.get("grade_tabs", [9, 10, 11])
        default_year = max(years)

        activity_id = cfg["activity_id"]
        if olymp == "mosh" and activity_id is None:
            discovered_aid = discover_mosh_activity_id(session)
            if discovered_aid:
                activity_id = discovered_aid
                print(f"  [МОШ] Автоматически найден olimpiada.ru/activity/{activity_id}")

        queue: deque[tuple[str, int, int, str | None]] = deque()
        queued_or_visited: set[str] = set()

        def _enqueue(u: str, hop: int, yr: int, st: str | None) -> None:
            norm = u.split("#")[0]
            if norm not in queued_or_visited:
                queued_or_visited.add(norm)
                queue.append((norm, hop, yr, st))

        if activity_id is not None:
            for y in years:
                _enqueue(f"https://olimpiada.ru/activity/{activity_id}/tasks/{y}", 0, y, None)
                for grade_tab in grade_tabs:
                    if grade_tab != 11:
                        _enqueue(f"https://olimpiada.ru/activity/{activity_id}/tasks/{y}?class={grade_tab}", 0, y, None)
        elif olymp == "mosh":
            _enqueue("https://mos.olimpiada.ru/", 0, default_year, None)
            _enqueue("https://moschem.olimpiada.ru/", 0, default_year, None)

        for hub in cfg.get("hub_urls", []):
            _enqueue(hub, 0, default_year, None)

        pages_crawled = 0
        max_pages = 80

        while queue and pages_crawled < max_pages:
            page_url, hop, yr_hint, st_hint = queue.popleft()
            try:
                resp = session.get(page_url, timeout=15)
                status_code = resp.status_code
                resp.raise_for_status()
                resp.encoding = resp.apparent_encoding or "utf-8"
                html = resp.text
            except Exception as exc:
                err_msg = str(exc)
                if "10053" in err_msg or "ProxyError" in type(exc).__name__ or "ConnectionAbortedError" in err_msg:
                    proxy_blocked = True
                errors.append({"url": page_url, "error": err_msg})
                diagnostics.append({"olympiad": olymp, "url": page_url, "hop": hop, "error": err_msg})
                continue

            pages_crawled += 1
            soup_diag = BeautifulSoup(html, "html.parser")
            all_a = soup_diag.find_all("a", href=True)
            raw_files = [
                urljoin(page_url, a["href"].strip())
                for a in all_a
                if _is_file_url(urljoin(page_url, a["href"].strip()))
            ]
            is_chem = _is_chemistry_page(soup_diag, page_url)

            if "sesc.nsu.ru" in page_url.lower():
                files, subs = extract_sesc_links_and_subpages(html, page_url, years)
            else:
                files, subs = extract_links_from_olimpiada_html(
                    html,
                    page_url,
                    olymp,
                    yr_hint,
                    allowed_stages,
                    default_stage=st_hint,
                    allowed_years=years,
                )

            discovered.extend(files)
            diagnostics.append(
                {
                    "olympiad": olymp,
                    "url": page_url,
                    "hop": hop,
                    "status": status_code,
                    "title": _get_page_title(soup_diag),
                    "is_chemistry": is_chem,
                    "total_a_tags": len(all_a),
                    "raw_file_links_count": len(raw_files),
                    "sample_raw_files": raw_files[:8],
                    "matched_files": len(files),
                    "matched_subpages": len(subs),
                }
            )

            host_low = (urlparse(page_url).hostname or "").lower()
            is_olimpiada_task_page = (
                (host_low == "olimpiada.ru" or host_low.endswith(".olimpiada.ru"))
                and "/activity/" in page_url
            )
            max_hop_for_page = 0 if is_olimpiada_task_page else 1
            if hop < max_hop_for_page:
                for sub in subs[:10]:
                    _enqueue(
                        sub["url"],
                        hop + 1,
                        sub.get("year") or yr_hint,
                        sub.get("stage") or st_hint,
                    )

            time.sleep(delay)

        print(f"  [{olymp}] обойдено страниц={pages_crawled}, найдено файлов={sum(1 for d in discovered if d['olympiad'] == olymp)}")

    # Deduplicate discovered file URLs
    unique_items: list[dict[str, Any]] = []
    seen_urls: set[str] = set()
    for item in discovered:
        if item["url"] not in seen_urls:
            seen_urls.add(item["url"])
            unique_items.append(item)

    downloaded_count = 0
    skipped_existing = 0
    registered_count = 0
    dl_attempted = 0

    total_files = len(unique_items)
    already_cached = 0
    for item in unique_items:
        p = raw_root / item["olympiad"] / str(item["year"]) / item["stage"] / _safe_filename_from_url(item["url"])
        if p.exists() and p.stat().st_size > 0:
            already_cached += 1
    need_download = total_files - already_cached

    if total_files:
        est_sec = max(1, int(need_download * (delay + 0.5))) if need_download else 1
        print(
            f"Всего найдено {total_files} уникальных файлов: "
            f"уже в кэше={already_cached}, нужно скачать={need_download} (примерно ~{est_sec} сек)..."
        )

    t_dl_start = time.time()
    with get_connection(db_path) as conn:
        for idx, item in enumerate(unique_items, 1):
            url = item["url"]
            dest_dir = raw_root / item["olympiad"] / str(item["year"]) / item["stage"]
            dest_dir.mkdir(parents=True, exist_ok=True)
            dest_path = dest_dir / _safe_filename_from_url(url)

            was_cached = dest_path.exists() and dest_path.stat().st_size > 0
            if was_cached:
                skipped_existing += 1
            else:
                dl_attempted += 1
                try:
                    r = session.get(url, timeout=30, stream=True)
                    r.raise_for_status()
                    ctype = r.headers.get("Content-Type", "")
                    chunks = r.iter_content(chunk_size=65536)
                    first_chunk = next(chunks, b"")
                    if not _is_valid_binary_payload(dest_path.suffix.lower(), ctype, first_chunk):
                        errors.append({"url": url, "error": f"Not a valid {dest_path.suffix} payload (Content-Type={ctype})"})
                        continue
                    with open(dest_path, "wb") as fh:
                        if first_chunk:
                            fh.write(first_chunk)
                        for chunk in chunks:
                            if chunk:
                                fh.write(chunk)
                    downloaded_count += 1
                    time.sleep(delay)
                except Exception as exc:
                    errors.append({"url": url, "error": str(exc)})
                    if dest_path.exists() and dest_path.stat().st_size == 0:
                        dest_path.unlink(missing_ok=True)
                    continue

            if (not was_cached and dl_attempted % 10 == 0) or idx == total_files:
                if need_download > 0 and dl_attempted > 0:
                    dl_elapsed = time.time() - t_dl_start
                    rem = int((dl_elapsed / dl_attempted) * max(0, need_download - dl_attempted))
                else:
                    rem = 0
                print(
                    f"  [{idx}/{total_files}] скачано={downloaded_count}, "
                    f"кэш={skipped_existing}, осталось ~{rem} сек"
                )

            if dest_path.suffix.lower() == ".zip":
                unpack_dir = dest_dir / f"unpacked_{dest_path.stem}"
                pdfs = unpack_zip_to_pdfs(dest_path, unpack_dir)
                for pdf in pdfs:
                    sub_meta = infer_doc_meta(pdf.stem, f"{item['title']} {pdf.name}", str(pdf))
                    sub_stage = detect_stage_from_text(pdf.name) or item["stage"]
                    if sub_stage == "otbor" or sub_stage not in TARGETS[item["olympiad"]]["allowed_stages"]:
                        continue
                    if item["olympiad"] == "vsosh" and sub_stage in ("she", "me"):
                        if not is_allowed_vsosh_subset(sub_stage, pdf.stem, item["title"], "", str(pdf)):
                            continue
                    sub_url = f"{url}#/{pdf.name}"
                    if _register_document(
                        conn,
                        olympiad=item["olympiad"],
                        season=item["season"],
                        year=item["year"],
                        stage=sub_stage,
                        tour=sub_meta["tour"] if sub_meta["tour"] != "theory" else item["tour"],
                        grade_hint=sub_meta["grade_hint"] or item["grade_hint"],
                        doc_role=sub_meta["doc_role"],
                        title=f"{item['title']} [{pdf.name}]"[:220],
                        source_url=sub_url,
                        local_path=pdf,
                    ):
                        registered_count += 1
            else:
                if _register_document(
                    conn,
                    olympiad=item["olympiad"],
                    season=item["season"],
                    year=item["year"],
                    stage=item["stage"],
                    tour=item["tour"],
                    grade_hint=item["grade_hint"],
                    doc_role=item["doc_role"],
                    title=item["title"],
                    source_url=url,
                    local_path=dest_path,
                ):
                    registered_count += 1

        conn.commit()

    report = {
        "discovered": total_files,
        "downloaded": downloaded_count,
        "skipped_existing": skipped_existing,
        "registered_docs": registered_count,
        "errors_count": len(errors),
        "proxy_blocked": proxy_blocked,
        "elapsed_sec": round(time.time() - t_start, 2),
        "errors": errors[:50],
    }
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    (DATA_DIR / "download_report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (DATA_DIR / "crawl_diagnostics.json").write_text(
        json.dumps(diagnostics, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    if proxy_blocked and downloaded_count == 0:
        print(
            "\n[!] Сетевой прокси текущей среды оборвал соединение с сайтами олимпиад.\n"
            "    Запусти `run_harvest.bat` двойным кликом прямо в Windows (вне песочницы) —\n"
            "    или разреши домены olimpiada.ru, vos.olimpiada.ru, sesc.nsu.ru в настройках Antigravity."
        )
    return report


def _infer_local_file_meta(path: Path, root: Path) -> dict[str, Any]:
    rel = path.relative_to(root).as_posix()
    low = rel.lower()

    if re.search(r"всесиб|vsesib|нгу|nsu", low):
        olympiad = "vsesib"
    elif re.search(r"мош|mosh|московск", low):
        olympiad = "mosh"
    else:
        olympiad = "vsosh"

    year_m = re.search(r"(201[7-9]|202[0-6])", low)
    if year_m:
        year = int(year_m.group(1))
    else:
        season_m = re.search(r"(20\d{2})[-_/](20)?(\d{2})", low)
        year = (2000 + int(season_m.group(3))) if season_m else 2025

    stage = detect_stage_from_text(low) or "ze"
    if stage == "otbor":
        stage = "ze"

    meta = infer_doc_meta(path.stem, rel, str(path))
    return {
        "olympiad": olympiad,
        "year": year,
        "season": season_from_year(year),
        "stage": stage,
        "source_url": f"local://{rel}",
        **meta,
    }


def ingest_local_folder(
    folder_path: Path | str = MANUAL_DROP_DIR,
    db_path: Path | str = DB_DEFAULT_PATH,
) -> dict[str, int]:
    """Scan local folder (e.g. data/manual_drop) for PDFs and ZIPs and register them."""
    _configure_utf8_stdout()
    init_db(db_path)
    root = Path(folder_path)
    root.mkdir(parents=True, exist_ok=True)

    unpacked_count = 0
    for zip_path in sorted(root.rglob("*.zip")):
        unpack_dir = zip_path.parent / f"unpacked_{zip_path.stem}"
        pdfs = unpack_zip_to_pdfs(zip_path, unpack_dir)
        unpacked_count += len(pdfs)

    registered = 0
    found_pdfs = sorted(root.rglob("*.pdf"))
    with get_connection(db_path) as conn:
        for pdf_path in found_pdfs:
            info = _infer_local_file_meta(pdf_path, root)
            if _register_document(
                conn,
                olympiad=info["olympiad"],
                season=info["season"],
                year=info["year"],
                stage=info["stage"],
                tour=info["tour"],
                grade_hint=info["grade_hint"],
                doc_role=info["doc_role"],
                title=info["title"],
                source_url=info["source_url"],
                local_path=pdf_path,
            ):
                registered += 1
        conn.commit()

    return {
        "found_pdfs": len(found_pdfs),
        "unpacked_from_zips": unpacked_count,
        "registered_new": registered,
    }


def main() -> None:
    _configure_utf8_stdout()
    ap = argparse.ArgumentParser(description="Download & ingest Russian Chemistry Olympiad PDFs.")
    ap.add_argument("--only", choices=["vsosh", "vsesib", "mosh"], help="Download only one olympiad")
    ap.add_argument("--ingest-local", action="store_true", help="Only scan data/manual_drop/")
    ap.add_argument("--db", default=str(DB_DEFAULT_PATH), help="Path to SQLite database")
    ap.add_argument("--delay", type=float, default=0.2, help="Polite delay between requests (sec)")
    args = ap.parse_args()

    local_res = ingest_local_folder(MANUAL_DROP_DIR, args.db)
    print(f"Локальная папка manual_drop: найдено PDF={local_res['found_pdfs']}, добавлено={local_res['registered_new']}")
    if args.ingest_local:
        return

    res = download_all(db_path=args.db, only=args.only, delay=args.delay)
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
