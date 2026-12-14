// src/services/post.service.js
const eventBus = require("../utils/eventBus");
const postRepository = require("../repositories/post.repository");
const logger = require("../utils/logger"); // Наш логер
const { asyncLocalStorage } = require("../utils/context"); // Контекст
const DEFAULT_FEED_LIMIT = 20;
const MAX_FEED_LIMIT = 100;
const DEFAULT_FEED_OFFSET = 0;

class PostService {
	async createDraft(data) {
		logger.info(`Запит на створення чернетки: ${data.title}`);

		if (!data.title || typeof data.title !== "string") {
			throw new Error(
				"ValidationError: Поле title є обовʼязковим і має бути рядком",
			);
		}
		if (!data.content) {
			throw new Error("ValidationError: Поле content є обовʼязковим");
		}

		// Дістаємо userId з контексту, без передачі через аргументи роута!
		const store = asyncLocalStorage.getStore();
		const userId = store ? store.get("userId") : 1;

		logger.info(`Користувач [${userId}] пройшов валідацію. Звернення до БД...`);

		return postRepository.create({
			title: data.title,
			content: data.content,
			userId: userId,
		});
	}

	async getFeed(options = {}) {
		logger.info("Запит на отримання стрічки постів");

		const rawLimit = options?.limit;
		const rawOffset = options?.offset;

		let limit = DEFAULT_FEED_LIMIT;
		if (rawLimit !== undefined && rawLimit !== "") {
			if (!/^[1-9]\d*$/.test(String(rawLimit))) {
				throw new Error(
					"ValidationError: Параметр limit має бути додатним цілим числом",
				);
			}
			limit = Math.min(Number(rawLimit), MAX_FEED_LIMIT);
		}

		let offset = DEFAULT_FEED_OFFSET;
		if (rawOffset !== undefined && rawOffset !== "") {
			if (!/^(0|[1-9]\d*)$/.test(String(rawOffset))) {
				throw new Error(
					"ValidationError: Параметр offset має бути невідʼємним цілим числом",
				);
			}
			offset = Number(rawOffset);
		}

		return postRepository.findAll({ limit, offset });
	}

	async publishPost(id) {
		logger.info(`Запит на публікацію поста з ID: ${id}`);

		// ВАЛІДАЦІЯ: Приймаємо лише додатні цілі числа (захист від 0, дробів, пробілів і нечислових ID)
		if (!/^[1-9]\d*$/.test(String(id))) {
			throw new Error("ValidationError: Некоректний ID поста");
		}

		// АТОМАРНЕ ОНОВЛЕННЯ: База сама гарантує, що тільки один запит пройде успішно
		const updatedPost = await postRepository.markAsQueued(id);

		if (!updatedPost) {
			// Якщо update не пройшов, перевіряємо чи пост взагалі існує
			const existingPost = await postRepository.findById(id);
			if (!existingPost) throw new Error("NotFoundError: Пост не знайдено");

			logger.info(
				`Пост з ID: ${id} вже в черзі або опубліковано. Ідемпотентна відмова.`,
			);
			return { message: "Пост вже опубліковано або знаходиться в обробці", id };
		}

		// Контекст та EventBus (Context Propagation)
		const store = asyncLocalStorage.getStore();
		const traceId = store ? store.get("traceId") : "UNKNOWN";
		const userId = store ? store.get("userId") : "UNKNOWN";

		eventBus.emit("POST_PUBLISHED", { id, traceId, userId });

		return { message: "Пост прийнято до публікації (в черзі)", id };
	}
}
module.exports = new PostService();
