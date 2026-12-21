import type postgres from "postgres";
import { State } from "../../packages/domain/index.ts";
import { Runner } from "../../packages/test-support/index.ts";
import {
	audit,
	expireHolds,
	load,
	release,
	stop,
	type Tx,
} from "./job-data.ts";
import { difference } from "./finance-data.ts";
import { lock } from "./payments.ts";

async function remind(tx: Tx, id: string, kind: string) {
	const event = crypto.randomUUID();
	const hours = kind === "remind24" ? 24 : kind === "remind48" ? 48 : 72;
	await tx`insert into outbox_events(id,kind,payload,due_at) values(${event},'finance.review',jsonb_build_object('job',${id}::text,'hours',${hours}::int),now())`;
	await tx`insert into notification_deliveries(event_id,recipient,topic)
 select ${event},m.user_id,${hours === 72 ? "Dispute review overdue" : `Dispute review · ${hours} hours`}
 from jobs j join neighborhood_memberships m on m.neighborhood=j.neighborhood and m.status='active'
 join user_roles r on r.user_id=m.user_id and r.role='ADMIN'
 where j.id=${id} and m.user_id not in(j.worker,j.owner_id) and not exists(select from guardian_links where guardian=m.user_id and child=j.worker)`;
	if (hours === 72)
		await difference(tx, null, id, "Dispute SLA overdue", 72, 72);
}
export async function runDeadlines(
	db: postgres.Sql,
	clock: () => Date,
	unsafe: (id: string) => boolean = () => false,
) {
	const now = clock();
	await db.begin(async (tx) => {
		await lock(tx);
		await expireHolds(tx, now);
		const scheduled =
			await tx`select id from jobs where state='Scheduled' and not frozen order by id`;
		for (const { id } of scheduled) {
			if (!unsafe(id)) continue;
			const j = await load(tx, id);
			const actor = {
				id: "system",
				role: "SYSTEM",
				neighborhood: j.neighborhood,
				adult_verified: false,
			};
			await stop(tx, j, actor, "Unsafe conditions", now);
			await audit(tx, actor, id, "safety-cancellation");
		}
	});
	const runner = new Runner();
	const due =
		await db`select job,kind,due_at from financial_deadlines where processed_at is null and due_at<=${now.toISOString()} order by due_at,job,kind limit 100`;
	for (const row of due)
		runner.schedule(new Date(row.due_at), async () => {
			await db.begin(async (tx) => {
				await lock(tx);
				const [claim] =
					await tx`update financial_deadlines set processed_at=${now.toISOString()} where job=${row.job} and kind=${row.kind} and due_at<=${now.toISOString()} and processed_at is null returning kind`;
				if (!claim) return;
				const j = await load(tx, row.job);
				const actor = {
					id: "system",
					role: "SYSTEM",
					neighborhood: j.neighborhood,
					adult_verified: false,
				};
				if (
					row.kind === "expire" &&
					j.state === State.Awaiting &&
					j.payment === "UNFUNDED"
				) {
					await stop(tx, j, actor, "Funding expired", now);
					await audit(tx, actor, j.id, "funding-expired");
				} else if (row.kind === "release" && j.state === State.Confirm) {
					await release(tx, j);
					await audit(tx, actor, j.id, "auto-release");
				} else if (
					j.state === State.Disputed &&
					["remind24", "remind48", "escalate"].includes(row.kind)
				)
					await remind(tx, j.id, row.kind);
			});
		});
	await runner.drain(() => now);
}
