const postgres = require("postgres");

async function explainReadOnly(sql, label, queryText) {
	console.log(`\n--- EXPLAIN ANALYZE: ${label} ---`);
	const rows = await sql.unsafe(`EXPLAIN (ANALYZE, BUFFERS) ${queryText}`);
	for (const row of rows) {
		console.log(row["QUERY PLAN"]);
	}
}

async function explainWithRollback(sql, label, queryText) {
	console.log(`\n--- EXPLAIN ANALYZE: ${label} ---`);
	try {
		await sql.begin(async (tx) => {
			const rows = await tx.unsafe(`EXPLAIN (ANALYZE, BUFFERS) ${queryText}`);
			for (const row of rows) {
				console.log(row["QUERY PLAN"]);
			}
			throw new Error("__ROLLBACK_EXPLAIN__");
		});
	} catch (error) {
		if (error.message !== "__ROLLBACK_EXPLAIN__") {
			throw error;
		}
	}
}

async function runExplain() {
	const url = process.env.DATABASE_URL;
	if (!url) {
		throw new Error("[explain-db] Не задано DATABASE_URL");
	}

	const sql = postgres(url, { max: 2 });

	try {
		const counts = await sql`
			SELECT 'users' AS table_name, COUNT(*)::int AS row_count FROM users
			UNION ALL
			SELECT 'posts' AS table_name, COUNT(*)::int AS row_count FROM posts
		`;
		console.log("\n=== [DB] Кількість рядків ===");
		console.table(counts);

		const indexes = await sql`
			SELECT tablename, indexname, indexdef
			FROM pg_indexes
			WHERE schemaname = 'public'
			ORDER BY tablename, indexname
		`;
		console.log("\n=== [DB] Індекси таблиць ===");
		for (const idx of indexes) {
			console.log(`- [${idx.tablename}] ${idx.indexname}: ${idx.indexdef}`);
		}

		await explainReadOnly(
			sql,
			"GET /posts (стрічка з LEFT JOIN + LIMIT/OFFSET)",
			`SELECT p.*, u.username AS author_name
			 FROM posts p
			 LEFT JOIN users u ON p.user_id = u.id
			 ORDER BY p.created_at DESC
			 LIMIT 20 OFFSET 0`,
		);

		await explainWithRollback(
			sql,
			"POST /posts (створення чернетки)",
			`INSERT INTO posts (user_id, title, content, status)
			 VALUES (1, 'Explain Draft', 'Benchmark content', 'draft')
			 RETURNING *`,
		);

		await explainWithRollback(
			sql,
			"POST /posts/:id/publish (атомарний UPDATE)",
			`UPDATE posts
			 SET status = 'queued'
			 WHERE id = 1 AND status = 'draft'
			 RETURNING *`,
		);
	} finally {
		await sql.end({ timeout: 5 });
	}
}

runExplain().catch((error) => {
	console.error("[explain-db] Помилка:", error.message);
	process.exit(1);
});
