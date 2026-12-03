const app = require("../../src/app");
const { initDb, getDb } = require("../../src/db");
require("../../src/worker");

async function waitForPostStatus(
	baseUrl,
	postId,
	expectedStatus,
	timeoutMs = 5000,
) {
	const deadline = Date.now() + timeoutMs;

	while (Date.now() < deadline) {
		const res = await fetch(`${baseUrl}/posts`);
		const posts = await res.json();
		const target = posts.find((post) => post.id === postId);

		if (target && target.status === expectedStatus) {
			return target;
		}

		await new Promise((resolve) => setTimeout(resolve, 200));
	}

	throw new Error(
		`Пост ${postId} не перейшов у статус "${expectedStatus}" за ${timeoutMs}ms`,
	);
}

describe("Telegram Hybrid CMS (E2E)", () => {
	let server;
	let baseUrl;
	let dbInitialized = false;

	beforeAll(async () => {
		await initDb();
		dbInitialized = true;

		const sql = getDb();
		await sql`
			CREATE TABLE IF NOT EXISTS users (
				id SERIAL PRIMARY KEY,
				username VARCHAR(50) NOT NULL,
				created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
			)
		`;
		await sql`
			CREATE TABLE IF NOT EXISTS posts (
				id SERIAL PRIMARY KEY,
				user_id INTEGER REFERENCES users(id),
				title VARCHAR(255) NOT NULL,
				content TEXT NOT NULL,
				status VARCHAR(20) DEFAULT 'draft',
				created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
			)
		`;
		await sql`
			INSERT INTO users (id, username)
			VALUES (1, 'test_author')
			ON CONFLICT (id) DO NOTHING
		`;

		await new Promise((resolve) => {
			server = app.listen(0, () => {
				const { port } = server.address();
				baseUrl = `http://127.0.0.1:${port}`;
				resolve();
			});
		});
	});

	beforeEach(async () => {
		const sql = getDb();
		await sql`TRUNCATE TABLE posts RESTART IDENTITY CASCADE`;
	});

	afterAll(async () => {
		if (server) {
			await new Promise((resolve) => server.close(resolve));
		}
		if (dbInitialized) {
			const sql = getDb();
			await sql.end({ timeout: 5 });
		}
	});

	test("повний сценарій користувача: створення чернетки -> стрічка -> фонова публікація -> ідемпотентний повтор", async () => {
		const versionRes = await fetch(`${baseUrl}/version`);
		expect(versionRes.status).toBe(200);
		const versionBody = await versionRes.json();
		expect(versionBody).toEqual({ version: "1.0.0", status: "ok" });

		const createRes = await fetch(`${baseUrl}/posts`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"x-trace-id": "e2e-trace-flow",
				"x-user-id": "1",
			},
			body: JSON.stringify({
				title: "E2E новина",
				content: "Повний наскрізний сценарій публікації",
			}),
		});
		expect(createRes.status).toBe(201);
		const createdPost = await createRes.json();
		expect(createdPost.status).toBe("draft");

		const feedRes = await fetch(`${baseUrl}/posts`);
		expect(feedRes.status).toBe(200);
		const feed = await feedRes.json();
		expect(feed).toHaveLength(1);
		expect(feed[0]).toMatchObject({
			id: createdPost.id,
			title: "E2E новина",
			author_name: "test_author",
			status: "draft",
		});

		const publishRes = await fetch(
			`${baseUrl}/posts/${createdPost.id}/publish`,
			{
				method: "POST",
				headers: { "x-trace-id": "e2e-trace-publish" },
			},
		);
		expect(publishRes.status).toBe(200);
		const publishBody = await publishRes.json();
		expect(publishBody.message).toBe("Пост прийнято до публікації (в черзі)");

		const publishedPost = await waitForPostStatus(
			baseUrl,
			createdPost.id,
			"published",
		);
		expect(publishedPost.status).toBe("published");

		const repeatPublishRes = await fetch(
			`${baseUrl}/posts/${createdPost.id}/publish`,
			{ method: "POST" },
		);
		expect(repeatPublishRes.status).toBe(200);
		const repeatBody = await repeatPublishRes.json();
		expect(repeatBody.message).toBe(
			"Пост вже опубліковано або знаходиться в обробці",
		);
	}, 10000);

	test("негативні сценарії через HTTP: 400 на криві дані/ID та 404 на неіснуючий пост", async () => {
		const badDraftRes = await fetch(`${baseUrl}/posts`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ title: "" }),
		});
		expect(badDraftRes.status).toBe(400);

		const badIdRes = await fetch(`${baseUrl}/posts/not-a-number/publish`, {
			method: "POST",
		});
		expect(badIdRes.status).toBe(400);

		const notFoundRes = await fetch(`${baseUrl}/posts/99999/publish`, {
			method: "POST",
		});
		expect(notFoundRes.status).toBe(404);
	});
});
