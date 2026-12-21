import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import postgres from "postgres";
import { config, locks, requireDemo } from "../packages/contracts/index.ts";
import { drain, localOnly, migrate, seed } from "../packages/db/index.ts";
import { FakeClock } from "../packages/test-support/index.ts";
const settings = config();
requireDemo(settings, "setup");
const admin = postgres(settings.DATABASE_URL);
const database = `bowton_test_${process.pid}`;
const sql = postgres(settings.DATABASE_URL, { database, onnotice: () => {} });
let created = false;
before(async () => {
	await admin.begin(localOnly);
	await admin`create database ${admin(database)}`;
	created = true;
	await sql.begin(async (tx) => {
		await migrate(tx);
		await migrate(tx);
		await seed(tx);
		await seed(tx);
	});
});
after(async () => {
	await sql.end();
	try {
		if (created) await admin`drop database ${admin(database)}`;
	} finally {
		await admin.end();
	}
});
test("demo-reset-guards", async () => {
	await assert.rejects(
		sql.begin((tx) => seed(tx, true)),
		/DEMO_RESET_REFUSED/,
	);
	assert.equal((await sql`select * from user_roles`).length, 4);
	assert.equal(
		(
			await sql`select id from neighborhoods where st_contains(boundary,centroid)`
		).length,
		2,
	);
});
test("deployment-guards", async () => {
	const prod = { ...process.env, APP_ENV: "production" };
	await sql`insert into feature_flags values ('weather',true)`;
	for (const key of locks) {
		assert.throws(
			() => config({ ...prod, [key]: "true" }),
			/FEATURE_LOCKED_BY_DEPLOYMENT/,
		);
		await assert.rejects(sql`insert into feature_flags values (${key},true)`, {
			code: "23514",
		});
	}
	for (const action of ["storm", "advance", "role", "reset"])
		assert.throws(
			() => requireDemo(config(prod), action),
			/FEATURE_LOCKED_BY_DEPLOYMENT/,
		);
});
test("outbox", async () => {
	const clock = new FakeClock();
	await sql`insert into outbox_events(id,kind,due_at) values('later','demo.seed',${new Date(+clock.now() + 1)})`;
	assert.deepEqual(await drain(sql, clock.now()), ["foundation"]);
	await sql`update outbox_events set delivered_at=null`;
	await Promise.all([drain(sql, clock.now()), drain(sql, clock.now())]);
	assert.equal((await sql`select * from audit_logs`).length, 1);
	await assert.rejects(sql`delete from audit_logs`, /append only/);
	clock.advance(1);
	assert.deepEqual(await drain(sql, clock.now()), ["later"]);
});
