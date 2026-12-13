const fs = require("node:fs");
const path = require("node:path");
const { initDb, getDb, closeDb } = require("./index");

const VALID_STEPS = ["schema", "indexes", "data"];

async function ensureMigrationsTable(sql) {
	await sql`
		CREATE TABLE IF NOT EXISTS schema_migrations (
			id VARCHAR(255) PRIMARY KEY,
			step VARCHAR(50) NOT NULL,
			applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
		)
	`;
}

async function runStep(step) {
	if (!VALID_STEPS.includes(step)) {
		throw new Error(`Невідомий крок міграції: ${step}`);
	}

	const sql = getDb();
	await ensureMigrationsTable(sql);

	const dirPath = path.resolve(process.cwd(), "migrations", step);
	if (!fs.existsSync(dirPath)) {
		console.log(`[Migrate:${step}] Папка відсутня, пропускаємо.`);
		return;
	}

	const files = fs
		.readdirSync(dirPath)
		.filter((file) => file.endsWith(".sql"))
		.sort();

	for (const file of files) {
		const migrationId = `${step}/${file}`;
		const existing = await sql`
			SELECT id FROM schema_migrations WHERE id = ${migrationId}
		`;

		if (existing.length > 0) {
			console.log(`[Migrate:${step}] Вже застосовано: ${migrationId}`);
			continue;
		}

		const sqlContent = fs.readFileSync(path.join(dirPath, file), "utf8");
		console.log(`[Migrate:${step}] Застосування: ${migrationId}...`);

		if (step === "indexes") {
			const statements = sqlContent
				.split(";")
				.map((s) => s.trim())
				.filter(Boolean);
			for (const stmt of statements) {
				await sql.unsafe(stmt);
			}
			await sql`
				INSERT INTO schema_migrations (id, step)
				VALUES (${migrationId}, ${step})
			`;
		} else {
			await sql.begin(async (tx) => {
				await tx.unsafe(sqlContent);
				await tx`
					INSERT INTO schema_migrations (id, step)
					VALUES (${migrationId}, ${step})
				`;
			});
		}

		console.log(`[Migrate:${step}] Успішно: ${migrationId}`);
	}
}

if (require.main === module) {
	const step = process.argv[2] || "schema";
	(async () => {
		try {
			await initDb();
			await runStep(step);
		} catch (error) {
			console.error(`[Migrate:${step}] Помилка:`, error);
			process.exitCode = 1;
		} finally {
			await closeDb();
		}
	})();
}

module.exports = { runStep };
