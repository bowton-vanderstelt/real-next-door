import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import postgres from "postgres";
import { config, requireDemo } from "../packages/contracts/index.ts";
import { migrate, seed, localOnly } from "../packages/db/index.ts";
import { buildApi } from "../apps/api/server.ts";

const owner = "HOMEOWNER",
	worker = "WORKER",
	guardian = "GUARDIAN",
	admin = "ADMIN";
async function fixture(t: TestContext) {
	const settings = config();
	requireDemo(settings, "setup");
	const root = postgres(settings.DATABASE_URL);
	const database = `bowton_jobs_${process.pid}_${crypto.randomUUID().slice(0, 8)}`;
	await root.begin(localOnly);
	await root`create database ${root(database)}`;
	const db = postgres(settings.DATABASE_URL, { database, onnotice: () => {} });
	let now = new Date(),
		safe = true;
	const api = await buildApi(db, settings, {
		now: () => now,
		safe: () => safe,
	});
	t.after(async () => {
		await api.close();
		await db.end();
		await root`drop database ${root(database)}`;
		await root.end();
	});
	await db.begin(async (tx) => {
		await migrate(tx);
		await seed(tx);
	});
	const cookies: Record<string, string> = {};
	const post = (
		role: string,
		url: string,
		payload: object,
		key = crypto.randomUUID(),
	) =>
		api.inject({
			method: "POST",
			url: `/api/${url}`,
			headers: {
				cookie: cookies[role] ?? "",
				origin: "http://localhost:3000",
				"idempotency-key": key,
			},
			payload,
		});
	const me = async (role: string) =>
		(
			await api.inject({ url: "/api/me", headers: { cookie: cookies[role] } })
		).json();
	const ok = async (request: ReturnType<typeof post>) => {
		const res = await request;
		assert.equal(res.statusCode, 200, res.body);
		return res.json();
	};
	const login = async (role: string) => {
		const res = await post(role, "demo", { role });
		cookies[role] = String(res.headers["set-cookie"]).split(";")[0];
	};
	for (const role of [owner, worker, guardian, admin]) await login(role);
	const date = (await me(owner)).listing.saturday;
	const draft = {
		skill: "leaves",
		date,
		hour: 10,
		indoor: false,
		equipment: "Hand rake",
	};
	const code = async () =>
		(await ok(post(worker, "command", { action: "code" }))).code;
	const link = async () =>
		ok(
			post(guardian, "command", {
				action: "link",
				child: "demo-WORKER",
				confirmed: true,
				code: await code(),
			}),
		);
	const grant = async () =>
		ok(
			post(guardian, "command", {
				action: "consent",
				child: "demo-WORKER",
				grant: true,
				version: 1,
			}),
		);
	let id = "";
	const create = async () => {
		id = (await ok(post(owner, "jobs", { action: "post", draft, cents: 5000 })))
			.id;
		return id;
	};
	const card = async (role = owner) =>
		(await me(role)).work.cards.find((c: { id: string }) => c.id === id);
	const ref = async () => {
		const { version, revision } = await card();
		return { id, version, revision };
	};
	const cmd = async (role: string, action: string, extra: object = {}) =>
		post(role, "jobs", { ...(await ref()), action, ...extra });
	const act = async (role: string, action: string, extra: object = {}) => {
		const res = await cmd(role, action, extra);
		assert.equal(res.statusCode, 200, `${action} ${res.body}`);
	};
	const invite = async () =>
		act(owner, "invite", { candidate: (await card()).choices[0].candidate });
	const negotiate = async () => {
		await link();
		await grant();
		await create();
		await invite();
		await act(worker, "accept");
		await act(guardian, "allow");
	};
	const offer = { cents: 5000, date, hour: 10 };
	const schedule = async () => {
		await negotiate();
		await act(owner, "message", { preset: "Ready to help" });
		await act(worker, "offer", offer);
		await act(owner, "agree");
		assert.notEqual((await cmd(owner, "pay")).statusCode, 200);
		await act(guardian, "agree");
		await act(owner, "pay");
		assert.notEqual((await cmd(owner, "pay")).statusCode, 200);
	};
	const advance = async () => {
		const [row] =
			await db`select (service_date+make_time(hour,0,0)) at time zone 'America/Denver' as instant from jobs where jobs.id=${id}`;
		now = new Date(row.instant);
	};
	async function candidate(alias: string) {
		await db`insert into users(id,alias,neighborhood,password_hash,fixture) select ${alias},${alias},neighborhood,password_hash,true from users where id='demo-WORKER'`;
		await db`insert into user_roles values(${alias},'WORKER')`;
		await db`insert into neighborhood_memberships values(${alias},'Solterra Demo','active')`;
		await db`insert into guardian_links values(${alias},'demo-GUARDIAN',true)`;
		await db`insert into guardian_policies(child,consent) values(${alias},true)`;
		await db`insert into worker_profiles(worker,age) values(${alias},15)`;
		await db`insert into service_offerings values(${alias},'leaves')`;
		await db`insert into worker_availability_slots values(${alias},6,10,12)`;
		const res = await post(alias, "login", {
			user: alias,
			password: "fictional-worker",
			role: worker,
		});
		assert.equal(res.statusCode, 200);
		cookies[alias] = String(res.headers["set-cookie"]).split(";")[0];
	}
	return {
		db,
		candidate,
		cookies,
		post,
		ok,
		me,
		login,
		link,
		grant,
		create,
		invite,
		card,
		cmd,
		act,
		ref,
		schedule,
		negotiate,
		offer,
		advance,
		hazard: (value: boolean) => {
			safe = !value;
		},
	};
}

test("test_roles: scoped demo profiles and logout", async (t) => {
	const f = await fixture(t);
	await f.link();
	for (const role of [owner, worker, guardian, admin]) {
		const p = await f.me(role);
		assert.equal(p.role, role);
		assert.equal(p.members.length > 0, role === admin);
		assert.equal(p.children.length > 0, role === guardian);
		await f.ok(f.post(role, "logout", { all: false }));
		assert.equal((await f.me(role)).error, "AUTH_REQUIRED");
	}
});
test("test_account: locked signup, saved skills, login without privilege escalation", async (t) => {
	const f = await fixture(t);
	assert.equal(
		(await f.post(worker, "signup", { role: admin })).statusCode,
		404,
	);
	const edit = {
		action: "schedule",
		revision: 0,
		skills: ["water"],
		slots: [{ day: 6, start: 10, end: 12 }],
		exceptions: [],
	};
	assert.equal(
		(await f.post(worker, "command", { ...edit, role: admin })).statusCode,
		400,
	);
	await f.ok(f.post(worker, "command", edit));
	await f.ok(f.post(worker, "logout", { all: false }));
	assert.equal((await f.me(worker)).error, "AUTH_REQUIRED");
	const login = await f.post(worker, "login", {
		user: "demo-WORKER",
		password: "fictional-worker",
		role: worker,
	});
	assert.equal(login.statusCode, 200);
	f.cookies[worker] = String(login.headers["set-cookie"]).split(";")[0];
	assert.deepEqual((await f.me(worker)).listing.schedule.skills, ["water"]);
});
test("test_post: private matching and stale claims", async (t) => {
	const f = await fixture(t);
	await f.link();
	await f.grant();
	await f.create();
	await f.candidate("Pine");
	await f.candidate("Spruce");
	assert.equal((await f.card()).choices.length, 3);
	const stale = await f.ref();
	await f.invite();
	assert.equal(
		(await f.cmd(worker, "accept", stale)).json().error,
		"JOB_VERSION_CONFLICT",
	);
	assert.equal((await f.card()).state, "Requested");
});
test("test_matching: decline, disabled service and wrong candidate", async (t) => {
	const f = await fixture(t);
	await f.link();
	await f.grant();
	await f.create();
	const choice = (await f.card()).choices[0];
	await f.invite();
	await f.act(worker, "decline");
	assert.equal((await f.card()).state, "Posted");
	await f.db`update service_categories set enabled=false where skill='leaves'`;
	assert.equal(
		(await f.cmd(owner, "invite", { candidate: choice.candidate })).statusCode,
		409,
	);
	assert.equal((await f.me(worker)).work.cards.length, 0);
	assert.notEqual((await f.cmd(worker, "accept")).statusCode, 200);
});
test("two independent invitees race and only one is assigned", async (t) => {
	const f = await fixture(t);
	await f.link();
	await f.grant();
	await f.candidate("Pine");
	await f.create();
	await f.invite();
	await f.invite();
	const ref = await f.ref();
	const responses = await Promise.all(
		[worker, "Pine"].map((role) =>
			f.post(role, "jobs", { action: "accept", ...ref }),
		),
	);
	assert.equal(responses.filter((r) => r.statusCode === 200).length, 1);
	const winner = responses[0].statusCode === 200 ? worker : "Pine";
	assert.equal((await f.me(winner)).work.cards.length, 1);
	assert.equal(
		(await f.me(winner === worker ? "Pine" : worker)).work.cards.length,
		0,
	);
	assert.equal(
		(await f.db`select from job_invitations where status='accepted'`).length,
		1,
	);
});
test("test_membership: verification, consent and suspension gate discovery", async (t) => {
	const f = await fixture(t);
	await f.create();
	const request = await f.ok(
		f.post(worker, "command", { action: "verify", point: "east" }),
	);
	await f.ok(
		f.post(admin, "command", {
			action: "review",
			request: request.id,
			approve: true,
		}),
	);
	await f.link();
	assert.equal((await f.me(worker)).work.cards.length, 0);
	await f.grant();
	assert.equal((await f.me(worker)).work.cards.length, 1);
	await f.ok(
		f.post(admin, "command", {
			action: "suspend",
			user: "demo-WORKER",
			neighborhood: "Solterra Demo",
		}),
	);
	assert.equal((await f.card()).choices.length, 0);
});
test("test_payment: completion, review and one successful withdrawal", async (t) => {
	const f = await fixture(t);
	await f.schedule();
	assert.equal(
		(await f.cmd(worker, "start")).json().error,
		"SERVICE_WINDOW_INVALID",
	);
	await f.advance();
	f.hazard(true);
	assert.equal((await f.cmd(worker, "start")).json().error, "UNSAFE_WEATHER");
	f.hazard(false);
	await f.act(worker, "start");
	await f.act(worker, "finish");
	assert.equal((await f.cmd(worker, "release")).statusCode, 403);
	const results = await Promise.all([
		f.cmd(owner, "release"),
		f.cmd(owner, "release"),
	]);
	assert.equal(results.filter((r) => r.statusCode === 200).length, 1);
	await f.act(owner, "reviewJob", { stars: 5, preset: "Great work" });
	assert.equal((await f.card()).fee, 500);
	assert.equal((await f.me(worker)).work.available, 4500);
	const withdraw = () =>
		f.post(guardian, "jobs", { action: "withdraw", child: "demo-WORKER" });
	assert.deepEqual(
		(await Promise.all([withdraw(), withdraw()]))
			.map((r) => r.statusCode)
			.sort(),
		[200, 409],
	);
	assert.equal((await f.me(worker)).work.available, 0);
	await assert.rejects(f.db`delete from ledger_entries`, /append only/);
	await assert.rejects(
		f.db`insert into ledger_transactions(id,operation,kind) values(gen_random_uuid(),'bad','withdrawal')`,
		/unbalanced/,
	);
});
test("test_refund: full pre-start cancellation", async (t) => {
	const f = await fixture(t);
	await f.schedule();
	await f.act(owner, "cancel");
	const card = await f.card();
	assert.deepEqual(
		[card.state, card.refund, card.fee, card.earned],
		["Refunded", 5000, 0, 0],
	);
});
test("test_dispute: block, protected evidence and single partial award", async (t) => {
	const f = await fixture(t);
	await f.schedule();
	await f.advance();
	await f.act(worker, "start");
	await f.act(guardian, "block");
	assert.equal((await f.card()).state, "Disputed");
	const award = { award: 2000, reason: "Partial work" };
	assert.equal((await f.cmd(owner, "settle", award)).statusCode, 403);
	assert.equal(
		(await f.cmd(admin, "settle", { ...award, award: 5001 })).statusCode,
		422,
	);
	await f.act(admin, "moderate", {
		report: (await f.card(admin)).reports[0].id,
		hide: true,
	});
	assert.equal(
		(
			await f.db`select from reports where jsonb_array_length(evidence->'messages')=1`
		).length,
		1,
	);
	await f.act(admin, "settle", award);
	const c = await f.card();
	assert.deepEqual([c.earned, c.refund, c.fee], [1800, 3000, 200]);
	assert.equal((await f.me(worker)).work.available, 1800);
	assert.notEqual((await f.cmd(admin, "settle", award)).statusCode, 200);
});
test("test_reschedule: revision-bound votes and one prepayment", async (t) => {
	const f = await fixture(t);
	await f.schedule();
	const old = await f.ref();
	assert.equal(
		(await f.cmd(owner, "offer", { ...f.offer, cents: 5100 })).statusCode,
		409,
	);
	await f.act(owner, "offer", { ...f.offer, hour: 11 });
	assert.equal(
		(await f.cmd(worker, "agree", old)).json().error,
		"TERMS_REVISION_STALE",
	);
	assert.notEqual((await f.cmd(worker, "start")).statusCode, 200);
	await f.act(worker, "agree");
	await f.act(guardian, "agree");
	assert.equal((await f.card()).state, "Scheduled");
	assert.equal(
		(await f.db`select from ledger_transactions where kind='capture'`).length,
		1,
	);
});
test("role-specific voting, preset-only chat and retained moderation", async (t) => {
	const f = await fixture(t);
	await f.negotiate();
	await f.act(worker, "offer", f.offer);
	const before = await f.ref();
	assert.equal(
		(await f.cmd(owner, "message", { preset: "custom" })).statusCode,
		400,
	);
	await f.act(guardian, "message", { preset: "I need guardian help" });
	await f.act(worker, "report");
	assert.deepEqual(await f.ref(), before);
	await f.act(guardian, "agree");
	await f.db`insert into user_roles values('demo-ADMIN','GUARDIAN')`;
	await f.db`insert into guardian_links values('demo-WORKER','demo-ADMIN',false)`;
	await f.ok(f.post(admin, "role", { role: guardian }));
	assert.equal((await f.cmd(admin, "agree")).statusCode, 403);
	assert.equal((await f.card()).state, "Negotiating");
	await f.act(owner, "agree");
	assert.equal((await f.card()).state, "Awaiting payment");
});
test("pre-start blocking refunds once, stops messages and preserves history", async (t) => {
	const f = await fixture(t);
	await f.schedule();
	const payload = { ...(await f.ref()), action: "block" };
	const key = crypto.randomUUID();
	await f.ok(f.post(owner, "jobs", payload, key));
	assert.equal((await f.post(owner, "jobs", payload, key)).statusCode, 409);
	assert.equal((await f.card()).refund, 5000);
	assert.equal(
		(await f.cmd(worker, "message", { preset: "Ready to help" })).statusCode,
		403,
	);
	assert.equal(
		(await f.db`select from ledger_transactions where kind='refund'`).length,
		1,
	);
	await assert.rejects(f.db`update job_terms set cents=1`, /append only/);
});
test("consent loss while working forces protected settlement", async (t) => {
	const f = await fixture(t);
	await f.schedule();
	await f.advance();
	await f.act(worker, "start");
	await f.ok(
		f.post(guardian, "command", {
			action: "consent",
			child: "demo-WORKER",
			version: 2,
			grant: false,
		}),
	);
	assert.equal((await f.card()).state, "Disputed");
	await f.act(admin, "settle", { award: 105, reason: "Partial work" });
	assert.equal((await f.card()).fee, 11);
	assert.equal((await f.me(worker)).work.available, 94);
});

test("a funded slot cannot be sold twice", async (t) => {
	const f = await fixture(t);
	await f.schedule();
	await f.create();
	await f.invite();
	await f.act(worker, "accept");
	await f.act(guardian, "allow");
	await f.act(worker, "offer", f.offer);
	await f.act(owner, "agree");
	await f.act(guardian, "agree");
	assert.equal(
		(await f.cmd(owner, "pay")).json().error,
		"WORKER_CAPACITY_EXCEEDED",
	);
	assert.equal(
		(await f.db`select from ledger_transactions where kind='capture'`).length,
		1,
	);
});

test("zero award refunds the entire capture with no commission", async (t) => {
	const f = await fixture(t);
	await f.schedule();
	assert.equal(
		(await f.cmd(worker, "simulateStart")).json().error,
		"FEATURE_LOCKED_BY_DEPLOYMENT",
	);
	await f.advance();
	await f.act(worker, "start");
	await f.act(owner, "dispute");
	await f.act(admin, "settle", { award: 0, reason: "Unfulfilled" });
	const j = await f.card();
	assert.deepEqual(
		[j.state, j.refund, j.earned, j.fee],
		["Refunded", 5000, 0, 0],
	);
});

test("prepayment replay and stale references do not change balances", async (t) => {
	const f = await fixture(t);
	await f.negotiate();
	await f.act(worker, "offer", f.offer);
	await f.act(guardian, "agree");
	await f.act(owner, "agree");
	const key = crypto.randomUUID();
	const capture = { action: "pay", ...(await f.ref()) };
	const responses = await Promise.all([
		f.post(owner, "jobs", capture, key),
		f.post(owner, "jobs", capture, key),
	]);
	assert.deepEqual(responses.map((r) => r.statusCode).sort(), [200, 409]);
	assert.equal(
		(await f.post(owner, "jobs", capture)).json().error,
		"JOB_VERSION_CONFLICT",
	);
	assert.equal(
		(await f.db`select from ledger_transactions where kind='capture'`).length,
		1,
	);
});
