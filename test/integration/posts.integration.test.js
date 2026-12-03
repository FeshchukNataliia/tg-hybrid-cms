const request = require("supertest");
const app = require("../../src/app");
const { initDb, getDb } = require("../../src/db");

describe("Posts API (Integration with PostgreSQL)", () => {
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
	});

	beforeEach(async () => {
		const sql = getDb();
		await sql`TRUNCATE TABLE posts RESTART IDENTITY CASCADE`;
	});

	afterAll(async () => {
		if (!dbInitialized) return;
		const sql = getDb();
		await sql.end({ timeout: 5 });
	});

	test("POST /posts створює чернетку в PostgreSQL і повертає 201", async () => {
		const response = await request(app)
			.post("/posts")
			.set("x-trace-id", "int-trace-create")
			.send({ title: "Інтеграційний пост", content: "Перевірка запису в БД" });

		expect(response.status).toBe(201);
		expect(response.body).toMatchObject({
			id: 1,
			user_id: 1,
			title: "Інтеграційний пост",
			content: "Перевірка запису в БД",
			status: "draft",
		});

		const sql = getDb();
		const rows = await sql`SELECT * FROM posts WHERE id = ${response.body.id}`;
		expect(rows).toHaveLength(1);
		expect(rows[0].status).toBe("draft");
	});

	test("POST /posts повертає 400 Bad Request, якщо не передано title", async () => {
		const response = await request(app)
			.post("/posts")
			.send({ content: "Контент без заголовка" });

		expect(response.status).toBe(400);
		expect(response.body.error).toContain("ValidationError");
	});

	test("GET /posts повертає стрічку постів з author_name через LEFT JOIN", async () => {
		await request(app)
			.post("/posts")
			.send({ title: "Пост 1", content: "Контент 1" });
		await request(app)
			.post("/posts")
			.send({ title: "Пост 2", content: "Контент 2" });

		const response = await request(app).get("/posts");

		expect(response.status).toBe(200);
		expect(response.body).toHaveLength(2);
		expect(response.body[0].author_name).toBe("test_author");
		expect(response.body[1].author_name).toBe("test_author");
	});

	test("POST /posts/:id/publish повертає 400 для некоректного ID (не 500)", async () => {
		const response = await request(app).post("/posts/abc/publish");

		expect(response.status).toBe(400);
		expect(response.body.error).toContain("ValidationError");
	});

	test("POST /posts/:id/publish повертає 404 для неіснуючого поста", async () => {
		const response = await request(app).post("/posts/9999/publish");

		expect(response.status).toBe(404);
		expect(response.body.error).toContain("NotFoundError");
	});

	test("POST /posts/:id/publish атомарно переводить пост у queued і захищає від конкурентного дублювання", async () => {
		const created = await request(app)
			.post("/posts")
			.send({ title: "Атомарний пост", content: "Тест Race Condition" });
		const postId = created.body.id;

		const [first, second] = await Promise.all([
			request(app).post(`/posts/${postId}/publish`),
			request(app).post(`/posts/${postId}/publish`),
		]);

		expect(first.status).toBe(200);
		expect(second.status).toBe(200);

		const messages = [first.body.message, second.body.message];
		expect(messages).toContain("Пост прийнято до публікації (в черзі)");
		expect(messages).toContain(
			"Пост вже опубліковано або знаходиться в обробці",
		);

		const sql = getDb();
		const rows = await sql`SELECT status FROM posts WHERE id = ${postId}`;
		expect(rows[0].status).toBe("queued");
	});
});
