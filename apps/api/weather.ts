import {
	addDays,
	hourMs,
	instant,
	local,
} from "../../packages/domain/recurrence.ts";
import {
	aggregate,
	crosses,
	type Metric,
	type Reading,
	unit,
} from "../../packages/domain/weather.ts";
import { type Scenario, storm } from "../../packages/providers/weather.ts";
import { invalidate, schedulePlan, type Timing } from "./dispatch.ts";
import { check, type Tx } from "./job-data.ts";
import { notify, type Plan, plans } from "./visit-data.ts";

const iso = (ms: number) => new Date(ms).toISOString();
export async function readings(
	tx: Tx,
	area: string,
	metric: Metric,
	from: number,
	to: number,
) {
	const rows =
		await tx`select distinct on(s.role,o.interval_start,o.interval_end) s.role,o.* from weather_observations o join weather_stations s using(source_id,station_or_grid_id)
 where s.neighborhood=${area} and o.metric=${metric} and o.unit=${unit(metric)} and o.interval_start>=${iso(from)} and o.interval_end<=${iso(to)}
 and s.measurement_type='OBSERVED' and o.measurement_type='OBSERVED'
 order by s.role,o.interval_start,o.interval_end,o.revision desc`;
	for (const role of ["primary", "backup"]) {
		const series: Reading[] = rows
			.filter((r) => r.role === role)
			.map((r) => ({
				station: r.station_or_grid_id,
				start: +r.interval_start,
				end: +r.interval_end,
				value: Number(r.value),
				revision: r.revision,
				type: r.measurement_type,
				quality: r.quality_status,
			}));
		const result = aggregate(series, metric, from, to);
		if (result) return result;
	}
	return null;
}
async function slot(tx: Tx, p: Plan, time: Timing) {
	for (let day = p.first; day <= p.last; day = addDays(day, 1)) {
		if (
			day <= local(time.now).slice(0, 10) ||
			p.terms.exceptions.includes(day) ||
			![0, 6].includes(new Date(day).getUTCDay())
		)
			continue;
		if (
			!(
				await tx`select from recurring_occurrences where subscription=${p.id} and original_local::date=${day}`
			).length
		)
			return day;
	}
}
export async function evaluate(
	tx: Tx,
	p: Plan,
	time: Timing,
	confirmed = false,
) {
	const rule = p.terms.weather;
	check(rule && p.status === "ACTIVE", "WEATHER_RULE_INACTIVE", 409);
	const [episode] =
		await tx`select * from weather_episodes where neighborhood=${p.neighborhood} and metric=${rule.metric} and ended_at is null for update`;
	check(episode, "NO_ACTIVE_EPISODE", 409);
	const end = +episode.through_at;
	const reading = await readings(
		tx,
		p.neighborhood,
		rule.metric,
		end - rule.hours * hourMs,
		end,
	);
	const [visit] =
		await tx`select * from recurring_occurrences where subscription=${p.id} and episode=${episode.id} for update`;
	const qualified = reading
		? crosses(reading.value, rule)
		: confirmed || visit?.measurement?.confirmed === true;
	const evidence = {
		rule,
		reading,
		confirmed: !reading && qualified,
		episode: episode.id,
		through: iso(end),
		pricingRevision: p.revision,
	};
	const frozen =
		!!visit?.job ||
		!!(
			await tx`select from subscription_dispatches d join dispatch_offers f on f.dispatch=d.id where d.occurrence=${visit?.id ?? null} and f.status='ACCEPTED'`
		).length;
	if (frozen) return;
	const outcome = qualified
		? "Qualified"
		: reading
			? "Below threshold"
			: "Homeowner confirmation required";
	await tx`insert into weather_evaluations(episode,subscription,revision,evidence,outcome) values(${episode.id},${p.id},${p.revision},${JSON.stringify(evidence)}::text::jsonb,${outcome})`;
	if (reading)
		await tx`update weather_episodes set peak=greatest(peak,${reading.value}) where id=${episode.id}`;
	if (visit && visit.revision !== p.revision) return;
	if (!qualified) {
		if (!reading)
			await notify(tx, p.owner_id, "Confirm actual conditions before dispatch");
		if (visit && ["DISPATCHED", "PLANNED"].includes(visit.status)) {
			await invalidate(tx, visit.id, "Weather crossing withdrawn");
			await tx`update recurring_occurrences set status='CANCELED',reason='Weather crossing withdrawn',measurement=null where id=${visit.id}`;
		}
		return;
	}
	const snapshot = JSON.stringify(evidence);
	if (visit) {
		if (
			["DISPATCHED", "PLANNED"].includes(visit.status) ||
			visit.reason === "Weather crossing withdrawn"
		)
			await tx`update recurring_occurrences set measurement=${snapshot}::text::jsonb,status=case when status='CANCELED' then 'PLANNED' else status end,reason=null where id=${visit.id}`;
	} else {
		const [recent] =
			await tx`select 1 from recurring_occurrences v join weather_episodes e on e.id=v.episode where v.subscription=${p.id} and e.started_at>${iso(+episode.started_at - rule.cooldown * hourMs)} limit 1`;
		if (recent) return;
		const day = await slot(tx, p, time);
		if (!day) return;
		const start = instant(day, p.hour);
		await tx`insert into recurring_occurrences(subscription,revision,original_local,earliest_start_at,latest_finish_at,episode,measurement)
 values(${p.id},${p.revision},${day}::date+make_time(${p.hour},0,0),${start.toISOString()},${iso(+start + hourMs)},${episode.id},${snapshot}::text::jsonb) on conflict do nothing`;
	}
	await schedulePlan(tx, p, time);
}

// Match the accepted revision even if the homeowner subsequently paused or edited it.
async function corrected(tx: Tx, area: string, metric: Metric, at: number) {
	const rows =
		await tx`select v.subscription,v.revision,v.episode,v.measurement,s.owner_id from recurring_occurrences v
 join weather_episodes e on e.id=v.episode join service_subscriptions s on s.id=v.subscription
 where e.neighborhood=${area} and e.metric=${metric} and e.started_at<${iso(at)} and e.through_at>=${iso(at)}
 and exists(select from subscription_dispatches d join dispatch_offers f on f.dispatch=d.id where d.occurrence=v.id and f.status='ACCEPTED')`;
	for (const row of rows) {
		const { rule } = row.measurement;
		const reading = await readings(
			tx,
			area,
			metric,
			at - rule.hours * hourMs,
			at,
		);
		const evidence = {
			rule,
			reading,
			through: iso(at),
			original: row.measurement,
		};
		await tx`insert into weather_evaluations(episode,subscription,revision,evidence,outcome) values(${row.episode},${row.subscription},${row.revision},${JSON.stringify(evidence)}::text::jsonb,'Correction after acceptance')`;
		await notify(
			tx,
			row.owner_id,
			"Weather corrected · accepted terms unchanged",
		);
		const admins =
			await tx`select u.id from users u join user_roles r on r.user_id=u.id where r.role='ADMIN' and u.neighborhood=${area}`;
		for (const admin of admins)
			await notify(
				tx,
				admin.id,
				"Weather corrected · accepted terms unchanged",
			);
	}
}
// Internal fixture boundary. HTTP and CLI callers enforce the demo marker and deployment lock.
export async function replay(
	tx: Tx,
	area: string,
	metric: Metric,
	scenario: Scenario | "danger" | "safe",
	time: Timing,
) {
	if (scenario === "danger" || scenario === "safe") {
		await tx`insert into weather_safety values(${area},${scenario === "danger"}) on conflict(neighborhood) do update set dangerous=excluded.dangerous`;
		for (const p of await plans(tx, area)) await schedulePlan(tx, p, time);
		return;
	}
	const station = `${area}-fixture`;
	await tx`insert into weather_stations select 'sim',${station},id,centroid,1600,3,'primary','OBSERVED' from neighborhoods where id=${area} on conflict do nothing`;
	const [existing] =
		await tx`select min(interval_start) as anchor from weather_observations where station_or_grid_id=${station} and source_id='sim' and metric=${metric}`;
	const anchor = existing.anchor
		? +existing.anchor
		: Math.floor(+time.now / hourMs) * hourMs - 48 * hourMs;
	const fixture = storm(anchor, scenario);
	let changed = false;
	for (const sample of fixture.samples) {
		const inserted =
			await tx`insert into weather_observations(source_id,station_or_grid_id,metric,interval_start,interval_end,observed_at,value,unit,measurement_type,quality_status,revision,raw_payload_reference)
 values('sim',${station},${metric},${iso(sample.start)},${iso(sample.end)},${iso(sample.end)},${sample.value},${unit(metric)},'OBSERVED','OK',${sample.revision},${`${scenario}/${sample.end}`}) on conflict do nothing returning revision`;
		if (inserted.length) {
			changed = true;
			if (sample.revision > 1) await corrected(tx, area, metric, sample.end);
		}
	}
	const [last] =
		await tx`select * from weather_episodes where neighborhood=${area} and metric=${metric} order by started_at desc limit 1 for update`;
	if (!changed && last && fixture.end <= +last.through_at) return;
	const end = Math.max(fixture.end, last ? +last.through_at : 0);
	const samples =
		await tx`select distinct on(interval_end) interval_start,interval_end,value from weather_observations where source_id='sim' and station_or_grid_id=${station} and metric=${metric} order by interval_end,revision desc`;
	let current = last?.ended_at ? null : last;
	for (const sample of samples) {
		if (last && +sample.interval_end <= +last.through_at) continue;
		if (Number(sample.value) > 0) {
			if (!current) {
				const [created] = await tx<
					{ id: string; last_wet_at: Date; reset_hours: number }[]
				>`insert into weather_episodes(neighborhood,metric,started_at,last_wet_at,through_at) values(${area},${metric},${sample.interval_start},${sample.interval_end},${sample.interval_end}) returning *`;
				check(created);
				current = created;
			}
			current.last_wet_at = sample.interval_end;
		} else if (
			current &&
			+sample.interval_end - +current.last_wet_at >=
				current.reset_hours * hourMs
		) {
			const dry = await readings(
				tx,
				area,
				metric,
				+sample.interval_end - current.reset_hours * hourMs,
				+sample.interval_end,
			);
			if (dry?.value === 0) {
				const pending =
					await tx`select id from recurring_occurrences where episode=${current.id} and status in ('PLANNED','DISPATCHED') for update`;
				for (const row of pending) {
					await invalidate(tx, row.id, "Episode ended");
					await tx`update recurring_occurrences set status='EXPIRED',reason='Episode ended' where id=${row.id}`;
				}
				await tx`update weather_episodes set ended_at=${sample.interval_end},through_at=${sample.interval_end},last_wet_at=${current.last_wet_at} where id=${current.id}`;
				current = null;
			}
		}
	}
	if (!current) return;
	const [wet] =
		await tx`select max(interval_end) as last from (select distinct on(interval_end) interval_end,value from weather_observations where station_or_grid_id=${station} and metric=${metric} and interval_end>${current.started_at} order by interval_end,revision desc) s where value>0`;
	await tx`update weather_episodes set through_at=${iso(end)},last_wet_at=${wet.last} where id=${current.id}`;
	for (const p of await plans(tx, area))
		if (p.status === "ACTIVE" && p.terms.weather?.metric === metric)
			await evaluate(tx, p, time);
}
