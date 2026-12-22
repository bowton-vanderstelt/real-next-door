import assert from "node:assert/strict";
import { after, before, test } from "node:test";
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
	const restarted = postgres(settings.DATABASE_URL, { database });
	try {
		await Promise.all([drain(restarted, clock.now()), drain(sql, clock.now())]);
	} finally {
		await restarted.end();
	}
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
	assert.match(raw, /^bowton=/);
	assert.doesNotMatch(raw, /; Secure/);
	for (const flag of ["HttpOnly", "SameSite=Strict"])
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
	// Secondary guardian and the unrelated homeowner must be distinct people.
	await sql`insert into user_roles values('demo-ADMIN','HOMEOWNER')`;
	const unrelated = await session("ADMIN");
	await post("role", { role: "HOMEOWNER" }, unrelated);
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
	assert.deepEqual((await get(owner)).json().workers, []);
	assert.deepEqual((await get(unrelated)).json().workers, [
		{ alias: "Fictional WORKER" },
	]);
	assert.equal(
		(await cmd(other, { ...consent, grant: false, version: 3 })).statusCode,
		200,
	);
	assert.deepEqual((await get(owner)).json().workers, []);
	assert.deepEqual((await get(unrelated)).json().workers, []);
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

test("catalog scopes matches and protects schedules under concurrent edits", async (t) => {
	const name = `${database}_catalog`;
	await admin`create database ${admin(name)}`;
	const sql = postgres(settings.DATABASE_URL, {
		database: name,
		onnotice: () => {},
	});
	t.after(async () => {
		await sql.end();
		await admin`drop database ${admin(name)}`;
	});
	await sql.begin(async (tx) => {
		await migrate(tx);
		await seed(tx);
	});
	const api = await buildApi(sql, settings);
	t.after(() => api.close());
	const post = (path: string, payload: object, cookie = "") =>
		api.inject({
			method: "POST",
			url: `/api/${path}`,
			headers: { origin, cookie, "idempotency-key": crypto.randomUUID() },
			payload,
		});
	const session = async (role: string) =>
		String((await post("demo", { role })).headers["set-cookie"]).split(";")[0];
	const owner = await session("HOMEOWNER"),
		worker = await session("WORKER");
	const me = async (cookie: string) =>
		(await api.inject({ url: "/api/me", headers: { cookie } })).json();
	const date = (await me(owner)).listing.saturday;
	const draft = {
		skill: "leaves",
		date,
		hour: 10,
		equipment: "Hand rake",
		indoor: false,
	};
	const preview = async () =>
		(await post("board/preview", draft, owner)).json();
	assert.equal((await post("board/preview", draft, worker)).statusCode, 403);
	assert.equal((await post("board/preview", draft)).statusCode, 401);
	assert.equal(
		(await post("board/preview", { ...draft, address: "synthetic" }, owner))
			.statusCode,
		400,
	);
	assert.equal(
		(
			await post(
				"board/preview",
				{ ...draft, equipment: "Powered rake" },
				owner,
			)
		).statusCode,
		422,
	);
	// Isolated synthetic candidates, including one too young for the offered skill.
	await sql`insert into users(id,alias,neighborhood,fixture) values ('mock-a','Ash','Solterra Demo',true),('mock-b','Brook','Solterra Demo',true)`;
	for (const id of ["mock-a", "mock-b"]) {
		await sql`insert into user_roles values(${id},'WORKER')`;
		await sql`insert into neighborhood_memberships values(${id},'Solterra Demo','active')`;
		await sql`insert into guardian_policies(child,consent) values(${id},true)`;
		await sql`insert into guardian_links values(${id},'demo-GUARDIAN',true)`;
		await sql`insert into worker_profiles(worker,age) values(${id},${id === "mock-a" ? 15 : 13})`;
		await sql`insert into service_offerings values(${id},'sweep'),(${id},'leaves')`;
		await sql`insert into worker_availability_slots values(${id},6,10,12)`;
	}
	assert.deepEqual(await preview(), {
		neighborhood: "Solterra Demo",
		workers: [{ alias: "Ash" }, { alias: "Brook" }],
	});
	assert.deepEqual(
		(
			await post(
				"board/preview",
				{ ...draft, skill: "sweep", equipment: "Broom" },
				owner,
			)
		).json().workers,
		[{ alias: "Ash" }],
	);
	await sql`update users set neighborhood='Maple Grove Demo' where id='mock-b'`;
	assert.deepEqual((await preview()).workers, [{ alias: "Ash" }]);
	await sql`update users set neighborhood='Solterra Demo' where id='mock-b'`;
	await sql`insert into blocks values('mock-b','demo-HOMEOWNER')`;
	assert.deepEqual((await preview()).workers, [{ alias: "Ash" }]);
	await sql`insert into availability_exceptions values('mock-a',${date})`;
	assert.deepEqual((await preview()).workers, []);
	const edit = {
		action: "schedule",
		revision: 0,
		slots: [{ day: 6, start: 10, end: 12 }],
		skills: ["water", "leaves"],
		exceptions: [date],
	};
	assert.equal((await post("command", edit, owner)).statusCode, 403);
	assert.equal(
		(await post("command", { ...edit, skills: ["sweep"] }, worker)).statusCode,
		422,
	);
	assert.equal(
		(
			await post(
				"command",
				{ ...edit, slots: [{ day: 6, start: 12, end: 10 }] },
				worker,
			)
		).statusCode,
		400,
	);
	const results = await Promise.all([
		post("command", edit, worker),
		post("command", edit, worker),
	]);
	assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409]);
	const saved = (await me(worker)).listing.schedule;
	assert.deepEqual(saved.exceptions, [date]);
	assert.deepEqual(saved.skills, ["leaves", "water"]);
	assert.equal(saved.revision, 1);
	await sql`update service_categories set enabled=false where skill='water'`;
	assert.equal(
		(await post("command", { ...edit, revision: 1 }, worker)).statusCode,
		422,
	);
	assert.equal((await me(worker)).listing.schedule.revision, 1);
});

test("production cookie is host-only and secure even with development fixtures", async (t) => {
	const env: Record<string, string | undefined> = process.env;
	const previous = env.NODE_ENV;
	let api: Awaited<ReturnType<typeof buildApi>>;
	try {
		env.NODE_ENV = "production";
		api = await buildApi(sql, settings);
	} finally {
		if (previous === undefined) delete env.NODE_ENV;
		else env.NODE_ENV = previous;
	}
	const server = api;
	t.after(() => server.close());
	const response = await server.inject({
		method: "POST",
		url: "/api/login",
		headers: { origin },
		payload: {
			user: "demo-HOMEOWNER",
			role: "HOMEOWNER",
			password: "fictional-homeowner",
		},
	});
	const raw = String(response.headers["set-cookie"]);
	assert.match(raw, /^__Host-bowton=/);
	for (const flag of ["Secure", "Path=/", "SameSite=Strict", "HttpOnly"])
		assert.ok(raw.includes(flag));
	assert.doesNotMatch(raw, /Domain=/i);
	const cookie = raw.split(";")[0];
	assert.equal(
		(
			await server.inject({
				url: "/api/me",
				headers: { cookie: cookie.replace("__Host-", "") },
			})
		).statusCode,
		401,
	);
	const logout = await server.inject({
		url: "/api/logout",
		method: "POST",
		headers: { origin, cookie },
		payload: { all: false },
	});
	assert.match(String(logout.headers["set-cookie"]), /^__Host-bowton=.*Secure/);
});
