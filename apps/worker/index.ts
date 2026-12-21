import postgres from "postgres";
import { setTimeout as wait } from "node:timers/promises";
import { config } from "../../packages/contracts/index.ts";
import { drain } from "../../packages/db/index.ts";
const sql = postgres(config().DATABASE_URL);
for (;;) {
	const ids = await drain(sql, new Date());
	if (ids.length) console.log("Delivered", ids);
	await wait(1000);
}
