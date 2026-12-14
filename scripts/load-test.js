const { execSync, spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const autocannon = require("autocannon");

const PROJECT_NAME = "tg-cms-load";
const COMPOSE_FILE = "docker-compose.test.yml";
const BASE_CMD = `docker compose -p ${PROJECT_NAME} -f ${COMPOSE_FILE}`;
const SERVER_PORT = Number(process.env.LOAD_PORT) || 3099;
const BASE_URL = `http://127.0.0.1:${SERVER_PORT}`;

const CONNECTIONS = Number(process.env.LOAD_CONNECTIONS) || 25;
const DURATION_SEC = Number(process.env.LOAD_DURATION) || 15;
const REPEATS = Number(process.env.LOAD_REPEATS) || 3;

function runSync(cmd, env = process.env) {
	const result = spawnSync(cmd, { stdio: "inherit", shell: true, env });
	if (result.status !== 0) {
		throw new Error(`Команда завершилася з кодом ${result.status}: ${cmd}`);
	}
}

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(url, retries = 30) {
	for (let i = 1; i <= retries; i++) {
		try {
			const res = await fetch(`${url}/version`);
			if (res.ok) {
				return await res.json();
			}
		} catch {
			// сервер ще підіймається
		}
		await sleep(500);
	}
	throw new Error(`Сервер ${url} не відповів на /version`);
}

function percentile(sorted, p) {
	if (sorted.length === 0) return 0;
	const idx = Math.ceil((p / 100) * sorted.length) - 1;
	return Number(
		sorted[Math.max(0, Math.min(idx, sorted.length - 1))].toFixed(2),
	);
}

function calcSpread(values) {
	const min = Math.min(...values);
	const max = Math.max(...values);
	const avg = values.reduce((a, b) => a + b, 0) / values.length;
	const spreadAbs = Number((max - min).toFixed(2));
	const spreadPct =
		avg > 0 ? Number((((max - min) / avg) * 100).toFixed(1)) : 0;
	return {
		min: Number(min.toFixed(2)),
		max: Number(max.toFixed(2)),
		avg: Number(avg.toFixed(2)),
		spreadAbs,
		spreadPct,
	};
}

function buildMixedRequests(publishState) {
	const getReq = () => ({ method: "GET", path: "/posts" });
	const postReq = () => ({
		method: "POST",
		path: "/posts",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			title: "Load Benchmark Draft",
			content: "Створено під час навантажувального тестування CMS.",
		}),
	});
	const publishReq = () => ({
		method: "POST",
		path: "/posts/1/publish",
		setupRequest: (req) => {
			const id = publishState.nextId;
			publishState.nextId = (publishState.nextId % 25000) + 1;
			req.path = `/posts/${id}/publish`;
			return req;
		},
	});

	// Перемішаний цикл із 20 запитів: 15 GET (75%), 3 POST (15%), 2 PUBLISH (10%)
	return [
		getReq(),
		getReq(),
		getReq(),
		postReq(),
		getReq(),
		getReq(),
		getReq(),
		publishReq(),
		getReq(),
		getReq(),
		getReq(),
		postReq(),
		getReq(),
		getReq(),
		getReq(),
		publishReq(),
		getReq(),
		getReq(),
		getReq(),
		postReq(),
	];
}

function runSinglePass(passIndex, publishState) {
	return new Promise((resolve, reject) => {
		const latencies = [];
		let status5xx = 0;

		const instance = autocannon(
			{
				url: BASE_URL,
				connections: CONNECTIONS,
				duration: DURATION_SEC,
				timeout: 30,
				requests: buildMixedRequests(publishState),
			},
			(err, result) => {
				if (err) return reject(err);
				latencies.sort((a, b) => a - b);
				const avgLatency =
					latencies.length > 0
						? Number(
								(
									latencies.reduce((sum, val) => sum + val, 0) /
									latencies.length
								).toFixed(2),
							)
						: 0;

				resolve({
					pass: passIndex,
					requests: result.requests.total,
					rps: Number(result.requests.average.toFixed(2)),
					p50Ms: percentile(latencies, 50),
					p95Ms: percentile(latencies, 95),
					p99Ms: percentile(latencies, 99),
					avgMs: avgLatency,
					maxMs:
						latencies.length > 0
							? Number(latencies[latencies.length - 1].toFixed(2))
							: 0,
					errors: result.errors,
					timeouts: result.timeouts,
					status5xx,
					non2xx: result.non2xx,
				});
			},
		);

		instance.on("response", (_client, statusCode, _resBytes, responseTime) => {
			latencies.push(responseTime);
			if (statusCode >= 500) {
				status5xx += 1;
			}
		});
	});
}

async function main() {
	let serverProc = null;
	let exitCode = 0;

	try {
		console.log("[make load] Піднімаємо ізольовану БД для навантаження...");
		runSync(`${BASE_CMD} up -d --wait`);

		const portOutput = execSync(`${BASE_CMD} port db_test 5432`, {
			encoding: "utf8",
		}).trim();
		const dynamicPort = portOutput.split(/\r?\n/)[0].trim().split(":").pop();
		const dbUrl = `postgres://test_user:test_password@127.0.0.1:${dynamicPort}/hybrid_cms_test`;
		const loadEnv = {
			...process.env,
			DATABASE_URL: dbUrl,
			PORT: String(SERVER_PORT),
			NODE_ENV: "production",
		};

		console.log(`[make load] БД запущена на порту ${dynamicPort}.`);
		runSync("node scripts/wait-for-db.js", loadEnv);
		runSync("node src/db/migrate.js schema", loadEnv);
		runSync("node src/db/migrate.js indexes", loadEnv);
		runSync("node scripts/seed-load.js", loadEnv);
		runSync("node scripts/explain-db.js", loadEnv);

		console.log(`\n[make load] Запускаємо сервер на ${BASE_URL}...`);
		serverProc = spawn("node", ["src/server.js"], {
			env: loadEnv,
			stdio: ["ignore", "ignore", "pipe"],
		});
		serverProc.stderr.on("data", (chunk) => {
			process.stderr.write(`[server stderr] ${chunk}`);
		});

		const versionInfo = await waitForServer(BASE_URL);
		console.log("[make load] /version:", JSON.stringify(versionInfo));

		const publishState = { nextId: 1 };
		const passes = [];

		for (let i = 1; i <= REPEATS; i++) {
			console.log(
				`\n[make load] Прогін ${i}/${REPEATS} (${CONNECTIONS} connections, ${DURATION_SEC}s, 75% GET / 15% POST / 10% PUBLISH)...`,
			);
			const metrics = await runSinglePass(i, publishState);
			passes.push(metrics);
			await sleep(1500);
		}

		console.log("\n=== [make load] Результати по повторах ===");
		console.table(passes);

		const summary = {
			p50Ms: calcSpread(passes.map((p) => p.p50Ms)),
			p95Ms: calcSpread(passes.map((p) => p.p95Ms)),
			p99Ms: calcSpread(passes.map((p) => p.p99Ms)),
			rps: calcSpread(passes.map((p) => p.rps)),
		};

		console.log("\n=== [make load] Зведення та розкид (3 повтори) ===");
		console.table(summary);

		fs.mkdirSync(path.resolve("reports"), { recursive: true });
		fs.writeFileSync(
			path.resolve("reports/load-latest.json"),
			JSON.stringify(
				{
					timestamp: new Date().toISOString(),
					version: versionInfo,
					config: {
						connections: CONNECTIONS,
						durationSec: DURATION_SEC,
						repeats: REPEATS,
					},
					passes,
					summary,
				},
				null,
				2,
			),
		);
		console.log("[make load] Звіт збережено у reports/load-latest.json");
	} catch (error) {
		console.error("[make load] Помилка:", error.message);
		exitCode = 1;
	} finally {
		if (serverProc && !serverProc.killed) {
			serverProc.kill();
		}
		console.log("\n[make load] Прибираємо тимчасовий контейнер...");
		try {
			execSync(`${BASE_CMD} down -v`, { stdio: "inherit" });
		} catch (cleanupErr) {
			console.error("[make load] Помилка при прибиранні:", cleanupErr.message);
		}
		process.exit(exitCode);
	}
}

main();
