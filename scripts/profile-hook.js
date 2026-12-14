const fs = require("node:fs");
const path = require("node:path");
const { monitorEventLoopDelay, performance } = require("node:perf_hooks");

const metricsPath = process.env.PROFILE_METRICS_PATH;
const elDelay = monitorEventLoopDelay({ resolution: 10 });
elDelay.enable();

const startElu = performance.eventLoopUtilization();
const startCpu = process.cpuUsage();
const startWallNs = process.hrtime.bigint();
const initialMem = process.memoryUsage();

const peakMem = {
	rss: initialMem.rss,
	heapTotal: initialMem.heapTotal,
	heapUsed: initialMem.heapUsed,
	external: initialMem.external,
};

const sampleTimer = setInterval(() => {
	const mem = process.memoryUsage();
	if (mem.rss > peakMem.rss) peakMem.rss = mem.rss;
	if (mem.heapTotal > peakMem.heapTotal) peakMem.heapTotal = mem.heapTotal;
	if (mem.heapUsed > peakMem.heapUsed) peakMem.heapUsed = mem.heapUsed;
	if (mem.external > peakMem.external) peakMem.external = mem.external;
}, 250);
sampleTimer.unref();

function toMb(bytes) {
	return Number((bytes / 1024 / 1024).toFixed(2));
}

function flushAndExit() {
	clearInterval(sampleTimer);
	elDelay.disable();

	const elu = performance.eventLoopUtilization(startElu);
	const cpu = process.cpuUsage(startCpu);
	const wallMs = Number(process.hrtime.bigint() - startWallNs) / 1e6;
	const finalMem = process.memoryUsage();

	const payload = {
		wallMs: Number(wallMs.toFixed(1)),
		cpu: {
			userMs: Number((cpu.user / 1000).toFixed(1)),
			systemMs: Number((cpu.system / 1000).toFixed(1)),
			totalCpuMs: Number(((cpu.user + cpu.system) / 1000).toFixed(1)),
		},
		eventLoop: {
			activeMs: Number(elu.active.toFixed(1)),
			idleMs: Number(elu.idle.toFixed(1)),
			utilizationPct: Number((elu.utilization * 100).toFixed(2)),
			delayP50Ms: Number((elDelay.percentile(50) / 1e6).toFixed(2)),
			delayP95Ms: Number((elDelay.percentile(95) / 1e6).toFixed(2)),
			delayP99Ms: Number((elDelay.percentile(99) / 1e6).toFixed(2)),
			delayMaxMs: Number((elDelay.max / 1e6).toFixed(2)),
		},
		memoryMb: {
			initialRss: toMb(initialMem.rss),
			peakRss: toMb(Math.max(peakMem.rss, finalMem.rss)),
			finalRss: toMb(finalMem.rss),
			initialHeapUsed: toMb(initialMem.heapUsed),
			peakHeapUsed: toMb(Math.max(peakMem.heapUsed, finalMem.heapUsed)),
			finalHeapUsed: toMb(finalMem.heapUsed),
			peakExternal: toMb(Math.max(peakMem.external, finalMem.external)),
		},
	};

	if (metricsPath) {
		fs.mkdirSync(path.dirname(metricsPath), { recursive: true });
		fs.writeFileSync(metricsPath, JSON.stringify(payload, null, 2));
	}

	process.exit(0);
}

process.on("message", (msg) => {
	if (msg === "STOP_PROFILE") {
		flushAndExit();
	}
});
