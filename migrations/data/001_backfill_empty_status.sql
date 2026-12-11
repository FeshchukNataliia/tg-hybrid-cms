UPDATE posts
SET status = 'draft'
WHERE status IS NULL;