.PHONY: db-up db-down test test-unit test-coverage mutation lint load profile

db-up:
	docker compose up -d
	node scripts/wait-for-db.js

db-down:
	docker compose down

test:
	npm run build:lib
	node scripts/test-isolated.js

test-unit:
	npm run test:unit

test-coverage:
	npm run test:unit:coverage

mutation:
	npm run mutation

lint:
	npm run lint

load:
	npm run build:lib
	node scripts/load-test.js

profile:
	npm run build:lib
	node scripts/profile.js