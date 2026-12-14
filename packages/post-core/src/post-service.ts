import type {
	CreateDraftInput,
	FeedOptions,
	Post,
	PostId,
	PostService,
	PostServiceDeps,
	PostWithAuthor,
	PublishResult,
} from "./types";

export const DEFAULT_FEED_LIMIT = 20;
export const MAX_FEED_LIMIT = 100;
export const DEFAULT_FEED_OFFSET = 0;
export const DEFAULT_USER_ID = 1;

function assertDependencies(deps: PostServiceDeps): void {
	if (!deps || typeof deps !== "object") {
		throw new TypeError("PostService вимагає обʼєкт залежностей (DI)");
	}
	if (!deps.postRepository) {
		throw new TypeError("DI: відсутня залежність postRepository");
	}
	if (!deps.eventBus) {
		throw new TypeError("DI: відсутня залежність eventBus");
	}
	if (!deps.logger) {
		throw new TypeError("DI: відсутня залежність logger");
	}
	if (!deps.contextProvider) {
		throw new TypeError("DI: відсутня залежність contextProvider");
	}
}

export function createPostService(deps: PostServiceDeps): PostService {
	assertDependencies(deps);

	const { postRepository, eventBus, logger, contextProvider, config } = deps;
	const defaultLimit = config?.defaultFeedLimit ?? DEFAULT_FEED_LIMIT;
	const maxLimit = config?.maxFeedLimit ?? MAX_FEED_LIMIT;
	const defaultOffset = config?.defaultFeedOffset ?? DEFAULT_FEED_OFFSET;
	const defaultUserId = config?.defaultUserId ?? DEFAULT_USER_ID;

	return {
		async createDraft(data: CreateDraftInput): Promise<Post> {
			logger.info(`Запит на створення чернетки: ${String(data?.title)}`);

			if (!data?.title || typeof data.title !== "string") {
				throw new Error(
					"ValidationError: Поле title є обовʼязковим і має бути рядком",
				);
			}
			if (!data.content || typeof data.content !== "string") {
				throw new Error("ValidationError: Поле content є обовʼязковим");
			}

			const ctx = contextProvider.getContext();
			const userId = ctx?.userId ?? defaultUserId;

			logger.info(
				`Користувач [${userId}] пройшов валідацію. Звернення до БД...`,
			);

			return postRepository.create({
				title: data.title,
				content: data.content,
				userId,
			});
		},

		async getFeed(options: FeedOptions = {}): Promise<PostWithAuthor[]> {
			logger.info("Запит на отримання стрічки постів");

			const rawLimit = options?.limit;
			const rawOffset = options?.offset;

			let limit = defaultLimit;
			if (rawLimit !== undefined && rawLimit !== "") {
				if (!/^[1-9]\d*$/.test(String(rawLimit))) {
					throw new Error(
						"ValidationError: Параметр limit має бути додатним цілим числом",
					);
				}
				limit = Math.min(Number(rawLimit), maxLimit);
			}

			let offset = defaultOffset;
			if (rawOffset !== undefined && rawOffset !== "") {
				if (!/^(0|[1-9]\d*)$/.test(String(rawOffset))) {
					throw new Error(
						"ValidationError: Параметр offset має бути невідʼємним цілим числом",
					);
				}
				offset = Number(rawOffset);
			}

			return postRepository.findAll({ limit, offset });
		},

		async publishPost(id: PostId): Promise<PublishResult> {
			logger.info(`Запит на публікацію поста з ID: ${id}`);

			if (!/^[1-9]\d*$/.test(String(id))) {
				throw new Error("ValidationError: Некоректний ID поста");
			}

			const postId = Number(id);
			const updatedPost = await postRepository.markAsQueued(postId);

			if (!updatedPost) {
				const existingPost = await postRepository.findById(postId);
				if (!existingPost) {
					throw new Error("NotFoundError: Пост не знайдено");
				}

				logger.info(
					`Пост з ID: ${postId} вже в черзі або опубліковано. Ідемпотентна відмова.`,
				);
				return {
					message: "Пост вже опубліковано або знаходиться в обробці",
					id: postId,
				};
			}

			const ctx = contextProvider.getContext();
			const traceId = ctx?.traceId ?? "UNKNOWN";
			const userId = ctx?.userId ?? "UNKNOWN";

			eventBus.emit("POST_PUBLISHED", { id: postId, traceId, userId });

			return { message: "Пост прийнято до публікації (в черзі)", id: postId };
		},
	};
}
