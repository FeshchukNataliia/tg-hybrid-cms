# DEFENSE — Лабораторна робота №3 (Telegram Hybrid CMS)

## 1. Що і навіщо
Побудовано відтворювану піраміду тестування — Unit зі 100% branch coverage для `src/services/post.service.js`, Integration з реальним PostgreSQL, E2E з реальним HTTP-сервером і воркером — а також проведено мутаційне тестування StrykerJS і підсилення слабких тестів після перевірки.

## 2. Аудит тестів: топ-3 прогалини, де «зелені» тести не ловлять реальні баги
| # | Прогалина (що пропускали «зелені» тести) | Підсилення / виправлення | Коміт |
|---|---|---|---|
| 1 | Межа `id = 0` / `"0"` у `publishPost` — при 100% гілок вижив мутант `<= 0` → `< 0` | Додано граничний тест на `0` та `"0"` у `test/unit/post.service.test.js` | `ad01e52` |
| 2 | Баг валідації `isNaN`/`parseInt` для `""`, `"   "`, `null`, `"1.5"`, `"1abc"` — давали 500 замість 400 | Зроблено сувору перевірку `/^[1-9]\d*$/` у `post.service.js` + параметризований `test.each` із перевіркою, що БД не викликається | `7abfd64` |
| 3 | Неперевірена гілка збою воркера `queued -> failed` у `src/worker/index.js` | Додано `test/unit/worker.test.js` із перевіркою компенсації в `failed` при помилці БД | `4b92704` |

**Аналіз ефективності тестів та звіт мутацій (`make mutation`, ціль — `src/services/post.service.js`):**
- **Динаміка (ДО → ПІСЛЯ підсилення):** `88.00%` (`44/50` killed, `6` survived) → `90.38%` (`47/52` killed, `5` survived).
- **Класифікація вижилих мутантів:**
  - *Реальні прогалини:* `1` (`EqualityOperator` у рядку 42) → **усунуто** (`0` після підсилення).
  - *Еквівалентні:* `0`.
  - *Прийнятні:* `5` (`StringLiteral` у текстах `logger.info`, рядки `9, 24, 34, 39, 55` — не тестуємо точні тексти логів, щоб тести не стали крихкими).
*(Повний слід промптів і аудит виходу AI — у папці `ai/`, коміт `c02c921`.)*

## 3. Ключові рішення
- Було обрано `Jest + @stryker-mutator/jest-runner` замість `Vitest` (відхилено через потенційні нюанси мокування CommonJS-модулів) і `node:test` (відхилено через відсутність офіційного плагіна Stryker).
- Обрано ізоляцію через `jest.spyOn` замість DI-рефакторингу та оркестрацію `Makefile` + `scripts/wait-for-db.js` + Docker `5435`/`TRUNCATE` — деталі в `docs/adr/0003-testing-stack-and-orchestration.md` (коміт `069167c`).

## 4. Перевірка
- `make test` → підіймає Docker PostgreSQL (`pg_isready`) і запускає всі 3 рівні (Unit + Integration + E2E): `52 passed, 0 failed` (`9` test suites).
- `make test-coverage` → `100%` `Stmts / Branch / Funcs / Lines` для `src/services/post.service.js`.
- `make mutation` → StrykerJS відтворює `90.38%` (`47` killed, `5` acceptable survived, `0` real gaps).
- `make lint` → `0 errors`.
- Версія (`/version`, актуальний коміт): `c02c921`.

## Здача
- **(а) GitHub PR:** https://github.com/FeshchukNataliia/tg-hybrid-cms/pull/4
- **(б) DEFENSE.md:** цей файл + специфікація `docs/spec.md`.