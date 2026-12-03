"""Automated tests for downloader HTML parsing, CP866 ZIP unpacking, PDF parsing, and analytics."""

from __future__ import annotations

import json
import textwrap
import zipfile
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
matplotlib.rcParams["pdf.fonttype"] = 42
import matplotlib.pyplot as plt
from matplotlib.backends.backend_pdf import PdfPages

from chem_db.analytics import (
    compute_deep_stats,
    compute_stats,
    export_cards_bundle,
    export_course_blueprint,
    get_summary,
    search_cards,
    search_problems,
)
from chem_db.enricher import _save_insight_rows, parse_batch_response
from chem_db.downloader import (
    TARGETS,
    _is_chemistry_page,
    detect_stage_from_text,
    discover_mosh_activity_id,
    extract_links_from_olimpiada_html,
    extract_links_from_sesc_html,
    infer_doc_meta,
    unpack_zip_to_pdfs,
)
from chem_db.parser import clean_extracted_text, parse_documents, repair_solutions, segment_problems
from bs4 import BeautifulSoup
from chem_db.schema import get_connection, init_db


def _make_cyrillic_pdf(path: Path, pages: list[str]) -> None:
    """Create a real searchable Unicode Cyrillic PDF using matplotlib PdfPages (DejaVu Sans)."""
    with PdfPages(str(path)) as pdf:
        for page_text in pages:
            fig = plt.figure(figsize=(8.27, 11.69), dpi=100)
            fig.text(
                0.06,
                0.95,
                page_text,
                va="top",
                ha="left",
                fontsize=9.5,
                fontfamily="DejaVu Sans",
            )
            pdf.savefig(fig)
            plt.close(fig)


def test_olimpiada_html_stage_filtering() -> None:
    vsosh_html = """
    <html><body><main>
      <h2>Школьный этап</h2>
      <ul>
        <li><a href="/upload/vsosh_2024_she_9kl.pdf">Задания и решения, 9 класс</a></li>
        <li><a href="/news/results_2024">Результаты победителей</a></li>
      </ul>
      <h2>Муниципальный этап</h2>
      <p><a href="/upload/vsosh_2024_me_10kl_tasks.pdf">Задания 10 класс</a></p>
      <h2>Региональный этап</h2>
      <p><a href="https://vos.olimpiada.ru/chem/2024/re">Материалы регионального этапа</a></p>
      <h2>Заключительный этап</h2>
      <p><a href="/upload/vsosh_2024_ze_tour2.pdf">Задания второго тура по выбору, 11 класс</a></p>
    </main></body></html>
    """
    assert TARGETS["vsosh"]["allowed_stages"] == {"re", "ze"}

    files, subpages = extract_links_from_olimpiada_html(
        vsosh_html,
        "https://olimpiada.ru/activity/76/tasks/2024",
        "vsosh",
        2024,
        {"she", "me", "re", "ze"},
    )
    assert {f["stage"] for f in files} == {"she", "me", "ze"}
    assert len(subpages) == 1
    assert subpages[0]["stage"] == "re"
    assert all("results" not in s["url"] for s in subpages)

    # Confirm active TARGETS["vsosh"]["allowed_stages"] drops she & me
    re_ze_files, _ = extract_links_from_olimpiada_html(
        vsosh_html,
        "https://olimpiada.ru/activity/76/tasks/2024",
        "vsosh",
        2024,
        TARGETS["vsosh"]["allowed_stages"],
    )
    assert {f["stage"] for f in re_ze_files} == {"ze"}

    mosh_html = """
    <html><body><main>
      <h2>Отборочный этап</h2>
      <ul>
        <li><a href="/upload/mosh_2025_otbor.pdf">Задания отборочного этапа 8-11 класс</a></li>
        <li><a href="https://moschem.olimpiada.ru/otbor_2025">Архив отборочного этапа</a></li>
      </ul>
      <h2>Заключительный этап</h2>
      <ul>
        <li><a href="/upload/mosh_2025_ze_11kl.pdf">Задания и решения 11 класс</a></li>
        <li><a href="https://moschem.olimpiada.ru/final_2025">Критерии заключительного этапа</a></li>
      </ul>
    </main></body></html>
    """
    m_files, m_subs = extract_links_from_olimpiada_html(
        mosh_html,
        "https://olimpiada.ru/activity/109/tasks/2025",
        "mosh",
        2025,
        TARGETS["mosh"]["allowed_stages"],
    )
    assert len(m_files) == 1
    assert m_files[0]["stage"] == "ze"
    assert "otbor" not in m_files[0]["url"]
    assert len(m_subs) == 1
    assert m_subs[0]["stage"] == "ze"


def test_sesc_html_extraction() -> None:
    sesc_html = """
    <html><body><main>
      <h3>Отборочный этап</h3>
      <a href="/files/vsesib_2024_otbor_chem.pdf">Задания отборочного этапа 2023-2024</a>
      <h3>Заключительный этап</h3>
      <ul>
        <li><a href="/files/vsesib_2020_final.pdf">Задания и решения 2019-2020</a></li>
        <li><a href="/files/vsesib_2023_final.zip">Комплект заданий и решений 2022/23 (9-11 классы)</a></li>
        <li><a href="/files/vsesib_2025_final.pdf">Задания заключительного этапа 2024-2025</a></li>
      </ul>
    </main></body></html>
    """
    items = extract_links_from_sesc_html(
        sesc_html,
        "https://sesc.nsu.ru/olymp-vsesib/sections/chemistry/",
        TARGETS["vsesib"]["years"],
    )
    years = sorted(i["year"] for i in items)
    assert years == [2023, 2025]
    assert all(i["stage"] == "ze" for i in items)
    assert all("otbor" not in i["url"] for i in items)


def test_zip_unpack_cp866_filenames(tmp_path: Path) -> None:
    target_name = "Задания_11_класс.pdf"
    cp866_bytes = target_name.encode("cp866")
    placeholder = b"x" * (len(cp866_bytes) - 4) + b".pdf"
    assert len(placeholder) == len(cp866_bytes)

    zip_path = tmp_path / "archive.zip"
    with zipfile.ZipFile(zip_path, "w") as zf:
        zf.writestr(placeholder.decode("ascii"), b"%PDF-1.4 dummy")
        zf.writestr("notes.txt", b"ignore non-pdf")

    # Simulate legacy Windows/DOS ZIP where bit 0x800 is unset and filename bytes are CP866
    raw = zip_path.read_bytes()
    assert raw.count(placeholder) == 2
    zip_path.write_bytes(raw.replace(placeholder, cp866_bytes))

    out_dir = tmp_path / "unpacked"
    pdfs = unpack_zip_to_pdfs(zip_path, out_dir)
    assert len(pdfs) == 1
    assert pdfs[0].name == target_name
    assert pdfs[0].exists()


def test_pdf_generation_and_end_to_end_pipeline(tmp_path: Path) -> None:
    db_path = tmp_path / "test_olymp.sqlite"
    init_db(db_path)

    ze_tasks_pdf = tmp_path / "vsosh_2024_ze_tasks.pdf"
    ze_sols_pdf = tmp_path / "vsosh_2024_ze_solutions.pdf"
    re_comb_pdf = tmp_path / "vsosh_2024_re_combined.pdf"

    _make_cyrillic_pdf(
        ze_tasks_pdf,
        [
            textwrap.dedent(
                """
                11 класс
                ТУР 2
                Неорганическая химия
                Задача 1. Загадка переходного металла (25 баллов)
                Простое вещество X (переходный металл) растворяется в концентрированной азотной кислоте.
                При обработке хлорида образуется бинарное соединение A и комплексный ион с координационным числом 6.
                Перманганат калия в кислой среде окисляет соль X с изменением окраски раствора.
                """
            ).strip(),
            textwrap.dedent(
                """
                Органическая химия
                Задача 2. Хиральный синтез (25 баллов)
                Углеводород C8H10 вступает в реакцию с озоном (озонолиз), затем продукт реагирует с реактивом Гриньяра.
                В спектре ПМР (1H ЯМР) одного из энантиомеров наблюдаются триплет и квадруплет.
                Проведена альдольная конденсация альдегида и образование сложного эфира.

                Физическая химия
                Задача 3. Кинетика и равновесие (25 баллов)
                Для обратимой газовой реакции известны энергия активации и константа скорости по уравнению Аррениуса.
                Рассчитайте энтальпию ΔH, энергию Гиббса ΔG и константу равновесия Kp при 500 К.
                """
            ).strip(),
        ],
    )

    _make_cyrillic_pdf(
        ze_sols_pdf,
        [
            textwrap.dedent(
                """
                11 класс
                ТУР 2
                Неорганическая химия
                Решение задачи 1.
                Неизвестный металл X — хром. Образуется бинарное соединение CrCl3 и аквакомплекс [Cr(H2O)6]3+.
                Составлен электронный баланс ОВР с перманганатом калия.

                Органическая химия
                Решение задачи 2.
                Исходное соединение — этилбензол. Установлены стереоизомеры и энантиомеры, расшифрован спектр ЯМР.

                Физическая химия
                Решение задачи 3.
                По уравнению Аррениуса ln(k2/k1) найдена энергия активации 84.5 кДж/моль и вычислена ΔG.
                """
            ).strip()
        ],
    )

    _make_cyrillic_pdf(
        re_comb_pdf,
        [
            textwrap.dedent(
                """
                10 класс
                Задача 1. Количественный анализ (20 баллов)
                Аликвоту раствора титруют раствором трилона Б (ЭДТА). Добавлен буферный раствор.
                Рассчитайте pH в точке эквивалентности и учтите произведение растворимости ПР осадка.

                Задача 2. Молекула жизни (20 баллов)
                При гидролизе трипептида выделены три аминокислоты. В другом опыте фермент расщепляет
                гликозидную связь дисахарида глюкозы, а также изучен фрагмент нуклеотида ДНК.

                РЕШЕНИЯ

                Задача 1.
                Записано уравнение комплексонометрического титрования с ЭДТА, рассчитаны pH и ПР.

                Задача 2.
                Определена первичная последовательность трипептида из трёх аминокислот и структура углевода.
                """
            ).strip()
        ],
    )

    with get_connection(db_path) as conn:
        docs = [
            ("vsosh", "2023-2024", 2024, "ze", "2", "11", "tasks", "ЗЭ Тур 2 задания", "test://ze_tasks", str(ze_tasks_pdf)),
            ("vsosh", "2023-2024", 2024, "ze", "2", "11", "solutions", "ЗЭ Тур 2 решения", "test://ze_sols", str(ze_sols_pdf)),
            ("vsosh", "2023-2024", 2024, "re", "1", "10", "combined", "РЭ задания и решения", "test://re_comb", str(re_comb_pdf)),
        ]
        conn.executemany(
            """
            INSERT INTO documents (olympiad, season, year, stage, tour, grade_hint, doc_role, title, source_url, local_path)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            docs,
        )
        conn.commit()

    res = parse_documents(db_path)
    assert res["empty_scans"] == 0
    assert res["errors"] == 0
    assert res["inserted_problems"] == 5
    assert res["matched_solutions"] == 3

    with get_connection(db_path) as conn:
        rows = conn.execute("SELECT * FROM problems ORDER BY stage DESC, grade DESC, id").fetchall()
        assert len(rows) == 5
        assert all(len(r["solution_text"].strip()) > 20 for r in rows)

        by_key = {(r["stage"], r["problem_num"]): r for r in rows}
        assert by_key[("ze", "1")]["primary_section"] == "inorganic"
        assert by_key[("ze", "2")]["primary_section"] == "organic"
        assert by_key[("ze", "3")]["primary_section"] == "physical"
        assert by_key[("re", "1")]["primary_section"] == "analytical"
        assert by_key[("re", "2")]["primary_section"] == "biochem_polymers"

        assert by_key[("ze", "1")]["is_elective"] == 1
        assert by_key[("ze", "1")]["max_points"] == 25.0
        assert by_key[("re", "1")]["max_points"] == 20.0

        summary = get_summary(conn)
        assert summary["total_documents"] == 3
        assert summary["total_problems"] == 5

        stats = compute_stats(conn)
        assert stats["total"] == 5
        assert {s["section"] for s in stats["sections"]} == {
            "inorganic",
            "organic",
            "physical",
            "analytical",
            "biochem_polymers",
        }

        hits_kin = search_problems(conn, "Аррениуса")
        assert len(hits_kin) == 1
        assert hits_kin[0]["primary_section"] == "physical"

        hits_edta = search_problems(conn, "ЭДТА")
        assert len(hits_edta) == 1
        assert hits_edta[0]["primary_section"] == "analytical"

    bp_path = tmp_path / "course_blueprint.json"
    export_course_blueprint(db_path, bp_path)
    bp = json.loads(bp_path.read_text(encoding="utf-8"))
    assert bp["total_problems_in_db"] == 5
    assert bp["tracks"]["vsosh_ze"]["total_problems"] == 3
    assert bp["tracks"]["vsosh_re"]["total_problems"] == 2
    assert len(bp["tracks"]["vsosh_ze"]["by_grade"]["11"]["modules"]) == 3


def test_olimpiada_html_without_main_tag_and_wrong_subject_guard() -> None:
    # No <main>/<article>, and a top header div matching `main`/`page` class names!
    html_chem = """
    <html>
      <head><title>Всероссийская олимпиада школьников по химии — задания 2024</title></head>
      <body>
        <div class="main-menu page-header"><a href="/activity/74/tasks/2024">Физика</a></div>
        <div class="tasks-wrapper">
          <h3>Региональный этап</h3>
          <p><a href="/upload/vsosh_2024_re_10.pdf">Задания регионального этапа, 10 класс</a></p>
        </div>
      </body>
    </html>
    """
    files, subs = extract_links_from_olimpiada_html(
        html_chem,
        "https://olimpiada.ru/activity/76/tasks/2024",
        "vsosh",
        2024,
        TARGETS["vsosh"]["allowed_stages"],
        allowed_years=TARGETS["vsosh"]["years"],
    )
    assert len(files) == 1
    assert files[0]["stage"] == "re"
    assert files[0]["url"].endswith("/upload/vsosh_2024_re_10.pdf")
    assert all("/activity/74/" not in s["url"] for s in subs)

    html_phys = """
    <html>
      <head><title>Всероссийская олимпиада школьников по физике</title></head>
      <body>
        <p><a href="/upload/phys_2024_re.pdf">Задания регионального этапа</a></p>
      </body>
    </html>
    """
    assert not _is_chemistry_page(BeautifulSoup(html_phys, "html.parser"), "https://olimpiada.ru/activity/74/tasks/2024")
    p_files, p_subs = extract_links_from_olimpiada_html(
        html_phys,
        "https://olimpiada.ru/activity/74/tasks/2024",
        "vsosh",
        2024,
        TARGETS["vsosh"]["allowed_stages"],
    )
    assert p_files == []
    assert p_subs == []


def test_sesc_table_year_context_and_stage_codes() -> None:
    sesc_html = """
    <html><body>
      <div class="year-block">2023–2024 учебный год</div>
      <table>
        <tr>
          <td>Отборочный этап</td>
          <td><a href="/upload/iblock/aaa/2024_1_t.pdf">Задания Открыть</a></td>
        </tr>
        <tr>
          <td>Заключительный этап</td>
          <td><a href="/upload/iblock/bbb/final_tasks.pdf">Задания Открыть</a></td>
          <td><a href="/upload/iblock/ccc/2024_3_s.pdf">Решения Открыть</a></td>
        </tr>
      </table>
    </body></html>
    """
    items = extract_links_from_sesc_html(
        sesc_html,
        "https://sesc.nsu.ru/olymp-vsesib/sections/chemistry/",
        TARGETS["vsesib"]["years"],
    )
    urls = {i["url"] for i in items}
    assert len(items) == 2
    assert all(i["year"] == 2024 and i["stage"] == "ze" for i in items)
    assert "https://sesc.nsu.ru/upload/iblock/bbb/final_tasks.pdf" in urls
    assert "https://sesc.nsu.ru/upload/iblock/ccc/2024_3_s.pdf" in urls
    assert "https://sesc.nsu.ru/upload/iblock/aaa/2024_1_t.pdf" not in urls


def test_running_grade_page_headers_no_shift() -> None:
    text = textwrap.dedent(
        """
        11 класс Лист 1 из 6

        Задание 1. Загадка платиновых металлов
        Простое вещество X (переходный металл) не растворяется в царской водке.
        11 класс Лист 2 из 6
        При прокаливании образуется диоксид и комплексное соединение с аммиаком.

        10 класс Лист 1 из 5

        Задание 1. Органический синтез
        Углеводород C6H6 нитруется смесью азотной и серной кислот с образованием нитробензола.
        """
    ).strip()
    blocks = segment_problems(text, {"grade_hint": "", "tour": "theory", "doc_role": "tasks"})
    assert len(blocks) == 2
    assert blocks[0]["grade"] == 11
    assert "диоксид и комплексное соединение" in blocks[0]["statement_text"]
    assert "Лист 2 из 6" not in blocks[0]["statement_text"]
    assert blocks[1]["grade"] == 10


def test_vsosh_stage_tokens_and_regional_filtering() -> None:
    # "Всероссийская олимпиада школьников" must NOT trigger `she`!
    assert detect_stage_from_text("Всероссийская олимпиада школьников по химии") is None
    assert detect_stage_from_text("Школьный этап") == "she"
    assert detect_stage_from_text("tasks-chem-11-mun-msk-17-8.pdf") == "me"
    assert detect_stage_from_text("ans-chem-11-teor-reg-17-8.pdf") == "re"
    assert detect_stage_from_text("76-ans-chem-9-11-teor2-final-17-8.pdf") == "ze"

    meta = infer_doc_meta("Решения", "", "https://files.olimpiada.ru/upload/76-ans-chem-9-11-teor2-final-17-8.pdf")
    assert meta["doc_role"] == "solutions"
    assert meta["tour"] == "2"
    assert meta["grade_hint"] == "9-11"

    sol_meta = infer_doc_meta("", "", "https://files.olimpiada.ru/upload/sol-chem-11-teor-reg-24.pdf")
    assert sol_meta["doc_role"] == "solutions"
    assert detect_stage_from_text("sol-chem-11-teor-reg-24.pdf") == "re"

    html = """
    <html>
      <head><title>Всероссийская олимпиада школьников по химии</title></head>
      <body>
        <h1>Всероссийская олимпиада школьников по химии</h1>

        <h2>Школьный этап</h2>
        <h4>Сириус</h4>
        <ul>
          <li><a href="/upload/sirius_gr1_10.pdf">Группа 1 (10 класс)</a></li>
          <li><a href="/upload/sirius_gr4_10.pdf">4-я группа регионов</a></li>
          <li><a href="/upload/sirius_gr5_10.pdf">Группа 5 (10 класс)</a></li>
        </ul>
        <ul>
          <li><a href="/upload/tasks-chem-10-msk-sch-24.pdf">Задания, Москва</a></li>
          <li><a href="/upload/tasks-chem-10-sch-24.pdf">Задания школьного этапа</a></li>
          <li><a href="/upload/tasks-chem-10-mosobl-sch-24.pdf">Московская область</a></li>
          <li><a href="/upload/tasks-chem-10-spb-sch-24.pdf">Санкт-Петербург</a></li>
          <li><a href="/upload/tasks-chem-10-bash-sch-24.pdf">Республика Башкортостан</a></li>
          <li><a href="/upload/tasks-chem-10-kursk-sch-24.pdf">Курская область</a></li>
        </ul>

        <h2>Муниципальный этап</h2>
        <ul>
          <li><a href="/upload/tasks-chem-11-mun-msk-24.pdf">Москва</a></li>
          <li><a href="/upload/tasks-chem-11-mun-24.pdf">Задания (по умолчанию Москва)</a></li>
          <li><a href="/upload/tasks-chem-11-mosobl-mun-24.pdf">Московская область</a></li>
          <li><a href="/upload/tasks-chem-11-Spb-mun-24.pdf">Санкт-Петербург</a></li>
          <li><a href="/upload/tasks-chem-11-Chelyab-mun-24.pdf">Челябинская область</a></li>
          <li><a href="/upload/tasks-chem-11-bash-mun-24.pdf">Республика Башкортостан</a></li>
          <li><a href="/upload/tasks-chem-11-mord-mun-24.pdf">Республика Мордовия</a></li>
          <li><a href="/upload/tasks-chem-11-tatar-mun-24.pdf">Республика Татарстан</a></li>
          <li><a href="/upload/tasks-chem-11-arch-mun-24.pdf">Архангельская область</a></li>
          <li><a href="/upload/tasks-chem-11-Kemer-mun-24.pdf">Кемеровская область</a></li>
          <li><a href="/upload/tasks-chem-11-Kursk-mun-24.pdf">Курская область</a></li>
          <li><a href="/upload/tasks-chem-11-Sverd-mun-24.pdf">Свердловская область</a></li>
          <li><a href="/upload/tasks-chem-11-Perm-mun-24.pdf">Пермский край</a></li>
          <li><a href="/upload/tasks-chem-11-Omsk-mun-24.pdf">Омская область</a></li>
          <li><a href="/upload/tasks-chem-11-yarik-mun-24.pdf">Ярославская область</a></li>
        </ul>
        <h2>Заключительный этап</h2>
        <ul>
          <li><a href="/upload/76-tasks-chem-11-teor1-final-24.pdf">Задания первого тура</a></li>
          <li><a href="/upload/protocol_ze_24.pdf">Протокол результатов заключительного этапа</a></li>
        </ul>
      </body>
    </html>
    """
    files, _ = extract_links_from_olimpiada_html(
        html,
        "https://olimpiada.ru/activity/76/tasks/2024",
        "vsosh",
        2024,
        {"she", "me", "re", "ze"},
        allowed_years=TARGETS["vsosh"]["years"],
    )
    she_urls = {Path(f["url"]).name for f in files if f["stage"] == "she"}
    me_urls = {Path(f["url"]).name for f in files if f["stage"] == "me"}
    ze_urls = {Path(f["url"]).name for f in files if f["stage"] == "ze"}

    assert ze_urls == {"76-tasks-chem-11-teor1-final-24.pdf"}
    assert she_urls == {
        "sirius_gr1_10.pdf",
        "sirius_gr4_10.pdf",
        "tasks-chem-10-msk-sch-24.pdf",
        "tasks-chem-10-sch-24.pdf",
    }
    assert me_urls == {
        "tasks-chem-11-mun-msk-24.pdf",
        "tasks-chem-11-mun-24.pdf",
        "tasks-chem-11-mosobl-mun-24.pdf",
        "tasks-chem-11-Spb-mun-24.pdf",
        "tasks-chem-11-Chelyab-mun-24.pdf",
        "tasks-chem-11-bash-mun-24.pdf",
        "tasks-chem-11-mord-mun-24.pdf",
        "tasks-chem-11-tatar-mun-24.pdf",
    }

    # With active default TARGETS["vsosh"]["allowed_stages"], only re/ze remain
    active_files, _ = extract_links_from_olimpiada_html(
        html,
        "https://olimpiada.ru/activity/76/tasks/2024",
        "vsosh",
        2024,
        TARGETS["vsosh"]["allowed_stages"],
        allowed_years=TARGETS["vsosh"]["years"],
    )
    assert {Path(f["url"]).name for f in active_files} == {"76-tasks-chem-11-teor1-final-24.pdf"}


def test_clean_extracted_text_surrogates(tmp_path: Path) -> None:
    # Lone surrogate \ud835 (broken math glyph) and valid UTF-16 pair \ud835\udc65 ('𝑥')
    raw = "Задача 1. Найдите массу \ud835 и \ud835\udc65 раствора соли в воде при н.у."
    cleaned = clean_extracted_text(raw)
    cleaned.encode("utf-8")  # must not raise UnicodeEncodeError
    assert "𝑥" in cleaned

    db_path = tmp_path / "surrogate.sqlite"
    init_db(db_path)
    with get_connection(db_path) as conn:
        conn.execute(
            "INSERT INTO documents (olympiad, season, year, stage, doc_role, source_url, local_path) VALUES (?,?,?,?,?,?,?)",
            ("vsosh", "2023-2024", 2024, "re", "tasks", "test://sur", "dummy.pdf"),
        )
        doc_id = conn.execute("SELECT id FROM documents").fetchone()[0]
        conn.execute(
            "INSERT INTO problems (document_id, olympiad, season, year, stage, problem_num, primary_section, statement_text) VALUES (?,?,?,?,?,?,?,?)",
            (doc_id, "vsosh", "2023-2024", 2024, "re", "1", "general", cleaned),
        )
        conn.commit()
        assert conn.execute("SELECT COUNT(*) FROM problems").fetchone()[0] == 1


def test_mosh_activity_id_not_hardcoded_to_wrong_75() -> None:
    assert TARGETS["mosh"]["activity_id"] is None

    class _FakeResp:
        def __init__(self, text: str, ok: bool = True) -> None:
            self.text = text
            self.ok = ok
            self.encoding = "utf-8"
            self.apparent_encoding = "utf-8"

    class _FakeSession:
        def __init__(self, mapping: dict[str, str]) -> None:
            self.mapping = mapping

        def get(self, url: str, timeout: int = 10) -> _FakeResp:
            if url in self.mapping:
                return _FakeResp(self.mapping[url], ok=True)
            return _FakeResp("", ok=False)

    fake = _FakeSession(
        {
            "https://olimpiada.ru/activities": (
                '<a href="/activity/75/tasks">Московская олимпиада по биологии</a>'
                '<a href="/activity/109/tasks">Московская олимпиада по химии</a>'
            ),
            "https://olimpiada.ru/activity/109/tasks": (
                "<html><head><title>Московская олимпиада школьников по химии</title></head>"
                "<body><h1>Задания</h1></body></html>"
            ),
            "https://olimpiada.ru/activity/75/tasks": (
                "<html><head><title>Московская олимпиада по биологии</title></head></html>"
            ),
        }
    )
    assert discover_mosh_activity_id(fake) == 109  # type: ignore[arg-type]

    # Must return None rather than guessing an unverified candidate ID
    fake_wrong = _FakeSession(
        {
            "https://olimpiada.ru/activities": '<a href="/activity/75/tasks">Московская олимпиада по химии</a>',
            "https://olimpiada.ru/activity/75/tasks": "<html><head><title>Физика</title></head></html>",
        }
    )
    assert discover_mosh_activity_id(fake_wrong) is None  # type: ignore[arg-type]


def test_problem_insights_schema_deep_stats_and_course_export(tmp_path: Path) -> None:
    db_path = tmp_path / "insights.sqlite"
    init_db(db_path)

    with get_connection(db_path) as conn:
        conn.execute(
            "INSERT INTO documents (olympiad, season, year, stage, doc_role, source_url, local_path) VALUES (?,?,?,?,?,?,?)",
            ("vsosh", "2023-2024", 2024, "re", "tasks", "test://d1", "d1.pdf"),
        )
        doc_id = conn.execute("SELECT id FROM documents").fetchone()[0]
        conn.executemany(
            """
            INSERT INTO problems (document_id, olympiad, season, year, stage, grade, tour, problem_num, primary_section, statement_text, solution_text)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (doc_id, "vsosh", "2023-2024", 2024, "re", 11, "1", "1", "organic", "Озонолиз алкена и альдольная конденсация", "Решение 1"),
                (doc_id, "vsosh", "2023-2024", 2024, "re", 11, "1", "2", "physical", "Уравнение Аррениуса", "Решение 2"),
                (doc_id, "vsosh", "2023-2024", 2024, "re", 11, "prac", "3", "general", "Список оборудования", ""),
            ],
        )
        pids = [r[0] for r in conn.execute("SELECT id FROM problems ORDER BY id").fetchall()]

        raw_json = json.dumps(
            [
                {
                    "problem_id": pids[0],
                    "is_valid_problem": True,
                    "primary_section": "organic",
                    "summary_ru": "Определение структуры терпена через озонолиз и альдольную конденсацию.",
                    "key_concepts": ["Стереохимия и циклы", "Определение структуры по реакциям"],
                    "named_reactions": ["озонолиз", "альдольная конденсация"],
                    "key_substances": ["алкены", "альдегиды"],
                    "calc_methods": ["степень ненасыщенности"],
                    "common_traps": "Теряют оптические изомеры при симметричном раскрытии цикла.",
                    "difficulty": 4,
                    "course_lesson_title": "Озонолиз и конденсации",
                },
                {
                    "problem_id": pids[1],
                    "is_valid_problem": True,
                    "primary_section": "physical",
                    "summary_ru": "Определение энергии активации реакции по двум температурам.",
                    "key_concepts": ["Температурная зависимость скорости"],
                    "named_reactions": [],
                    "key_substances": ["пероксид водорода"],
                    "calc_methods": ["уравнение Аррениуса"],
                    "common_traps": "Забывают перевести кДж в Дж при подстановке R = 8.314.",
                    "difficulty": 3,
                    "course_lesson_title": "Кинетика и уравнение Аррениуса",
                },
                {
                    "problem_id": pids[2],
                    "is_valid_problem": False,
                    "primary_section": "general",
                    "summary_ru": "Технический список оборудования.",
                    "key_concepts": [],
                    "named_reactions": [],
                    "key_substances": [],
                    "calc_methods": [],
                    "common_traps": "",
                    "difficulty": 1,
                    "course_lesson_title": "",
                },
            ],
            ensure_ascii=False,
        )
        parsed = parse_batch_response(f"```json\n{raw_json}\n```")
        saved, inv = _save_insight_rows(conn, "gemini-2.5-flash", parsed)
        assert saved == 3
        assert inv == 1

        ds = compute_deep_stats(conn, olympiad="vsosh", stage="re")
        assert ds["total"] == 2
        assert ds["excluded_noise_count"] == 1
        assert {r["name"] for r in ds["named_reactions"]} == {"озонолиз", "альдольная конденсация"}
        assert ds["calc_methods"][0]["name"] in {"уравнение Аррениуса", "степень ненасыщенности"}

        hits = search_cards(conn, "озонолиз", section="organic")
        assert len(hits) == 1
        assert hits[0]["problem_id"] == pids[0]

    bp_path = tmp_path / "bp_insights.json"
    export_course_blueprint(db_path, bp_path)
    bp = json.loads(bp_path.read_text(encoding="utf-8"))
    assert bp["source_mode"] == "llm_insights"
    assert bp["total_problems_in_db"] == 2
    assert bp["tracks"]["vsosh_re"]["total_problems"] == 2


def test_parenthesized_author_header_solution_pairing(tmp_path: Path) -> None:
    tasks_pdf = tmp_path / "re_11_tasks.pdf"
    sols_pdf = tmp_path / "re_11_sols.pdf"

    _make_cyrillic_pdf(
        tasks_pdf,
        [
            textwrap.dedent(
                """
                11 класс
                Задача 11-1. Загадка манганата (20 баллов)
                Вещество X при нагревании разлагается с выделением газа и образованием оксида.

                Задача 11-2 (20 баллов)
                Определите формулу кристаллогидрата хлорида магния по массовой доле воды.
                """
            ).strip()
        ],
    )
    sols_text = textwrap.dedent(
        """
        Одиннадцатый класс
        Задача 11-1 (автор: Курамшин Б.К.)
        Неизвестное вещество X — перманганат калия KMnO4, разлагающийся при нагревании.

        Задача 11-2 (20 баллов)
        Массовая доля воды 53.15% соответствует формуле гексагидрата MgCl2·6H2O.
        """
    ).strip()
    _make_cyrillic_pdf(sols_pdf, [sols_text])

    # Direct segmentation must preserve 11-1 and 11-2 rather than backtracking to '11'
    sbs = segment_problems(sols_text, {"grade_hint": "11", "tour": "theory", "doc_role": "solutions"})
    assert [b["problem_num"] for b in sbs] == ["11-1", "11-2"]

    db_path = tmp_path / "repair_sols.sqlite"
    init_db(db_path)
    with get_connection(db_path) as conn:
        conn.executemany(
            """
            INSERT INTO documents (olympiad, season, year, stage, tour, grade_hint, doc_role, title, source_url, local_path)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                ("vsosh", "2023-2024", 2024, "re", "theory", "11", "tasks", "Задания", "test://t11", str(tasks_pdf)),
                ("vsosh", "2023-2024", 2024, "re", "theory", "11", "solutions", "Решения", "test://s11", str(sols_pdf)),
            ],
        )
        conn.commit()

    res = parse_documents(db_path)
    assert res["inserted_problems"] == 2
    assert res["matched_solutions"] == 2

    with get_connection(db_path) as conn:
        rows = conn.execute("SELECT id, problem_num, max_points, solution_text FROM problems ORDER BY problem_num").fetchall()
        assert [r["problem_num"] for r in rows] == ["11-1", "11-2"]
        assert rows[0]["max_points"] == 20.0
        assert rows[1]["max_points"] == 20.0
        assert "KMnO4" in rows[0]["solution_text"]
        assert "MgCl2" in rows[1]["solution_text"]

        # Simulate clearing solution_text on 11-1 while keeping a problem_insights row for 11-2
        pid1, pid2 = rows[0]["id"], rows[1]["id"]
        conn.execute(
            "INSERT INTO problem_insights (problem_id, model_name, is_valid_problem, primary_section, summary_ru) VALUES (?, ?, 1, 'inorganic', 'test')",
            (pid2, "test-model"),
        )
        conn.execute("UPDATE problems SET solution_text = '', solution_doc_id = NULL WHERE id = ?", (pid1,))
        conn.commit()

    rep = repair_solutions(db_path)
    assert rep["newly_paired_problems"] == 1
    assert rep["newly_paired_ids"] == [pid1]

    with get_connection(db_path) as conn:
        assert "KMnO4" in conn.execute("SELECT solution_text FROM problems WHERE id = ?", (pid1,)).fetchone()[0]
        assert conn.execute("SELECT COUNT(*) FROM problem_insights WHERE problem_id = ?", (pid2,)).fetchone()[0] == 1


def test_export_cards_bundle(tmp_path: Path) -> None:
    db_path = tmp_path / "cards_bundle.sqlite"
    init_db(db_path)

    with get_connection(db_path) as conn:
        conn.execute(
            "INSERT INTO documents (olympiad, season, year, stage, doc_role, source_url, local_path) VALUES (?,?,?,?,?,?,?)",
            ("vsosh", "2023-2024", 2024, "re", "tasks", "test://c1", "c1.pdf"),
        )
        doc_id = conn.execute("SELECT id FROM documents").fetchone()[0]
        conn.executemany(
            """
            INSERT INTO problems (document_id, olympiad, season, year, stage, grade, tour, problem_num, primary_section, statement_text, solution_text)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (doc_id, "vsosh", "2023-2024", 2024, "re", 11, "1", "11-1", "inorganic", "Условие первой задачи про цементит", "Решение 1"),
                (doc_id, "vsesib", "2024-2025", 2025, "ze", 10, "1", "2", "organic", "Условие второй задачи про синтез", ""),
                (doc_id, "vsosh", "2023-2024", 2024, "re", 11, "prac", "3", "general", "Список пробирок", ""),
            ],
        )
        pids = [r[0] for r in conn.execute("SELECT id FROM problems ORDER BY id").fetchall()]
        conn.executemany(
            """
            INSERT INTO problem_insights (
                problem_id, model_name, is_valid_problem, primary_section, summary_ru,
                key_concepts, named_reactions, key_substances, calc_methods,
                common_traps, difficulty, course_lesson_title
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (pids[0], "m1", 1, "inorganic", "Термолиз гексацианоферрата", '["карбиды"]', '[]', '["цементит"]', '["материальный баланс"]', "Путаница в составе карбида", 5, "Цианидные комплексы"),
                (pids[1], "m1", 1, "organic", "Многостадийный синтез", '["гетероциклы"]', '["реакция Дильса-Альдера"]', '["фуран"]', '[]', "Забывают эндо-селективность", 4, "Циклоприсоединение"),
                (pids[2], "m1", 0, "general", "Мусорный список посуды", '[]', '[]', '[]', '[]', "", 1, ""),
            ],
        )
        conn.commit()

    out_dir = tmp_path / "out_bundle"
    res = export_cards_bundle(db_path, out_dir)
    assert res["total_valid_cards"] == 2
    assert res["counts_by_stage"] == {"vsosh_re": 1, "vsesib_ze": 1}

    cards_json = json.loads((out_dir / "olymp_cards.json").read_text(encoding="utf-8"))
    assert cards_json["total_valid_cards"] == 2
    assert len(cards_json["cards"]) == 2
    assert all(c["problem_id"] in (pids[0], pids[1]) for c in cards_json["cards"])

    cards_md = (out_dir / "olymp_cards.md").read_text(encoding="utf-8")
    assert "Термолиз гексацианоферрата" in cards_md
    assert "Мусорный список посуды" not in cards_md
    assert (out_dir / "cards_by_stage" / "vsosh_re.md").exists()
    assert (out_dir / "cards_by_stage" / "vsesib_ze.md").exists()
