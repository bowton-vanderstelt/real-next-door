import { randomBytes } from "node:crypto";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import { verify } from "@node-rs/argon2";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import type postgres from "postgres";
import { z } from "zod";
import { draft, schedule } from "../../packages/contracts/catalog.ts";
import {
	communityCommand,
	filters,
} from "../../packages/contracts/community.ts";
import { command, login, role } from "../../packages/contracts/identity.ts";
import {
	type config,
	health,
	requireDemo,
} from "../../packages/contracts/index.ts";
import { jobCommand } from "../../packages/contracts/jobs.ts";
import { recurring } from "../../packages/contracts/recurring.ts";
import { type Actor, active, apply, Denied, digest } from "./authority.ts";
import { board, preview, saveSchedule } from "./catalog.ts";
import { community, imageBytes, mutate, tracker } from "./community.ts";
import { timing } from "./dispatch.ts";
import { runJob } from "./job-command.ts";
import { load, options, protectJobs } from "./job-data.ts";
import { dashboard } from "./job-view.ts";
import { processAttempt } from "./payments.ts";
import { realtime } from "./realtime.ts";
import { finance, resolve, review } from "./reconciliation.ts";
import { change, recurringView } from "./recurring.ts";
import { hub, intervene, safety } from "./safety.ts";

export async function buildApi(
	sql: postgres.Sql,
	settings: ReturnType<typeof config>,
	simulation = { now: () => new Date(), safe: () => true },
) {
	const api = Fastify({ bodyLimit: 4096 });
	const prod = settings.APP_ENV === "production";
	const origin = prod ? process.env.WEB_ORIGIN : "http://localhost:3000";
	const secure = prod || process.env.NODE_ENV === "production";
	const cookieOptions = {
		httpOnly: true,
		sameSite: "strict",
		secure,
		path: "/",
	} as const;
	const key = secure ? "__Host-bowton" : "bowton";
	const token = (req: FastifyRequest) => digest(req.cookies[key] ?? "");
	const limited = {
		config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
	};
	await api.register(cookie);
	await api.register(rateLimit, { global: false });
	api.addHook("onRequest", async (req, res) => {
		res.header("Cache-Control", "private, no-store");
		if (req.method === "POST") {
			if (prod && req.url === "/api/demo")
				throw new Denied("FEATURE_LOCKED_BY_DEPLOYMENT");
			if (!origin || req.headers.origin !== origin)
				throw new Denied("ORIGIN_DENIED");
			if (req.headers["content-type"]?.split(";")[0] !== "application/json")
				throw new Denied("JSON_REQUIRED", 415);
		}
	});
	api.setErrorHandler((err: Error & { statusCode?: number }, _, res) => {
		const status = err instanceof z.ZodError ? 400 : (err.statusCode ?? 500);
		res.code(status).send({
			error:
				err instanceof Denied
					? err.message
					: status === 429
						? "RATE_LIMITED"
						: status === 500
							? "INTERNAL_ERROR"
							: "INVALID_REQUEST",
		});
	});
	realtime(api, sql, origin, prod, key);
	api.get("/health", () => health.parse({ status: "ok", simulation: true }));
	async function issue(
		req: FastifyRequest,
		res: FastifyReply,
		id: string,
		selected: string,
	) {
		const secret = randomBytes(32).toString("hex");
		await sql.begin(async (tx) => {
			await tx`delete from sessions where token_hash=${token(req)} or expires_at<=now()`;
			const [session] =
				await tx`insert into sessions select ${digest(secret)},user_id,role,now()+interval '8 hours' from user_roles where user_id=${id} and role=${selected} returning role`;
			if (!session) throw new Denied();
		});
		res.setCookie(key, secret, { ...cookieOptions, maxAge: 28800 });
		return { ok: true };
	}
	async function authenticated<T>(
		req: FastifyRequest,
		fn: (tx: postgres.TransactionSql, a: Actor) => Promise<T>,
	) {
		return sql.begin(async (tx) => {
			// Order policy changes, pair-wide interventions and monetary commands in the
			// single demo database. Acquire before session and job locks to avoid inversion.
			if (
				(req.method === "POST" && req.url !== "/api/board/preview") ||
				req.url.startsWith("/api/jobs/")
			)
				await tx`select pg_advisory_xact_lock(71003)`;
			const [a] = await tx<
				Actor[]
			>`select u.id,u.adult_verified,u.neighborhood,s.role from sessions s join users u on s.user_id=u.id where token_hash=${token(req)} and expires_at>now() and (not u.fixture or ${!prod}) for update of s`;
			if (!a) throw new Denied("AUTH_REQUIRED", 401);
			return fn(tx, a);
		});
	}
	api.post("/api/login", limited, async (req, res) => {
		const b = login.parse(req.body);
		const [u] =
			await sql`select id,password_hash from users where id=${b.user} and (not fixture or ${!prod})`;
		if (!u?.password_hash || !(await verify(u.password_hash, b.password)))
			throw new Denied("AUTH_REQUIRED", 401);
		return issue(req, res, u.id, b.role);
	});
	api.post("/api/demo", limited, async (req, res) => {
		if (prod) throw new Denied("FEATURE_LOCKED_BY_DEPLOYMENT");
		requireDemo(settings, "role");
		const selected = z.strictObject({ role }).parse(req.body).role;
		const [u] =
			await sql`select id from users where id=${`demo-${selected}`} and fixture`;
		if (!u) throw new Denied();
		return issue(req, res, u.id, selected);
	});
	api.post("/api/role", async (req) =>
		authenticated(req, async (tx, a) => {
			const selected = z.strictObject({ role }).parse(req.body).role;
			const [r] =
				await tx`update sessions set role=${selected} where token_hash=${token(req)} and exists(select from user_roles where user_id=${a.id} and role=${selected}) returning role`;
			if (!r) throw new Denied();
			return { ok: true };
		}),
	);
	api.post("/api/logout", async (req, res) => {
		const { all } = z.strictObject({ all: z.boolean() }).parse(req.body);
		await authenticated(req, async (tx, a) => {
			await tx`delete from sessions where token_hash=${token(req)} or (${all} and user_id=${a.id})`;
		});
		res.clearCookie(key, cookieOptions);
		return { ok: true };
	});
	api.get("/api/me", async (req) =>
		authenticated(req, async (tx, a) => {
			const enabled = await active(tx, a.id, a.neighborhood);
			const roles = await tx`select role from user_roles where user_id=${a.id}`;
			const memberships =
				await tx`select neighborhood,status from neighborhood_memberships where user_id=${a.id}`;
			const children =
				enabled && a.role === "GUARDIAN" && a.adult_verified
					? await tx`select p.*,l.designated,u.alias,
 array(select skill from service_offerings where worker=p.child) as offerings,
 (select json_agg(json_build_object('action',action,'at',recorded_at,'actor',actor,'consent',snapshot->'consent') order by recorded_at desc) from guardian_consent_history where child=p.child) as history,array(select guardian from guardian_links where child=p.child and guardian<>l.guardian) as others from guardian_links l join guardian_policies p using(child) join users u on u.id=l.child where l.guardian=${a.id}`
					: [];
			const listing =
				enabled && (a.role === "HOMEOWNER" || a.role === "WORKER")
					? await board(tx, a)
					: null;
			const workers = listing?.workers ?? [];
			const requests =
				enabled && a.role === "ADMIN"
					? await tx`select id,applicant,neighborhood from verification_requests where status='pending' and neighborhood in (select neighborhood from neighborhood_memberships where user_id=${a.id} and status='active')`
					: [];
			const members =
				enabled && a.role === "ADMIN"
					? await tx`select user_id,neighborhood from neighborhood_memberships where status='active' and user_id<>${a.id} and neighborhood in (select neighborhood from neighborhood_memberships where user_id=${a.id} and status='active')`
					: [];
			return {
				id: a.id,
				recurring: enabled ? await recurringView(tx, a) : null,
				finance: enabled ? await finance(tx, a) : null,
				hub: enabled ? await hub(tx, a) : null,
				work: enabled ? await dashboard(tx, a) : null,
				role: a.role,
				enabled,
				roles,
				memberships,
				children,
				workers,
				listing,
				requests,
				members,
			};
		}),
	);
	api.post(
		"/api/command",
		{ config: { rateLimit: { max: 40, timeWindow: "1 minute" } } },
		async (req, res) => {
			const b = z.union([command, schedule]).parse(req.body);
			const requestId = z.uuid().parse(req.headers["idempotency-key"]);
			const result = await authenticated(req, async (tx, a) => {
				const [receipt] =
					await tx`insert into identity_receipts(actor,request_id) values(${a.id},${requestId}) on conflict do nothing returning request_id`;
				if (!receipt) throw new Denied("DUPLICATE_COMMAND", 409);
				if (b.action === "schedule") return saveSchedule(tx, a, b);
				const response = await apply(tx, a, b);
				if (["consent", "suspend", "unlink", "designate"].includes(b.action))
					await protectJobs(tx, a);
				return response;
			});
			if ("error" in result && result.error) res.code(403);
			return result;
		},
	);
	api.post(
		"/api/board/preview",
		{ config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
		async (req) => {
			const { cents, ...d } = draft
				.extend({ cents: z.int().min(1).max(100000).optional() })
				.parse(req.body);
			return authenticated(req, (tx, a) => preview(tx, a, d, cents));
		},
	);
	api.post(
		"/api/jobs",
		{ config: { rateLimit: { max: 120, timeWindow: "1 minute" } } },
		async (req) => {
			const b = jobCommand.parse(req.body);
			const key = z.uuid().parse(req.headers["idempotency-key"]);
			const result = await authenticated(req, async (tx, a) => {
				const [receipt] =
					await tx`insert into identity_receipts(actor,request_id) values(${a.id},${key}) on conflict do nothing returning request_id`;
				if (!receipt) throw new Denied("DUPLICATE_COMMAND", 409);
				return runJob(tx, a, b, key, !prod, simulation);
			});
			if ("operation" in result && result.operation) {
				await processAttempt(sql, result.operation, simulation.now());
				const [attempt] =
					await sql`select status from payment_attempts where id=${result.operation}`;
				if (attempt.status !== "succeeded")
					return { operation: result.operation, status: attempt.status };
			}
			return result;
		},
	);
	api.post(
		"/api/safety",
		{ config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
		async (req) => {
			const b = safety.parse(req.body);
			const key = z.uuid().parse(req.headers["idempotency-key"]);
			return authenticated(req, async (tx, a) => {
				const [receipt] =
					await tx`insert into identity_receipts(actor,request_id) values(${a.id},${key}) on conflict do nothing returning request_id`;
				if (!receipt) throw new Denied("DUPLICATE_COMMAND", 409);
				return intervene(tx, a, b, key);
			});
		},
	);
	api.get("/api/jobs/:id", async (req) =>
		authenticated(req, async (tx, a) => {
			const { id } = z.object({ id: z.uuid() }).parse(req.params);
			if (!(await active(tx, a.id, a.neighborhood))) throw new Denied();
			const card = (await dashboard(tx, a)).cards.find((c) => c.id === id);
			if (!card) throw new Denied("NOT_FOUND", 404);
			if (
				card.post?.located &&
				(card.worker || card.guardian) &&
				card.contact &&
				!card.threadHidden &&
				card.payment === "CAPTURED" &&
				["Scheduled", "Working"].includes(card.state)
			) {
				const [pin] =
					await tx`select p.pin_x x,p.pin_y y from job_posts p join jobs j on j.id=p.job join guardian_policies g on g.child=j.worker join service_categories c on c.skill=j.skill where j.id=${id} and j.version=${card.version} and c.enabled and g.local_scope and j.skill=any(g.categories) and j.cents<=g.max_price and neighbor(j.worker,j.owner_id) and neighbor(${a.id},j.owner_id)`;
				if (pin) {
					const job = await load(tx, id);
					if ((await options(tx, job, true)).some((w) => w.id === job.worker))
						return { ...card, pin };
				}
			}
			return card;
		}),
	);
	api.post(
		"/api/recurring",
		{ config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
		async (req) => {
			const b = recurring.parse(req.body);
			const key = z.uuid().parse(req.headers["idempotency-key"]);
			return authenticated(req, async (tx, a) => {
				const [receipt] =
					await tx`insert into identity_receipts(actor,request_id) values(${a.id},${key}) on conflict do nothing returning request_id`;
				if (!receipt) throw new Denied("DUPLICATE_COMMAND", 409);
				const id = await change(
					tx,
					a,
					b,
					await timing(tx, simulation.now(), simulation.safe()),
					!prod,
				);
				return { ok: true, id };
			});
		},
	);
	api.get("/api/weather", async (req) => authenticated(req, tracker));
	api.get("/api/community", async (req) =>
		authenticated(req, (tx, a) =>
			community(tx, a, filters.parse(req.query), prod),
		),
	);
	api.get("/api/media/:id", async (req, res) => {
		const { id } = z.object({ id: z.uuid() }).parse(req.params);
		const bytes = await authenticated(req, (tx, a) => imageBytes(tx, a, id));
		return res
			.type("image/jpeg")
			.header("X-Content-Type-Options", "nosniff")
			.send(bytes);
	});
	api.post(
		"/api/community",
		{
			bodyLimit: 710000,
			config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
		},
		async (req) => {
			const b = communityCommand.parse(req.body);
			const key = z.uuid().parse(req.headers["idempotency-key"]);
			return authenticated(req, async (tx, a) => {
				const [receipt] =
					await tx`insert into identity_receipts(actor,request_id) values(${a.id},${key}) on conflict do nothing returning request_id`;
				if (!receipt) throw new Denied("DUPLICATE_COMMAND", 409);
				return { ok: true, id: await mutate(tx, a, b, prod) };
			});
		},
	);
	api.get("/api/finance", async (req) => authenticated(req, finance));
	api.post("/api/finance", limited, async (req) => {
		const input = review.parse(req.body);
		const key = z.uuid().parse(req.headers["idempotency-key"]);
		return authenticated(req, async (tx, a) => {
			const [receipt] =
				await tx`insert into identity_receipts(actor,request_id) values(${a.id},${key}) on conflict do nothing returning request_id`;
			if (!receipt) throw new Denied("DUPLICATE_COMMAND", 409);
			return resolve(tx, a, input, !prod);
		});
	});
	return api;
}
