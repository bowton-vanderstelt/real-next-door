import type postgres from "postgres";
import { mailpit, notice } from "../providers/local.ts";

// A crash before commit leaves both the delivery and inbox ready for replay.
export async function deliver(db: postgres.Sql, now: Date, visitTime = now) {
	const mirrors: { event: string; recipient: string }[] = [];
	const count = await db.begin(async (tx) => {
		await tx`set local jit=off`;
		await tx`select pg_advisory_xact_lock(71003)`;
		const batch =
			await tx`select d.*,extract(hour from (case when e.kind in ('visit.changed','community.changed') then ${visitTime.toISOString()}::timestamptz else ${now.toISOString()}::timestamptz end) at time zone 'America/Denver') as hour,
 coalesce(g.quiet_start,20) as evening,coalesce(g.quiet_end,7) as morning,
 p.event_id is not null and coalesce(pref.enabled,true)
 and (d.channel='in_app' or neighbor(d.recipient,d.recipient) and (d.child is null or neighbor(d.recipient,d.child)))
 and (d.channel='in_app' or exists(select from channel_subscriptions c where c.recipient=d.recipient and c.channel=d.channel))
 and (d.channel<>'sms' or (${process.env.APP_ENV !== "production"}::boolean and exists(select from feature_flags where name='sms' and enabled)))
 and (e.kind<>'community.changed' or (neighbor(d.recipient,e.payload->>'actor') and
 (not (e.payload ? 'post') or post_visible(d.recipient,(e.payload->>'post')::uuid))))
 as allowed
 from notification_deliveries d join outbox_events e on e.id=d.event_id and e.delivered_at is not null
 left join permitted_alerts p using(event_id,recipient,channel)
 left join notification_preferences pref on pref.recipient=d.recipient
 left join guardian_policies g on g.child=d.child
 where d.status in ('pending','quiet','failed') and d.retry_at<=${now.toISOString()}
 order by d.retry_at,d.event_id,d.recipient limit 100 for update of d skip locked`;
		for (const d of batch) {
			const quiet = Number(d.hour) >= d.evening || Number(d.hour) < d.morning;
			let status = !d.allowed ? "suppressed" : quiet ? "quiet" : "delivered";
			if (status === "delivered") {
				try {
					await tx.savepoint(async (nested) => {
						if (d.channel !== "in_app") {
							const [capture] =
								await nested`insert into channel_captures(event_id,recipient,channel,payload,via) values(${d.event_id},${d.recipient},${d.channel},${notice},'capture') on conflict do nothing returning event_id`;
							if (capture && d.channel === "email")
								mirrors.push({ event: d.event_id, recipient: d.recipient });
							return;
						}
						await nested`insert into notifications values(${d.event_id},${d.recipient},${now.toISOString()},null) on conflict do nothing`;
					});
				} catch {
					status = "failed";
				}
			}
			await tx`update notification_deliveries set attempts=attempts+1,status=${status},retry_at=${now.toISOString()}::timestamptz+interval '1 minute' where event_id=${d.event_id} and recipient=${d.recipient} and channel=${d.channel}`;
		}
		return batch.length;
	});
	// Only newly committed captures are eligible for optional local mirroring.
	for (const { event, recipient } of mirrors) {
		if ((await mailpit(event, recipient)) === "Mailpit")
			await db`update channel_captures set via='Mailpit' where event_id=${event} and recipient=${recipient} and channel='email'`;
	}
	return count;
}
