const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const TARGET_DIRS = ["src", "scripts", "packages/post-core/dist"];

function collectJsFiles(dir) {
	const entries = fs.readdirSync(dir, { withFileTypes: true });
	const files = [];

	for (const entry of entries) {
		const fullPath = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			files.push(...collectJsFiles(fullPath));
		} else if (entry.isFile() && entry.name.endsWith(".js")) {
			files.push(fullPath);
		}
	}

	return files;
}

const files = TARGET_DIRS.flatMap((dir) =>
	collectJsFiles(path.resolve(process.cwd(), dir)),
);

for (const file of files) {
	const check = spawnSync(process.execPath, ["--check", file], {
		stdio: "inherit",
	});
	if (check.status !== 0) {
		console.error(`[Build] Синтаксична помилка у файлі: ${file}`);
		process.exit(1);
	}
}

console.log(
	`[Build] Успішно перевірено ${files.length} JS-файлів (src/ та scripts/).`,
);
