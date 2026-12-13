const app = require("./app");
const { initDb } = require("./db");
const { runStep } = require("./db/migrate");
const logger = require("./utils/logger");
require("./worker");

const PORT = Number(process.env.PORT) || 3000;

async function start() {
	try {
		await initDb();
		await runStep("schema");

		app.listen(PORT, "0.0.0.0", () => {
			logger.info(`API сервер успішно запущено на порту ${PORT}`);
		});
	} catch (error) {
		logger.error(
			"КРИТИЧНА ПОМИЛКА: Неможливо ініціалізувати БД або застосувати міграції під час старту.",
			error,
		);
		process.exit(1);
	}
}

start();
