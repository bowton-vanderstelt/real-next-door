import {
	actionableDeadline,
	hourMs,
	instant,
	local,
	nextWindow,
	visits,
} from "../../packages/domain/recurrence.ts";
import { catalog } from "../../packages/domain/catalog.ts";
import { check, type Tx } from "./job-data.ts";
import {
	eligibleFor,
	safeArea,
	episodeRoom,
	guardian,
	notify,
	plans,
	room,
	standing,
	type Plan,
} from "./visit-data.ts";
import type { Actor } from "./authority.ts";
import { enqueue } from "./finance-data.ts";
import { lock } from "./payments.ts";
import type postgres from "postgres";
import { localOnly } from "../../packages/db/index.ts";
import { config } from "../../packages/contracts/index.ts";
export type Timing = { fundingNow?: Date; now: Date; safe: boolean };
export async function timing(
	tx: Tx,
	now: Date,
	safe: boolean,
): Promise<Timing> {
	if (
		process.env.VISIT_TEST_DAYTIME === "true" &&
		config().APP_ENV !== "production"
	) {
		await localOnly(tx);
		const day = local(now).slice(0, 10);
		return {
			fundingNow: now,
			now: instant(day, [0, 6].includes(new Date(day).getUTCDay()) ? 10 : 16),
			safe,
		};
	}
	return { now, safe };
}
export async function planCalendar(tx: Tx, p: Plan) {
	for (const day of visits(p.first, p.last, p.cadence)) {
		const start = instant(day, p.hour);
		const skip =
			p.terms.exceptions.includes(day) ||
			![0, 6].includes(new Date(day).getUTCDay());
		await tx`insert into recurring_occurrences(subscription,revision,original_local,earliest_start_at,latest_finish_at,status,reason)
 values(${p.id},${p.revision},${day}::date+make_time(${p.hour},0,0),${start.toISOString()},${new Date(+start + hourMs).toISOString()},${skip ? "SKIPPED" : "PLANNED"},${skip ? "School or vacation exception" : null})
 on conflict(subscription,original_local,zone) do update set revision=excluded.revision,status=excluded.status,reason=excluded.reason
 where recurring_occurrences.status='SUPERSEDED'`;
	}
}
export async function invalidate(tx: Tx, occurrence: string, reason: string) {
	await tx`update dispatch_offers set status='INVALIDATED',reason=${reason} where dispatch in(select id from subscription_dispatches where occurrence=${occurrence}) and status in ('WAITING','DELIVERED')`;
	await tx`update subscription_dispatches set status='INVALIDATED' where occurrence=${occurrence} and status='OFFERING'`;
}
async function route(
	tx: Tx,
	p: Plan,
	occurrence: string,
	episode: string | null,
	day: string,
	time: Timing,
) {
	const { now, safe } = time;
	const start = instant(day, p.hour);
	if (+start <= +now) {
		await invalidate(tx, occurrence, "Window elapsed");
		await tx`update recurring_occurrences set status='EXPIRED',reason='Window elapsed' where id=${occurrence}`;
		await notify(tx, p.owner_id, "Visit window elapsed");
		return;
	}
	if (+start > +now + 28 * 24 * hourMs) return;
	let [dispatch] =
		await tx`select * from subscription_dispatches where occurrence=${occurrence} and status='OFFERING' for update`;
	if (!dispatch) {
		[dispatch] =
			await tx`insert into subscription_dispatches(occurrence,triggered_at) values(${occurrence},${now.toISOString()}) returning *`;
		await tx`update recurring_occurrences set status='DISPATCHED' where id=${occurrence}`;
	}
	const options = await eligibleFor(tx, p, day);
	const allowed = options.map((w) => w.id);
	const [flag] =
		await tx`select enabled from feature_flags where name='broadcast'`;
	for (let round = dispatch.round; round <= 3; round++) {
		if (round > dispatch.round) {
			await tx`update subscription_dispatches set round=${round} where id=${dispatch.id}`;
			const ids =
				round === 1
					? [p.primary_worker]
					: round === 2
						? p.backup
							? [p.backup]
							: []
						: p.broadcast && flag?.enabled
							? allowed.filter(
									(id) => id !== p.primary_worker && id !== p.backup,
								)
							: [];
			for (const worker of ids) {
				const g = await guardian(tx, worker);
				const adult =
					round < 3 && g && (await standing(tx, p, worker, g.guardian))
						? g.guardian
						: null;
				await tx`insert into dispatch_offers(dispatch,worker,guardian,revision,round,status,eligible_to_notify_at) values(${dispatch.id},${worker},${adult},${p.revision},${round},'WAITING',${now.toISOString()}) on conflict do nothing`;
			}
		}
		const offers =
			await tx`select * from dispatch_offers where dispatch=${dispatch.id} and status in ('DELIVERED','WAITING') order by worker`;
		let open = false;
		for (const o of offers) {
			const g = await guardian(tx, o.worker);
			const window = g && nextWindow(now, g);
			const expired =
				o.response_deadline_at && +new Date(o.response_deadline_at) <= +now;
			const reason = expired
				? "Response expired"
				: !allowed.includes(o.worker) || !g || !window || window.start >= start
					? "No eligible window"
					: round === 3 && !flag?.enabled
						? "Broadcast off"
						: (round < 3 || o.guardian) && o.guardian !== g.guardian
							? "Approval changed"
							: !(await episodeRoom(tx, o.worker, episode)) ||
									!(await room(tx, o.worker, day, p.hour))
								? "Capacity conflict"
								: null;
			if (reason || !window || !g) {
				await tx`update dispatch_offers set status=${expired ? "EXPIRED" : "INVALIDATED"},reason=${reason ?? "Unavailable"} where id=${o.id}`;
				continue;
			}
			open = true;
			if (!safe || window.start > now) {
				if (
					o.status === "WAITING" &&
					+new Date(o.eligible_to_notify_at) === +window.start
				)
					continue;
				await tx`update dispatch_offers set status='WAITING',eligible_to_notify_at=${window.start.toISOString()},offered_at=null,response_deadline_at=null where id=${o.id}`;
				continue;
			}
			if (o.status === "WAITING") {
				const deadline = actionableDeadline(now, g, start, true);
				await tx`update dispatch_offers set status='DELIVERED',eligible_to_notify_at=${now.toISOString()},offered_at=${now.toISOString()},response_deadline_at=${deadline.toISOString()} where id=${o.id}`;
				await notify(
					tx,
					o.worker,
					episode ? "Weather visit offered" : "Recurring visit offered",
					o.worker,
				);
				await notify(
					tx,
					g.guardian,
					o.guardian
						? episode
							? "Weather visit offered"
							: "Recurring visit offered"
						: "Fresh approval requested",
					o.worker,
				);
			}
		}
		if (open) return;
	}
	await tx`update subscription_dispatches set status='EXPIRED' where id=${dispatch.id}`;
	await tx`update recurring_occurrences set status='EXPIRED',reason='No eligible candidate or capacity' where id=${occurrence}`;
	await notify(tx, p.owner_id, "No eligible worker for visit");
}
export async function schedulePlan(tx: Tx, p: Plan, time: Timing) {
	if (p.status !== "ACTIVE") return;
	const rows =
		await tx`select id,episode,original_local::date::text as day from recurring_occurrences where subscription=${p.id} and revision=${p.revision} and status in ('PLANNED','DISPATCHED') and earliest_start_at<=${new Date(+time.now + 28 * 24 * hourMs).toISOString()} order by original_local for update`;
	const safe = time.safe && (await safeArea(tx, p.neighborhood));
	for (const r of rows)
		await route(tx, p, r.id, r.episode, r.day, { ...time, safe });
}
export async function runSchedule(db: postgres.Sql, now: Date, safe = true) {
	await db.begin(async (tx) => {
		await lock(tx);
		const time = await timing(tx, now, safe);
		for (const p of await plans(tx)) await schedulePlan(tx, p, time);
	});
}
export async function respond(
	tx: Tx,
	a: Actor,
	offer: string,
	action: "accept" | "decline" | "authorize",
	time: Timing,
) {
	const [o] =
		await tx`select f.*,d.occurrence,v.episode,v.measurement,d.status as phase,v.subscription,v.original_local::date::text as day from dispatch_offers f join subscription_dispatches d on d.id=f.dispatch join recurring_occurrences v on v.id=d.occurrence where f.id=${offer} for update of f,d,v`;
	check(o);
	const g = await guardian(tx, o.worker);
	const adult =
		a.role === "GUARDIAN" && a.adult_verified && g?.guardian === a.id;
	check(
		action === "authorize" ? adult : a.role === "WORKER" && a.id === o.worker,
	);
	check(
		!["ASSIGNED", "PENDING_FUNDING"].includes(o.phase),
		"DISPATCH_ALREADY_ASSIGNED",
		409,
	);
	const p = (await plans(tx, a.neighborhood)).find(
		(r) => r.id === o.subscription,
	);
	const { now, safe } = time;
	check(
		p &&
			p.status === "ACTIVE" &&
			o.revision === p.revision &&
			o.phase === "OFFERING" &&
			o.status === "DELIVERED" &&
			+new Date(o.offered_at) <= +now &&
			+new Date(o.response_deadline_at) > +now,
		"DISPATCH_OFFER_EXPIRED",
		409,
	);
	if (action === "decline") {
		await tx`update dispatch_offers set status='DECLINED',reason='Worker declined',responded_at=${now.toISOString()} where id=${offer}`;
		await schedulePlan(tx, p, time);
		return;
	}
	check(safe && (await safeArea(tx, p.neighborhood)), "UNSAFE_WEATHER", 409);
	check(
		g &&
			g.guardian !== p.owner_id &&
			(await eligibleFor(tx, p, o.day)).some((w) => w.id === o.worker),
		"NOT_ELIGIBLE",
		409,
	);
	check(
		nextWindow(now, g)?.start.getTime() === +now,
		"OUTSIDE_WORKING_HOURS",
		409,
	);
	if (o.round === 3)
		check(
			p.broadcast &&
				(
					await tx`select 1 from feature_flags where name='broadcast' and enabled`
				).length,
		);
	if (action === "authorize") {
		check(o.round === 3 && !o.guardian);
		await tx`update dispatch_offers set guardian=${a.id} where id=${offer}`;
		await notify(tx, o.worker, "Guardian approved visit", o.worker);
		return;
	}
	check(
		o.guardian === g.guardian &&
			(o.round === 3 || (await standing(tx, p, o.worker, g.guardian))),
		"GUARDIAN_APPROVAL_REQUIRED",
		409,
	);
	check(
		(await episodeRoom(tx, o.worker, o.episode)) &&
			(await room(tx, o.worker, o.day, p.hour)),
		"WORKER_CAPACITY_EXCEEDED",
		409,
	);
	const month = `${o.day.slice(0, 7)}-01`;
	const [used] =
		await tx`select coalesce(sum(cents),0) as total from spending_reservations where subscription=${p.id} and service_month=${month} and status in ('HELD','CONSUMED')`;
	check(Number(used.total) + p.cents <= p.cap, "MONTHLY_CAP_EXCEEDED", 409);
	const start = instant(o.day, p.hour),
		end = new Date(+start + hourMs);
	const deadline = actionableDeadline(time.fundingNow ?? now, g, start, false);
	check(deadline > (time.fundingNow ?? now), "SERVICE_WINDOW_INVALID", 409);
	const id = crypto.randomUUID();
	await tx`insert into jobs(id,owner_id,worker,neighborhood,skill,service_date,hour,cents,revision,state,funding_deadline) values(${id},${p.owner_id},${o.worker},${p.neighborhood},${p.skill},${o.day},${p.hour},${p.cents},1,'Awaiting payment',${deadline.toISOString()})`;
	const snapshot = {
		scope: p.skill,
		equipment: catalog[p.skill].equipment,
		addons: [],
		location: `fictional:${p.neighborhood}`,
		date: o.day,
		start: p.hour,
		end: p.hour + 1,
		zone: "America/Denver",
		minutes: 60,
		mode: o.episode ? "WEATHER_TRIGGERED" : "RECURRING_SCHEDULE",
		currency: "USD",
		pricing: "flat",
		commissionBps: 1000,
		rounding: "half-up",
		cancel: "full before start",
		roles: ["WORKER", "HOMEOWNER", "GUARDIAN"],
		selfDealing: false,
		subscription: {
			id: p.id,
			revision: p.revision,
			occurrence: o.occurrence,
			offer,
		},
		weather: o.measurement,
	};
	await tx`insert into job_terms values(${id},1,${p.owner_id},${o.worker},${g.guardian},${p.cents},${JSON.stringify(snapshot)}::text::jsonb)`;
	await tx`insert into job_votes values(${id},1,'HOMEOWNER',${p.owner_id}),(${id},1,'WORKER',${o.worker}),(${id},1,'GUARDIAN',${o.guardian})`;
	await tx`insert into worker_reservations(episode,job,worker,offer,starts_at,ends_at) values(${o.episode},${id},${o.worker},${offer},${start.toISOString()},${end.toISOString()})`;
	await tx`insert into spending_reservations(job,subscription,service_month,cents) values(${id},${p.id},${month},${p.cents})`;
	await tx`update recurring_occurrences set status='PENDING_FUNDING',job=${id} where id=${o.occurrence}`;
	await tx`update subscription_dispatches set status='PENDING_FUNDING',payment_action_required=${p.require_action} where id=${o.dispatch}`;
	await tx`update dispatch_offers set status='ACCEPTED',responded_at=${now.toISOString()} where id=${offer}`;
	await tx`update dispatch_offers set status='INVALIDATED',reason='Another offer accepted' where dispatch=${o.dispatch} and status in ('WAITING','DELIVERED')`;
	await notify(
		tx,
		p.owner_id,
		p.require_action ? "Payment action required" : "Visit pending payment",
	);
	if (!p.require_action)
		await enqueue(tx, "capture", p.owner_id, o.worker, p.cents, id);
	return id;
}
