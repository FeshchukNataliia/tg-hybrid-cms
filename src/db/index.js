const postgres = require("postgres");

let pool = null;

async function initDb() {
	if (pool) return;
	if (!process.env.DATABASE_URL) {
		throw new Error("КРИТИЧНА ПОМИЛКА: Не задано DATABASE_URL");
	}

	const useSsl =
		process.env.DB_SSL === "true" ||
		process.env.DATABASE_URL.includes("sslmode=require") ||
		process.env.DATABASE_URL.includes("neon.tech");

	pool = postgres(process.env.DATABASE_URL, {
		max: 10,
		ssl: useSsl ? "require" : false,
	});

	const result = await pool`SELECT now()`;
	console.log(`[DB] Підключення успішне! Час: ${result[0].now}`);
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
