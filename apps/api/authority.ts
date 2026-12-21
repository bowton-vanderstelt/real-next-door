import { createHash, randomInt, randomUUID } from "node:crypto";
import type postgres from "postgres";
import type { Command } from "../../packages/contracts/identity.ts";
type Tx = postgres.TransactionSql;
export type Actor = {
	id: string;
	role: string;
	neighborhood: string;
	adult_verified: boolean;
};
export const digest = (value: string) =>
	createHash("sha256").update(value).digest("hex");
export class Denied extends Error {
	statusCode: number;
	constructor(code = "FORBIDDEN", status = 403) {
		super(code);
		this.statusCode = status;
	}
}
export async function active(tx: Tx, id: string, area: string) {
	return (
		(
			await tx`select 1 from neighborhood_memberships where user_id=${id} and neighborhood=${area} and status='active'`
		).length > 0
	);
}
async function event(
	tx: Tx,
	actor: Actor,
	subject: string,
	action: string,
	revoked = false,
) {
	const id = randomUUID();
	await tx`insert into outbox_events(id,kind,payload,due_at) values(${id},${revoked ? "consent.revoked" : "identity.changed"},${JSON.stringify({ actor: actor.id, subject, action })}::text::jsonb,now())`;
	return id;
}
export async function apply(tx: Tx, a: Actor, b: Command) {
	const area = a.neighborhood;
	if (b.action === "verify") {
		const x = b.point === "west" ? 0.5 : 1.5;
		const [area] =
			await tx`select id from neighborhoods where st_contains(boundary,st_setsrid(st_point(${x},0.5),4326))`;
		if (!area) throw new Denied();
		const [request] =
			await tx`insert into verification_requests(id,applicant,neighborhood)
 select ${randomUUID()},${a.id},${area.id} where not exists(select from neighborhood_memberships where user_id=${a.id} and neighborhood=${area.id}) on conflict do nothing returning id`;
		if (!request) throw new Denied("ALREADY_REQUESTED", 409);
		await event(tx, a, request.id, b.action);
		return request;
	}
	if (!(await active(tx, a.id, area))) throw new Denied();
	if (b.action === "review" || b.action === "suspend") {
		if (a.role !== "ADMIN") throw new Denied();
		if (b.action === "review") {
			const [r] =
				await tx`update verification_requests set status=${b.approve ? "approved" : "rejected"},reviewer=${a.id} where id=${b.request} and status='pending' and applicant<>${a.id} and neighborhood in (select neighborhood from neighborhood_memberships where user_id=${a.id} and status='active') returning *`;
			if (!r) throw new Denied("REQUEST_CLOSED", 409);
			if (b.approve)
				await tx`insert into neighborhood_memberships values(${r.applicant},${r.neighborhood},'active')`;
			await event(tx, a, r.id, b.approve ? "approve" : "reject");
		} else {
			if (a.id === b.user || !(await active(tx, a.id, b.neighborhood)))
				throw new Denied();
			const [m] =
				await tx`update neighborhood_memberships set status='suspended' where user_id=${b.user} and neighborhood=${b.neighborhood} and status='active' returning user_id`;
			if (!m) throw new Denied();
			await tx`delete from sessions where user_id=${b.user}`;
			await tx`delete from guardian_codes where child=${b.user}`;
			await event(tx, a, b.user, b.action);
		}
		return { ok: true };
	}
	if (b.action === "code") {
		if (a.role !== "WORKER") throw new Denied();
		const code = String(randomInt(100000000)).padStart(8, "0");
		await tx`insert into guardian_codes values(${a.id},${digest(code)},now()+interval '10 minutes',0)
 on conflict(child) do update set digest=excluded.digest,expires_at=excluded.expires_at,attempts=0`;
		await event(tx, a, a.id, b.action);
		return { code };
	}
	if (a.role !== "GUARDIAN" || !a.adult_verified || a.id === b.child)
		throw new Denied();
	const [p] =
		await tx`select p.* from guardian_policies p join users u on u.id=p.child where child=${b.child} and u.neighborhood=${area} for update of p`;
	if (!p) throw new Denied();
	const [link] =
		await tx`select designated from guardian_links where child=${b.child} and guardian=${a.id}`;
	if (p.paused && !(b.action === "consent" && !b.grant))
		throw new Denied("AUTHORITY_PAUSED");
	let revoke = false;
	if (b.action === "link") {
		if (link || !(await active(tx, b.child, area))) throw new Denied();
		const [attempt] =
			await tx`update guardian_codes set attempts=attempts+1 where child=${b.child} and expires_at>clock_timestamp() and attempts<5 returning digest`;
		// Return a failure result so unsuccessful attempts still commit.
		if (!attempt || attempt.digest !== digest(b.code))
			return { error: "INVALID_CODE" };
		await tx`delete from guardian_codes where child=${b.child}`;
		await tx`insert into guardian_links values(${b.child},${a.id},not exists(select from guardian_links where child=${b.child}))`;
	} else {
		if (!link || (!link.designated && !(b.action === "consent" && !b.grant)))
			throw new Denied();
		if (p.version !== b.version) throw new Denied("STALE_POLICY", 409);
		if (b.action === "consent") {
			if (b.grant && !(await active(tx, b.child, area))) throw new Denied();
			revoke = !b.grant;
			await tx`update guardian_policies set consent=${b.grant} where child=${b.child}`;
		} else if (b.action === "policy") {
			await tx`update guardian_policies set weekly_hours=${b.weeklyHours},curfew_hour=${b.curfewHour} where child=${b.child}`;
		} else {
			const [target] =
				await tx`select designated from guardian_links where child=${b.child} and guardian=${b.guardian}`;
			if (!target) throw new Denied();
			if (b.action === "designate") {
				if (!(await active(tx, b.guardian, area))) throw new Denied();
				await tx`update guardian_links set designated=false where child=${b.child}`;
				await tx`update guardian_links set designated=true where child=${b.child} and guardian=${b.guardian}`;
			} else {
				if (
					target.designated &&
					(await tx`select 1 from guardian_links where child=${b.child}`)
						.length > 1
				)
					throw new Denied("DESIGNATE_FIRST", 409);
				await tx`delete from guardian_links where child=${b.child} and guardian=${b.guardian}`;
			}
			revoke = true;
			await tx`update guardian_policies set consent=false where child=${b.child}`;
			await tx`delete from guardian_codes where child=${b.child}`;
		}
	}
	const id = await event(tx, a, b.child, b.action, revoke);
	await tx`update guardian_policies set version=version+1 where child=${b.child}`;
	await tx`insert into guardian_consent_history(id,child,actor,action,snapshot)
 select ${id},child,${a.id},${b.action},to_jsonb(p)||jsonb_build_object('links',(select jsonb_agg(to_jsonb(l)) from guardian_links l where l.child=p.child)) from guardian_policies p where child=${b.child}`;
	return { ok: true };
}
