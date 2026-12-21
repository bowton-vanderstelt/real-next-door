import { z } from "zod";
import { type Actor, active } from "./authority.ts";
import {
	audit,
	authority,
	check,
	load,
	protectJobs,
	type Tx,
} from "./job-data.ts";

const id = z.string().min(1).max(64);
const policy = { child: id, version: z.int().nonnegative() };
export const safety = z.discriminatedUnion("action", [
	z.strictObject({
		action: z.literal("limits"),
		...policy,
		categories: z.array(z.enum(["leaves", "water", "sweep"])).max(3),
		maxPrice: z.int().min(1).max(100000),
		capacity: z.int().min(0).max(10),
		start: z.int().min(17).max(23),
		end: z.int().min(5).max(12),
		local: z.boolean(),
	}),
	z.strictObject({ action: z.literal("challenge"), ...policy }),
	z.strictObject({
		action: z.literal("verifyAuthority"),
		child: id,
		caseId: z.uuid(),
		confirmed: z.literal(true),
	}),
	z.strictObject({ action: z.literal("preferences"), enabled: z.boolean() }),
	z.strictObject({ action: z.literal("read"), event: id }),
	z.strictObject({ action: z.literal("resume"), user: id }),
	z.strictObject({ action: z.literal("unblock"), actor: id, target: id }),
	z.strictObject({
		action: z.literal("receipt"),
		job: z.uuid(),
		seq: z.string().regex(/^[0-9]{1,18}$/),
	}),
	z.strictObject({
		action: z.literal("submit"),
		job: z.uuid(),
		body: z.string().trim().min(1).max(240),
	}),
	z.strictObject({
		action: z.literal("reviewText"),
		job: z.uuid(),
		submission: z.uuid(),
		approve: z.boolean(),
	}),
]);
export async function freeText(tx: Tx) {
	return !!(
		await tx`select 1 from feature_flags where name='free_text' and enabled`
	).length;
}
export async function hub(tx: Tx, a: Actor) {
	const admin = a.role === "ADMIN";
	const [pref] =
		await tx`select enabled from notification_preferences where recipient=${a.id}`;
	return {
		freeText: await freeText(tx),
		enabled: pref?.enabled ?? true,
		alerts:
			await tx`select n.event_id,topic,n.read_at from notifications n join permitted_alerts using(event_id,recipient,channel) where n.recipient=${a.id} order by n.created_at desc limit 50`,
		blocks:
			await tx`select actor,target from block_owners where creator=${a.id} and (actor=${a.id} or exists(select from guardian_links where guardian=${a.id} and child=actor))`,
		cases: admin
			? await tx`select c.id,c.child,c.evidence from authority_cases c join users u on u.id=c.child where u.neighborhood=${a.neighborhood} and reviewed_by is null and not exists(select from guardian_links where child=c.child and guardian=${a.id})`
			: [],
		suspended: admin
			? await tx`select user_id from neighborhood_memberships where neighborhood=${a.neighborhood} and status='suspended'`
			: [],
		history: admin
			? await tx`select r.job,r.reason,m.hide,m.admin_id,m.created_at from moderation_actions m join reports r on r.id=m.report join jobs j on j.id=r.job where j.neighborhood=${a.neighborhood} and ${a.id} not in(j.owner_id,j.worker) and not exists(select from guardian_links where child=j.worker and guardian=${a.id}) order by m.created_at desc limit 50`
			: [],
		decisions: admin
			? await tx`select q.job,d.approved,d.decided_at from text_decisions d join text_queue q on q.id=d.submission join jobs j on j.id=q.job where j.neighborhood=${a.neighborhood} and ${a.id} not in(j.owner_id,j.worker) and not exists(select from guardian_links where child=j.worker and guardian=${a.id}) order by d.decided_at desc limit 50`
			: [],
	};
}
export async function intervene(
	tx: Tx,
	a: Actor,
	b: z.infer<typeof safety>,
	key: string,
) {
	check(await active(tx, a.id, a.neighborhood));
	const admin = a.role === "ADMIN";
	if (b.action === "preferences") {
		await tx`insert into notification_preferences values(${a.id},${b.enabled}) on conflict(recipient) do update set enabled=excluded.enabled`;
	} else if (b.action === "read") {
		check(
			(
				await tx`update notifications set read_at=coalesce(read_at,now()) where recipient=${a.id} and event_id=${b.event} returning event_id`
			).length,
		);
	} else if (b.action === "resume") {
		check(admin && a.id !== b.user);
		check(
			(
				await tx`update neighborhood_memberships set status='active' where user_id=${b.user} and neighborhood=${a.neighborhood} and status='suspended' returning user_id`
			).length,
		);
	} else if (b.action === "unblock") {
		check(
			(
				await tx`delete from block_owners where creator=${a.id} and (actor=${a.id} or exists(select from guardian_links where guardian=${a.id} and child=actor)) and actor=${b.actor} and target=${b.target} returning actor`
			).length,
		);
		await tx`delete from blocks where actor=${b.actor} and target=${b.target} and not exists(select from block_owners where actor=${b.actor} and target=${b.target})`;
	} else if ("child" in b) {
		const [p] =
			await tx`select p.*,l.designated from guardian_policies p join users u on u.id=p.child left join guardian_links l on l.child=p.child and l.guardian=${a.id} where p.child=${b.child} and u.neighborhood=${a.neighborhood} for update of p`;
		check(p);
		if (b.action === "verifyAuthority") {
			check(admin && p.paused && p.designated == null && a.id !== b.child);
			check(
				(
					await tx`update authority_cases set reviewed_by=${a.id},decision='Verified existing authority' where child=${b.child} and id=${b.caseId} and reviewed_by is null and opened_by<>${a.id} returning id`
				).length,
			);
			await tx`update guardian_policies set paused=false where child=${b.child}`;
		} else {
			check(
				a.role === "GUARDIAN" &&
					a.adult_verified &&
					p.designated != null &&
					!p.paused,
			);
			check(p.version === b.version, "STALE_POLICY", 409);
			if (b.action === "challenge") {
				await tx`insert into authority_cases(id,child,opened_by,evidence) select ${key},${b.child},${a.id},jsonb_agg(to_jsonb(l)) from guardian_links l where child=${b.child}`;
				await tx`update guardian_policies set paused=true,consent=false where child=${b.child}`;
				await tx`delete from guardian_codes where child=${b.child}`;
			} else {
				check(p.designated);
				await tx`update guardian_policies set categories=string_to_array(${b.categories.join(",")},','),max_price=${b.maxPrice},storm_capacity=${b.capacity},quiet_start=${b.start},quiet_end=${b.end},local_scope=${b.local} where child=${b.child}`;
			}
		}
		await tx`update guardian_policies set version=version+1 where child=${b.child}`;
		await tx`insert into guardian_consent_history(id,child,actor,action,snapshot) select ${key},child,${a.id},${b.action},to_jsonb(p) from guardian_policies p where child=${b.child}`;
		await protectJobs(tx, a);
	} else {
		const j = await load(tx, b.job);
		const rights = await authority(tx, a, j);
		check(j.neighborhood === a.neighborhood);
		const hidden = (
			await tx`select 1 from reports r join moderation_actions m on m.report=r.id where r.job=${j.id} and m.hide`
		).length;
		if (b.action === "receipt") {
			check(rights.party && rights.contact && !hidden);
			check(
				(
					await tx`insert into thread_reads select job,${a.id},seq from job_messages where job=${j.id} and seq=${b.seq} on conflict(job,reader) do update set seq=greatest(thread_reads.seq,excluded.seq) returning seq`
				).length,
			);
		} else if (b.action === "submit") {
			check(
				rights.party &&
					rights.contact &&
					!hidden &&
					(await freeText(tx)) &&
					[
						"Negotiating",
						"Scheduled",
						"Awaiting payment",
						"Working",
						"Confirm completion",
					].includes(j.state),
			);
			await tx`insert into text_queue(id,job,sender,role,body) values(${key},${j.id},${a.id},${a.role},${b.body})`;
		} else {
			check(rights.admin);
			const [q] =
				await tx`select q.*,u.adult_verified,u.neighborhood from text_queue q join users u on u.id=q.sender where q.job=${j.id} and q.id=${b.submission} and q.sender<>${a.id}`;
			check(q);
			check(
				(
					await tx`insert into text_decisions(submission,reviewer,approved) values(${q.id},${a.id},${b.approve}) on conflict do nothing returning submission`
				).length,
				"ALREADY_REVIEWED",
				409,
			);
			if (b.approve) {
				check(
					(await freeText(tx)) && (await active(tx, q.sender, q.neighborhood)),
				);
				const author = {
					id: q.sender,
					role: q.role,
					adult_verified: q.adult_verified,
					neighborhood: q.neighborhood,
				};
				check(
					(await authority(tx, author, j)).party &&
						rights.contact &&
						!hidden &&
						[
							"Negotiating",
							"Scheduled",
							"Awaiting payment",
							"Working",
							"Confirm completion",
						].includes(j.state),
				);
				await tx`insert into job_messages(job,sender,role,preset) values(${j.id},${q.sender},${q.role},${q.body})`;
				await audit(tx, author, j.id, "message");
			}
		}
	}
	await tx`insert into outbox_events(id,kind,payload,due_at) values(${key},${b.action === "challenge" ? "consent.revoked" : "identity.changed"},${JSON.stringify({ actor: a.id, action: b.action, subject: "child" in b ? b.child : null, resource: "job" in b ? b.job : "user" in b ? b.user : null })}::text::jsonb,now())`;
	return { ok: true };
}
