---
name: olymp-chemistry
description: >-
  Master database CLI & skill router for Russian Chemistry Olympiads (ВсОШ
  2017-2026 РЭ/ЗЭ, Всесиб и МОШ 2023-2026 ЗЭ): exact topic statistics, problem
  lookup, portable 773-card export, course blueprint export, and routing to the
  6 specialized olympiad & teaching skills. Always activate first for chemistry
  olympiad data queries or routing.
---

# Главный навигатор базы олимпиадной химии (ВсОШ, Всесиб, МОШ)

## 1. Карта специализированных скиллов (выбирай под задачу!)

| Скилл | Когда активировать | Ключевые опоры |
| :--- | :--- | :--- |
| **`olymp-chem-mentor`** | **Обучение, тьюторство, разбор ошибок, планы подготовки, проектирование уроков курсов и практур** | [SKILL.md](../olymp-chem-mentor/SKILL.md), `curriculum_roadmap.md`, `pedagogy_playbooks.md` |
| **`olymp-vsosh-re`** | Составление, калибровка и решение задач **РЭ ВсОШ** (9–11 кл) | [SKILL.md](../olymp-vsosh-re/SKILL.md), `dossier.md` (`200` задач) |
| **`olymp-vsosh-ze`** | Составление, аудит и решение задач **ЗЭ ВсОШ / Всерос** (Тур 1 и 2) | [SKILL.md](../olymp-vsosh-ze/SKILL.md), `dossier.md` (`437` задач + Органика ВсОШ) |
| **`olymp-vsesib`** | Задачи в стиле **Всесиб ЗЭ** (длинный формат `4.5–7.5k` зн., материаловедение) | [SKILL.md](../olymp-vsesib/SKILL.md), `dossier.md` (`94` задачи) |
| **`olymp-mosh`** | Задачи в стиле **МОШ ЗЭ** (гибриды, кристаллохимия, длинные шифры `X1–X16`) | [SKILL.md](../olymp-mosh/SKILL.md), `dossier.md` (`42` задачи) |
| **`olymp-chem-traps`** | Аудит решений на скрытые ошибки и внедрение честных ловушек | [SKILL.md](../olymp-chem-traps/SKILL.md), `traps_catalog.md`, **все 773 ловушки** |

## 2. Где хранится «мегаанализ» (локально и для передачи другим агентам)
- **Главная SQLite-база (источник истины):** `data/olymp_chem.sqlite` (244 PDF, 782 задачи, 706 решений, 782 карточки `problem_insights`, FTS5-индекс).
- **Переносной пакет всех 773 валидных карточек (JSON и Markdown):**
  - `data/olymp_cards.json` — компактный машиночитаемый JSON со всеми 773 валидными карточками (~801 КБ / ~484 тыс. символов).
  - `data/olymp_cards.md` — компактный Markdown-каталог всех 773 карточек для чтения или передачи в контекст.
  - `data/cards_by_stage/` — нарезка по этапам (`vsosh_re.md`, `vsosh_ze.md`, `vsesib_ze.md`, `mosh_ze.md`) для экономной загрузки под конкретную олимпиаду.
- **Учебная структура курсов:** `data/course_blueprint.json` (ROI-модули и уроки в режиме `llm_insights`).

## 3. Главное правило: никакой отсебятины в цифрах и расчётах
1. **НИКОГДА не придумывай статистику по памяти.** Запускай точный анализ через `python -m chem_db.analytics` (приоритет: `deep-stats`, `cards`, `search --full`).
2. **Всегда проверяй химические расчёты и уравнения в Python** (`python -c` / `sympy`), а не в уме.
3. На каждой длительной стадии заранее сообщай пользователю примерное время выполнения.

## 4. Быстрые команды CLI (`chem_db.analytics`)

```powershell
# Сводка по базе и переэкспорт переносных карточек + плана курсов
python -m chem_db.analytics summary
python -m chem_db.analytics export-cards
python -m chem_db.analytics export-courses

# Глубокая статистика (по 773 валидным карточкам problem_insights)
python -m chem_db.analytics deep-stats --olympiad vsosh --stage re
python -m chem_db.analytics deep-stats --olympiad vsosh --stage ze
python -m chem_db.analytics deep-stats --olympiad vsosh --section organic
python -m chem_db.analytics deep-stats --olympiad vsesib --stage ze
python -m chem_db.analytics deep-stats --olympiad mosh --stage ze

# Поиск карточек (cards) и полных авторских текстов (search --full)
python -m chem_db.analytics cards "озонолиз" --section organic --limit 10
python -m chem_db.analytics search "уравнение Аррениуса" --full --limit 5

# Доразметка новых задач через Gemini Flash (GEMINI_API_KEY из .env)
python -m chem_db.enricher
```
