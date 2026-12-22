import { readFileSync } from "node:fs";
import { and, eq, isNull, lte, sql as statement } from "drizzle-orm";
import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import type postgres from "postgres";
import { fixtures } from "../test-support/index.ts";
import { seedIdentity } from "./identity.ts";

type Tx = postgres.TransactionSql;
export const events = pgTable("outbox_events", {
	id: text().primaryKey(),
	kind: text().notNull(),
	payload: jsonb().notNull().default({}),
	dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
	deliveredAt: timestamp("delivered_at", { withTimezone: true }),
});
export async function localOnly(tx: Tx) {
	const [db] =
		await tx`select current_database() as name,shobj_description(oid,'pg_database') as marker from pg_database where datname=current_database()`;
	if (db.name !== "bowton_demo" || db.marker !== "bowton:local-demo")
		throw Error("DEMO_RESET_REFUSED");
}
export async function migrate(tx: Tx) {
	await tx`select pg_advisory_xact_lock(71001)`;
	await tx`create table if not exists migrations(name text primary key)`;
	for (const file of [
		"0001_foundation.sql",
		"0002_identity.sql",
		"0003_identity_receipts.sql",
		"0004_catalog.sql",
		"0005_jobs.sql",
		"0006_safety.sql",
		"0007_alerts.sql",
		"0008_finance.sql",
		"0009_reservation_accounts.sql",
		"0010_recurring.sql",
		"0011_dispatch_safety.sql",
		"0012_weather.sql",
		"0013_weather_clock.sql",
		"0014_community.sql",
		"0015_visibility_plans.sql",
		"0016_job_posts.sql",
		"0017_workspaces.sql",
	]) {
		if (!(await tx`select name from migrations where name=${file}`).length) {
			await tx.unsafe(readFileSync(new URL(file, import.meta.url), "utf8"));
			await tx`insert into migrations values(${file})`;
		}
	}
}
export async function seed(tx: Tx, reset = false) {
	if (reset) {
		await localOnly(tx);
		await tx`truncate job_interest,job_drafts,job_posts,channel_captures,channel_subscriptions,media_assets,saved_searches,local_faves,community_reports,feed_reactions,feed_posts,weather_safety,weather_evaluations,weather_episodes,weather_observations,weather_stations,spending_reservations,worker_reservations,dispatch_offers,subscription_dispatches,recurring_occurrences,subscription_revision_votes,subscription_revisions,service_subscriptions,financial_deadlines,reconciliation_records,webhook_receipts,mock_results,withdrawal_reservations,payment_attempts,notifications,notification_deliveries,notification_preferences,authority_cases,block_owners,thread_reads,text_decisions,text_queue,ledger_entries,ledger_transactions,dispute_settlements,disputes,moderation_actions,reports,job_reviews,job_messages,job_votes,job_terms,job_invitations,jobs,blocks,availability_exceptions,worker_availability_slots,service_offerings,worker_profiles,identity_receipts,sessions,neighborhood_memberships,verification_requests,guardian_codes,guardian_links,guardian_policies,user_roles,users,neighborhoods,feature_flags,outbox_events`;
	}
	await tx`insert into neighborhoods(id,boundary) values ('Solterra Demo',st_makeenvelope(0,0,1,1,4326)),('Maple Grove Demo',st_makeenvelope(1,0,2,1,4326)) on conflict do nothing`;
	for (const role of fixtures) {
		const id = `demo-${role}`;
		await tx`insert into users values(${id},${`Fictional ${role}`},'Solterra Demo') on conflict do nothing`;
		await tx`insert into user_roles values(${id},${role}) on conflict do nothing`;
	}
	await seedIdentity(tx);
	const [profile] =
		await tx`insert into worker_profiles(worker,age) values('demo-WORKER',14) on conflict do nothing returning worker`;
	if (profile) {
		await tx`insert into service_offerings values ('demo-WORKER','leaves'),('demo-WORKER','water')`;
		await tx`insert into worker_availability_slots values ('demo-WORKER',6,10,15),('demo-WORKER',0,10,12)`;
	}
	await tx`insert into outbox_events(id,kind,due_at) values('foundation','demo.seed',to_timestamp(0)) on conflict do nothing`;
}
export async function drain(client: postgres.Sql, now: Date) {
	return drizzle(client).transaction(async (tx) => {
		const rows = await tx
			.select()
			.from(events)
			.where(and(lte(events.dueAt, now), isNull(events.deliveredAt)))
			.orderBy(events.dueAt, events.id)
			.limit(100)
			.for("update", { skipLocked: true });
		for (const row of rows) {
			if (
				![
					"catalog.changed",
					"finance.due",
					"visit.changed",
					"community.changed",
					"finance.request",
					"finance.review",
					"job.changed",
					"demo.seed",
					"identity.changed",
					"consent.revoked",
				].includes(row.kind)
			)
				throw Error("Unknown outbox event");
			await tx.execute(
				statement`insert into audit_logs values(${row.id},${row.kind},${now.toISOString()}) on conflict do nothing`,
			);
			await tx
				.update(events)
				.set({ deliveredAt: now })
				.where(eq(events.id, row.id));
		}
		return rows.map((r) => r.id);
	});
}
