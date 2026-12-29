# Память проекта «ОлимпХимия (ВсОШ / Всесиб / МОШ)»

> Этот файл — концентрированная карта проекта. Прочитай его при старте нового чата, чтобы сразу понимать архитектуру, контент, серверные эндпоинты и ближайшие задачи.

## 1. Назначение и главные данные (Python / SQLite)
- **Корень репозитория:** `c:\Users\Administrator\Desktop\келиф`
- **База олимпиадных задач:** `data/olymp_chem.sqlite` (244 PDF, 782 задачи / 773 валидные в `problem_insights`, 706 решений, FTS5-индекс). **Схему БД не ломать!**
- **Карта курсов (ROI):** `data/course_blueprint.json`, переносные карточки: `data/olymp_cards.json` и `data/cards_by_stage/*.md`.
- **CLI статистики:** `python -m chem_db.analytics` (`summary`, `deep-stats`, `cards`, `search --full`).
- **Навыки (Skills) в `.agents/skills/`:** `olymp-chemistry` (роутер и CLI), `olymp-chem-mentor` (педагогика и курсы), `olymp-vsosh-re`, `olymp-vsosh-ze`, `olymp-vsesib`, `olymp-mosh`, `olymp-chem-traps`, `frontend-design`.
- **Тесты пайплайна:** `pytest -v tests/test_pipeline.py` (13 тестов).

## 2. Модули курсов и Банк задач (`data/sirius_modules/` → `web/server_data/curriculum.json`)
- **Исходники модулей:** `data/sirius_modules/<track>__<section>__<index>.json`
  - Трек **`zero_munic` (`0 → Муник`)** (`42` модуля по `10–12` шагов с фильтром по классам `8–11`, кумулятивно):
    - `general` (`13` модулей): атом/изотопы (`8 кл`), валентность/с.о. (`8 кл`), связь/решётки без ММО (`8 кл`), уравнения/типы (`8 кл`), электролиты/ИУ (`8 кл`), моль/молярная масса (`8 кл`), ω и простейшая формула (`8 кл`), растворы (`8 кл`), расчёты по уравнениям/избыток/выход (`8 кл`), ОВР (`9 кл`), газы `22.4` (`9 кл`), смеси/пластинка (`9 кл`), кристаллогидраты/олеум/пробирки (`9 кл`).
    - `inorganic` (`10` модулей): оксиды, основания, кислоты, соли/гидролиз, генетическая связь + базовый Химэл (H/O/H₂O₂, галогены, S/C/Si, N/P, металлы МЭ + `inorganic_chain`).
    - `physical` (`4` модуля): **Закон Гесса (`9 кл`)**, скорость/Вант-Гофф (`10 кл`), равновесие/Ле Шателье (`10 кл`), электролиз/Фарадей (`11 кл`).
    - `organic` (`15` модулей по Сальникову): Бутлеров/скелетные формулы, номенклатура ИЮПАК/рациональная, изомерия/вывод формул, алканы/циклоалканы, алкены, алкины, алкадиены, арены/стирол, галогеналканы, спирты/эфиры, фенолы, альдегиды/кетоны, карбоновые кислоты/эфиры/жиры, нитро/амины/аминокислоты/пептиды, углеводы/пробирки (`100%` 2D SMILES и `organic_chain`).
  - Трек **`vsosh_re`** (`69` модулей по `10–14` шагов):
    - `general` (`4` модуля): Общая химия (Муник → Рег): строение атома/VSEPR, связь/кристаллы (без ММО!), газы/матбаланс, растворы/олеум/пластинки.
    - `inorganic` (`27` модулей): 4 базовых (амфотерность, кристаллогидраты, разложение, ОВР) + **14 модулей Химэла по непереходным элементам (гл. 1–9: H, s, 13–18 группы)** + **7 модулей d- и f-элементов** (4–5 гр. Ti–Ta, 6 гр. Cr–W, 7 гр. Mn–Re, 8–10 гр. Fe–Ni, платиновые металлы и транс-влияние, 11–12 гр. Cu–Au / Zn–Hg, f-элементы Ln/Th/U с таблицами цветов 3d-соединений и тривиальных солей) + комплексы и кристаллогидраты/решётки (`26–27`).
    - `physical` (`12` модулей с `gradeLevel`): по классам `9–11` с 2 примерами на каждый шаг теории.
    - `organic` (`18` модулей с `gradeLevel` `10`/`11` по главам Сальникова 1.2–17 + 100% 2D-структуры и `organic_chain`).
    - `analytical` (`6` модулей): титрование, буферы, иодометрия, пробирки, перманганатометрия, гравиметрия/ошибки посуды.
    - `biochem_polymers` (`2` модуля).
  - Трек **`vsosh_ze`** (`33` модуля: `6` 12-шаговых теор-модулей неорганики [кванты/термы, ММО/18e⁻, ТКП/ЭСКП/Ян–Теллер/магнетизм, Гиллеспи+/Бент/симметрия/ЯМР, кристаллохимия/РСА, неводные среды/кластеры Уэйда–Цинтля] + `10` по органике глав 8.3/15–16/19–21 Сальникова + `9` физхимия + `4` аналитика + `4` биохим). Всего `144` модуля (`3` трека).
- **Банк задач (два режима, с выбором сортировки и подгрузкой по клику):**
  - **⚡ Быстрые (`82`):** `data/sirius_modules/_problem_bank.json` — `62` авторские задачи для РЭ + `20` базовых для `0 → Муник` (`trackId: "zero_munic"`), с фильтром неорганики по 8 группам `InorganicGroup`.
  - **🏛 Реальные (`773`):** `web/server_data/real_problems.json` + `web/server_data/real_media/` (1379 WebP-файлов, пайплайн: `scripts/export_real_problems.py` → `web/scripts/validate_real_problems.mjs` → `scripts/extract_real_media.py`) — хранятся строго в закрытой папке сервера и отдаются по 1 задаче с подписанными HMAC-ссылками `/api/media/:name?t=...`.
- **Колода ловушек:** `data/sirius_modules/_traps_deck.json`.
- **Валидация и упаковка:** `cd web ; node scripts/validate_and_pack.mjs` — проверяет все `SMILES` через OpenChemLib и все LaTeX/mhchem через KaTeX, собирает `web/server_data/curriculum.json`.

## 3. Веб-приложение, Защищённый VPS-сервер и APK (`web/` + `deploy/`)
- **Стек:** React 19 + TypeScript + Vite 6 («тонкий клиент», сборка `web/dist` ~4.2 МБ, без JSON/WebP внутри) + самостоятельный Node.js-сервер [web/server/index.mjs](file:///c:/Users/Administrator/Desktop/келиф/web/server/index.mjs) и общее API-ядро [web/server/apiCore.mjs](file:///c:/Users/Administrator/Desktop/келиф/web/server/apiCore.mjs) (в dev подключён через [apiPlugin.mjs](file:///c:/Users/Administrator/Desktop/келиф/web/server/apiPlugin.mjs)).
- **Рендер химии:**
  - Текст и формулы: `KaTeX` + `mhchem` в [ChemRichText.tsx](file:///c:/Users/Administrator/Desktop/келиф/web/src/components/ChemRichText.tsx) (с авто-масштабом широких формул и тонкими скроллбарами).
  - 2D-органика: `OpenChemLib` (`Molecule.fromSmiles().toSVG`) в [MoleculeSvg.tsx](file:///c:/Users/Administrator/Desktop/келиф/web/src/components/MoleculeSvg.tsx) и [ReactionScheme.tsx](file:///c:/Users/Administrator/Desktop/келиф/web/src/components/ReactionScheme.tsx) (вертикальная мобильная компоновка).
- **Типы заданий в [LessonModal.tsx](file:///c:/Users/Administrator/Desktop/келиф/web/src/components/LessonModal.tsx):**
  - `choice` (2-колоночная сетка 2D-структур через `optionSmiles`), `numeric` (±2.5% допуск), `short_text`, `organic_chain` / `inorganic_chain` ([ChainExerciseView.tsx](file:///c:/Users/Administrator/Desktop/келиф/web/src/components/ChainExerciseView.tsx)), `multi_part` ([MultiPartExerciseView.tsx](file:///c:/Users/Administrator/Desktop/келиф/web/src/components/MultiPartExerciseView.tsx)). При неверном ответе правильный ответ и разбор скрыты до явного нажатия **«Показать правильный ответ»**.
- **Защита контента, ключи и живой мониторинг онлайна:**
  - **Ключ первоадмина:** `KELIF-ROOT-2026-CHEM9` (неудаляемый/неотзываемый, хранится в `web/data_store/auth_keys.json`).
  - **Поштучная выдача:** `/api/catalog` (только метаданные), `/api/lesson/:id`, `/api/quick-problem/:id`, `/api/real-problems/catalog`, `/api/real-problem/:id`, `/api/media/:name`, `/api/traps`. Полный `GET /api/curriculum` закрыт для учеников (`403`).
  - **Анти-слив:** rate-limiting (`RATE_LIMIT_HOURLY` / `RATE_LIMIT_DAILY`), невидимый zero-width водяной знак по коду ключа в тексте + декодер `POST /api/admin/decode-watermark` в [KeyManager.tsx](file:///c:/Users/Administrator/Desktop/келиф/web/src/components/KeyManager.tsx), подписанные ссылки на WebP-схемы.
  - **Онлайн-мониторинг и управление устройствами:** heartbeat `POST /api/ping` каждые ~35 сек (статус 🟢 Онлайн, текущий модуль/задача, прогресс, устройства + IP, кнопка **«Сбросить устройства»** `POST /api/keys/:code/reset-devices`, живое обновление курса через `curriculumVersion` + `POST /api/admin/reload`).
  - **Конструктор ключей и подписки:** пресеты (`0 → Муник`, `Муник → Рег`, `Рег → Закл`, `Муник → Закл`, `0 → Всерос`) и ручное управление треками, классами (`8–11`), банками и сроком действия.
- **Capacitor APK и деплой на VPS:**
  - Настроен [web/capacitor.config.ts](file:///c:/Users/Administrator/Desktop/келиф/web/capacitor.config.ts) + [build-apk.yml](file:///c:/Users/Administrator/Desktop/келиф/.github/workflows/build-apk.yml).
  - Комплект деплоя в `deploy/`: [pack-vps.ps1](file:///c:/Users/Administrator/Desktop/келиф/deploy/pack-vps.ps1), [setup-vps.sh](file:///c:/Users/Administrator/Desktop/келиф/deploy/setup-vps.sh), [push-content-update.ps1](file:///c:/Users/Administrator/Desktop/келиф/deploy/push-content-update.ps1), [olympchem.service](file:///c:/Users/Administrator/Desktop/келиф/deploy/olympchem.service), [Caddyfile.template](file:///c:/Users/Administrator/Desktop/келиф/deploy/Caddyfile.template), [DEPLOY_VPS.md](file:///c:/Users/Administrator/Desktop/келиф/deploy/DEPLOY_VPS.md).

## 4. Стандарты контента (требования автора проекта)
1. Объяснять **понятно для призёра муниципального этапа** (логика и причины явлений, без перегруженного вузовского жаргона и без ММО в базовом курсе).
2. В одном `FormulaBlock` — **строго 1 уравнение или формула** (без `\qquad`, `\quad`, `\\` и склеек двух реакций); два `FormulaBlock` подряд в теории запрещены. **Перед каждой плашкой `FormulaBlock` сразу идёт свой короткий абзац на 1–2 предложения (≤ 350–380 знаков)** без стен текста, с конкретными веществами, условиями, цветами и наблюдениями — в описательной неорганике и органике **не вставлять** искусственные расчётные примеры с граммами/молями/литрами (`*Пример с числами:*`), кроме специализированных расчётных модулей (`кристаллогидраты`, `ОВР-баланс`, `кристаллохимия/РСА`, `аналитика`, `физхимия`).
3. В органике — все структуры отрисованы **2D (SMILES)**, включая варианты ответов (`optionSmiles`) и `organic_chain`.
4. **Не путать с чатом:** в обычных ответах пользователю в чате не использовать `\ce{...}` (писать Unicode-формулы вроде `H₂SO₄`, `Pb₃O₄`), а внутри JSON-файлов курса всегда использовать `$\ce{...}$`.

## 5. Следующие задачи в бэклоге
1. **«Виртуальный призёр муника» + «Слепой решатель»:** автоматическая проверка понятности теории и независимая перепроверка решений/ответов всех 53 модулей РЭ.
2. Смягчение/расширение остальных разделов (Органика, Физхимия, Аналитика) под стандарт 13–14 шагов + примеры, и в перспективе сборка APK (Capacitor).
