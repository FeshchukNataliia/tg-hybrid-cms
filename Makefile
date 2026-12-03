.PHONY: db-up db-down test test-unit test-coverage mutation lint

db-up:
	docker compose up -d
	node scripts/wait-for-db.js

db-down:
	docker compose down

test: db-up
	npm test

test-unit:
	npm run test:unit

test-coverage:
	npm run test:unit:coverage

mutation:
	npm run mutation

lint:
	npm run lint