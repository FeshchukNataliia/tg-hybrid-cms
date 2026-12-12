const postgres = require("postgres");

let pool = null;

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function initDb({ maxRetries = 5, retryDelayMs = 1000 } = {}) {
	if (pool) return;
	if (!process.env.DATABASE_URL) {
		throw new Error("КРИТИЧНА ПОМИЛКА: Не задано DATABASE_URL");
	}

	const useSsl =
		process.env.DB_SSL === "true" ||
		process.env.DATABASE_URL.includes("sslmode=require") ||
		process.env.DATABASE_URL.includes("neon.tech");

	const candidate = postgres(process.env.DATABASE_URL, {
		max: 10,
		ssl: useSsl ? "require" : false,
	});

	for (let attempt = 1; attempt <= maxRetries; attempt++) {
		try {
			const result = await candidate`SELECT now()`;
			pool = candidate;
			console.log(`[DB] Підключення успішне! Час: ${result[0].now}`);
			return;
		} catch (error) {
			if (attempt === maxRetries) {
				await candidate.end({ timeout: 1 }).catch(() => {});
				throw error;
			}
			console.log(
				`[DB] Повторна спроба підключення (${attempt}/${maxRetries})...`,
			);
			await sleep(retryDelayMs);
		}
	}
}

function getDb() {
	if (!pool) {
		throw new Error(
			"Базу даних ще не ініціалізовано. Викличте initDb() в server.js",
		);
	}
	return pool;
}

async function closeDb() {
	if (!pool) return;
	await pool.end({ timeout: 5 });
	pool = null;
}

module.exports = { initDb, getDb, closeDb };
