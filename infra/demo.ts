import postgres from "postgres";
import { lock } from "../apps/api/payments.ts";
import { replay } from "../apps/api/weather.ts";
import { config, requireDemo } from "../packages/contracts/index.ts";
import { localOnly, migrate, seed } from "../packages/db/index.ts";
import { tour } from "./tour.ts";

const settings = config();
const action = process.argv[2];
requireDemo(settings, action === "preflight" ? "setup" : action);
if (action !== "preflight") {
	const sql = postgres(settings.DATABASE_URL, { max: 1 });
	try {
		await sql.begin(async (tx) => {
			await localOnly(tx);
			if (action === "tour") {
				await lock(tx);
				await tour(tx);
				return;
			}
			if (action === "setup") await migrate(tx);
			if (action === "setup" || action === "reset")
				await seed(tx, action === "reset");
			else if (action === "storm") {
				await lock(tx);
				await replay(tx, "Solterra Demo", "snowfall", "exact", {
					now: new Date(),
					safe: true,
				});
				console.log(
					"Replayed 12 hourly station observations for approved snowfall rules.",
				);
			} else console.log(action, "is a Sprint 0 stub");
		});
	} finally {
		await sql.end();
	}
}
