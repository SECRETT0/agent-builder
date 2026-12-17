// Re-create the example connection and agent if they were deleted. Existing data is untouched.
import path from "node:path";
import { openDb } from "../src/lib/db";
import { seed } from "../src/lib/seed";

const db = openDb(path.join(process.cwd(), "data", "agent-builder.db"));
seed(db);
console.log("Seeded: filesystem connection (./sandbox) and the Page Summarizer agent.");
