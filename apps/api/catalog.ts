import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import type { Schedule } from "../../packages/contracts/catalog.ts";
import {
	allowed,
	catalog,
	type Draft,
	eligible,
	nextSaturday,
	type Skill,
	type Slot,
} from "../../packages/domain/catalog.ts";
import { type Actor, active, Denied } from "./authority.ts";

type Tx = postgres.TransactionSql;

async function today(tx: Tx) {
	const [row] =
		await tx`select to_char(now() at time zone 'America/Denver','YYYY-MM-DD') as day`;
	return row.day as string;
}
export async function saveSchedule(tx: Tx, a: Actor, s: Schedule) {
	if (a.role !== "WORKER" || !(await active(tx, a.id, a.neighborhood)))
		throw new Denied();
	const date = await today(tx);
	if (s.exceptions.some((d) => d <= date))
		throw new Denied("INVALID_EXCEPTION", 422);
	const [profile] =
		await tx`update worker_profiles set revision=revision+1 where worker=${a.id} and revision=${s.revision} returning revision,age`;
	if (!profile) throw new Denied("STALE_SCHEDULE", 409);
	await tx`delete from service_offerings where worker=${a.id}`;
	await tx`delete from worker_availability_slots where worker=${a.id}`;
	await tx`delete from availability_exceptions where worker=${a.id}`;
	for (const skill of s.skills) {
		if (profile.age < catalog[skill].minAge)
			throw new Denied("CATEGORY_AGE_LIMIT", 422);
		const [offering] =
			await tx`insert into service_offerings select ${a.id},skill from service_categories where skill=${skill} and enabled returning skill`;
		if (!offering) throw new Denied("CATEGORY_DISABLED", 422);
	}
	for (const slot of s.slots)
		await tx`insert into worker_availability_slots values(${a.id},${slot.day},${slot.start},${slot.end})`;
	for (const day of s.exceptions)
		await tx`insert into availability_exceptions values(${a.id},${day})`;
	await tx`insert into outbox_events(id,kind,payload,due_at) values(${randomUUID()},'catalog.changed',jsonb_build_object('worker',${a.id}::text),now())`;
	return { ok: true };
}
async function ownSchedule(tx: Tx, worker: string, date: string) {
	const [profile] =
		await tx`select revision,age from worker_profiles where worker=${worker} for share`;
	if (!profile) return null;
	const skills =
		await tx`select skill from service_offerings join service_categories using(skill) where worker=${worker} and enabled order by skill`;
	const slots = await tx<
		Slot[]
	>`select day,start_hour as start,end_hour as "end" from worker_availability_slots where worker=${worker} order by day`;
	const days =
		await tx`select to_char(unavailable,'YYYY-MM-DD') as day from availability_exceptions where worker=${worker} and unavailable>${date} order by unavailable`;
	return {
		revision: profile.revision,
		age: profile.age,
		skills: skills.map((r) => r.skill),
		slots,
		exceptions: days.map((r) => r.day),
	};
}

// Keep the complete matching decision on the server. Only aliases cross the API.
export async function candidates(
	tx: Tx,
	a: Actor,
	d: Draft,
	date: string,
	price = 0,
) {
	const owner = a.role === "HOMEOWNER" ? a.id : "demo-HOMEOWNER";
	const rows =
		await tx`select w.id,w.alias,w.neighborhood,p.age,g.curfew_hour,g.weekly_hours,
 s.day,s.start_hour,s.end_hour,
 exists(select from availability_exceptions where worker=w.id and unavailable=${d.date}) as away,
 exists(select from blocks where (actor=${owner} and target=w.id) or (target=${owner} and actor=w.id)) as blocked,
 (w.id=${owner} or exists(select from guardian_links where child=w.id and guardian=${owner})) as related
 from visible_workers w
 join worker_profiles p on p.worker=w.id
 join guardian_policies g on g.child=w.id
 join service_offerings o on o.worker=w.id and o.skill=${d.skill}
 join service_categories c on c.skill=o.skill and c.enabled
 join worker_availability_slots s on s.worker=w.id and s.day=extract(dow from ${d.date}::date)
 join neighborhood_memberships m on m.neighborhood=w.neighborhood and m.user_id=${owner} and m.status='active'
 where g.local_scope and o.skill=any(g.categories) and g.max_price>=${price} and w.neighborhood=${a.neighborhood} and (${a.role === "HOMEOWNER"} or w.id=${a.id})
 order by w.alias`;
	return rows
		.filter((r) =>
			eligible(
				{
					// visible_workers enforces worker and guardian membership and current consent.
					active: true,
					consent: true,
					blocked: r.blocked,
					selfDealing: r.related,
					neighborhood: r.neighborhood,
					age: r.age,
					weeklyHours: r.weekly_hours,
					curfew: r.curfew_hour,
					skills: [d.skill],
					exceptions: r.away ? [d.date] : [],
					slots: [{ day: r.day, start: r.start_hour, end: r.end_hour }],
				},
				d,
				a.neighborhood,
				date,
			),
		)
		.map((r) => ({ id: r.id as string, alias: r.alias as string }));
}
async function matches(tx: Tx, a: Actor, d: Draft, date: string) {
	return (await candidates(tx, a, d, date)).map(({ alias }) => ({ alias }));
}
export async function preview(tx: Tx, a: Actor, d: Draft, price = 0) {
	if (a.role !== "HOMEOWNER" || !(await active(tx, a.id, a.neighborhood)))
		throw new Denied();
	const date = await today(tx);
	if (
		!allowed(d, date) ||
		!(
			await tx`select 1 from service_categories where skill=${d.skill} and enabled`
		).length
	)
		throw new Denied("OUTSIDE_POLICY", 422);
	return {
		neighborhood: a.neighborhood,
		workers: (await candidates(tx, a, d, date, price)).map(({ alias }) => ({
			alias,
		})),
	};
}
export async function board(tx: Tx, a: Actor) {
	const date = await today(tx);
	const saturday = nextSaturday(date);
	const services = (
		await tx`select skill from service_categories where enabled order by skill`
	).map((r) => r.skill as Skill);
	const samples: Draft[] = services.map((skill) => ({
		skill,
		hour: 10,
		date: saturday,
		indoor: false,
		equipment: catalog[skill].equipment,
	}));
	const items: Draft[] = [];
	let workers: { alias: string }[] = [];
	for (const item of samples) {
		if (a.role === "HOMEOWNER") {
			items.push(item);
			if (item === samples[0]) workers = await matches(tx, a, item, date);
		} else if ((await matches(tx, a, item, date)).length) items.push(item);
	}
	return {
		neighborhood: a.neighborhood,
		services,
		saturday,
		items,
		workers,
		schedule: a.role === "WORKER" ? await ownSchedule(tx, a.id, date) : null,
	};
}
