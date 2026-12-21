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
	assert.equal((await sql`select * from user_roles`).length, 5);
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

import { buildApi } from "../apps/api/server.ts";
const origin = "http://localhost:3000";
test("identity HTTP protections, session revocation and RBAC", async (t) => {
	const api = await buildApi(sql, settings);
	t.after(() => api.close());
	const login = {
		user: "demo-HOMEOWNER",
		role: "HOMEOWNER",
		password: "fictional-homeowner",
	};
	const post = (url: string, payload: object, cookie = "") =>
		api.inject({
			method: "POST",
			url: `/api/${url}`,
			payload,
			headers: { origin, cookie, "idempotency-key": crypto.randomUUID() },
		});
	const [user] =
		await sql`select password_hash from users where id='demo-HOMEOWNER'`;
	assert.match(user.password_hash, /^\$argon2id\$/);
	assert.equal(
		(await api.inject({ method: "POST", url: "/api/login", payload: login }))
			.statusCode,
		403,
	);
	assert.equal(
		(
			await api.inject({
				method: "POST",
				url: "/api/login",
				payload: "text",
				headers: { origin, "content-type": "text/plain" },
			})
		).statusCode,
		415,
	);
	assert.equal(
		(await post("login", { ...login, password: "x".repeat(5000) })).statusCode,
		413,
	);
	assert.equal(
		(await post("login", { ...login, password: "invalid" })).statusCode,
		401,
	);
	assert.equal(
		(await post("login", { ...login, role: "ADMIN" })).statusCode,
		403,
	);
	const first = await post("login", login);
	assert.equal(first.statusCode, 200, first.body);
	const raw = String(first.headers["set-cookie"]);
	for (const flag of ["HttpOnly", "Secure", "SameSite=Strict"])
		assert.ok(raw.includes(flag));
	const cookie = raw.split(";")[0];
	const second = String(
		(await post("login", login)).headers["set-cookie"],
	).split(";")[0];
	assert.equal((await post("role", { role: "ADMIN" }, cookie)).statusCode, 403);
	assert.equal(
		(await post("role", { role: "GUARDIAN" }, cookie)).statusCode,
		200,
	);
	assert.equal((await post("logout", { all: true }, cookie)).statusCode, 200);
	for (const session of [cookie, second])
		assert.equal(
			(await api.inject({ url: "/api/me", headers: { cookie: session } }))
				.statusCode,
			401,
		);
	for (let i = 0; i < 10; i++)
		await post("login", { ...login, password: "invalid" });
	assert.equal((await post("login", login)).statusCode, 429);
	const prod = await buildApi(sql, { ...settings, APP_ENV: "production" });
	t.after(() => prod.close());
	assert.equal(
		(
			await prod.inject({
				method: "POST",
				url: "/api/demo",
				headers: { origin },
				payload: { role: "ADMIN" },
			})
		).statusCode,
		403,
	);
});

test("guardian code safety, consent races and scoped verification", async (t) => {
	const api = await buildApi(sql, settings);
	t.after(() => api.close());
	const post = (url: string, payload: object, cookie = "") =>
		api.inject({
			method: "POST",
			url: `/api/${url}`,
			payload,
			headers: { origin, cookie, "idempotency-key": crypto.randomUUID() },
		});
	const session = async (role: string) =>
		String((await post("demo", { role })).headers["set-cookie"]).split(";")[0];
	const worker = await session("WORKER"),
		guardian = await session("GUARDIAN"),
		owner = await session("HOMEOWNER"),
		adminCookie = await session("ADMIN");
	const cmd = (cookie: string, payload: object) =>
		post("command", payload, cookie);
	const get = (cookie: string) =>
		api.inject({ url: "/api/me", headers: { cookie } });
	const child = "demo-WORKER";
	const issue = async () => {
		const result = await cmd(worker, { action: "code" });
		assert.equal(result.statusCode, 200, result.body);
		return result.json().code;
	};
	const link = (code: string, cookie = guardian) =>
		cmd(cookie, { action: "link", child, code, confirmed: true });
	const request = {
		method: "POST" as const,
		url: "/api/command",
		headers: { origin, cookie: worker, "idempotency-key": crypto.randomUUID() },
		payload: { action: "code" },
	};
	assert.equal((await api.inject(request)).statusCode, 200);
	assert.equal((await api.inject(request)).statusCode, 409);
	const expired = await issue();
	await sql`update guardian_codes set expires_at=now()-interval '1 second'`;
	assert.equal((await link(expired)).statusCode, 403);
	const locked = await issue();
	for (let n = 0; n < 5; n++)
		assert.equal(
			(await link(locked === "00000000" ? "11111111" : "00000000")).statusCode,
			403,
		);
	assert.equal((await link(locked)).statusCode, 403);
	const code = await issue();
	await sql`update users set adult_verified=false where id='demo-GUARDIAN'`;
	assert.equal((await link(code)).statusCode, 403);
	await sql`update users set adult_verified=true where id='demo-GUARDIAN'`;
	assert.equal((await link(code)).statusCode, 200);
	const other = await session("HOMEOWNER");
	await post("role", { role: "GUARDIAN" }, other);
	assert.equal((await link(code, other)).statusCode, 403);
	assert.equal((await link(await issue(), other)).statusCode, 200);
	const consent = { action: "consent", child, grant: true, version: 2 };
	assert.equal((await cmd(other, consent)).statusCode, 403);
	const results = await Promise.all([
		cmd(guardian, consent),
		cmd(guardian, consent),
	]);
	assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409]);
	assert.deepEqual((await get(owner)).json().workers, [
		{ alias: "Fictional WORKER" },
	]);
	assert.equal(
		(await cmd(other, { ...consent, grant: false, version: 3 })).statusCode,
		200,
	);
	assert.deepEqual((await get(owner)).json().workers, []);
	assert.equal((await sql`select * from guardian_consent_history`).length, 4);
	await assert.rejects(
		sql`delete from guardian_consent_history`,
		/append only/,
	);
	assert.equal(
		(await sql`select * from outbox_events where kind='consent.revoked'`)
			.length,
		1,
	);
	const policy = {
		child,
		action: "policy",
		version: 4,
		weeklyHours: 3,
		curfewHour: 17,
	};
	assert.equal((await cmd(guardian, policy)).statusCode, 200);
	assert.equal((await get(guardian)).json().children[0].weekly_hours, 3);
	assert.equal(
		(
			await cmd(guardian, {
				child,
				version: 5,
				action: "designate",
				guardian: "demo-HOMEOWNER",
			})
		).statusCode,
		200,
	);
	assert.equal(
		(await cmd(guardian, { ...consent, version: 6 })).statusCode,
		403,
	);
	for (const approve of [false, true]) {
		const request = (
			await cmd(worker, { action: "verify", point: "east" })
		).json().id;
		const review = { action: "review", request, approve };
		assert.equal((await cmd(owner, review)).statusCode, 403);
		assert.equal((await cmd(adminCookie, review)).statusCode, 200);
		assert.equal((await cmd(adminCookie, review)).statusCode, 409);
	}
	assert.ok(
		(await get(worker))
			.json()
			.memberships.some(
				(m: { neighborhood: string }) => m.neighborhood === "Maple Grove Demo",
			),
	);
	assert.equal(
		(
			await cmd(adminCookie, {
				action: "suspend",
				user: child,
				neighborhood: "Solterra Demo",
			})
		).statusCode,
		200,
	);
	assert.equal((await get(worker)).statusCode, 401);
});
