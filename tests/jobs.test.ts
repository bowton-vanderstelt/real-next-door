import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import postgres from "postgres";
import { expireHolds } from "../apps/api/job-data.ts";
import { buildApi } from "../apps/api/server.ts";
import { config, requireDemo } from "../packages/contracts/index.ts";
import { deliver } from "../packages/db/alerts.ts";
import { drain, localOnly, migrate, seed } from "../packages/db/index.ts";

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
	const create = async (attachment?: object) => {
		id = (
			await ok(
				post(owner, "jobs", {
					action: "post",
					draft,
					cents: 5000,
					post: attachment,
				}),
			)
		).id;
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
		api,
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
		setNow: (value: Date) => {
			now = value;
		},
		now: () => now,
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

const child = "demo-WORKER";
const revoke = { action: "consent", grant: false, child, version: 2 };
test("10: revoked invitations and proposals cannot be revived", async (t) => {
	const f = await fixture(t);
	await f.link();
	await f.grant();
	await f.create();
	await f.invite();
	await f.ok(f.post(guardian, "command", revoke));
	assert.equal((await f.card()).state, "Posted");
	assert.deepEqual((await f.me(owner)).workers, []);
	assert.equal((await f.cmd(worker, "accept")).statusCode, 403);
});
test("11: a frozen prepayment expires once at service time, reporting stays open", async (t) => {
	const f = await fixture(t);
	await f.schedule();
	await f.ok(f.post(guardian, "command", revoke));
	assert.equal((await f.card()).frozen, true);
	assert.deepEqual((await f.card()).messages, []);
	await f.act(worker, "report");
	const later = new Date(Date.now() + 14 * 86400000);
	await Promise.all(
		[1, 2].map(() => f.db.begin((tx) => expireHolds(tx, later))),
	);
	assert.equal(Number((await f.card()).refund), 5000);
	assert.equal(Number((await f.card()).fee), 0);
});
test("11: financial access survives revocation", async (t) => {
	const f = await fixture(t);
	await f.schedule();
	await f.advance();
	await f.act(worker, "start");
	await f.act(worker, "finish");
	await f.act(owner, "release");
	await f.ok(f.post(guardian, "command", revoke));
	assert.equal(
		(await f.ok(f.post(guardian, "jobs", { action: "withdraw", child })))
			.withdrawn,
		4500,
	);
});
test("12: quiet delivery, replay, private inbox, preferences and suppression", async (t) => {
	const f = await fixture(t);
	await f.schedule();
	const quiet = new Date(Date.now() + 86400000);
	quiet.setUTCHours(8, 0, 0, 0);
	assert.equal(
		(
			await f.db`select from outbox_events where jsonb_typeof(payload)<>'object'`
		).length,
		0,
	);
	await drain(f.db, quiet);
	await deliver(f.db, quiet);
	assert.equal((await f.me(worker)).hub.alerts.length, 0);
	assert.ok(
		(await f.db`select from notification_deliveries where status='quiet'`)
			.length,
	);
	const day = new Date(+quiet + 10 * 3600000);
	await Promise.all([deliver(f.db, day), deliver(f.db, day)]);
	const alerts = (await f.me(worker)).hub.alerts;
	assert.ok(alerts.length > 0);
	assert.doesNotMatch(
		JSON.stringify(alerts),
		/address|Solterra|ready to help|worker/i,
	);
	const event = alerts[0].event_id;
	await f.ok(f.post(worker, "safety", { action: "read", event }));
	assert.equal(
		(await f.post(admin, "safety", { action: "read", event })).statusCode,
		403,
	);
	await f.db`update notification_deliveries set status='pending' where event_id=${event}`;
	await deliver(f.db, new Date(+day + 120000));
	assert.equal((await f.me(worker)).hub.alerts.length, alerts.length);
	await f.ok(
		f.post(worker, "safety", { action: "preferences", enabled: false }),
	);
	await f.ok(f.post(guardian, "command", revoke));
	assert.ok(
		!(await f.me(worker)).hub.alerts.some(
			(n: { topic: string }) => n.topic === "Conversation updated",
		),
	);
});
test("13: free text requires independent review and current authority, receipts require access", async (t) => {
	const f = await fixture(t);
	await f.negotiate();
	const job = (await f.ref()).id;
	const request = { action: "submit", job, body: "Thanks for checking" };
	assert.equal((await f.post(owner, "safety", request)).statusCode, 403);
	await f.db`insert into feature_flags values('free_text',true)`;
	await f.ok(f.post(owner, "safety", request));
	assert.deepEqual((await f.card()).messages, []);
	const submission = (await f.card(admin)).pendingText[0].id;
	const decision = { action: "reviewText", job, submission, approve: true };
	assert.equal((await f.post(guardian, "safety", decision)).statusCode, 403);
	await f.ok(f.post(admin, "safety", decision));
	const [message] = (await f.card(worker)).messages;
	assert.equal(message.preset, request.body);
	const receipt = { action: "receipt", job, seq: String(message.seq) };
	await f.ok(f.post(guardian, "safety", receipt));
	assert.equal((await f.card()).messages[0].readers, 1);
	await f.ok(f.post(owner, "safety", request));
	const pending = (await f.card(admin)).pendingText[0].id;
	await f.act(worker, "block");
	assert.equal(
		(await f.post(admin, "safety", { ...decision, submission: pending }))
			.statusCode,
		403,
	);
	assert.equal((await f.post(guardian, "safety", receipt)).statusCode, 403);
	const block = (await f.me(worker)).hub.blocks[0];
	assert.equal(
		(await f.post(owner, "safety", { action: "unblock", ...block })).statusCode,
		403,
	);
	await f.ok(f.post(worker, "safety", { action: "unblock", ...block }));
	assert.equal((await f.me(worker)).hub.blocks.length, 0);
});
test("authority challenge requires evidence review and fresh consent", async (t) => {
	const f = await fixture(t);
	await f.negotiate();
	await f.ok(
		f.post(guardian, "safety", { action: "challenge", child, version: 2 }),
	);
	assert.equal((await f.card()).state, "Canceled");
	const grant = { ...revoke, grant: true, version: 3 };
	assert.equal((await f.post(guardian, "command", grant)).statusCode, 403);
	const [record] = (await f.me(admin)).hub.cases;
	assert.ok(record.evidence.length);
	await f.ok(
		f.post(admin, "safety", {
			action: "verifyAuthority",
			child,
			caseId: record.id,
			confirmed: true,
		}),
	);
	assert.deepEqual((await f.me(owner)).workers, []);
	await f.ok(f.post(guardian, "command", { ...grant, version: 4 }));
	assert.equal((await f.me(guardian)).children[0].history.length, 5);
});
test("guardian approval limits restrict discovery and job choices", async (t) => {
	const f = await fixture(t);
	await f.link();
	await f.grant();
	await f.create();
	const limits = {
		action: "limits",
		child,
		version: 2,
		categories: ["leaves"],
		maxPrice: 4000,
		capacity: 1,
		start: 19,
		end: 8,
		local: true,
	};
	await f.ok(f.post(guardian, "safety", limits));
	assert.deepEqual((await f.card()).choices, []);
	assert.equal((await f.post(guardian, "safety", limits)).statusCode, 409);
	await f.ok(
		f.post(guardian, "safety", { ...limits, version: 3, categories: [] }),
	);
	assert.deepEqual((await f.me(owner)).workers, []);
});

test("inbox insertion failure is retried once after recovery", async (t) => {
	const f = await fixture(t);
	await f.link();
	await f.grant();
	const day = new Date(Date.now() + 86400000);
	day.setUTCHours(18, 0, 0, 0);
	await drain(f.db, day);
	await f.db`alter table notifications add constraint simulate_failure check(false)`;
	await deliver(f.db, day);
	assert.ok(
		(await f.db`select from notification_deliveries where status='failed'`)
			.length,
	);
	await f.db`alter table notifications drop constraint simulate_failure`;
	await deliver(f.db, new Date(+day + 61000));
	assert.ok(
		(
			await f.db`select from notification_deliveries where attempts=2 and status='delivered'`
		).length,
	);
});
test("revoked guardian loses history and suspended participants lose their sessions", async (t) => {
	const f = await fixture(t);
	await f.schedule();
	await f.ok(
		f.post(guardian, "command", {
			action: "unlink",
			child,
			guardian: "demo-GUARDIAN",
			version: 2,
		}),
	);
	assert.equal(await f.card(guardian), undefined);
	assert.deepEqual((await f.me(guardian)).children, []);
	await f.ok(
		f.post(admin, "command", {
			action: "suspend",
			user: child,
			neighborhood: "Solterra Demo",
		}),
	);
	assert.equal((await f.me(worker)).error, "AUTH_REQUIRED");
	await f.ok(f.post(admin, "safety", { action: "resume", user: child }));
	assert.equal((await f.me(worker)).error, "AUTH_REQUIRED");
});

import { runDeadlines } from "../apps/api/deadlines.ts";
import { enqueue } from "../apps/api/finance-data.ts";
import { runJob } from "../apps/api/job-command.ts";
import {
	callback,
	processAttempt,
	recoverPayments,
} from "../apps/api/payments.ts";
import { reconcile } from "../apps/api/reconciliation.ts";
import { FakeClock } from "../packages/test-support/index.ts";

const hour = 3600000;
type F = Awaited<ReturnType<typeof fixture>>;
async function completion(f: F) {
	await f.schedule();
	await f.advance();
	await f.act(worker, "start");
	await f.act(worker, "finish");
	const clock = new FakeClock();
	clock.advance(+f.now() - +clock.now());
	return clock;
}
async function agreed(f: F) {
	await f.negotiate();
	await f.act(worker, "offer", f.offer);
	await f.act(guardian, "agree");
	await f.act(owner, "agree");
	return (await f.ref()).id;
}
async function reserve(f: F) {
	const result = await f.db.begin((tx) =>
		runJob(
			tx,
			{
				id: "demo-GUARDIAN",
				role: guardian,
				adult_verified: true,
				neighborhood: "Solterra Demo",
			},
			{ action: "withdraw", child },
			crypto.randomUUID(),
			true,
			{ now: f.now, safe: () => true },
		),
	);
	assert.ok("operation" in result && result.operation);
	return result.operation;
}
test("5 and 26: recover committed payment without publication and dedupe repeated callbacks", async (t) => {
	const f = await fixture(t);
	const job = await agreed(f);
	const id = await f.db.begin((tx) =>
		enqueue(tx, "capture", "demo-HOMEOWNER", child, 5000, job),
	);
	assert.equal((await f.card()).payment, "UNFUNDED");
	assert.equal(
		(await f.db`select delivered_at from outbox_events where id=${id}`)[0]
			.delivered_at,
		null,
	);
	await Promise.all([
		recoverPayments(f.db, new Date()),
		recoverPayments(f.db, new Date()),
	]);
	await Promise.all(
		[`mock:${id}`, "alternate", "alternate"].map((event) =>
			callback(f.db, id, event, new Date()),
		),
	);
	assert.equal(
		(await f.db`select from ledger_transactions where kind='capture'`).length,
		1,
	);
	assert.equal((await f.db`select from webhook_receipts`).length, 2);
	assert.equal((await f.card()).state, "Scheduled");
});
test("8: held transfer protects funds across timeout, failure restores balance", async (t) => {
	const f = await fixture(t);
	await completion(f);
	await f.act(owner, "release");
	const id = await reserve(f);
	assert.equal((await f.me(worker)).work.available, 0);
	await processAttempt(f.db, id, f.now(), {
		async execute() {
			throw Error("timeout");
		},
	});
	assert.equal(
		(await f.post(guardian, "jobs", { action: "withdraw", child })).statusCode,
		409,
	);
	await f.db`insert into mock_results(operation,cents,success) values(${id},4500,false)`;
	await recoverPayments(f.db, f.now());
	assert.equal((await f.me(worker)).work.available, 4500);
	assert.equal(
		(await f.db`select status from withdrawal_reservations`)[0].status,
		"released",
	);
});
test("bank payout fails independently after successful transfer", async (t) => {
	const f = await fixture(t);
	await completion(f);
	await f.act(owner, "release");
	const id = await reserve(f);
	await processAttempt(f.db, id, f.now());
	const [bank] = await f.db`select id from payment_attempts where parent=${id}`;
	await processAttempt(f.db, bank.id, f.now(), {
		async execute(op) {
			return { success: false, cents: op.cents };
		},
	});
	assert.equal((await f.me(worker)).work.available, 0);
	assert.equal((await f.me(admin)).finance.queue[0].reason, "Failed payout");
});
test("9: exactly 48 hours releases once under concurrent runners", async (t) => {
	const f = await fixture(t);
	const clock = await completion(f);
	clock.advance(48 * hour - 1);
	await runDeadlines(f.db, clock.now);
	assert.equal((await f.card()).state, "Confirm completion");
	clock.advance(1);
	await Promise.all([
		runDeadlines(f.db, clock.now),
		runDeadlines(f.db, clock.now),
	]);
	assert.equal((await f.card()).earned, 4500);
	assert.notEqual((await f.cmd(owner, "dispute")).statusCode, 200);
});
test("9: dispute races scheduled release, only one effect commits", async (t) => {
	const f = await fixture(t);
	const clock = await completion(f);
	clock.advance(48 * hour);
	const ref = await f.ref();
	const [res] = await Promise.all([
		f.post(owner, "jobs", { ...ref, action: "dispute" }),
		runDeadlines(f.db, clock.now),
	]);
	const won = res.statusCode === 200;
	assert.equal((await f.card()).state, won ? "Disputed" : "Paid");
	assert.equal(
		(await f.db`select from ledger_transactions where kind='release'`).length,
		won ? 0 : 1,
	);
	assert.equal((await f.db`select from disputes`).length, won ? 1 : 0);
});
test("dispute reminders at 24/48 hours and 72-hour escalation never auto-settle", async (t) => {
	const f = await fixture(t);
	const clock = await completion(f);
	await f.act(guardian, "dispute");
	for (const n of [1, 2, 3]) {
		clock.advance(24 * hour);
		await runDeadlines(f.db, clock.now);
		await runDeadlines(f.db, clock.now);
		assert.equal(
			(
				await f.db`select from notification_deliveries where topic like 'Dispute review%'`
			).length,
			n,
		);
		assert.equal((await f.card()).state, "Disputed");
	}
	assert.equal(
		(await f.me(admin)).finance.queue[0].reason,
		"Dispute SLA overdue",
	);
	await f.act(admin, "settle", { award: 2000, reason: "Partial work" });
	await recoverPayments(f.db, clock.now());
	await reconcile(f.db);
	assert.equal(
		(
			await f.db`select cents from payment_attempts where kind='refund' and status='succeeded'`
		)[0].cents,
		3000,
	);
});
test("unfunded deadline cancels and a late provider success is fully returned", async (t) => {
	const f = await fixture(t);
	const job = await agreed(f);
	const id = await f.db.begin((tx) =>
		enqueue(tx, "capture", "demo-HOMEOWNER", child, 5000, job),
	);
	await f.db`update jobs set funding_deadline=now()-interval '1 second' where id=${job}`;
	await runDeadlines(f.db, () => new Date());
	assert.equal((await f.card()).state, "Canceled");
	await recoverPayments(f.db, new Date());
	await recoverPayments(f.db, new Date());
	assert.equal(
		(
			await f.db`select from payment_attempts where parent=${id} and kind='refund' and status='succeeded'`
		).length,
		1,
	);
	assert.equal((await f.card()).payment, "UNFUNDED");
});
test("hazard cancels before work without commission", async (t) => {
	const f = await fixture(t);
	await f.schedule();
	await runDeadlines(f.db, f.now, () => true);
	await recoverPayments(f.db, f.now());
	assert.equal((await f.card()).refund, 5000);
	assert.equal((await f.card()).fee, 0);
	assert.equal((await f.me(owner)).finance.attempts[0].status, "succeeded");
});
test("post-completion chargeback protects earnings, reversals link to both originals", async (t) => {
	const f = await fixture(t);
	await completion(f);
	await f.act(owner, "release");
	const id = (await f.me(admin)).finance.attempts[0].id;
	assert.equal(
		(await f.post(owner, "finance", { action: "chargeback", id })).statusCode,
		403,
	);
	await f.ok(f.post(admin, "finance", { action: "chargeback", id }));
	assert.equal((await f.me(worker)).work.available, 4500);
	assert.equal(
		(
			await f.db`select cents from ledger_entries where account='PLATFORM_LOSS'`
		)[0].cents,
		5000,
	);
	await f.ok(f.post(admin, "finance", { action: "reverse", id }));
	assert.equal(
		(await f.db`select from ledger_transactions where reverses is not null`)
			.length,
		2,
	);
	assert.equal(
		(
			await f.db`select from ledger_entries group by account having account='PLATFORM_LOSS' and sum(cents)<>0`
		).length,
		0,
	);
	assert.equal((await f.me(worker)).work.available, 4500);
});

test("reconciliation identifies a missing refund request once without editing history", async (t) => {
	const f = await fixture(t);
	await f.schedule();
	const job = (await f.ref()).id;
	await f.db.begin(async (tx) => {
		const [h] =
			await tx`insert into ledger_transactions(id,operation,job,kind) values(gen_random_uuid(),'fixture',${job},'refund') returning id`;
		await tx`insert into ledger_entries values(${h.id},'PENDING_REFUNDS',-5000),(${h.id},${`JOB_PAYMENT_LIABILITY:${job}`},5000)`;
	});
	await reconcile(f.db);
	await reconcile(f.db);
	assert.deepEqual(
		(await f.me(admin)).finance.queue.map((r: { reason: string }) => r.reason),
		["Refund request discrepancy"],
	);
	assert.deepEqual((await f.me(owner)).finance.queue, []);
});
test("failed capture allows retry and processor fees stay separate", async (t) => {
	const f = await fixture(t);
	const job = await agreed(f);
	const request = () =>
		f.db.begin((tx) =>
			enqueue(tx, "capture", "demo-HOMEOWNER", child, 5000, job),
		);
	await processAttempt(f.db, await request(), f.now(), {
		async execute(op) {
			return { success: false, cents: op.cents };
		},
	});
	assert.equal((await f.card()).payment, "UNFUNDED");
	await processAttempt(f.db, await request(), f.now(), {
		async execute(op) {
			return { success: true, cents: op.cents, processorFee: 55 };
		},
	});
	assert.equal((await f.card()).payment, "CAPTURED");
	assert.equal(
		(
			await f.db`select cents from ledger_entries where account='PROCESSOR_FEES'`
		)[0].cents,
		55,
	);
});

import { runSchedule } from "../apps/api/dispatch.ts";
import { token } from "../apps/api/visit-data.ts";
import { addDays, instant } from "../packages/domain/recurrence.ts";

async function recurringFixture(t: TestContext) {
	const f = await fixture(t);
	await f.link();
	await f.grant();
	let first = (await f.me(owner)).listing.saturday;
	if (Number(first.slice(-2)) > 21) first = addDays(first, 14);
	const today = addDays(first, -7);
	f.setNow(instant(today, 10));
	const send = (role: string, data: object) => f.post(role, "recurring", data);
	const primary = token("demo-WORKER");
	const terms = {
		primary,
		backup: null,
		skill: "leaves",
		broadcast: false,
		first,
		last: first,
		hour: 10,
		cents: 5000,
		cap: 20000,
		cadence: "weekly",
	};
	async function createPlan(fields: object = {}, backup?: string) {
		const { id } = await f.ok(
			send(owner, {
				...terms,
				...fields,
				action: "create",
				backup: backup ? token(backup) : null,
			}),
		);
		const ref = { id, revision: 1 };
		for (const role of backup ? [worker, backup] : [worker]) {
			const approve = {
				action: "approve",
				...ref,
				candidate: role === worker ? primary : token(role),
			};
			await f.ok(send(role, approve));
			await f.ok(send(guardian, approve));
		}
		return ref;
	}
	const offers = async (role = worker) =>
		(await f.me(role)).recurring.offers as { id: string; day: string }[];
	const take = (offer: string, role = worker) =>
		send(role, { action: "accept", offer });
	return { ...f, createPlan, today, first, terms, offers, take, send };
}
test("recurring restart, quiet delivery, pause, skip and revision isolation", async (t) => {
	const f = await recurringFixture(t);
	f.setNow(instant(f.today, 2, 30));
	const ref = await f.createPlan({ last: addDays(f.first, 14) });
	const db = f.db;
	assert.equal(
		(await db`select from dispatch_offers where response_deadline_at is null`)
			.length,
		3,
	);
	f.setNow(instant(f.today, 10));
	await Promise.all([runSchedule(db, f.now()), runSchedule(db, f.now())]);
	const offers = await f.offers();
	assert.equal(offers.length, 3);
	await f.ok(f.send(owner, { ...ref, action: "pause" }));
	assert.equal((await f.take(offers[0].id)).statusCode, 409);
	await f.ok(f.send(owner, { ...ref, action: "skip" }));
	await f.ok(f.send(owner, { ...ref, action: "resume" }));
	assert.equal((await f.offers()).length, 2);
	await f.ok(
		f.send(owner, { ...ref, action: "edit", ...f.terms, cents: 4200 }),
	);
	assert.equal((await f.offers()).length, 0);
	assert.equal(
		(
			await f.send(worker, {
				...ref,
				action: "approve",
				candidate: f.terms.primary,
			})
		).statusCode,
		409,
	);
});
test("recurring fallback, race, crash recovery and simulated capture", async (t) => {
	const f = await recurringFixture(t),
		db = f.db;
	await f.candidate("backup");
	await f.createPlan({}, "backup");
	const primary = (await f.offers())[0].id;
	await f.ok(f.send(worker, { action: "decline", offer: primary }));
	const offer = (await f.offers("backup"))[0].id;
	assert.equal((await f.take(primary)).statusCode, 409);
	f.hazard(true);
	assert.equal((await f.take(offer, "backup")).statusCode, 409);
	f.hazard(false);
	const answers = await Promise.all([
		f.take(offer, "backup"),
		f.take(offer, "backup"),
	]);
	assert.deepEqual(answers.map((a) => a.statusCode).sort(), [200, 409]);
	assert.equal(
		(await db`select from jobs where state='Awaiting payment'`).length,
		1,
	);
	assert.equal(
		(await db`select from outbox_events where kind='finance.request'`).length,
		1,
	);
	await runSchedule(db, f.now());
	await recoverPayments(db, f.now());
	await recoverPayments(db, f.now());
	assert.equal((await db`select from jobs where state='Scheduled'`).length, 1);
	assert.equal(
		(await db`select from spending_reservations where status='CONSUMED'`)
			.length,
		1,
	);
	assert.equal(
		(await db`select from subscription_dispatches where status='ASSIGNED'`)
			.length,
		1,
	);
});
test("recurring concurrent spending cap and expiry release", async (t) => {
	const f = await recurringFixture(t),
		db = f.db;
	await f.createPlan({
		last: addDays(f.first, 7),
		cap: 5000,
		requireAction: true,
	});
	const answers = await Promise.all(
		(await f.offers()).map((o) => f.take(o.id)),
	);
	assert.deepEqual(answers.map((a) => a.statusCode).sort(), [200, 409]);
	assert.match(
		answers.find((a) => a.statusCode === 409)?.body ?? "",
		/MONTHLY_CAP_EXCEEDED/,
	);
	await runDeadlines(db, () => instant(f.today, 13));
	assert.equal(
		(await db`select from spending_reservations where status='RELEASED'`)
			.length,
		1,
	);
	assert.equal(
		(await db`select from worker_reservations where active`).length,
		0,
	);
});
test("recurring five concurrent claims respect three daily visits and travel", async (t) => {
	const f = await recurringFixture(t);
	for (const hour of [10, 10, 12, 12, 14]) await f.createPlan({ hour });
	const answers = await Promise.all(
		(await f.offers()).map((o) => f.take(o.id)),
	);
	assert.equal(answers.filter((a) => a.statusCode === 200).length, 3);
	assert.equal(
		(await f.db`select from worker_reservations where active`).length,
		3,
	);
});
test("recurring broadcast requires fresh guardian approval for each claimant", async (t) => {
	const f = await recurringFixture(t);
	await f.candidate("east");
	await f.candidate("west");
	await f.db`insert into feature_flags values('broadcast',true) on conflict(name) do update set enabled=true`;
	await f.createPlan({ broadcast: true });
	await f.ok(
		f.send(worker, { action: "decline", offer: (await f.offers())[0].id }),
	);
	const claims = [];
	for (const role of ["east", "west"]) {
		const offer = (await f.offers(role))[0].id;
		assert.match(
			(await f.take(offer, role)).body,
			/GUARDIAN_APPROVAL_REQUIRED/,
		);
		assert.equal(
			(await f.send(owner, { action: "authorize", offer })).statusCode,
			403,
		);
		await f.ok(f.send(guardian, { action: "authorize", offer }));
		claims.push({ role, offer });
	}
	const answers = await Promise.all(claims.map((c) => f.take(c.offer, c.role)));
	assert.deepEqual(answers.map((a) => a.statusCode).sort(), [200, 409]);
});
test("recurring failed capture releases holds before fallback", async (t) => {
	const f = await recurringFixture(t);
	await f.candidate("alternate");
	await f.createPlan({}, "alternate");
	await f.ok(f.take((await f.offers())[0].id));
	const [op] = await f.db`select id from payment_attempts`;
	await processAttempt(f.db, op.id, f.now(), {
		async execute(op) {
			return { success: false, cents: op.cents };
		},
	});
	await runSchedule(f.db, f.now());
	assert.equal((await f.offers("alternate")).length, 1);
	assert.equal((await f.db`select from jobs where state='Canceled'`).length, 1);
	assert.equal(
		(await f.db`select from spending_reservations where status='HELD'`).length,
		0,
	);
});
test("recurring owner recovery, accepted visit survives edit, refund keeps cap consumed", async (t) => {
	const f = await recurringFixture(t);
	const ref = await f.createPlan({ requireAction: true });
	const { id } = await f.ok(f.take((await f.offers())[0].id));
	const job = { id, version: 1, revision: 1 };
	assert.match(
		(await f.post(worker, "jobs", { ...job, action: "start" })).body,
		/PAYMENT_NOT_FUNDED/,
	);
	await f.ok(f.post(owner, "jobs", { ...job, action: "pay" }));
	await f.ok(f.send(owner, { ...f.terms, ...ref, action: "edit", cap: 8000 }));
	assert.equal(
		(
			await f.db`select from recurring_occurrences where job=${id} and status='ASSIGNED' and revision=1`
		).length,
		1,
	);
	f.hazard(true);
	assert.match(
		(await f.post(worker, "jobs", { ...job, version: 2, action: "start" }))
			.body,
		/UNSAFE_WEATHER/,
	);
	await f.ok(f.post(owner, "jobs", { ...job, version: 2, action: "cancel" }));
	assert.equal(
		(await f.db`select from spending_reservations where status='CONSUMED'`)
			.length,
		1,
	);
});
test("recurring consent withdrawal invalidates even after subsequent consent", async (t) => {
	const f = await recurringFixture(t);
	await f.createPlan();
	const offer = (await f.offers())[0].id;
	for (const grant of [false, true]) {
		const policy = (await f.me(guardian)).children[0];
		await f.ok(
			f.post(guardian, "command", {
				action: "consent",
				grant,
				child: policy.child,
				version: policy.version,
			}),
		);
	}
	assert.equal((await f.take(offer)).statusCode, 409);
	assert.equal((await f.offers()).length, 0);
});

test("recurring funded reschedule retains occurrence, original month and one capture", async (t) => {
	const f = await recurringFixture(t);
	await f.createPlan();
	const { id } = await f.ok(f.take((await f.offers())[0].id));
	await recoverPayments(f.db, f.now());
	const before =
		await f.db`select id,original_local from recurring_occurrences where job=${id}`;
	const change = {
		action: "offer",
		id,
		date: addDays(f.first, 35),
		hour: 12,
		cents: 5000,
		revision: 1,
		version: 2,
	};
	await f.ok(f.post(owner, "jobs", change));
	for (const [role, version] of [
		[worker, 3],
		[guardian, 4],
	] as const)
		await f.ok(
			f.post(role, "jobs", { action: "agree", id, revision: 2, version }),
		);
	const after =
		await f.db`select id,original_local from recurring_occurrences where job=${id} and status='ASSIGNED'`;
	assert.deepEqual(after[0], before[0]);
	const [result] =
		await f.db`select service_month::text as month, snapshot->'subscription'->>'occurrence' as visit
 from spending_reservations join job_terms using(job) where revision=2 and job=${id}`;
	assert.equal(result.month.slice(0, 7), f.first.slice(0, 7));
	assert.equal(result.visit, before[0].id);
	assert.equal(
		(await f.db`select from ledger_transactions where kind='capture'`).length,
		1,
	);
});

test("recurring count limit applies across distinct slots and payment recovery is owner-only", async (t) => {
	const f = await recurringFixture(t);
	await f.db`update guardian_policies set daily_visits=1 where child='demo-WORKER'`;
	for (const hour of [10, 14])
		await f.createPlan({ hour, requireAction: true });
	const results = await Promise.all(
		(await f.offers()).map((o) => f.take(o.id)),
	);
	assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409]);
	assert.match(
		results.find((r) => r.statusCode === 409)?.body ?? "",
		/WORKER_CAPACITY_EXCEEDED/,
	);
	for (const role of [worker, guardian, owner]) {
		const list = (await f.me(role)).recurring.list;
		const pending = list
			.map((p: { occurrences: object[] }) => p.occurrences[0])
			.find((v: { status: string }) => v.status === "PENDING_FUNDING");
		assert.equal(
			pending.recovery,
			role === owner ? "PAYMENT_ACTION_REQUIRED" : null,
		);
		assert.equal(!!pending.job, role === owner);
	}
});
test("recurring overnight quiet-hour change defers primary then respects backup hours", async (t) => {
	const f = await recurringFixture(t);
	await f.candidate("late");
	f.setNow(instant(f.today, 2));
	await f.createPlan({}, "late");
	await f.db`update guardian_policies set quiet_end=case when child='late' then 12 else 11 end`;
	f.setNow(instant(f.today, 10));
	await runSchedule(f.db, f.now());
	assert.equal((await f.offers()).length, 0);
	f.setNow(instant(f.today, 11));
	await runSchedule(f.db, f.now());
	await f.ok(
		f.send(worker, { action: "decline", offer: (await f.offers())[0].id }),
	);
	assert.equal((await f.offers("late")).length, 0);
	f.setNow(instant(f.today, 12));
	await runSchedule(f.db, f.now(), false);
	assert.equal((await f.offers("late")).length, 0);
	await runSchedule(f.db, f.now());
	assert.equal((await f.offers("late")).length, 1);
});

import { replay } from "../apps/api/weather.ts";
import type { Rule } from "../packages/domain/weather.ts";
import type { Scenario } from "../packages/providers/weather.ts";

const weather: Rule = {
	metric: "snowfall",
	hours: 12,
	threshold: 3,
	operator: "GTE",
	cooldown: 0,
};
async function weatherFixture(t: TestContext) {
	const f = await recurringFixture(t);
	const play = (scenario: Scenario | "danger" | "safe") =>
		f.db.begin(async (tx) => {
			await tx`select pg_advisory_xact_lock(71003)`;
			await replay(tx, "Solterra Demo", "snowfall", scenario, {
				now: f.now(),
				safe: true,
			});
		});
	return { ...f, play };
}
test("weather 16–20, 25–26: polls, correction withdrawal, freeze and crash recovery", async (t) => {
	const f = await weatherFixture(t),
		db = f.db;
	await f.createPlan({ weather });
	for (let i = 0; i < 4; i++) await f.play("exact");
	assert.equal((await db`select from weather_observations`).length, 12);
	const [offer] = await f.offers();
	await f.play("correctDown");
	assert.equal((await f.take(offer.id)).statusCode, 409);
	await f.play("correctUp");
	await f.ok(f.take((await f.offers())[0].id));
	await f.play("continuous");
	await f.play("correctPeak");
	assert.equal((await db`select from recurring_occurrences`).length, 1);
	assert.equal(
		(
			await db`select from weather_evaluations where outcome='Correction after acceptance'`
		).length,
		1,
	);
	assert.equal(
		(
			await db`select from outbox_events where kind='finance.request' and delivered_at is null`
		).length,
		1,
	);
	await recoverPayments(db, f.now());
	const [job] =
		await db`select j.*,snapshot from jobs j join job_terms t on j.id=t.job`;
	assert.equal(job.state, "Scheduled");
	assert.equal(job.snapshot.weather.reading.value, 3.75);
	assert.equal(job.cents, 5000);
	await f.play("danger");
	f.setNow(instant(f.first, 10));
	assert.match(
		(
			await f.post(worker, "jobs", {
				action: "start",
				id: job.id,
				revision: 1,
				version: 2,
			})
		).body,
		/UNSAFE_WEATHER/,
	);
	await f.play("safe");
	await f.ok(
		f.post(worker, "jobs", {
			action: "start",
			id: job.id,
			revision: 1,
			version: 2,
		}),
	);
});
test("weather 17–18: strict operator and scoped manual confirmation never bypass reliable data", async (t) => {
	const f = await weatherFixture(t);
	const ref = await f.createPlan({ weather: { ...weather, operator: "GT" } });
	await f.play("exact");
	await f.ok(f.send(owner, { ...ref, action: "trigger", confirmed: true }));
	assert.equal((await f.offers()).length, 0);
	await f.play("correctUp");
	assert.equal((await f.offers()).length, 1);
});
test("weather missing interval requires homeowner confirmation and manual retries share identity", async (t) => {
	const f = await weatherFixture(t);
	const ref = await f.createPlan({ weather });
	await f.play("missing");
	const dashboard = await f.ok(
		f.api.inject({
			url: "/api/weather",
			headers: { cookie: f.cookies[owner] },
		}),
	);
	assert.equal(dashboard.episodes[0].covered, false);
	assert.equal(dashboard.rules[0].value, null);
	assert.equal(dashboard.rules[0].rule.operator, weather.operator);
	assert.equal((await f.offers()).length, 0);
	const trigger = { ...ref, action: "trigger", confirmed: true };
	assert.equal((await f.send(worker, trigger)).statusCode, 403);
	await f.ok(f.send(owner, trigger));
	await f.ok(f.send(owner, trigger));
	assert.equal((await f.offers()).length, 1);
});
test("weather 20–24: dry reset, overnight fallback, stale primary and shared monthly limit", async (t) => {
	const f = await weatherFixture(t);
	await f.candidate("alternate");
	await f.createPlan(
		{ weather, last: addDays(f.first, 7), cap: 5000 },
		"alternate",
	);
	f.setNow(instant(f.today, 2));
	await f.play("continuous");
	assert.equal((await f.offers()).length, 0);
	assert.equal(
		(await f.db`select from dispatch_offers where response_deadline_at is null`)
			.length,
		1,
	);
	f.setNow(instant(f.today, 10));
	await runSchedule(f.db, f.now());
	const primary = (await f.offers())[0].id;
	await f.ok(f.send(worker, { action: "decline", offer: primary }));
	const backup = (await f.offers("alternate"))[0].id;
	assert.equal((await f.take(primary)).statusCode, 409);
	await f.ok(f.take(backup, "alternate"));
	await f.play("dry");
	await f.play("next");
	assert.match(
		(await f.take((await f.offers())[0].id)).body,
		/MONTHLY_CAP_EXCEEDED/,
	);
	assert.equal((await f.db`select from weather_episodes`).length, 2);
});
test("weather 23: exactly three of five independent service slots can claim one storm", async (t) => {
	const f = await weatherFixture(t);
	await f.db`update guardian_policies set storm_capacity=3 where child='demo-WORKER'`;
	for (const [offset, hour] of [
		[0, 10],
		[0, 12],
		[0, 14],
		[7, 10],
		[7, 12],
	]) {
		const first = addDays(f.first, offset);
		await f.createPlan({ weather, hour, first, last: first });
	}
	await f.play("exact");
	const offers = await f.offers();
	assert.equal(offers.length, 5);
	const answers = await Promise.all(offers.map((o) => f.take(o.id)));
	assert.equal(answers.filter((r) => r.statusCode === 200).length, 3);
	assert.equal(
		(await f.db`select from worker_reservations where episode is not null`)
			.length,
		3,
	);
	assert.equal((await f.db`select from spending_reservations`).length, 3);
});
test("weather replay refuses nonadmin and unmarked DB, late fill completes coverage", async (t) => {
	const f = await weatherFixture(t);
	const command = { action: "storm", scenario: "exact" };
	assert.equal((await f.send(owner, command)).statusCode, 403);
	assert.notEqual((await f.send(admin, command)).statusCode, 200);
	await f.createPlan({ weather });
	await f.play("missing");
	assert.equal((await f.offers()).length, 0);
	await f.play("exact");
	assert.equal((await f.offers()).length, 1);
});

import sharp from "sharp";

async function neighborhood(t: TestContext) {
	const f = await fixture(t);
	await f.link();
	await f.grant();
	const act = (role: string, data: object) =>
		f.ok(f.post(role, "community", data));
	const read = (role: string, url = "/api/community") =>
		f.api.inject({ url, headers: { cookie: f.cookies[role] } });
	const view = async (role: string, query = "") =>
		f.ok(read(role, `/api/community${query}`));
	for (const name of ["feed", "faves", "search"])
		await act(admin, { action: "feature", name, enabled: true });
	const id = (await act(worker, { action: "showcase", skill: "leaves" })).id;
	const alias = (await view(owner)).directory[0].worker;
	await act(owner, { action: "fave", worker: alias, enabled: true });
	return { ...f, act, read, view, id, alias };
}
test("community 12: structured publishing, search, scoped saves, moderation and consent", async (t) => {
	const f = await neighborhood(t);
	const street = "812 Imaginary Road";
	await f.act(owner, { action: "comment", id: f.id, body: "Great work" });
	await f.act(guardian, { action: "react", id: f.id, reaction: "Helpful" });
	await f.act(owner, {
		action: "recommendation",
		worker: f.alias,
		skill: "leaves",
	});
	await f.act(owner, {
		action: "saveSearch",
		filters: { query: "rake", skill: "leaves" },
	});
	for (const payload of [
		{ action: "update", body: street },
		{ action: "comment", id: f.id, body: street },
		{ action: "saveSearch", filters: { query: street } },
	])
		assert.ok((await f.post(owner, "community", payload)).statusCode >= 400);
	const view = await f.view(owner, "?query=rake&skill=leaves");
	assert.equal(view.directory.length, 1);
	assert.equal(view.posts.length, 3);
	assert.equal(
		view.posts.find((p: { id: string }) => p.id === f.id).reactions,
		1,
	);
	assert.equal(view.saved.length, 1);
	assert.equal((await f.view(guardian)).saved.length, 0);
	assert.ok(view.directory[0].favorite);
	assert.ok(
		!JSON.stringify([
			view,
			await f.me(owner),
			await f.view(owner, `?query=${encodeURIComponent(street)}`),
			await f.db`select payload from outbox_events`,
		]).includes(street),
	);
	const comment = view.posts.find((p: { parent: string }) => p.parent);
	await f.act(worker, { action: "report", id: comment.id });
	const report = (await f.view(admin)).reports[0];
	await f.act(admin, { action: "resolve", id: report.id, hide: true });
	assert.equal((await f.view(owner)).posts.length, 2);
	assert.equal(
		(
			await f.db`select from community_reports where evidence->>'body'='Great work'`
		).length,
		1,
	);
	const policy = (await f.me(guardian)).children[0];
	await f.ok(
		f.post(guardian, "command", {
			action: "consent",
			child: policy.child,
			version: policy.version,
			grant: false,
		}),
	);
	const revoked = await f.view(owner, "?query=rake");
	assert.equal(revoked.posts.length + revoked.directory.length, 0);
	assert.equal((await f.view(owner, "?kind=faves")).directory.length, 0);
	assert.equal(
		(
			await f.post(worker, "community", {
				action: "update",
				body: "Garden care day",
			})
		).statusCode,
		403,
	);
});
test("community media quarantine, independent review, neighborhood scope and immediate blocking", async (t) => {
	const f = await neighborhood(t);
	const png = await sharp({
		create: { width: 10, height: 10, channels: 3, background: "green" },
	})
		.png()
		.toBuffer();
	const data = {
		action: "upload",
		kind: "feed",
		id: f.id,
		mime: "image/png",
		image: png.toString("base64"),
	};
	assert.equal(
		(await f.post(worker, "community", { ...data, mime: "image/jpeg" }))
			.statusCode,
		422,
	);
	const { id } = await f.act(worker, data);
	const url = `/api/media/${id}`;
	assert.equal((await f.read(owner, url)).statusCode, 404);
	assert.equal((await f.read(admin, url)).statusCode, 200);
	const approval = { action: "reviewMedia", id, approve: true };
	assert.equal((await f.post(worker, "community", approval)).statusCode, 403);
	await f.act(admin, approval);
	assert.equal(
		(await f.read(owner, url)).headers["content-type"],
		"image/jpeg",
	);
	await f.db`update users set neighborhood='Maple Grove Demo' where id='demo-ADMIN'`;
	assert.equal((await f.view(admin)).posts.length, 0);
	assert.equal((await f.read(admin, url)).statusCode, 404);
	await f.act(owner, { action: "blockAuthor", id: f.id });
	assert.equal((await f.read(owner, url)).statusCode, 404);
	assert.equal((await f.view(owner)).posts.length, 0);
	assert.equal((await f.view(owner, "?kind=faves")).directory.length, 0);
});
test("community channels fan out once, wait for quiet hours, recheck SMS and suppress on unsubscribe", async (t) => {
	const f = await neighborhood(t);
	const sms = { action: "subscribe", channel: "sms", enabled: true };
	assert.equal((await f.post(owner, "community", sms)).statusCode, 403);
	await f.act(admin, { action: "feature", name: "sms", enabled: true });
	for (const channel of ["email", "push", "sms"])
		await f.act(owner, { ...sms, channel });
	await f.act(owner, { action: "testAlert" });
	const quiet = instant("2032-03-06", 2),
		day = instant("2032-03-06", 10);
	await drain(f.db, quiet);
	await deliver(f.db, quiet);
	const rows = () =>
		f.db`select * from notification_deliveries where recipient='demo-HOMEOWNER' and topic='Neighborhood activity'`;
	assert.equal((await rows()).filter((r) => r.status === "quiet").length, 4);
	await Promise.all([deliver(f.db, day), deliver(f.db, day)]);
	const [event] = await rows();
	await f.db`update notification_deliveries set status='pending' where event_id=${event.event_id}`;
	await deliver(f.db, new Date(+day + 120000));
	const captures = await f.db`select * from channel_captures`;
	assert.equal(captures.length, 3);
	assert.doesNotMatch(
		JSON.stringify(captures.map((c) => c.payload)),
		/address|street|road|Solterra|\d/i,
	);
	assert.equal(
		(await f.db`select from notifications where event_id=${event.event_id}`)
			.length,
		1,
	);
	await f.act(owner, { action: "testAlert" });
	await f.act(owner, { ...sms, channel: "push", enabled: false });
	await f.act(admin, { action: "feature", name: "sms", enabled: false });
	await drain(f.db, day);
	await deliver(f.db, day);
	assert.equal(
		(await rows()).filter((r) => r.status === "suppressed").length,
		2,
	);
});
test("composer keeps notes and pin off public and unfunded cards and rechecks consent", async (t) => {
	const f = await fixture(t);
	await f.link();
	await f.grant();
	const pin = { x: 371, y: 819 };
	const id = await f.create({
		title: "Rake leaves",
		description: "123 Imaginary Road",
		pin,
		estimate: 45,
	});
	const detail = async (role: string) =>
		(
			await f.api.inject({
				url: `/api/jobs/${id}`,
				headers: { cookie: f.cookies[role] },
			})
		).json();
	const publicCard = await f.card(worker);
	assert.equal(publicCard.post.title, "Rake leaves");
	assert.equal(publicCard.post.estimate, 45);
	assert.doesNotMatch(JSON.stringify(publicCard), /Imaginary|371,|819}|pin_x/);
	await f.invite();
	await f.act(worker, "accept");
	await f.act(guardian, "allow");
	await f.act(worker, "offer", f.offer);
	await f.act(owner, "agree");
	await f.act(guardian, "agree");
	assert.equal((await detail(worker)).pin, undefined);
	await f.act(owner, "pay");
	for (const role of [worker, guardian])
		assert.deepEqual((await detail(role)).pin, pin);
	assert.equal((await f.card(worker)).pin, undefined);
	await f.db`update guardian_policies set consent=false where child='demo-WORKER'`;
	assert.equal((await detail(worker)).pin, undefined);
});

test("private draft publication and targeted invitation are atomic", async (t) => {
	const f = await fixture(t);
	await f.link();
	await f.grant();
	const attachment = {
		title: "Weekend help",
		description: "Please rake the leaves",
		pin: { x: 723, y: 831 },
		estimate: 45,
	};
	const request = {
		action: "post",
		cents: 5000,
		draft: {
			skill: "leaves",
			date: (await f.me(owner)).listing.saturday,
			hour: 10,
			indoor: false,
			equipment: "Hand rake",
		},
	};
	const { id } = await f.ok(
		f.post(owner, "jobs", { ...request, saveDraft: true, post: attachment }),
	);
	const view = (await f.me(owner)).work;
	assert.equal(view.cards.length, 0);
	assert.equal(view.drafts[0].content.post.title, attachment.title);
	assert.equal(view.drafts[0].content.post.pin, undefined);
	assert.deepEqual((await f.me(worker)).work.drafts, []);
	const payload = {
		...request,
		draftId: id,
		post: { ...attachment, pin: undefined },
	};
	assert.equal(
		(await f.post(owner, "jobs", { ...payload, inviteAlias: "Unavailable" }))
			.statusCode,
		409,
	);
	await f.ok(
		f.post(owner, "jobs", { ...payload, inviteAlias: "Fictional WORKER" }),
	);
	assert.equal((await f.me(owner)).work.drafts.length, 0);
	const card = (await f.me(worker)).work.cards[0];
	assert.equal(card.invited, true);
	assert.equal(card.post.located, true);
	assert.equal(card.post.pin, undefined);
	assert.equal(card.state, "Requested");
	assert.equal((await f.post(owner, "jobs", payload)).statusCode, 409);
});
test("interest is a signal only and acceptance still needs an invitation", async (t) => {
	const f = await fixture(t);
	await f.link();
	await f.grant();
	await f.create();
	await f.act(worker, "interest");
	assert.equal((await f.card()).choices[0].interested, true);
	assert.notEqual((await f.cmd(worker, "accept")).statusCode, 200);
	await f.invite();
	await f.act(worker, "accept");
	assert.equal((await f.card()).state, "Guardian review");
});
