import type { Rule } from "../../packages/domain/weather.ts";
import { digest, type Actor } from "./authority.ts";
import { candidates } from "./catalog.ts";
import { catalog, type Skill } from "../../packages/domain/catalog.ts";
import { addDays } from "../../packages/domain/recurrence.ts";
import type { Tx } from "./job-data.ts";
export type Plan = {
	id: string;
	owner_id: string;
	neighborhood: string;
	revision: number;
	primary_worker: string;
	backup: string | null;
	broadcast: boolean;
	skill: Skill;
	hour: number;
	first: string;
	last: string;
	cadence: "weekly" | "alternating" | "monthly";
	cap: number;
	cents: number;
	terms: { exceptions: string[]; weather?: Rule };
	status: string;
	require_action: boolean;
};
export const token = (id: string) => digest(`recurring:${id}`);
export async function plans(tx: Tx, area: string | null = null) {
	return tx<
		Plan[]
	>`select s.*,r.*,r.first_day::text as first,r.last_day::text as last from service_subscriptions s join subscription_revisions r on r.subscription=s.id and r.revision=s.revision where (${area}::text is null or s.neighborhood=${area}) order by s.id`;
}
export async function eligibleFor(
	tx: Tx,
	p: Pick<Plan, "owner_id" | "neighborhood" | "skill" | "hour" | "cents">,
	day: string,
) {
	const owner = {
		id: p.owner_id,
		role: "HOMEOWNER",
		adult_verified: true,
		neighborhood: p.neighborhood,
	};
	return candidates(
		tx,
		owner,
		{
			skill: p.skill,
			date: day,
			hour: p.hour,
			equipment: catalog[p.skill].equipment,
			indoor: false,
		},
		addDays(day, -1),
		p.cents,
	);
}
export async function guardian(tx: Tx, worker: string) {
	const [g] = await tx<
		{
			guardian: string;
			quiet_start: number;
			quiet_end: number;
			curfew_hour: number;
		}[]
	>`select l.guardian,p.* from guardian_links l join guardian_policies p using(child) join visible_workers w on w.id=l.child where l.child=${worker} and l.designated`;
	return g;
}
export async function standing(tx: Tx, p: Plan, worker: string, adult: string) {
	const [row] =
		await tx`select count(*)::int as n from subscription_revision_votes where subscription=${p.id} and revision=${p.revision} and worker=${worker} and voter=case role when 'WORKER' then ${worker}::text when 'GUARDIAN' then ${adult}::text else ${p.owner_id}::text end`;
	return row.n === 3;
}
export async function oversight(tx: Tx, a: Actor, worker: string) {
	return (
		a.role === "GUARDIAN" &&
		a.adult_verified &&
		!!(
			await tx`select from guardian_links where child=${worker} and guardian=${a.id}`
		).length
	);
}
export async function notify(
	tx: Tx,
	recipient: string,
	topic: string,
	child: string | null = null,
) {
	const event = crypto.randomUUID();
	await tx`insert into outbox_events(id,kind,payload,due_at) values(${event},'visit.changed',jsonb_build_object('topic',${topic}::text),now())`;
	await tx`insert into notification_deliveries(event_id,recipient,topic,child) values(${event},${recipient},${topic},${child})`;
}
export async function room(
	tx: Tx,
	worker: string,
	date: string,
	hour: number,
	exclude: string | null = null,
) {
	const [row] = await tx`select
 count(*) filter(where j.service_date=${date} and abs(j.hour-${hour})<2 and j.state in ('Awaiting payment','Scheduled','Negotiating','Working'))=0 as free,
 count(*) filter(where j.service_date=${date})<g.daily_visits as count_ok,
 count(*) filter(where date_trunc('week',j.service_date::timestamp)=date_trunc('week',${date}::timestamp))<g.weekly_hours as time_ok
 from guardian_policies g left join jobs j on j.worker=g.child and j.id is distinct from ${exclude}::uuid
 and (j.payment in ('CAPTURED','RELEASED') or exists(select from worker_reservations r where r.job=j.id and r.active))
 where g.child=${worker} group by g.daily_visits,g.weekly_hours`;
	return !!(row?.free && row.count_ok && row.time_ok);
}
export async function safeArea(tx: Tx, area: string) {
	return !(
		await tx`select 1 from weather_safety where neighborhood=${area} and dangerous`
	).length;
}
export async function episodeRoom(
	tx: Tx,
	worker: string,
	episode: string | null,
) {
	if (!episode) return true;
	const [r] =
		await tx`select storm_capacity>(select count(*) from worker_reservations r join jobs j on j.id=r.job where r.worker=${worker} and r.episode=${episode} and (r.active or j.payment in ('CAPTURED','RELEASED'))) as available from guardian_policies where child=${worker}`;
	return !!r?.available;
}
