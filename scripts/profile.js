const { execSync, spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const autocannon = require("autocannon");

const PROJECT_NAME = "tg-cms-profile";
const COMPOSE_FILE = "docker-compose.test.yml";
const BASE_CMD = `docker compose -p ${PROJECT_NAME} -f ${COMPOSE_FILE}`;
const SERVER_PORT = Number(process.env.PROFILE_PORT) || 3098;
const BASE_URL = `http://127.0.0.1:${SERVER_PORT}`;

const CONNECTIONS = Number(process.env.LOAD_CONNECTIONS) || 25;
const DURATION_SEC = Number(process.env.PROFILE_DURATION) || 15;

const REPORTS_DIR = path.resolve("reports");
const PROFILES_DIR = path.resolve("reports/profiles");
const METRICS_FILE = path.resolve("reports/profile-metrics.json");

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
			if (res.ok) return await res.json();
		} catch {
			// сервер ще стартує
		}
		await sleep(500);
	}
	throw new Error(`Сервер ${url} не відповів на /version`);
}

function buildMixedRequests() {
	let nextId = 1;
	const getReq = () => ({ method: "GET", path: "/posts" });
	const postReq = () => ({
		method: "POST",
		path: "/posts",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			title: "Profile Draft",
			content: "Профілювання навантаження Telegram Hybrid CMS.",
		}),
	});
	const publishReq = () => ({
		method: "POST",
		path: "/posts/1/publish",
		setupRequest: (req) => {
			req.path = `/posts/${nextId}/publish`;
			nextId = (nextId % 25000) + 1;
			return req;
		},
	});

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

function runLoadBurst() {
	return new Promise((resolve, reject) => {
		autocannon(
			{
				url: BASE_URL,
				connections: CONNECTIONS,
				duration: DURATION_SEC,
				timeout: 30,
				requests: buildMixedRequests(),
			},
			(err, result) => {
				if (err) return reject(err);
				resolve({
					requests: result.requests.total,
					rps: Number(result.requests.average.toFixed(2)),
					errors: result.errors,
					timeouts: result.timeouts,
				});
			},
		);
	});
}

function analyzeCpuProfile(filePath) {
	const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
	const nodeMap = new Map(raw.nodes.map((node) => [node.id, node]));
	const selfTimeByNode = new Map();
	let totalUs = 0;

	const samples = raw.samples || [];
	const deltas = raw.timeDeltas || [];
	for (let i = 0; i < samples.length; i++) {
		const nodeId = samples[i];
		const dt = Math.max(0, deltas[i] || 0);
		totalUs += dt;
		selfTimeByNode.set(nodeId, (selfTimeByNode.get(nodeId) || 0) + dt);
	}

	let idleUs = 0;
	let gcUs = 0;
	let activeUs = 0;
	const grouped = new Map();

	for (const [nodeId, us] of selfTimeByNode.entries()) {
		const node = nodeMap.get(nodeId);
		const frame = node?.callFrame || {};
		const fnName = frame.functionName || "(anonymous)";

		if (fnName === "(idle)") {
			idleUs += us;
			continue;
		}
		if (fnName === "(garbage collector)") {
			gcUs += us;
		} else {
			activeUs += us;
		}

		const rawUrl = frame.url || "native";
		const shortUrl = rawUrl.includes("node_modules")
			? rawUrl.slice(rawUrl.indexOf("node_modules"))
			: path.basename(rawUrl) || "native";
		const loc =
			frame.lineNumber >= 0 ? `${shortUrl}:${frame.lineNumber + 1}` : shortUrl;
		const key = `${fnName} @ ${loc}`;
		grouped.set(key, (grouped.get(key) || 0) + us);
	}

	const pct = (us) =>
		totalUs > 0 ? Number(((us / totalUs) * 100).toFixed(1)) : 0;

	const topFunctions = Array.from(grouped.entries())
		.sort((a, b) => b[1] - a[1])
		.slice(0, 10)
		.map(([func, us]) => ({
			function: func,
			selfMs: Number((us / 1000).toFixed(1)),
			pctTotal: pct(us),
		}));

	return {
		profileFile: path.basename(filePath),
		totalSampledMs: Number((totalUs / 1000).toFixed(1)),
		breakdown: {
			activeCpuPct: pct(activeUs),
			gcPct: pct(gcUs),
			idleWaitPct: pct(idleUs),
		},
		topFunctions,
	};
}

async function stopServerGracefully(proc) {
	if (!proc || proc.killed || proc.exitCode !== null) return;
	await new Promise((resolve) => {
		const fallback = setTimeout(() => {
			if (!proc.killed) proc.kill();
			resolve();
		}, 5000);

		proc.once("exit", () => {
			clearTimeout(fallback);
			resolve();
		});

		if (proc.connected) {
			proc.send("STOP_PROFILE");
		} else {
			proc.kill();
		}
	});
}

async function main() {
	let serverProc = null;
	let exitCode = 0;

	try {
		fs.mkdirSync(PROFILES_DIR, { recursive: true });
		for (const f of fs.readdirSync(PROFILES_DIR)) {
			if (f.endsWith(".cpuprofile")) {
				fs.unlinkSync(path.join(PROFILES_DIR, f));
			}
		}

		console.log("[make profile] Піднімаємо ізольовану БД...");
		runSync(`${BASE_CMD} up -d --wait`);

		const portOutput = execSync(`${BASE_CMD} port db_test 5432`, {
			encoding: "utf8",
		}).trim();
		const dynamicPort = portOutput.split(/\r?\n/)[0].trim().split(":").pop();
		const dbUrl = `postgres://test_user:test_password@127.0.0.1:${dynamicPort}/hybrid_cms_test`;
		const profileEnv = {
			...process.env,
			DATABASE_URL: dbUrl,
			PORT: String(SERVER_PORT),
			NODE_ENV: "production",
			PROFILE_METRICS_PATH: METRICS_FILE,
		};

		runSync("node scripts/wait-for-db.js", profileEnv);
		runSync("node src/db/migrate.js schema", profileEnv);
		runSync("node src/db/migrate.js indexes", profileEnv);
		runSync("node scripts/seed-load.js", profileEnv);

		console.log(
			`\n[make profile] Запускаємо сервер із V8 --cpu-prof на ${BASE_URL}...`,
		);
		serverProc = spawn(
			process.execPath,
			[
				"--cpu-prof",
				`--cpu-prof-dir=${PROFILES_DIR}`,
				"-r",
				path.resolve("scripts/profile-hook.js"),
				"src/server.js",
			],
			{
				env: profileEnv,
				stdio: ["ignore", "ignore", "pipe", "ipc"],
			},
		);
		serverProc.stderr.on("data", (chunk) => {
			process.stderr.write(`[server stderr] ${chunk}`);
		});

		const versionInfo = await waitForServer(BASE_URL);
		console.log("[make profile] /version:", JSON.stringify(versionInfo));
		console.log(
			`[make profile] Генеруємо навантаження (${CONNECTIONS} connections, ${DURATION_SEC}s)...`,
		);

		const loadSummary = await runLoadBurst();
		await stopServerGracefully(serverProc);

		const metrics = JSON.parse(fs.readFileSync(METRICS_FILE, "utf8"));
		const cpuFiles = fs
			.readdirSync(PROFILES_DIR)
			.filter((f) => f.endsWith(".cpuprofile"));
		const cpuSummary =
			cpuFiles.length > 0
				? analyzeCpuProfile(path.join(PROFILES_DIR, cpuFiles[0]))
				: null;

		console.log("\n=== [make profile] Навантаження під час профілювання ===");
		console.table([loadSummary]);

		console.log("\n=== [make profile] CPU vs Очікування (Event Loop) ===");
		console.table([
			{
				wallMs: metrics.wallMs,
				cpuUserMs: metrics.cpu.userMs,
				cpuSysMs: metrics.cpu.systemMs,
				elActiveMs: metrics.eventLoop.activeMs,
				elIdleWaitMs: metrics.eventLoop.idleMs,
				elUtilizationPct: metrics.eventLoop.utilizationPct,
				elLagP95Ms: metrics.eventLoop.delayP95Ms,
				elLagMaxMs: metrics.eventLoop.delayMaxMs,
			},
		]);

		console.log("\n=== [make profile] Споживання RAM (MB) ===");
		console.table([metrics.memoryMb]);

		if (cpuSummary) {
			console.log(
				`\n=== [make profile] Розподіл часу V8 (${cpuSummary.profileFile}) ===`,
			);
			console.table([cpuSummary.breakdown]);

			console.log(
				"\n=== [make profile] Топ-10 гарячих функцій (Self Time) ===",
			);
			console.table(cpuSummary.topFunctions);
		}

		fs.writeFileSync(
			path.join(REPORTS_DIR, "profile-latest.json"),
			JSON.stringify(
				{
					timestamp: new Date().toISOString(),
					loadSummary,
					metrics,
					cpuSummary,
				},
				null,
				2,
			),
		);
		console.log("[make profile] Звіт збережено у reports/profile-latest.json");
	} catch (error) {
		console.error("[make profile] Помилка:", error.message);
		exitCode = 1;
	} finally {
		await stopServerGracefully(serverProc);
		console.log("\n[make profile] Прибираємо тимчасовий контейнер...");
		try {
			execSync(`${BASE_CMD} down -v`, { stdio: "inherit" });
		} catch (cleanupErr) {
			console.error(
				"[make profile] Помилка при прибиранні:",
				cleanupErr.message,
			);
		}
		process.exit(exitCode);
	}
}

main();
