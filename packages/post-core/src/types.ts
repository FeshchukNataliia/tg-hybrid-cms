export type PostStatus = "draft" | "queued" | "published" | "failed";
export type PostId = number | string;

export interface Post {
	id: number;
	user_id: number;
	title: string;
	content: string;
	status: PostStatus;
	created_at?: Date | string;
}

export interface PostWithAuthor extends Post {
	author_name: string | null;
}

export interface CreateDraftInput {
	title?: unknown;
	content?: unknown;
}

export interface CreatePostRecordInput {
	title: string;
	content: string;
	userId: number | string;
}

export interface FeedOptions {
	limit?: number | string;
	offset?: number | string;
}

export interface ResolvedFeedOptions {
	limit: number;
	offset: number;
}

export interface PublishResult {
	message: string;
	id: number;
}

export interface PostPublishedEvent {
	id: number;
	traceId: string;
	userId: number | string;
}

export interface RequestContext {
	traceId?: string;
	userId?: number | string;
}

export interface PostRepositoryPort {
	create(data: CreatePostRecordInput): Promise<Post>;
	findAll(options: ResolvedFeedOptions): Promise<PostWithAuthor[]>;
	findById(id: number): Promise<Post | undefined>;
	markAsQueued(id: number): Promise<Post | undefined>;
}

export interface EventBusPort {
	emit(event: "POST_PUBLISHED", payload: PostPublishedEvent): void;
}

export interface LoggerPort {
	info(message: string): void;
}

export interface ContextProviderPort {
	getContext(): RequestContext | undefined;
}

export interface PostServiceConfig {
	defaultFeedLimit?: number;
	maxFeedLimit?: number;
	defaultFeedOffset?: number;
	defaultUserId?: number;
}

export interface PostServiceDeps {
	postRepository: PostRepositoryPort;
	eventBus: EventBusPort;
	logger: LoggerPort;
	contextProvider: ContextProviderPort;
	config?: PostServiceConfig;
}

export interface PostService {
	createDraft(data: CreateDraftInput): Promise<Post>;
	getFeed(options?: FeedOptions): Promise<PostWithAuthor[]>;
	publishPost(id: PostId): Promise<PublishResult>;
}
