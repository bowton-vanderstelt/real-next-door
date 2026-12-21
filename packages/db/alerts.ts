import type postgres from "postgres";

// A crash before commit leaves both the delivery and inbox ready for replay.
export async function deliver(db: postgres.Sql, now: Date, visitTime = now) {
	return db.begin(async (tx) => {
		await tx`select pg_advisory_xact_lock(71003)`;
		const batch =
			await tx`select d.*,extract(hour from (case when e.kind='visit.changed' then ${visitTime.toISOString()}::timestamptz else ${now.toISOString()}::timestamptz end) at time zone 'America/Denver') as hour,
 coalesce(g.quiet_start,20) as evening,coalesce(g.quiet_end,7) as morning,
 p.event_id is not null and coalesce(pref.enabled,true) as allowed
 from notification_deliveries d join outbox_events e on e.id=d.event_id and e.delivered_at is not null
 left join permitted_alerts p using(event_id,recipient)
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
						await nested`insert into notifications values(${d.event_id},${d.recipient},${now.toISOString()},null) on conflict do nothing`;
					});
				} catch {
					status = "failed";
				}
			}
			await tx`update notification_deliveries set attempts=attempts+1,status=${status},retry_at=${now.toISOString()}::timestamptz+interval '1 minute' where event_id=${d.event_id} and recipient=${d.recipient}`;
		}
		return batch.length;
	});
}
