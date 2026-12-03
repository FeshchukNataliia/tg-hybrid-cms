# Аудит виходу AI (Лабораторна №3)

## 1. Несумісне завантаження `.env` у Jest VM та незахищений `afterAll`
* **Промпти:** #14, #24, #25
* **Зрізаний кут AI:** У початковому `test/setup-env.js` AI запропонував `process.loadEnvFile()`, який не прокинув `DATABASE_URL` в ізольоване середовище Jest VM, а в `posts.integration.test.js` блок `afterAll` викликав `getDb()` без перевірки ініціалізації — у результаті всі 6 інтеграційних тестів і `afterAll` впали.
* **Виправлення:** Замінено на ручний парсер `.env` із тестовим fallback для Docker-БД та прапорець `dbInitialized` у `afterAll` (коміт `<7b13128>`).

## 2. Неробочий конфіг `stryker.config.json` на Windows
* **Промпти:** #14, #28
* **Зрізаний кут AI:** AI згенерував `stryker.config.json` без `enableFindRelatedTests: false`, із `<rootDir>` у `testMatch` та без обмеження `concurrency`. Під час `make mutation` на Windows Stryker впав із `ConfigError: No tests were found` і підіймав 11 паралельних процесів.
* **Виправлення:** Додано `enableFindRelatedTests: false`, відносний шаблон `**/test/unit/**/*.test.js` та `concurrency: 4` (коміт `<24c7a16>`).

## 3. Пропущені реальні баги у базових Unit-тестах попри 100% Branch Coverage
* **Промпти:** #20, #29, #30
* **Зрізаний кут AI:** Базовий набір `test/unit/post.service.test.js` дав 100% покриття гілок (`Branches`), але не перевіряв межу `id = 0` (вижив мутант `<= 0` → `< 0`), не ловив реальний баг валідації `isNaN`/`parseInt` для `""`, `"   "`, `"1.5"`, `"1abc"` і не покривав перехід воркера `queued -> failed`.
* **Виправлення:** Додано граничний тест `0`/`"0"`, виправлено валідацію в `post.service.js` (`/^[1-9]\d*$/`) із `test.each` та створено `test/unit/worker.test.js` (коміти `<ad01e52>`, `<7abfd64>`, `<4b92704>`); Mutation Score зріс із `88.00%` до `90.38%`.