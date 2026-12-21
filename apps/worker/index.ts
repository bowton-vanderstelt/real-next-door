import { deliver } from "../../packages/db/alerts.ts";
import { expireHolds } from "../api/job-data.ts";
import postgres from "postgres";
import { setTimeout as wait } from "node:timers/promises";
import { config } from "../../packages/contracts/index.ts";
import { drain } from "../../packages/db/index.ts";
const sql = postgres(config().DATABASE_URL);
for (;;) {
	try {
		await sql.begin((tx) => expireHolds(tx, new Date()));
		const ids = await drain(sql, new Date());
		if (ids.length) console.log("Delivered", ids);
		await deliver(sql, new Date());
	} catch (error) {
		console.error(
			"Worker cycle failed. Retrying.",
			error instanceof Error ? error.name : "Unknown",
		);
	}
	await wait(1000);
}
