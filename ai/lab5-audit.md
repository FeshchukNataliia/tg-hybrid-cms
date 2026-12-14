# Аудит виходу AI (Лабораторна №5)

## 1. Зламаний фінальний етап Docker
- **Що запропонував або пропустив AI:** Продакшн Docker-образ (Dockerfile) - Конфігурація package.json і package-lock.json ламав npm ci --omit=dev у фінальному етапі Docker
- **Як виявлено та що виправлено студентом:** Виявленно при детальному перегляді всіх файлів та логічному аналізі package.json і package-lock.json. Виправлено: перенесено express, postgres і @tg-cms/post-core у dependencies, перегенеровано package-lock.json без прапорця "dev": true, додано автоматичну перевірку prod-залежностей у джобі Docker Build

## 2. Нестача npm run build:lib в джобах
- **Що запропонував або пропустив AI:** крок npm run build:lib було додано лише перед міграціями в одному job. Якщо в інших job (наприклад, unit-test або build) запускаються тести без попереднього npm run build:lib, вони впадуть, бо packages/*/dist/ немає в Git.
- **Як виявлено та що виправлено студентом:** Виявлено при рев'ю .github/workflows/ci.yml. Виправлено: додано крок npm run build:lib до запуску тестів і міграцій у джобах Lint & Build та Tests, а також у Makefile і .husky/pre-commit.

## 3. Різний тип id у publishPost і POST_PUBLISHED
- **Що запропонував або пропустив AI:** publishPost("42") повертає та емітить (рядок), а publishPost(42) — (число)
- **Як виявлено та що виправлено студентом:** Виявленно під час детільної перевірки контракту. Виправлено: нормалізовано id до number через Number(id) у packages/post-core/src/post-service.ts, звужено типи PublishResult та PostPublishedEvent до number у types.ts, додано unit-тест на однотипність "42" і 42 у test/unit/post-core.di.test.js.

## Перевірка висновків про боттлнеки проти реальних цифр 
- EXPLAIN ANALYZE (11.31 ms → 0.28 ms), make load (p95: 12 724 ms → 54.98 ms, RPS: 2.31 → 730.65), make profile (Peak RSS: 502.96 → 218.41 MB, EL Lag p95: 1 261 → 22.32 ms), усі виміри відтворювані.

## Перевірка ізоляції базового модуля 
- @tg-cms/post-core не знає про реалізації БД/Express/ALS (dependencies: {}), усі залежності прокидаються через 4 DI-порти в src/services/post.service.js, зафіксовано автотестом ізоляції.