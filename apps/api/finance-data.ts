import type { Tx } from "./job-data.ts";
import type { Operation } from "../../packages/providers/payments.ts";
import { randomUUID } from "node:crypto";
export async function enqueue(
	tx: Tx,
	kind: Operation["kind"],
	actor: string,
	worker: string,
	cents: number,
	job: string | null,
	parent: string | null = null,
) {
	const id = randomUUID();
	await tx`insert into payment_attempts(id,kind,actor,worker,cents,job,parent,job_version,revision)
 values(${id},${kind},${actor},${worker},${cents},${job},${parent},(select version from jobs where id=${job}),(select revision from jobs where id=${job}))`;
	await tx`insert into outbox_events(id,kind,payload,due_at) values(${id},'finance.request',jsonb_build_object('operation',${id}::text),now())`;
	return id;
}
export async function journal(
	tx: Tx,
	kind: string,
	operation: string,
	job: string | null,
	provider: string | null,
	amounts: Record<string, number>,
	reverses: string | null = null,
) {
	const id = randomUUID();
	await tx`insert into ledger_transactions(id,operation,job,kind,provider_operation,reverses) values(${id},${operation},${job},${kind},${provider},${reverses})`;
	for (const [account, cents] of Object.entries(amounts)) {
		if (cents)
			await tx`insert into ledger_entries values(${id},${account},${cents})`;
	}
	return id;
}
export async function difference(
	tx: Tx,
	operation: string | null,
	job: string | null,
	reason: string,
	expected: number,
	observed: number,
) {
	const [row] =
		await tx`insert into reconciliation_records(operation,job,reason,expected,observed) values(${operation},${job},${reason},${expected},${observed}) on conflict do nothing returning id`;
	if (row)
		await tx`insert into outbox_events(id,kind,payload,due_at) values(${row.id},'finance.review',jsonb_build_object('case',${row.id}::text),now())`;
}
