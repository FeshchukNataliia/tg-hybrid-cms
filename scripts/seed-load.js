const postgres = require("postgres");

const USERS_COUNT = Number(process.env.LOAD_USERS_COUNT) || 100;
const POSTS_COUNT = Number(process.env.LOAD_POSTS_COUNT) || 25000;

async function seedLoadData() {
	const url = process.env.DATABASE_URL;
	if (!url) {
		throw new Error("[seed-load] Не задано DATABASE_URL");
	}

	const sql = postgres(url, { max: 2 });

	try {
		const startedAt = Date.now();
		await sql`TRUNCATE TABLE posts, users RESTART IDENTITY CASCADE`;

		await sql`
			INSERT INTO users (username)
			SELECT 'author_' || gs
			FROM generate_series(1, ${USERS_COUNT}) AS gs
		`;

		await sql`
			INSERT INTO posts (user_id, title, content, status, created_at)
			SELECT
				((gs - 1) % ${USERS_COUNT}) + 1,
				'Telegram Post #' || gs || ' — Новини каналу та оновлення платформи',
				'Це реалістичний текст публікації для Telegram Hybrid CMS #' || gs || '. ' ||
				repeat('Контент каналу для перевірки реального навантаження на БД, серіалізацію JSON та памʼять сервера. ', 3),
				CASE
					WHEN gs % 20 = 0 THEN 'failed'
					WHEN gs % 20 IN (1, 2, 3) THEN 'queued'
					WHEN gs % 2 = 0 THEN 'published'
					ELSE 'draft'
				END,
				NOW() - ((${POSTS_COUNT} - gs) * interval '5 minutes')
			FROM generate_series(1, ${POSTS_COUNT}) AS gs
		`;

		await sql`ANALYZE users`;
		await sql`ANALYZE posts`;

		const elapsedMs = Date.now() - startedAt;
		console.log(
			`[seed-load] Згенеровано ${USERS_COUNT} користувачів і ${POSTS_COUNT} постів за ${elapsedMs} ms.`,
		);
	} finally {
		await sql.end({ timeout: 5 });
	}
}

seedLoadData().catch((error) => {
	console.error("[seed-load] Помилка:", error.message);
	process.exit(1);
});
