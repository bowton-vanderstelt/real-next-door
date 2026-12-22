import type { Tx } from "../apps/api/job-data.ts";
import { change } from "../apps/api/recurring.ts";
import { token } from "../apps/api/visit-data.ts";
import { localOnly } from "../packages/db/index.ts";
import { nextSaturday } from "../packages/domain/catalog.ts";
import { addDays, local } from "../packages/domain/recurrence.ts";
export async function tour(tx: Tx) {
	await localOnly(tx);
	if (
		(
			await tx`select from guardian_links union all select from jobs union all select from guardian_consent_history where false`
		).length
	)
		throw Error("Tour requires fresh demo fixtures.");
	const now = new Date(),
		day = nextSaturday(local(now).slice(0, 10));
	const owner = {
		id: "demo-HOMEOWNER",
		role: "HOMEOWNER",
		neighborhood: "Solterra Demo",
		adult_verified: true,
	};
	await change(
		tx,
		{ ...owner, id: "demo-ADMIN", role: "ADMIN" },
		{ action: "backupFixture" },
		{ now, safe: true },
		true,
	);
	await tx`update users set alias=case id when 'demo-WORKER' then 'Maya' when 'demo-BACKUP' then 'Leo' else 'River' end where fixture and id in ('demo-WORKER','demo-BACKUP','demo-HOMEOWNER')`;
	await tx`insert into service_offerings values('demo-BACKUP','sweep') on conflict do nothing`;
	for (const child of ["demo-WORKER", "demo-BACKUP"]) {
		await tx`insert into guardian_links values(${child},'demo-GUARDIAN',true)`;
		await tx`update guardian_policies set consent=true,version=version+1 where child=${child}`;
		await tx`insert into guardian_consent_history select gen_random_uuid(),child,'demo-GUARDIAN','demo consent',to_jsonb(p),now() from guardian_policies p where child=${child}`;
	}
	await tx`insert into feature_flags values('feed',true),('search',true),('faves',true) on conflict do nothing`;
	await tx`insert into local_faves values('demo-HOMEOWNER','demo-WORKER') on conflict do nothing`;
	await tx`insert into feed_posts(author,neighborhood,kind,body) values('demo-HOMEOWNER','Solterra Demo','update','Garden care day'),('demo-GUARDIAN','Solterra Demo','update','Weekend cleanup planned')`;
	for (const [i, state] of [
		"Posted",
		"Guardian review",
		"Negotiating",
	].entries()) {
		const [job] =
			await tx`insert into jobs(id,owner_id,worker,neighborhood,skill,service_date,hour,cents,state) values(gen_random_uuid(),'demo-HOMEOWNER',${i ? "demo-WORKER" : null},'Solterra Demo',${i === 2 ? "water" : "leaves"},${addDays(day, i * 7)},10,5000,${state}) returning id`;
		if (i)
			await tx`insert into job_invitations values(${job.id},'demo-WORKER','accepted')`;
		if (i === 2)
			await tx`insert into job_messages(job,sender,role,preset) values(${job.id},'demo-WORKER','WORKER','Ready to help')`;
		await tx`insert into outbox_events(id,kind,payload,due_at) values(gen_random_uuid()::text,'job.changed',jsonb_build_object('id',${job.id}::text,'action',${i === 2 ? "message" : i ? "accept" : "post"}::text),now())`;
	}
	await change(
		tx,
		owner,
		{
			action: "create",
			primary: token("demo-WORKER"),
			backup: null,
			broadcast: false,
			first: addDays(day, 21),
			last: addDays(day, 56),
			skill: "leaves",
			hour: 10,
			cadence: "weekly",
			cents: 4000,
			cap: 20000,
			exceptions: [],
			requireAction: false,
		},
		{ now, safe: true },
		true,
	);
}
