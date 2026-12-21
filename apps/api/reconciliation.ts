import type postgres from "postgres";
import { z } from "zod";
import type { Actor } from "./authority.ts";
import { active } from "./authority.ts";
import { check, type Tx } from "./job-data.ts";
import { lock } from "./payments.ts";
import { journal, difference } from "./finance-data.ts";

// Compare immutable simulator results with postings independently of the callback path.
export async function reconcile(db: postgres.Sql) {
	await db.begin(async (tx) => {
		await lock(tx);
		const owed =
			await tx`select t.job,-e.cents as owed,coalesce(p.cents,0) as requested
 from ledger_transactions t join ledger_entries e on e.header=t.id
 left join payment_attempts p on p.job=t.job and p.kind='refund'
 where e.account='PENDING_REFUNDS' and e.cents<0 and -e.cents<>coalesce(p.cents,0)`;
		for (const r of owed)
			await difference(
				tx,
				null,
				r.job,
				"Refund request discrepancy",
				r.owed,
				r.requested,
			);
		const rows = await tx`select p.id,p.job,p.kind,p.cents,r.cents as reported,
 coalesce((select sum(abs(e.cents)) from ledger_transactions t join ledger_entries e on t.id=e.header
 where t.provider_operation=p.id and
 ((p.kind='capture' and t.kind in ('capture','late_capture') and account='PROCESSOR_CLEARING') or
 (p.kind='refund' and t.kind='refund_paid' and account='REFUND_CLEARING') or
 (p.kind='transfer' and t.kind='withdrawal' and account='PROCESSOR_CLEARING'))),0)::int as posted
 from payment_attempts p left join mock_results r on r.operation=p.id and r.success
 where p.status='succeeded'`;
		for (const r of rows) {
			if (r.cents !== r.reported)
				await difference(
					tx,
					r.id,
					r.job,
					"Provider discrepancy",
					r.cents,
					r.reported ?? 0,
				);
			if (r.kind !== "payout" && r.cents !== r.posted)
				await difference(
					tx,
					r.id,
					r.job,
					"Posting discrepancy",
					r.cents,
					r.posted,
				);
		}
	});
}
export async function finance(tx: Tx, a: Actor) {
	check(await active(tx, a.id, a.neighborhood));
	const admin = a.role === "ADMIN";
	const attempts = await tx`select p.id,p.kind,p.cents,p.status,p.created_at,
 case when ${admin} then (select count(*)::int from webhook_receipts where operation=p.id) end as receipts,
 exists(select from ledger_transactions where provider_operation=p.id and kind='chargeback') as charged,
 exists(select from ledger_transactions orig join ledger_transactions rev on rev.reverses=orig.id where orig.provider_operation=p.id) as reversed,
 (p.kind='capture' and j.state='Paid') as completed
 from payment_attempts p join users u on u.id=p.worker left join jobs j on j.id=p.job
 where u.neighborhood=${a.neighborhood} and
 ((${admin} and p.worker<>${a.id} and p.actor<>${a.id} and not exists(select from guardian_links where guardian=${a.id} and child=p.worker))
 or (${a.role}='HOMEOWNER' and j.owner_id=${a.id})
 or (${a.role}='WORKER' and p.worker=${a.id})
 or (${a.role}='GUARDIAN' and ${a.adult_verified} and exists(select from guardian_links where guardian=${a.id} and child=p.worker)))
 order by p.created_at desc limit 100`;
	const queue = admin
		? await tx`select r.id,r.reason,r.expected,r.observed,r.operation,r.job from reconciliation_records r
 left join jobs j on j.id=r.job left join payment_attempts p on p.id=r.operation
 join users u on u.id=coalesce(j.worker,p.worker)
 where u.neighborhood=${a.neighborhood} and r.reviewed_at is null and u.id<>${a.id}
 and j.owner_id is distinct from ${a.id} and p.actor is distinct from ${a.id}
 and not exists(select from guardian_links where guardian=${a.id} and child=u.id) order by r.created_at`
		: [];
	const accounts =
		a.role === "GUARDIAN" && a.adult_verified
			? await tx`select child,designated and not paused as eligible,
 coalesce((select sum(cents) from withdrawal_reservations w where w.worker=l.child and w.status='held'),0)::int as held
 from guardian_links l join guardian_policies using(child) where guardian=${a.id}`
			: [];
	return { attempts, queue, accounts };
}
export const review = z.strictObject({
	action: z.enum(["review", "chargeback", "reverse"]),
	id: z.uuid(),
});
export async function resolve(
	tx: Tx,
	a: Actor,
	b: z.infer<typeof review>,
	demo: boolean,
) {
	check(a.role === "ADMIN");
	const view = await finance(tx, a);
	if (b.action === "review") {
		check(view.queue.some((r) => r.id === b.id));
		await tx`update reconciliation_records set reviewer=${a.id},reviewed_at=now() where id=${b.id}`;
	} else {
		check(demo, "FEATURE_LOCKED_BY_DEPLOYMENT");
		check(
			view.attempts.some(
				(p) => p.id === b.id && p.completed && p.status === "succeeded",
			),
		);
		const [p] =
			await tx`select p.job,p.id,t.id as header,p.cents-coalesce((select sum(cents) from payment_attempts where job=p.job and kind='refund'),0)::int as amount
 from payment_attempts p join ledger_transactions t on t.provider_operation=p.id and t.kind='capture' where p.id=${b.id}`;
		check(p && p.amount > 0);
		const originals =
			await tx`select id from ledger_transactions where provider_operation=${p.id} and kind in ('chargeback','loss') and not exists(select from ledger_transactions r where r.reverses=ledger_transactions.id)`;
		if (b.action === "chargeback") {
			check(
				!view.attempts.find((r) => r.id === p.id)?.charged,
				"ALREADY_CHARGED",
				409,
			);
			await journal(tx, "chargeback", `chargeback:${p.id}`, p.job, p.id, {
				CHARGEBACK_CLEARING: p.amount,
				PROCESSOR_CLEARING: -p.amount,
			});
			await journal(tx, "loss", `loss:${p.id}`, p.job, p.id, {
				PLATFORM_LOSS: p.amount,
				CHARGEBACK_CLEARING: -p.amount,
			});
			await difference(
				tx,
				p.id,
				p.job,
				"Post-completion chargeback",
				p.amount,
				0,
			);
		} else {
			check(originals.length === 2, "NOT_REVERSIBLE", 409);
			for (const original of originals) {
				const rows =
					await tx`select account,cents from ledger_entries where header=${original.id}`;
				await journal(
					tx,
					"reversal",
					`reverse:${original.id}`,
					p.job,
					null,
					Object.fromEntries(rows.map((e) => [e.account, -e.cents])),
					original.id,
				);
			}
		}
	}
	await tx`insert into outbox_events(id,kind,payload,due_at) values(gen_random_uuid()::text,'finance.review',jsonb_build_object('actor',${a.id}::text,'action',${b.action}::text,'subject',${b.id}::text),now())`;
	return { ok: true };
}
