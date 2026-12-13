const postgres = require("postgres");

const MAX_RETRIES = Number(process.env.DB_WAIT_RETRIES) || 20;
const RETRY_DELAY_MS = Number(process.env.DB_WAIT_DELAY_MS) || 1000;

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForDb() {
	const url = process.env.DATABASE_URL;
	if (!url) {
		throw new Error("[wait-for-db] Не задано DATABASE_URL");
	}

	const useSsl =
		process.env.DB_SSL === "true" ||
		url.includes("sslmode=require") ||
		url.includes("neon.tech");

	for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
		const sql = postgres(url, {
			max: 1,
			connect_timeout: 5,
			ssl: useSsl ? "require" : false,
		});
		try {
			await sql`SELECT 1`;
			console.log(
				`[wait-for-db] PostgreSQL готовий до запитів (спроба ${attempt}/${MAX_RETRIES}).`,
			);
			await sql.end({ timeout: 2 });
			return;
		} catch (error) {
			await sql.end({ timeout: 1 }).catch(() => {});
			if (attempt === MAX_RETRIES) {
				throw new Error(
					`[wait-for-db] БД не відповіла за ${MAX_RETRIES} спроб: ${error.message}`,
				);
			}
			console.log(`[wait-for-db] Очікування БД (${attempt}/${MAX_RETRIES})...`);
			await sleep(RETRY_DELAY_MS);
		}
	}
}

waitForDb().catch((error) => {
	console.error(error.message);
	process.exit(1);
});
