process.env.NODE_ENV = "test";

if (
	process.env.DATABASE_URL &&
	/\/hybrid_cms(\?|$)/.test(process.env.DATABASE_URL)
) {
	throw new Error(
		"ЗАБЛОКОВАНО: тести не можуть працювати з робочою БД hybrid_cms. Запускайте через make test (ізольована hybrid_cms_test).",
	);
}
