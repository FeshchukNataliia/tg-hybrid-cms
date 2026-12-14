const fs = require("node:fs");
const path = require("node:path");
const {
	createPostService,
	DEFAULT_FEED_LIMIT,
	MAX_FEED_LIMIT,
} = require("@tg-cms/post-core");

function createMockDeps(overrides = {}) {
	return {
		postRepository: {
			create: jest.fn(),
			findAll: jest.fn(),
			findById: jest.fn(),
			markAsQueued: jest.fn(),
		},
		eventBus: {
			emit: jest.fn(),
		},
		logger: {
			info: jest.fn(),
		},
		contextProvider: {
			getContext: jest.fn().mockReturnValue({ userId: 7, traceId: "trace-di" }),
		},
		...overrides,
	};
}

describe("@tg-cms/post-core (Pure DI & Isolation)", () => {
	test("викидає TypeError, якщо не передати обовʼязкові залежності DI", () => {
		expect(() => createPostService()).toThrow(TypeError);
		expect(() => createPostService({})).toThrow(/postRepository/);

		const deps = createMockDeps();
		expect(() => createPostService({ ...deps, eventBus: undefined })).toThrow(
			/eventBus/,
		);
		expect(() => createPostService({ ...deps, logger: undefined })).toThrow(
			/logger/,
		);
		expect(() =>
			createPostService({ ...deps, contextProvider: undefined }),
		).toThrow(/contextProvider/);
	});

	test("getFeed застосовує дефолтні limit=20 і offset=0", async () => {
		const deps = createMockDeps();
		deps.postRepository.findAll.mockResolvedValue([]);
		const service = createPostService(deps);

		await service.getFeed();

		expect(deps.postRepository.findAll).toHaveBeenCalledWith({
			limit: DEFAULT_FEED_LIMIT,
			offset: 0,
		});
	});

	test("getFeed жорстко обмежує завеликий limit до MAX_FEED_LIMIT (захист від боттлнеку)", async () => {
		const deps = createMockDeps();
		deps.postRepository.findAll.mockResolvedValue([]);
		const service = createPostService(deps);

		await service.getFeed({ limit: "25000", offset: "40" });

		expect(deps.postRepository.findAll).toHaveBeenCalledWith({
			limit: MAX_FEED_LIMIT,
			offset: 40,
		});
	});

	test.each(["0", "-5", "abc", "1.5"])(
		"getFeed відхиляє некоректний limit (%s)",
		async (badLimit) => {
			const service = createPostService(createMockDeps());
			await expect(service.getFeed({ limit: badLimit })).rejects.toThrow(
				/ValidationError.*limit/,
			);
		},
	);

	test.each(["-1", "abc", "2.5"])(
		"getFeed відхиляє некоректний offset (%s)",
		async (badOffset) => {
			const service = createPostService(createMockDeps());
			await expect(service.getFeed({ offset: badOffset })).rejects.toThrow(
				/ValidationError.*offset/,
			);
		},
	);

	test("createDraft та publishPost працюють виключно через інжектовані порти", async () => {
		const deps = createMockDeps();
		deps.postRepository.create.mockResolvedValue({
			id: 10,
			user_id: 7,
			title: "DI Post",
			content: "Clean contract",
			status: "draft",
		});
		deps.postRepository.markAsQueued.mockResolvedValue({
			id: 10,
			status: "queued",
		});

		const service = createPostService(deps);

		const created = await service.createDraft({
			title: "DI Post",
			content: "Clean contract",
		});
		expect(created.id).toBe(10);
		expect(deps.postRepository.create).toHaveBeenCalledWith({
			title: "DI Post",
			content: "Clean contract",
			userId: 7,
		});

		const published = await service.publishPost(10);
		expect(published.id).toBe(10);
		expect(deps.eventBus.emit).toHaveBeenCalledWith("POST_PUBLISHED", {
			id: 10,
			traceId: "trace-di",
			userId: 7,
		});
	});

	test("publishPost нормалізує рядковий та числовий ID до number у відповіді та події POST_PUBLISHED", async () => {
		const deps = createMockDeps();
		deps.postRepository.markAsQueued.mockResolvedValue({
			id: 42,
			status: "queued",
		});
		const service = createPostService(deps);

		const fromString = await service.publishPost("42");
		const fromNumber = await service.publishPost(42);

		expect(fromString).toEqual(fromNumber);
		expect(fromString.id).toBe(42);
		expect(deps.postRepository.markAsQueued).toHaveBeenNthCalledWith(1, 42);
		expect(deps.postRepository.markAsQueued).toHaveBeenNthCalledWith(2, 42);
		expect(deps.eventBus.emit).toHaveBeenNthCalledWith(1, "POST_PUBLISHED", {
			id: 42,
			traceId: "trace-di",
			userId: 7,
		});
		expect(deps.eventBus.emit).toHaveBeenNthCalledWith(2, "POST_PUBLISHED", {
			id: 42,
			traceId: "trace-di",
			userId: 7,
		});
	});

	test("архітектурна ізоляція: пакет не містить імпортів БД, Express чи src/", () => {
		const srcDir = path.resolve(process.cwd(), "packages/post-core/src");
		const files = fs.readdirSync(srcDir).filter((name) => name.endsWith(".ts"));

		expect(files.length).toBeGreaterThan(0);

		const forbiddenPatterns = [
			/["']postgres["']/,
			/["']express["']/,
			/["']node:async_hooks["']/,
			/["']\.\.\/.*src\//,
		];

		for (const file of files) {
			const content = fs.readFileSync(path.join(srcDir, file), "utf8");
			for (const pattern of forbiddenPatterns) {
				expect(content).not.toMatch(pattern);
			}
		}

		const pkg = JSON.parse(
			fs.readFileSync(
				path.resolve(process.cwd(), "packages/post-core/package.json"),
				"utf8",
			),
		);
		expect(pkg.dependencies).toEqual({});
	});
});
