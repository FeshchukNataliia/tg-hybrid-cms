const postService = require("../../src/services/post.service");
const postRepository = require("../../src/repositories/post.repository");
const eventBus = require("../../src/utils/eventBus");
const logger = require("../../src/utils/logger");
const { asyncLocalStorage } = require("../../src/utils/context");

describe("PostService (Unit)", () => {
	beforeEach(() => {
		jest.spyOn(logger, "info").mockImplementation(() => {});
		jest.spyOn(logger, "error").mockImplementation(() => {});
	});

	describe("createDraft", () => {
		test("викидає ValidationError, якщо title відсутній", async () => {
			await expect(
				postService.createDraft({ content: "Текстовий контент" }),
			).rejects.toThrow("ValidationError");
		});

		test("викидає ValidationError, якщо title не є рядком", async () => {
			await expect(
				postService.createDraft({ title: 12345, content: "Текстовий контент" }),
			).rejects.toThrow("ValidationError");
		});

		test("викидає ValidationError, якщо content відсутній", async () => {
			await expect(
				postService.createDraft({ title: "Заголовок" }),
			).rejects.toThrow("ValidationError");
		});

		test("створює чернетку з userId із AsyncLocalStorage", async () => {
			const createdPost = {
				id: 1,
				title: "Новина",
				content: "Текст поста",
				user_id: 42,
				status: "draft",
			};
			const createSpy = jest
				.spyOn(postRepository, "create")
				.mockResolvedValue(createdPost);

			const store = new Map([
				["userId", 42],
				["traceId", "trace-draft-1"],
			]);

			const result = await asyncLocalStorage.run(store, () =>
				postService.createDraft({ title: "Новина", content: "Текст поста" }),
			);

			expect(createSpy).toHaveBeenCalledWith({
				title: "Новина",
				content: "Текст поста",
				userId: 42,
			});
			expect(result).toEqual(createdPost);
		});

		test("використовує дефолтний userId = 1, якщо контекст відсутній", async () => {
			const createdPost = {
				id: 2,
				title: "Без контексту",
				content: "Контент",
				user_id: 1,
				status: "draft",
			};
			const createSpy = jest
				.spyOn(postRepository, "create")
				.mockResolvedValue(createdPost);

			const result = await postService.createDraft({
				title: "Без контексту",
				content: "Контент",
			});

			expect(createSpy).toHaveBeenCalledWith({
				title: "Без контексту",
				content: "Контент",
				userId: 1,
			});
			expect(result).toEqual(createdPost);
		});
	});

	describe("getFeed", () => {
		test("повертає стрічку постів із репозиторію", async () => {
			const feed = [
				{ id: 1, title: "Пост 1", author_name: "test_author" },
				{ id: 2, title: "Пост 2", author_name: "test_author" },
			];
			const findAllSpy = jest
				.spyOn(postRepository, "findAll")
				.mockResolvedValue(feed);

			const result = await postService.getFeed();

			expect(findAllSpy).toHaveBeenCalledTimes(1);
			expect(result).toEqual(feed);
		});
	});

	describe("publishPost", () => {
		test("викидає ValidationError для нечислового ID", async () => {
			await expect(postService.publishPost("abc")).rejects.toThrow(
				"ValidationError",
			);
		});

		test("викидає ValidationError для від'ємного ID", async () => {
			await expect(postService.publishPost(-5)).rejects.toThrow(
				"ValidationError",
			);
		});

		test.each(["", "   ", null, undefined, "1.5", "1abc", "01"])(
			"викидає ValidationError для некоректного граничного ID (%p)",
			async (invalidId) => {
				const markSpy = jest.spyOn(postRepository, "markAsQueued");
				await expect(postService.publishPost(invalidId)).rejects.toThrow(
					"ValidationError",
				);
				expect(markSpy).not.toHaveBeenCalled();
			},
		);

		test("викидає ValidationError для граничного значення ID = 0", async () => {
			await expect(postService.publishPost(0)).rejects.toThrow(
				"ValidationError",
			);
			await expect(postService.publishPost("0")).rejects.toThrow(
				"ValidationError",
			);
		});

		test("викидає NotFoundError, якщо пост не існує", async () => {
			jest.spyOn(postRepository, "markAsQueued").mockResolvedValue(undefined);
			jest.spyOn(postRepository, "findById").mockResolvedValue(undefined);

			await expect(postService.publishPost(999)).rejects.toThrow(
				"NotFoundError",
			);
		});

		test("повертає ідемпотентну відмову без еміту події, якщо пост уже в обробці або опубліковано", async () => {
			jest.spyOn(postRepository, "markAsQueued").mockResolvedValue(undefined);
			jest
				.spyOn(postRepository, "findById")
				.mockResolvedValue({ id: 5, status: "published" });
			const emitSpy = jest.spyOn(eventBus, "emit");

			const result = await postService.publishPost(5);

			expect(emitSpy).not.toHaveBeenCalled();
			expect(result).toEqual({
				message: "Пост вже опубліковано або знаходиться в обробці",
				id: 5,
			});
		});

		test("переводить чернетку в чергу та емітить POST_PUBLISHED із контекстом", async () => {
			jest
				.spyOn(postRepository, "markAsQueued")
				.mockResolvedValue({ id: 7, status: "queued" });
			const emitSpy = jest
				.spyOn(eventBus, "emit")
				.mockImplementation(() => true);

			const store = new Map([
				["traceId", "trace-pub-7"],
				["userId", 15],
			]);

			const result = await asyncLocalStorage.run(store, () =>
				postService.publishPost(7),
			);

			expect(emitSpy).toHaveBeenCalledWith("POST_PUBLISHED", {
				id: 7,
				traceId: "trace-pub-7",
				userId: 15,
			});
			expect(result).toEqual({
				message: "Пост прийнято до публікації (в черзі)",
				id: 7,
			});
		});

		test("емітить POST_PUBLISHED із UNKNOWN, якщо контекст відсутній", async () => {
			jest
				.spyOn(postRepository, "markAsQueued")
				.mockResolvedValue({ id: 8, status: "queued" });
			const emitSpy = jest
				.spyOn(eventBus, "emit")
				.mockImplementation(() => true);

			const result = await postService.publishPost(8);

			expect(emitSpy).toHaveBeenCalledWith("POST_PUBLISHED", {
				id: 8,
				traceId: "UNKNOWN",
				userId: "UNKNOWN",
			});
			expect(result).toEqual({
				message: "Пост прийнято до публікації (в черзі)",
				id: 8,
			});
		});
	});
});
