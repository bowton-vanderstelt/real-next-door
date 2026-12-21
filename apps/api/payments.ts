import { notify } from "./visit-data.ts";
import type postgres from "postgres";
import { mocks } from "../../packages/providers/index.ts";
import type {
	PaymentProvider,
	Operation,
} from "../../packages/providers/payments.ts";
import { Denied } from "./authority.ts";
import { check, type Tx } from "./job-data.ts";
import { runJob } from "./job-command.ts";
import { difference, enqueue, journal } from "./finance-data.ts";

type Attempt = Operation & {
	actor: string;
	worker: string;
	job: string | null;
	status: string;
	revision: number;
	job_version: number;
};
export async function lock(tx: Tx) {
	await tx`select pg_advisory_xact_lock(71003)`;
}
async function capture(tx: Tx, p: Attempt, now: Date) {
	check(p.job);
	const [u] =
		await tx`select neighborhood,adult_verified from users where id=${p.actor}`;
	const job = p.job;
	try {
		await tx.savepoint(async (sub) => {
			await runJob(
				sub,
				{
					id: p.actor,
					role: "HOMEOWNER",
					adult_verified: u.adult_verified,
					neighborhood: u.neighborhood,
				},
				{
					action: "pay",
					id: job,
					revision: p.revision,
					version: p.job_version,
				},
				p.id,
				false,
				{ now: () => now, safe: () => false },
				p.id,
			);
		});
	} catch (error) {
		if (!(error instanceof Denied)) throw error;
		await tx`update jobs set state='Canceled',version=version+1 where id=${job} and state='Awaiting payment' and payment='UNFUNDED'`;
		// The provider succeeded after cancellation, expiry or a policy change.
		await journal(tx, "late_capture", p.id, job, p.id, {
			PROCESSOR_CLEARING: p.cents,
			PENDING_REFUNDS: -p.cents,
		});
		await enqueue(tx, "refund", p.actor, p.worker, p.cents, job, p.id);
		await difference(tx, p.id, job, "Late capture returned", 0, p.cents);
	}
}

// Internal mock webhook boundary. Never trust amounts, actors or job IDs from a client.
export async function callback(
	db: postgres.Sql,
	id: string,
	event: string,
	now: Date,
) {
	return db.begin(async (tx) => {
		await lock(tx);
		const [p] = await tx<
			Attempt[]
		>`select * from payment_attempts where id=${id} for update`;
		const [result] = await tx`select * from mock_results where operation=${id}`;
		check(p && result, "UNKNOWN_OPERATION", 409);
		const [receipt] =
			await tx`insert into webhook_receipts(event_id,operation,success) values(${event},${id},${result.success}) on conflict do nothing returning operation`;
		if (!receipt || ["failed", "succeeded"].includes(p.status)) return false;
		if (result.cents !== p.cents) {
			await difference(tx, id, p.job, "Amount mismatch", p.cents, result.cents);
			await tx`update payment_attempts set status='unknown' where id=${id}`;
			return false;
		}
		if (p.kind === "transfer") {
			const [reservation] =
				await tx`update withdrawal_reservations set status=${result.success ? "consumed" : "released"} where operation=${id} and status='held' returning cents`;
			check(reservation?.cents === p.cents);
		}
		if (!result.success) {
			if (p.kind === "capture" && p.job) {
				const [job] =
					await tx`update jobs set state='Canceled',version=version+1 where id=${p.job} and state='Awaiting payment' and version=${p.job_version} and exists(select from worker_reservations where job=${p.job}) returning owner_id`;
				if (job)
					await notify(tx, job.owner_id, "Funding failed, fallback requested");
			}
			if (p.kind === "transfer") {
				await journal(tx, "failed_transfer", `failed:${id}`, null, id, {
					[`PENDING_WITHDRAWALS:${p.worker}`]: p.cents,
					FAILED_TRANSFERS: -p.cents,
				});
				await journal(tx, "restore", `restore:${id}`, null, id, {
					FAILED_TRANSFERS: p.cents,
					[`WORKER_PAYABLE:${p.worker}`]: -p.cents,
				});
			}
			await difference(tx, id, p.job, `Failed ${p.kind}`, p.cents, 0);
		} else if (p.kind === "capture") await capture(tx, p, now);
		else if (p.kind === "transfer") {
			await journal(tx, "withdrawal", id, null, id, {
				[`PENDING_WITHDRAWALS:${p.worker}`]: p.cents,
				PROCESSOR_CLEARING: -p.cents,
			});
			await enqueue(tx, "payout", p.actor, p.worker, p.cents, null, id);
		} else if (p.kind === "refund") {
			await journal(tx, "refund_paid", id, p.job, id, {
				PENDING_REFUNDS: p.cents,
				REFUND_CLEARING: -p.cents,
			});
		}
		if (p.kind === "capture" && result.success && result.processor_fee > 0)
			await journal(tx, "fee", `fee:${id}`, p.job, id, {
				PROCESSOR_FEES: result.processor_fee,
				PROCESSOR_CLEARING: -result.processor_fee,
			});
		await tx`update payment_attempts set status=${result.success ? "succeeded" : "failed"} where id=${id}`;
		await tx`insert into outbox_events(id,kind,payload,due_at) values(${`result-${id}`},'finance.review',jsonb_build_object('operation',${id}::text),now())`;
		return true;
	});
}
export async function processAttempt(
	db: postgres.Sql,
	id: string,
	now: Date,
	provider: PaymentProvider = mocks.payment,
) {
	// A lease prevents parallel submissions. Replayed requests always reuse the same ID.
	const [p] = await db<
		Attempt[]
	>`update payment_attempts set retry_at=now()+interval '1 minute' where id=${id} and status='pending' and retry_at<=clock_timestamp() returning *`;
	if (!p) return;
	const [known] =
		await db`select operation from mock_results where operation=${id}`;
	if (!known) {
		let outcome: Awaited<ReturnType<PaymentProvider["execute"]>>;
		try {
			outcome = await provider.execute({ id, kind: p.kind, cents: p.cents });
		} catch {
			await db.begin(async (tx) => {
				await lock(tx);
				const [changed] =
					await tx`update payment_attempts set status='unknown' where id=${id} and status='pending' returning id`;
				if (changed)
					await difference(
						tx,
						id,
						p.job,
						"Unknown provider outcome",
						p.cents,
						0,
					);
			});
			return;
		}
		await db`insert into mock_results(operation,cents,success,processor_fee) values(${id},${outcome.cents},${outcome.success},${outcome.processorFee ?? 0}) on conflict do nothing`;
	}
	await callback(db, id, `mock:${id}`, now);
}
export async function recoverPayments(db: postgres.Sql, now: Date) {
	const pending =
		await db`select id from payment_attempts where status='pending' and retry_at<=clock_timestamp() order by created_at,id limit 50`;
	for (const row of pending) await processAttempt(db, row.id, now);
	const resolved =
		await db`select id from payment_attempts p join mock_results r on r.operation=p.id and r.cents=p.cents where status='unknown'`;
	for (const row of resolved)
		await callback(db, row.id, `resolved:${row.id}`, now);
}
