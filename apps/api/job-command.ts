import { randomUUID } from "node:crypto";
import type { JobCommand } from "../../packages/contracts/jobs.ts";
import { localOnly } from "../../packages/db/index.ts";
import { catalog } from "../../packages/domain/catalog.ts";
import { State as S } from "../../packages/domain/index.ts";
import { type Actor, active } from "./authority.ts";
import { preview } from "./catalog.ts";
import { enqueue, journal } from "./finance-data.ts";
import {
	audit,
	authority,
	balance,
	book,
	check,
	load,
	next,
	options,
	protectJobs,
	release,
	save,
	stop,
	type Tx,
} from "./job-data.ts";
import { room, safeArea } from "./visit-data.ts";

function approved(votes: readonly { role: string }[]) {
	return ["HOMEOWNER", "WORKER", "GUARDIAN"].every((role) =>
		votes.some((v) => v.role === role),
	);
}
export async function runJob(
	tx: Tx,
	a: Actor,
	b: JobCommand,
	_key: string,
	demo: boolean,
	simulation: { now: () => Date; safe: () => boolean },
	confirmed?: string,
) {
	check(await active(tx, a.id, a.neighborhood));
	if (b.action === "post") {
		await preview(tx, a, b.draft);
		if (b.draftId) {
			const [prior] =
				await tx`delete from job_drafts where id=${b.draftId} and author=${a.id} and neighborhood=${a.neighborhood} returning content`;
			check(prior, "STALE_DRAFT", 409);
			if (b.post && !b.post.pin && prior.content.post?.pin)
				b.post.pin = prior.content.post.pin;
		}
		const id = randomUUID();
		if (b.saveDraft) {
			check(b.post && !b.inviteAlias);
			await tx`insert into job_drafts values(${id},${a.id},${a.neighborhood},${JSON.stringify({ draft: b.draft, post: b.post, cents: b.cents })}::text::jsonb)`;
			return { id };
		}
		await tx`insert into jobs(id,owner_id,neighborhood,skill,service_date,hour,cents) values(${id},${a.id},${a.neighborhood},${b.draft.skill},${b.draft.date},${b.draft.hour},${b.cents})`;
		if (b.post)
			await tx`insert into job_posts values(${id},${b.post.title},${b.post.description},${b.post.estimate},${b.post.pin?.x ?? null},${b.post.pin?.y ?? null})`;
		if (b.inviteAlias) {
			const job = await load(tx, id);
			const eligible = (await options(tx, job)).filter(
				(m) => m.alias === b.inviteAlias,
			);
			check(eligible.length === 1, "NOT_ELIGIBLE", 409);
			await tx`insert into job_invitations values(${id},${eligible[0].id},'pending')`;
			await save(tx, job, S.Requested);
			await audit(tx, a, id, "invite");
		}
		await audit(tx, a, id, b.action);
		return { id };
	}
	if (b.action === "withdraw") {
		check(a.role === "GUARDIAN" && a.adult_verified);
		const [link] =
			await tx`select * from guardian_links where guardian=${a.id} and child=${b.child} and designated and not exists(select from guardian_policies where child=${b.child} and paused) for update`;
		check(link);
		const amount = await balance(tx, b.child);
		check(amount > 0, "INSUFFICIENT_BALANCE", 409);
		const operation = await enqueue(
			tx,
			"transfer",
			a.id,
			b.child,
			amount,
			null,
		);
		await tx`insert into withdrawal_reservations(operation,worker,cents) values(${operation},${b.child},${amount})`;
		await journal(tx, "reserve", `reserve:${operation}`, null, operation, {
			[`WORKER_PAYABLE:${b.child}`]: amount,
			[`PENDING_WITHDRAWALS:${b.child}`]: -amount,
		});
		await audit(tx, a, b.child, b.action);
		return { operation, withdrawn: amount };
	}
	const j = await load(tx, b.id);
	const { owner, worker, approver, admin, party, invited, contact } =
		await authority(tx, a, j);
	if (b.action === "interest") {
		check(
			a.role === "WORKER" &&
				!invited &&
				[S.Posted, S.Requested].includes(j.state) &&
				(await options(tx, j)).some((m) => m.id === a.id),
		);
		await tx`insert into job_interest values(${j.id},${a.id}) on conflict do nothing`;
		return { ok: true };
	}
	check(party || admin || invited);
	const id = j.id;
	const action = b.action;
	const terminal = [S.Paid, S.Canceled, S.Refunded].includes(j.state);
	if (action !== "pay" || confirmed) await audit(tx, a, id, action);
	if (action === "report" || action === "block") {
		check(party && j.worker);
		await tx`insert into reports(id,job,reporter,reason,evidence)
 select ${randomUUID()},${id},${a.id},${b.action === "report" ? (b.reason ?? action) : action},jsonb_build_object('job',to_jsonb(jobs),'messages',(select jsonb_agg(m order by seq) from job_messages m where job=${id}),'terms',(select jsonb_agg(t) from job_terms t where job=${id})) from jobs where jobs.id=${id}`;
		if (action === "block") {
			await tx`insert into blocks values(${owner ? j.owner_id : j.worker},${owner ? j.worker : j.owner_id}) on conflict do nothing`;
			await tx`insert into block_owners values(${owner ? j.owner_id : j.worker},${owner ? j.worker : j.owner_id},${a.id}) on conflict do nothing`;
			const affected =
				await tx`select id from jobs where owner_id=${j.owner_id} and worker=${j.worker} order by id for update`;
			for (const row of affected) {
				await stop(tx, await load(tx, row.id), a, "Contact blocked");
				await audit(tx, a, row.id, "contact-blocked");
			}
			await protectJobs(tx, a);
		}
		return { ok: true };
	}
	if (b.action === "moderate") {
		check(admin);
		const [row] =
			await tx`insert into moderation_actions select id,${a.id},${b.hide},now() from reports where id=${b.report} and job=${id} on conflict do nothing returning report`;
		check(row, "REPORT_CLOSED", 409);
		return { ok: true };
	}
	if (b.action === "message") {
		check(
			contact &&
				party &&
				[S.Negotiating, S.Awaiting, S.Scheduled, S.Working, S.Confirm].includes(
					j.state,
				),
		);
		check(
			!(
				await tx`select 1 from moderation_actions m join reports r on r.id=m.report where r.job=${id} and m.hide`
			).length,
			"THREAD_HIDDEN",
		);
		await tx`insert into job_messages(job,sender,role,preset) values(${id},${a.id},${a.role},${b.preset})`;
		return { ok: true };
	}
	if (b.action === "reviewJob") {
		check((owner || worker) && j.state === S.Paid && contact);
		const [review] =
			await tx`insert into job_reviews values(${id},${a.id},${b.stars},${b.preset}) on conflict do nothing returning job`;
		check(review, "ALREADY_REVIEWED", 409);
		return { ok: true };
	}
	check(j.revision === b.revision, "TERMS_REVISION_STALE", 409);
	check(j.version === b.version, "JOB_VERSION_CONFLICT", 409);
	if (action === "cancel" || action === "dispute") {
		check(party && !terminal && j.state !== S.Disputed);
		check(
			[S.Working, S.Confirm].includes(j.state) === (action === "dispute"),
			"INVALID_STATE",
			409,
		);
		await stop(tx, j, a, action, simulation.now());
		return { ok: true };
	}
	if (b.action === "invite") {
		check(owner && [S.Posted, S.Requested].includes(j.state));
		const match = (await options(tx, j)).find(
			(w) => w.candidate === b.candidate,
		);
		check(match, "NOT_ELIGIBLE", 409);
		const [row] =
			await tx`insert into job_invitations values(${id},${match.id},'pending') on conflict(job,worker) do update set status='pending' where job_invitations.status<>'pending' returning worker`;
		check(row, "ALREADY_INVITED", 409);
		await save(tx, j, S.Requested);
	} else if (action === "accept") {
		check(invited && (await options(tx, j)).some((w) => w.id === a.id));
		await tx`update job_invitations set status=case when worker=${a.id} then 'accepted' else 'invalidated' end where job=${id} and status='pending'`;
		j.worker = a.id;
		await save(tx, j, next(j, action));
	} else if (action === "decline") {
		check(invited || (approver && j.state === S.Review));
		await tx`update job_invitations set status='declined' where job=${id} and worker=${invited ? a.id : j.worker}`;
		j.worker = null;
		const remaining =
			await tx`select 1 from job_invitations where job=${id} and status='pending'`;
		await save(tx, j, remaining.length ? S.Requested : next(j, action));
	} else if (b.action === "settle" || action === "release") {
		check(j.worker && j.payment === "CAPTURED");
		if (b.action !== "settle") {
			check(owner && contact);
			await release(tx, j);
			return { ok: true };
		}
		check(admin);
		const award = b.award;
		check(award <= j.cents, "INVALID_AWARD", 422);
		const state = next(j, award ? "award" : "refund");
		await tx`insert into dispute_settlements values(${id},${a.id},${award},${b.reason},now())`;
		await book(tx, "settlement", `result:${id}`, j.worker, j.cents, id, award);
		j.payment = award ? "RELEASED" : "REFUNDED";
		await save(tx, j, state);
	} else if (action === "finish") {
		check(worker);
		await save(tx, j, next(j, action), simulation.now());
	} else {
		check(j.worker && contact && (owner || worker || approver));
		const [visit] =
			await tx`select t.snapshot->'weather' as weather,t.snapshot->'subscription' as ref from worker_reservations r join job_terms t on t.job=r.job and t.revision=1 where r.job=${j.id}`;
		const start = action === "start" || action === "simulateStart";
		if (visit && (start || b.action === "offer"))
			check(j.payment === "CAPTURED", "PAYMENT_NOT_FUNDED", 409);
		if (b.action === "offer") {
			check(
				!(
					await tx`select from payment_attempts where job=${j.id} and kind='capture' and status in ('pending','unknown')`
				).length,
				"PAYMENT_PENDING",
				409,
			);
			check(
				j.payment !== "CAPTURED" || j.cents === b.cents,
				"PRICE_LOCKED",
				409,
			);
			j.date = b.date;
			j.hour = b.hour;
			j.cents = b.cents;
		}
		check(
			(await options(tx, j, start)).some((w) => w.id === j.worker),
			"NOT_ELIGIBLE",
			409,
		);
		// All service slots are one hour. Count funded work against the Denver
		// service week and keep outstanding negotiations from using a funded slot twice.
		if (action === "pay" || start || j.payment === "CAPTURED") {
			check(
				await room(tx, j.worker, j.date, j.hour, j.id),
				"WORKER_CAPACITY_EXCEEDED",
				409,
			);
		}
		const [g] =
			await tx`select guardian from guardian_links where child=${j.worker} and designated for share`;
		check(g && g.guardian !== j.owner_id, "SELF_DEALING_NOT_ALLOWED");
		if (action === "allow") {
			check(approver);
			await save(tx, j, next(j, action));
		} else if (b.action === "offer" || action === "agree") {
			let state: S = S.Negotiating;
			if (b.action === "offer") {
				state = next(j, j.state === S.Scheduled ? "reschedule" : "offer");
				j.revision++;
				const [post] = await tx`select estimate from job_posts where job=${id}`;
				const snapshot = {
					...(post ? { postId: id, estimatedMinutes: post.estimate } : {}),
					scope: j.skill,
					equipment: catalog[j.skill].equipment,
					addons: [],
					location: `fictional:${j.neighborhood}`,
					date: j.date,
					start: j.hour,
					end: j.hour + 1,
					zone: "America/Denver",
					minutes: 60,
					mode: visit?.weather
						? "WEATHER_TRIGGERED"
						: visit
							? "RECURRING_SCHEDULE"
							: "ONE_OFF",
					currency: "USD",
					pricing: "flat",
					commissionBps: 1000,
					rounding: "half-up",
					cancel: "full before start",
					roles: ["WORKER", "HOMEOWNER", "GUARDIAN"],
					selfDealing: false,
					subscription: visit?.ref ?? null,
					weather: visit?.weather ?? null,
				};
				await tx`insert into job_terms values(${id},${j.revision},${j.owner_id},${j.worker},${g.guardian},${j.cents},${JSON.stringify(snapshot)}::text::jsonb)`;
			} else check(j.state === S.Negotiating && j.revision > 0);
			const [vote] =
				await tx`insert into job_votes select job,revision,${a.role},${a.id} from job_terms where job=${id} and revision=${j.revision} and guardian=${g.guardian} on conflict do nothing returning voter`;
			check(vote, "VOTE_CONFLICT", 409);
			const votes = await tx<
				{ role: string }[]
			>`select role from job_votes where job=${id} and revision=${j.revision}`;
			if (approved(votes))
				state = next(j, j.payment === "CAPTURED" ? "agreeFunded" : "agree");
			await save(tx, j, state);
		} else {
			const votes = await tx<
				{ role: string }[]
			>`select v.role from job_votes v join job_terms t using(job,revision) where job=${id} and revision=${j.revision} and t.guardian=${g.guardian}`;
			check(approved(votes), "APPROVAL_REQUIRED", 409);
			if (action === "pay") {
				check(owner && j.payment === "UNFUNDED");
				check(j.state === S.Awaiting, "INVALID_STATE", 409);
				const [valid] =
					await tx`select 1 from jobs where id=${id} and least(funding_deadline,(service_date+make_time(hour,0,0)) at time zone 'America/Denver')>${simulation.now().toISOString()}`;
				check(valid, "FUNDING_EXPIRED", 409);
				if (!confirmed) {
					check(
						!(
							await tx`select from payment_attempts where job=${id} and kind='capture' and status in ('pending','unknown','succeeded')`
						).length,
						"PAYMENT_PENDING",
						409,
					);
					return {
						operation: await enqueue(
							tx,
							"capture",
							a.id,
							j.worker,
							j.cents,
							id,
						),
					};
				}
				await book(tx, "capture", confirmed, j.worker, j.cents, id);
				j.payment = "CAPTURED";
				await save(tx, j, next(j, action));
			} else {
				check(start && worker && j.payment === "CAPTURED");
				check(
					simulation.safe() && (await safeArea(tx, j.neighborhood)),
					"UNSAFE_WEATHER",
					409,
				);
				const simulated = action === "simulateStart";
				if (simulated) {
					check(demo, "FEATURE_LOCKED_BY_DEPLOYMENT");
					await localOnly(tx).catch(() => {
						check(false, "FEATURE_LOCKED_BY_DEPLOYMENT");
					});
				}
				const [window] =
					await tx`select case when ${simulated}::boolean then service_date+make_time(hour,0,0)
 else ${simulation.now().toISOString()}::timestamptz at time zone 'America/Denver' end as local_time,
 service_date+make_time(hour,0,0) as starts from jobs where id=${id}`;
				const elapsed = +new Date(window.local_time) - +new Date(window.starts);
				check(elapsed >= 0 && elapsed < 3600000, "SERVICE_WINDOW_INVALID", 409);
				await save(tx, j, next(j, "start"));
			}
		}
	}
	return { ok: true };
}
