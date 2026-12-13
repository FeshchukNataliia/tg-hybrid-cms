CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_posts_status ON posts (status);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_posts_created_at ON posts (created_at DESC);