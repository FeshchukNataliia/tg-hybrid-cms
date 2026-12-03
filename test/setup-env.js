const fs = require("node:fs");
const path = require("node:path");

const envPath = path.resolve(process.cwd(), ".env");

if (fs.existsSync(envPath)) {
	const content = fs.readFileSync(envPath, "utf8").replace(/^\uFEFF/, "");
	for (const rawLine of content.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith("#")) continue;
		const separatorIndex = line.indexOf("=");
		if (separatorIndex === -1) continue;
		const key = line.slice(0, separatorIndex).trim();
		const value = line
			.slice(separatorIndex + 1)
			.trim()
			.replace(/^["']|["']$/g, "");
		if (key && !process.env[key]) {
			process.env[key] = value;
		}
	}
}

if (!process.env.DATABASE_URL) {
	process.env.DATABASE_URL = "postgres://admin:admin@localhost:5435/hybrid_cms";
}
