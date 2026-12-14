# DEFENSE — Лабораторна робота №5 (Telegram Hybrid CMS)

## 1. Що і навіщо
Було протестовано нашу систему на реалістичних тестових даних, та за результатами перевірки визначенно найслабший модуль PostService, та винесено його в окрему бібліотеку з чистим DI

## 2. Ключові рішення
- Було обрано autocannon бо це не потребувало встановлення додаткових сторонніх програм і легко було реалізувати повторювані прогони тестів
- Обрано npm workspaces (packages/post-core/ (@tg-cms/post-core)), бо це не додає зайвих клопот, та легко перевірити ізоляцію і зібрати в Docker
- Також було обрано Вбудований Node.js (--cpu-prof + perf_hooks + process.memoryUsage()), для легшої роботи з Windows і Node v24
- Factory Function Injection було обрано для легшої інтеграції з поточним проєктом та зручність тестування без додаткового DI фреймворку
- TypeScript усередині пакета (`dist/*.js` + `dist/*.d.ts`) обрано, щоб отримати справжній типізований контракт і перевірку типів на етапі білду.
- Фронтенд / Lighthouse = N/A: проєкт наразі реалізовано тільки з бекендом тому Lighthouse / PageSpeed / web-vitals позначено як N/A
- Межі модуля та порти DI: рішення зафіксовано в АДР 5, використано 4 порти (PostRepositoryPort, EventBusPort, LoggerPort, ContextProviderPort), Composition Root (src/services/post.service.js) а також @tg-cms/post-core має dependencies: {} і не імпортує postgres, express, async_hooks чи src/

## 3. Перевірка
- На початку було проведено тести на нашому поточному проєкті без виправлень та задокументовано результати
- make load (ізольований Postgres, 100 юзерів, 25 000 постів, EXPLAIN ANALYZE, 3 повтори autocannon + розкид, перевірка GET /version — повертає { version, status } / SHA)
- make profile (V8 --cpu-prof, CPU vs idle/wait, Event Loop lag, RAM)
- npm run build (компіляція TS у dist/index.js + dist/index.d.ts), make lint, make test (включно з DI-тестами та тестом ізоляції test/unit/post-core.di.test.js), docker build + перевірка prod-залежностей, 4/4 зелених перевірок CI у PR #6
- На наступному кроці були проведені необхідні виправлення, та перенесено PostService в окрему бібліотеку, після чого проведено додаткові тести для подільшого порівняльного аналізу

## 4. До VS Після
- Метрика	ДО (Baseline)	ПІСЛЯ (limit=20, max=100)	Ефект
DB EXPLAIN ANALYZE (GET /posts)	11.31 ms, 25 000 рядків, 2 824 shared hit buffers (Index Scan idx_posts_created_at + Memoize)	0.28 ms, 20 рядків, 44 shared hit buffers (Limit + Index Scan)	×40 швидше, ×64 менше буферів
RPS (avg / min–max / розкид)	2.31 (1.47–3.20, розкид 74.8%)	730.65 (616.27–806.60, розкид 26.0%)	×316 більше
p50 (avg / min–max / розкид)	7 099.32 ms (3 550.72–10 030.33, розкид 91.3%)	32.84 ms (30.34–36.51, розкид 18.8%)	×216 швидше
p95 (avg / min–max / розкид)	12 724.49 ms (11 139.39–14 009.53, розкид 22.6%)	54.98 ms (46.15–70.68, розкид 44.6%)	×231 швидше (вкладається в SLO)
p99 (avg / min–max / розкид)	14 137.25 ms (13 625.05–14 490.46, розкид 6.1%)	73.65 ms (57.16–103.09, розкид 62.4%)	×192 швидше (вкладається в SLO)
Помилки / 5xx / таймаути	0	0	Стабільно 0%
CPU vs очікування (Event Loop)	ELU 98.22% (15 918 ms active / 288 ms idle); V8: 86.9% CPU, 2.1% GC, 10.9% idle	ELU 96.39% (15 075 ms active / 564 ms idle); V8: 89.9% CPU, 1.1% GC, 9.0% idle	Навантаження змістилося на корисну обробку 11 835 запитів замість 47
Event Loop Lag (p95 / max)	1 261.44 ms / 1 974.47 ms	22.32 ms / 49.55 ms	×56.5 нижче
RAM: Peak RSS / Heap / External	502.96 MB RSS (за 9 MB до OOM 512 MB) / 225.57 MB Heap (final 225.57) / 80.54 MB External	218.41 MB RSS / 87.46 MB Heap (final 33.22) / 9.55 MB External	−56.6% RSS, −85% final Heap, −88% External
Топ гарячих функцій V8	Buffer.slice (30.5%), Express stringify (18.9%), utf8Write (6.5%), postgres parse/DataRow (11.0%)	writev (11.7%), Express json (8.4%), writeBuffer (6.3%), consoleCall (5.6%)	Зникло вузьке місце парсингу та серіалізації 25k рядків
(В класрумі прикріплено гарну відформатовану табличку)

## 5. Аудит
- Боттлнек проти реальних цифр: підтверджено, що проблема була в необмеженій вибірці 25 000 рядків у GET /posts, а не у відсутності індексів (Index Scan відпрацьовував за 11.31 ms, тоді як Node.js витрачав 98.22% ELU і 503 MB RAM на парсинг та JSON.stringify). Додатково профайлер підсвітив наступний потенційний вузол — синхронний consoleCall (5.6% CPU).
- Ізоляція модуля: @tg-cms/post-core має dependencies: {}, не імпортує postgres, express, node:async_hooks чи файли з src/ (перевіряється автотестом у test/unit/post-core.di.test.js).
- Топ-3 знайдені проблеми (детальніше в ai/lab5-audit.md): prod-залежності потрапили в devDependencies (ламало npm ci --omit=dev у Docker), відсутній npm run build:lib в окремих джобах CI, різний тип id (string vs number) у publishPost і події POST_PUBLISHED.

## Здача
- **(а) GitHub PR:** https://github.com/FeshchukNataliia/tg-hybrid-cms/pull/5
- **(б) DEFENSE-lab5.md:** цей файл + специфікація `docs/spec.md`.