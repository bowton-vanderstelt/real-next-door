import { enqueue, journal } from "./finance-data.ts";
import type postgres from "postgres";
import { randomUUID } from "node:crypto";
import { postings, type Movement } from "../../packages/domain/ledger.ts";
import { State as S, transitions } from "../../packages/domain/index.ts";
import { catalog, type Skill } from "../../packages/domain/catalog.ts";
import { Denied, digest, type Actor } from "./authority.ts";
import { candidates } from "./catalog.ts";
export type Tx = postgres.TransactionSql;
export type Job = {
	id: string;
	owner_id: string;
	worker: string | null;
	neighborhood: string;
	skill: Skill;
	date: string;
	hour: number;
	cents: number;
	state: S;
	payment: string;
	version: number;
	revision: number;
	frozen: boolean;
};
export function check(
	ok: unknown,
	code = "FORBIDDEN",
	status = 403,
): asserts ok {
	if (!ok) throw new Denied(code, status);
}
export function next(j: Job, action: string) {
	const target = (transitions[j.state] as Record<string, S>)[action];
	check(target, "INVALID_STATE", 409);
	return target;
}
export async function load(tx: Tx, id: string) {
	const [j] = await tx<
		Job[]
	>`select *,service_date::text as date from jobs where id=${id} for update`;
	check(j, "NOT_FOUND", 404);
	return j;
}
export async function save(tx: Tx, j: Job, state: S, now = new Date()) {
	const [saved] =
		await tx`update jobs set version=version+1,state=${state},worker=${j.worker},revision=${j.revision},service_date=${j.date},hour=${j.hour},cents=${j.cents},payment=${j.payment},finished_at=case when ${state}::text='Confirm completion' then ${now.toISOString()}::timestamptz else finished_at end where id=${j.id} and version=${j.version} returning version`;
	check(saved, "JOB_VERSION_CONFLICT", 409);
}
export async function audit(tx: Tx, a: Actor, id: string, action: string) {
	await tx`insert into outbox_events(id,kind,payload,due_at) values(${randomUUID()},'job.changed',${JSON.stringify({ actor: a.id, role: a.role, id, action })}::text::jsonb,now())`;
}
export async function balance(tx: Tx, worker: string) {
	const [row] =
		await tx`select -coalesce(sum(cents),0) as amount from ledger_entries where account in (${`worker:${worker}`},${`WORKER_PAYABLE:${worker}`})`;
	return Number(row.amount);
}
export async function book(
	tx: Tx,
	kind: Movement,
	operation: string,
	worker: string,
	cents: number,
	job: string | null,
	award = 0,
) {
	const entries = postings(kind, job, worker, cents, award);
	let provider = kind === "capture" || kind === "withdrawal" ? operation : null;
	const refund = -(entries.PENDING_REFUNDS ?? 0);
	if (job && refund > 0) {
		const [source] = await tx`select owner_id from jobs where id=${job}`;
		provider = await enqueue(
			tx,
			"refund",
			source.owner_id,
			worker,
			refund,
			job,
		);
	}
	await journal(tx, kind, operation, job, provider, entries);
}
export async function options(tx: Tx, j: Job, atStart = false) {
	const [clock] =
		await tx`select ((now() at time zone 'America/Denver')::date - ${atStart ? 1 : 0}::integer)::text as day`;
	const owner = {
		id: j.owner_id,
		role: "HOMEOWNER",
		adult_verified: true,
		neighborhood: j.neighborhood,
	};
	const draft = {
		skill: j.skill,
		date: j.date,
		hour: j.hour,
		indoor: false,
		equipment: catalog[j.skill].equipment,
	};
	return (await candidates(tx, owner, draft, clock.day, j.cents)).map((w) => ({
		...w,
		candidate: digest(`${j.id}:${w.id}`),
	}));
}
export async function authority(tx: Tx, a: Actor, j: Job) {
	const [link] =
		await tx`select guardian,designated from guardian_links where child=${j.worker} and guardian=${a.id}`;
	const owner = a.role === "HOMEOWNER" && a.id === j.owner_id;
	const worker = a.role === "WORKER" && a.id === j.worker;
	const guardian =
		a.role === "GUARDIAN" && a.adult_verified && !!link && a.id !== j.owner_id;
	const approver = guardian && !!link.designated;
	const [invitation] =
		await tx`select worker from job_invitations where job=${j.id} and worker=${a.id} and status='pending'`;
	const invited =
		a.role === "WORKER" && !!invitation && j.state === S.Requested;
	const [adminArea] =
		await tx`select 1 from neighborhood_memberships where user_id=${a.id} and neighborhood=${j.neighborhood} and status='active'`;
	const admin =
		a.role === "ADMIN" &&
		!!adminArea &&
		a.id !== j.owner_id &&
		a.id !== j.worker &&
		!link;
	const [visible] =
		await tx`select 1 from visible_workers where id=${j.worker} and neighborhood=${j.neighborhood} and not exists(select from guardian_links where child=${j.worker} and guardian=${j.owner_id}) and not exists(select from blocks where (actor=${j.worker} and target=${j.owner_id}) or (actor=${j.owner_id} and target=${j.worker})) and exists(select from neighborhood_memberships where user_id=${j.owner_id} and neighborhood=${j.neighborhood} and status='active')`;
	return {
		owner,
		worker,
		guardian,
		approver,
		invited,
		admin,
		party: owner || worker || guardian,
		contact: !!visible && !j.frozen,
	};
}
export async function stop(
	tx: Tx,
	j: Job,
	a: Actor,
	reason: string,
	now = new Date(),
) {
	if ([S.Working, S.Confirm].includes(j.state)) {
		await tx`insert into disputes(job,actor,reason,opened_at,deadline) values(${j.id},${a.id},${reason},${now.toISOString()},${now.toISOString()}::timestamptz+interval '72 hours')`;
		await save(tx, j, next(j, "dispute"));
	} else if (![S.Paid, S.Refunded, S.Canceled, S.Disputed].includes(j.state)) {
		if (j.payment === "CAPTURED") {
			check(j.worker);
			await book(tx, "refund", `refund:${j.id}`, j.worker, j.cents, j.id);
			j.payment = "REFUNDED";
		}
		await tx`update job_invitations set status='invalidated' where job=${j.id} and status='pending'`;
		await save(tx, j, j.payment === "REFUNDED" ? S.Refunded : S.Canceled);
	}
}
export async function protectJobs(tx: Tx, a: Actor) {
	const invalidated =
		await tx`update job_invitations i set status='invalidated' from jobs j
where i.job=j.id and i.status='pending' and
(not exists(select from visible_workers where id=i.worker and neighborhood=j.neighborhood)
or not exists(select from neighborhood_memberships where user_id=j.owner_id and neighborhood=j.neighborhood and status='active')
or exists(select from guardian_policies p where p.child=i.worker and (not p.local_scope or not j.skill=any(p.categories) or j.cents>p.max_price))
or exists(select from blocks where (actor=i.worker and target=j.owner_id) or (actor=j.owner_id and target=i.worker)))
returning i.job`;
	for (const { job } of invalidated) {
		await tx`update jobs set version=version+1,state=case when exists(select from job_invitations where job=${job} and status='pending') then 'Requested' else 'Posted' end where id=${job} and state='Requested'`;
		await audit(tx, a, job, "invitation-revoked");
	}
	const holds =
		await tx`select id from jobs j where worker is not null and state in ('Guardian review','Negotiating','Awaiting payment','Scheduled') and not frozen and (not exists(select from visible_workers where id=j.worker)
or not exists(select from neighborhood_memberships where user_id=j.owner_id and neighborhood=j.neighborhood and status='active')) for update`;
	for (const row of holds) {
		const j = await load(tx, row.id);
		if (j.payment === "CAPTURED")
			await tx`update jobs set frozen=true, version=version+1 where id=${j.id}`;
		else await stop(tx, j, a, "Approval withdrawn");
		await audit(tx, a, j.id, "authority-hold");
	}
	await tx`update notification_deliveries d set status='suppressed' where status in ('pending','failed','quiet') and not exists(select from permitted_alerts p where p.event_id=d.event_id and p.recipient=d.recipient)`;
	const rows = await tx<
		Job[]
	>`select j.*,j.service_date::text as date from jobs j where worker is not null and state in ('Working','Confirm completion') and (not exists(select from visible_workers where id=j.worker)
or not exists(select from neighborhood_memberships where user_id=j.owner_id and neighborhood=j.neighborhood and status='active')) for update`;
	for (const j of rows) {
		await stop(tx, j, a, "Authority revoked");
		await audit(tx, a, j.id, "safe-stop");
	}
}

export async function expireHolds(tx: Tx, now: Date) {
	await tx`select pg_advisory_xact_lock(71003)`;
	const due =
		await tx`select id from jobs where frozen and payment='CAPTURED' and state in ('Negotiating','Scheduled') and (service_date+make_time(hour,0,0)) at time zone 'America/Denver' <= ${now.toISOString()} for update`;
	for (const row of due) {
		const j = await load(tx, row.id);
		const system = {
			id: "system",
			role: "SYSTEM",
			neighborhood: j.neighborhood,
			adult_verified: false,
		};
		await stop(tx, j, system, "Consent hold expired");
		await audit(tx, system, j.id, "hold-expired");
	}
}

export async function release(tx: Tx, j: Job) {
	check(j.worker && j.payment === "CAPTURED");
	const state = next(j, "release");
	await book(tx, "release", `result:${j.id}`, j.worker, j.cents, j.id, j.cents);
	j.payment = "RELEASED";
	await save(tx, j, state);
}
