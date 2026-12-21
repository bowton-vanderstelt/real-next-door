import { runSchedule, timing } from "../api/dispatch.ts";
import { reconcile } from "../api/reconciliation.ts";
import { deliver } from "../../packages/db/alerts.ts";
import { runDeadlines } from "../api/deadlines.ts";
import { recoverPayments } from "../api/payments.ts";
import postgres from "postgres";
import { setTimeout as wait } from "node:timers/promises";
import { config } from "../../packages/contracts/index.ts";
import { drain } from "../../packages/db/index.ts";
const sql = postgres(config().DATABASE_URL);
for (;;) {
	try {
		await runDeadlines(sql, () => new Date());
		await runSchedule(sql, new Date());
		await recoverPayments(sql, new Date());
		await reconcile(sql);
		const ids = await drain(sql, new Date());
		if (ids.length) console.log("Delivered", ids);
		const now = new Date();
		const visitTime =
			process.env.VISIT_TEST_DAYTIME === "true"
				? await sql.begin(async (tx) => (await timing(tx, now, true)).now)
				: now;
		await deliver(sql, now, visitTime);
	} catch (error) {
		console.error(
			"Worker cycle failed. Retrying.",
			error instanceof Error ? error.name : "Unknown",
		);
	}
	await wait(1000);
}
