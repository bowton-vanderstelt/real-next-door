import { evaluate, replay } from "./weather.ts";
import type { Recurring } from "../../packages/contracts/recurring.ts";
import { addDays, local } from "../../packages/domain/recurrence.ts";
import { localOnly } from "../../packages/db/index.ts";
import { type Actor, active } from "./authority.ts";
import { check, type Tx } from "./job-data.ts";
import {
	eligibleFor,
	guardian,
	notify,
	plans,
	room,
	standing,
	oversight,
	token,
	type Plan,
} from "./visit-data.ts";
import {
	invalidate,
	planCalendar,
	respond,
	schedulePlan,
	type Timing,
} from "./dispatch.ts";

async function fixture(tx: Tx, a: Actor, demo: boolean) {
	check(demo && a.role === "ADMIN", "FEATURE_LOCKED_BY_DEPLOYMENT");
	await localOnly(tx);
	const [row] =
		await tx`insert into users(id,alias,neighborhood,fixture,password_hash) select 'demo-BACKUP','Fictional Backup',neighborhood,true,password_hash from users where id='demo-WORKER' and fixture on conflict do nothing returning id`;
	if (!row) return;
	await tx`insert into user_roles values('demo-BACKUP','WORKER')`;
	await tx`insert into neighborhood_memberships values('demo-BACKUP',${a.neighborhood},'active')`;
	await tx`insert into worker_profiles(worker,age) values('demo-BACKUP',15)`;
	await tx`insert into guardian_policies(child) values('demo-BACKUP')`;
	await tx`insert into service_offerings values('demo-BACKUP','leaves'),('demo-BACKUP','water')`;
	await tx`insert into worker_availability_slots values('demo-BACKUP',6,10,15),('demo-BACKUP',0,10,12)`;
}
async function freezeFuture(tx: Tx, id: string, reason: string) {
	const rows =
		await tx`select id from recurring_occurrences where subscription=${id} and status in ('DISPATCHED','PLANNED') order by original_local for update`;
	for (const row of rows) await invalidate(tx, row.id, reason);
	await tx`update recurring_occurrences set status=${reason === "pause" ? "PLANNED" : reason === "cancel" ? "CANCELED" : "SUPERSEDED"} where subscription=${id} and status in ('DISPATCHED','PLANNED')`;
}
export async function change(
	tx: Tx,
	a: Actor,
	b: Recurring,
	time: Timing,
	demo = false,
) {
	check(await active(tx, a.id, a.neighborhood));
	if (b.action === "storm") {
		check(demo && a.role === "ADMIN", "FEATURE_LOCKED_BY_DEPLOYMENT");
		await localOnly(tx).catch(() =>
			check(false, "FEATURE_LOCKED_BY_DEPLOYMENT"),
		);
		return replay(tx, a.neighborhood, b.metric, b.scenario, time);
	}
	if (b.action === "backupFixture") return fixture(tx, a, demo);
	if ("offer" in b) return respond(tx, a, b.offer, b.action, time);
	const owner = a.role === "HOMEOWNER" && a.adult_verified;
	if (b.action === "create" || b.action === "edit") {
		check(owner);
		check(!b.requireAction || demo, "FEATURE_LOCKED_BY_DEPLOYMENT");
		check(
			b.first > local(time.now).slice(0, 10) &&
				b.last >= b.first &&
				b.last <= addDays(b.first, 366),
			"SERVICE_WINDOW_INVALID",
			409,
		);
		const choices = await eligibleFor(
			tx,
			{ owner_id: a.id, neighborhood: a.neighborhood, ...b },
			b.first,
		);
		const primary = choices.find((w) => token(w.id) === b.primary);
		const backup = choices.find((w) => token(w.id) === b.backup);
		check(
			primary && (!b.backup || (backup && backup.id !== primary.id)),
			"NOT_ELIGIBLE",
			409,
		);
		if (b.broadcast)
			check(
				(await tx`select from feature_flags where name='broadcast' and enabled`)
					.length,
				"BROADCAST_DISABLED",
				409,
			);
		let revision = 1;
		const id = b.action === "create" ? crypto.randomUUID() : b.id;
		if (b.action === "create")
			await tx`insert into service_subscriptions(id,owner_id,neighborhood,require_action) values(${id},${a.id},${a.neighborhood},${b.requireAction})`;
		else {
			const [r] =
				await tx`update service_subscriptions set revision=revision+1,status='REVIEW',require_action=${b.requireAction} where id=${id} and owner_id=${a.id} and revision=${b.revision} and status<>'CANCELED' returning revision`;
			check(r, "TERMS_REVISION_STALE", 409);
			revision = r.revision;
			await freezeFuture(tx, id, "edit");
		}
		const terms = {
			...b,
			revision,
			owner: a.id,
			location: `fictional:${a.neighborhood}`,
			zone: "America/Denver",
			commissionBps: 1000,
			duration: 60,
			refund: "full before start",
		};
		await tx`insert into subscription_revisions values(${id},${revision},${primary.id},${backup?.id ?? null},${b.broadcast},${b.skill},${b.cents},${b.cap},${b.cadence},${b.first},${b.last},${b.hour},${JSON.stringify(terms)}::text::jsonb)`;
		for (const worker of [primary.id, backup?.id]) {
			if (!worker) continue;
			const g = await guardian(tx, worker);
			check(g && g.guardian !== a.id, "SELF_DEALING_NOT_ALLOWED");
			await tx`insert into subscription_revision_votes values(${id},${revision},${worker},'HOMEOWNER',${a.id})`;
			for (const target of [worker, g.guardian])
				await notify(tx, target, "Subscription approval requested", worker);
		}
		return id;
	}
	const p = (await plans(tx, a.neighborhood)).find((r) => r.id === b.id);
	check(
		p && p.revision === b.revision && p.status !== "CANCELED",
		"TERMS_REVISION_STALE",
		409,
	);
	if (b.action === "trigger") {
		check(owner && a.id === p.owner_id);
		return evaluate(tx, p, time, b.confirmed);
	}
	const team = [p.primary_worker, ...(p.backup ? [p.backup] : [])];
	if (b.action === "approve") {
		check(p.status === "REVIEW");
		const worker = team.find((w) => token(w) === b.candidate);
		check(worker);
		const g = await guardian(tx, worker);
		check(
			g &&
				a.id !== p.owner_id &&
				((a.role === "WORKER" && a.id === worker) ||
					(a.role === "GUARDIAN" && a.adult_verified && a.id === g.guardian)),
		);
		check(
			(await eligibleFor(tx, p, p.first)).some((w) => w.id === worker),
			"NOT_ELIGIBLE",
			409,
		);
		check(
			(
				await tx`insert into subscription_revision_votes values(${p.id},${p.revision},${worker},${a.role},${a.id}) on conflict do nothing returning voter`
			).length,
			"VOTE_CONFLICT",
			409,
		);
		for (const w of team) {
			const adult = await guardian(tx, w);
			if (!adult || !(await standing(tx, p, w, adult.guardian))) return;
		}
		if (!p.terms.weather) await planCalendar(tx, p);
		p.status = "ACTIVE";
	} else {
		const intervening =
			b.action === "pause" &&
			(await Promise.all(team.map((w) => oversight(tx, a, w)))).some(Boolean);
		check((owner && p.owner_id === a.id) || intervening);
		if (b.action === "skip") {
			check(["ACTIVE", "PAUSED"].includes(p.status));
			const [r] =
				await tx`select id from recurring_occurrences where subscription=${p.id} and revision=${p.revision} and status in ('PLANNED','DISPATCHED') and earliest_start_at>${time.now.toISOString()} order by original_local limit 1 for update`;
			check(r, "NO_FUTURE_VISIT", 409);
			await invalidate(tx, r.id, "Skipped");
			await tx`update recurring_occurrences set status='SKIPPED',reason='Skip next' where id=${r.id}`;
		} else if (b.action === "resume") {
			check(p.status === "PAUSED");
			p.status = "ACTIVE";
		} else {
			check(b.action === "cancel" || p.status === "ACTIVE");
			await freezeFuture(tx, p.id, b.action);
			p.status = b.action === "cancel" ? "CANCELED" : "PAUSED";
		}
	}
	await tx`update service_subscriptions set status=${p.status} where id=${p.id}`;
	await notify(tx, p.owner_id, "Subscription updated");
	if (
		b.action === "resume" &&
		p.terms.weather &&
		(
			await tx`select from weather_episodes where neighborhood=${p.neighborhood} and metric=${p.terms.weather.metric} and ended_at is null`
		).length
	)
		await evaluate(tx, p, time);
	await schedulePlan(tx, p, time);
}

async function participant(tx: Tx, p: Plan, a: Actor) {
	const team = [];
	for (const id of [p.primary_worker, p.backup]) {
		if (!id) continue;
		const g = await guardian(tx, id);
		const own = a.role === "HOMEOWNER" && p.owner_id === a.id;
		const worker = a.role === "WORKER" && a.id === id;
		const linked = await oversight(tx, a, id);
		if (!own && !worker && !linked) continue;
		const [row] = await tx`select alias from users where id=${id}`;
		const voted =
			await tx`select role from subscription_revision_votes where subscription=${p.id} and revision=${p.revision} and worker=${id} and voter=${a.id}`;
		const hidden =
			own &&
			(!g ||
				(
					await tx`select from blocks where (actor=${id} and target=${a.id}) or (target=${id} and actor=${a.id})`
				).length > 0);
		team.push({
			alias: hidden ? "Unavailable" : row.alias,
			candidate: token(id),
			backup: id === p.backup,
			approve:
				!!g && !voted.length && (worker || (linked && g.guardian === a.id)),
		});
	}
	return team;
}
export async function recurringView(tx: Tx, a: Actor) {
	const list = [],
		offers = [];
	const homeowner = a.role === "HOMEOWNER";
	const choices = homeowner
		? await tx`select id,alias from visible_workers w where neighborhood=${a.neighborhood} and not exists(select from guardian_links l where l.child=w.id and guardian=${a.id}) and not exists(select from blocks where (actor=w.id and target=${a.id}) or (target=w.id and actor=${a.id})) order by alias`
		: [];
	for (const p of await plans(tx, a.neighborhood)) {
		const team = await participant(tx, p, a);
		const owner = homeowner && p.owner_id === a.id;
		if (team.length) {
			const occurrences =
				await tx`select v.id,original_local::date::text as day,v.status,v.reason,case when ${owner}::boolean and d.payment_action_required then 'PAYMENT_ACTION_REQUIRED' end as recovery,
 case when ${owner}::boolean and d.payment_action_required then v.job end as job from recurring_occurrences v left join subscription_dispatches d on d.occurrence=v.id and d.status='PENDING_FUNDING' where v.subscription=${p.id} and v.status<>'SUPERSEDED' order by original_local`;
			const [latest] = p.terms.weather
				? await tx`select outcome,evidence from weather_evaluations where subscription=${p.id} and revision=${p.revision} order by id desc limit 1`
				: [];
			list.push({
				weather: p.terms.weather,
				latest,
				id: p.id,
				team,
				status: p.status,
				owner,
				revision: p.revision,
				skill: p.skill,
				cents: p.cents,
				cap: p.cap,
				cadence: p.cadence,
				first: p.first,
				last: p.last,
				hour: p.hour,
				broadcast: p.broadcast,
				exceptions: p.terms.exceptions,
				requireAction: p.require_action,
				occurrences,
			});
		}
		if (p.status !== "ACTIVE" || !["WORKER", "GUARDIAN"].includes(a.role))
			continue;
		const rows =
			await tx`select f.*,v.measurement,v.original_local::date::text as day from dispatch_offers f join subscription_dispatches d on d.id=f.dispatch join recurring_occurrences v on v.id=d.occurrence where v.subscription=${p.id} and d.status='OFFERING' and f.status='DELIVERED' and (f.worker=${a.id} or exists(select from guardian_links l where l.child=f.worker and l.guardian=${a.id})) order by v.original_local`;
		for (const r of rows) {
			const g = await guardian(tx, r.worker);
			if (
				!g ||
				!(await eligibleFor(tx, p, r.day)).some((w) => w.id === r.worker)
			)
				continue;
			const worker = a.role === "WORKER" && a.id === r.worker;
			if (!worker && !(await oversight(tx, a, r.worker))) continue;
			const [candidate] =
				await tx`select alias from users where id=${r.worker}`;
			offers.push({
				weather: r.measurement,
				alias: candidate.alias,
				id: r.id,
				day: r.day,
				skill: p.skill,
				hour: p.hour,
				cents: p.cents,
				round: r.round,
				worker,
				authorize: !r.guardian && g.guardian === a.id,
				approved: r.guardian === g.guardian,
				deadline: r.response_deadline_at,
				conflict: !(await room(tx, r.worker, r.day, p.hour)),
			});
		}
	}
	return {
		history:
			a.role === "ADMIN"
				? await tx`select v.id,v.outcome,v.evidence from weather_evaluations v join weather_episodes e on e.id=v.episode where e.neighborhood=${a.neighborhood} order by v.id desc limit 10`
				: [],
		list,
		offers,
		choices: choices.map((w) => ({ alias: w.alias, candidate: token(w.id) })),
		broadcast: !!(
			await tx`select from feature_flags where name='broadcast' and enabled`
		).length,
	};
}
