const { execSync, spawnSync } = require("node:child_process");

const PROJECT_NAME = "tg-cms-test";
const COMPOSE_FILE = "docker-compose.test.yml";
const BASE_CMD = `docker compose -p ${PROJECT_NAME} -f ${COMPOSE_FILE}`;

function run(cmd, env = process.env) {
	const result = spawnSync(cmd, {
		stdio: "inherit",
		shell: true,
		env,
	});
	if (result.status !== 0) {
		throw new Error(`Команда завершилася з кодом ${result.status}: ${cmd}`);
	}
}

let exitCode = 0;

try {
	console.log("[test-isolated] Піднімаємо ізольовану БД hybrid_cms_test...");
	run(`${BASE_CMD} up -d --wait`);

	const portOutput = execSync(`${BASE_CMD} port db_test 5432`, {
		encoding: "utf8",
	}).trim();
	const firstLine = portOutput.split(/\r?\n/)[0].trim();
	const dynamicPort = firstLine.split(":").pop();

	if (!dynamicPort || Number.isNaN(Number(dynamicPort))) {
		throw new Error(`Не вдалося визначити динамічний порт БД: "${portOutput}"`);
	}

	const testDbUrl = `postgres://test_user:test_password@127.0.0.1:${dynamicPort}/hybrid_cms_test`;
	console.log(
		`[test-isolated] Ізольована БД запущена на динамічному порту ${dynamicPort}.`,
	);

	const testEnv = { ...process.env, DATABASE_URL: testDbUrl };

	run("node scripts/wait-for-db.js", testEnv);
	run("npm test", testEnv);
} catch (error) {
	console.error("[test-isolated] Помилка:", error.message);
	exitCode = 1;
} finally {
	console.log("[test-isolated] Прибираємо тимчасовий контейнер і volume...");
	try {
		execSync(`${BASE_CMD} down -v`, { stdio: "inherit" });
	} catch (cleanupError) {
		console.error(
			"[test-isolated] Помилка при зупинці тестової БД:",
			cleanupError.message,
		);
	}
	process.exit(exitCode);
}
