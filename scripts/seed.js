const { initDb, getDb, closeDb } = require("../src/db");

async function seed() {
	await initDb();
	const sql = getDb();

	await sql`
		INSERT INTO users (id, username)
		VALUES (1, 'test_author')
		ON CONFLICT (id) DO NOTHING
	`;

	console.log("[Seed] Тестові дані успішно застосовано (user id=1).");
}

(async () => {
	try {
		await seed();
	} catch (error) {
		console.error("[Seed] Помилка:", error);
		process.exitCode = 1;
	} finally {
		await closeDb();
	}
})();
