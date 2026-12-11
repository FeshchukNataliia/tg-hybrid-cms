const request = require("supertest");
const app = require("../../src/app");

describe("Smoke Test", () => {
	test("API is running and GET /version returns 200", async () => {
		const response = await request(app).get("/version");

		expect(response.status).toBe(200);
		expect(response.body.status).toBe("ok");
		expect(response.body.version).toBe("1.0.0");
	});

	test("GET /version повертає SHA коміту з RENDER_GIT_COMMIT, якщо змінна задана", async () => {
		const prevCommit = process.env.RENDER_GIT_COMMIT;
		process.env.RENDER_GIT_COMMIT = "abc1234def5678";

		try {
			const response = await request(app).get("/version");
			expect(response.status).toBe(200);
			expect(response.body).toEqual({
				version: "abc1234def5678",
				status: "ok",
			});
		} finally {
			if (prevCommit === undefined) {
				delete process.env.RENDER_GIT_COMMIT;
			} else {
				process.env.RENDER_GIT_COMMIT = prevCommit;
			}
		}
	});
});
