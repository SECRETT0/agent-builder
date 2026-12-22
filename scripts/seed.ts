// Re-create the example connection and agent if they were deleted. Existing data is untouched.
import "./bootstrap";

const { getDb } = await import("../src/lib/db");
const { seed } = await import("../src/lib/seed");
seed(getDb());
console.log(`Seeded the filesystem connection (./sandbox) and the Page Summarizer agent in ${process.cwd()}.`);
