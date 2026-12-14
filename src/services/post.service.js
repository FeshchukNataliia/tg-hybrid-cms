// src/services/post.service.js — Composition Root для @tg-cms/post-core
const { createPostService } = require("@tg-cms/post-core");
const postRepository = require("../repositories/post.repository");
const { asyncLocalStorage } = require("../utils/context");
const eventBus = require("../utils/eventBus");
const logger = require("../utils/logger");

const contextProvider = {
	getContext() {
		const store = asyncLocalStorage.getStore();
		if (!store) return undefined;
		return {
			userId: store.get("userId"),
			traceId: store.get("traceId"),
		};
	},
};

module.exports = createPostService({
	postRepository,
	eventBus,
	logger,
	contextProvider,
});
