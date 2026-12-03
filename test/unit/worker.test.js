const eventBus = require("../../src/utils/eventBus");
const postRepository = require("../../src/repositories/post.repository");
const logger = require("../../src/utils/logger");

require("../../src/worker");

describe("Background Worker (Unit)", () => {
	let errorLogSpy;

	beforeEach(() => {
		jest.useFakeTimers();
		jest.spyOn(logger, "info").mockImplementation(() => {});
		errorLogSpy = jest.spyOn(logger, "error").mockImplementation(() => {});
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	test("оновлює статус поста на published при успішній фоновій обробці", async () => {
		const updateSpy = jest
			.spyOn(postRepository, "updateStatus")
			.mockResolvedValue({ id: 10, status: "published" });

		eventBus.emit("POST_PUBLISHED", {
			id: 10,
			traceId: "worker-trace-ok",
			userId: 1,
		});

		await jest.advanceTimersByTimeAsync(1100);

		expect(updateSpy).toHaveBeenCalledTimes(1);
		expect(updateSpy).toHaveBeenCalledWith(10, "published");
	});

	test("переводить пост у статус failed і логує помилку, якщо публікація впала", async () => {
		const dbError = new Error("Simulated Telegram/DB failure");
		const updateSpy = jest
			.spyOn(postRepository, "updateStatus")
			.mockRejectedValueOnce(dbError)
			.mockResolvedValueOnce({ id: 11, status: "failed" });

		eventBus.emit("POST_PUBLISHED", {
			id: 11,
			traceId: "worker-trace-fail",
			userId: 1,
		});

		await jest.advanceTimersByTimeAsync(1100);

		expect(updateSpy).toHaveBeenNthCalledWith(1, 11, "published");
		expect(updateSpy).toHaveBeenNthCalledWith(2, 11, "failed");
		expect(errorLogSpy).toHaveBeenCalled();
	});
});
