# Специфікація: Telegram Hybrid CMS (v1.2.0 / Lab 4)

## 1. Що і Навіщо (Мета)
Telegram Hybrid CMS мета Lab 4 — налаштувати CI, що блокує мердж при порушеннях, і автоматичний CD на публічний staging із безпечними міграціями без простою

## 2. База системи (Архітектура, БД, АРІ, Тести)
- **Шари та БД:** `Routes → Services → Repositories`, `EventBus → Worker`, `AsyncLocalStorage`, PostgreSQL (`postgres`), `Dockerfile`, конфіг через `.env` / env-змінні.
- **Схема БД:** `users`, `posts (status: draft|queued|published|failed)` *(Channels, QueueJobs, content_payload — у V2)*.
- **АРІ:** `POST /posts` (201/400), `GET /posts` (`LEFT JOIN`), `POST /posts/:id/publish` (атомарно, 200/400/404), `GET /version` (200 — повертає статус та **SHA задеплоєного коміту**).
- **Тести (Lab 3):** піраміда Unit (100% branches `post.service.js`), Integration, E2E, StrykerJS (`make test`, `make mutation`).

## 3. Вимоги CI/CD та міграцій (Scope Lab 4)
- **Перевірки CI (GitHub Actions):** стиль і лінт через Biome, білд `npm run build` / `docker build`, тести проти ізольованого Postgres-сервісу в CI, перевірка `conventional-commits`.
- **Політика мерджу:** PR у `main`, Branch Protection / Ruleset фізично блокує merge без зеленого CI.
- **Межі доступу CI:** раннер CI не має доступу до staging/prod БД і не використовує SSH для деплою/перезапуску.
- **Ціль CD та Blue-green:** коміт/мердж у `main` → авто-деплой Docker-образу на Render + Neon PostgreSQL; нова версія отримує трафік лише після проходження healthcheck `GET /version`, до цього працює стара.
- **Міграції без простою:** виконуються однаковим механізмом всередині контейнера; структура/DDL, індекси, оновлення даних і `seed` розділені на окремі кроки.

## 4. Критерії прийняття (DoD Lab 4)
- CI автоматично запускається на PR і реально блокує брудний коміт — підтверджено аудитом навмисної поломки.
- Мердж у `main` запускає авто-деплой на Render; сервіс доступний з інтернету.
- `GET /version` на стейджі повертає актуальний SHA задеплоєного коміту.
- Зафіксовано `docs/adr/0004-cicd-and-migrations.md`, слід промптів у `ai/` та `DEFENSE.md`.