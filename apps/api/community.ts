import type {
	CommunityCommand,
	Filters,
} from "../../packages/contracts/community.ts";
import { catalog } from "../../packages/domain/catalog.ts";
import { mirror, normalizeImage } from "../../packages/providers/local.ts";
import { type Actor, active, digest } from "./authority.ts";
import { audit, check, load, protectJobs, stop, type Tx } from "./job-data.ts";
import { readings } from "./weather.ts";

const token = (id: string) => digest(`community/${id}`);
async function permissions(tx: Tx, a: Actor, prod: boolean) {
	await tx`set local jit=off`;
	check(await active(tx, a.id, a.neighborhood));
	const rows = await tx`select name from feature_flags where enabled`;
	const on = (name: string) => rows.some((r) => r.name === name);
	const [self] = await tx`select neighbor(${a.id},${a.id}) as eligible`;
	return {
		feed: on("feed"),
		search: on("search"),
		faves: on("faves"),
		sms: !prod && on("sms"),
		eligible: !!self.eligible,
	};
}
async function services(tx: Tx, a: Actor) {
	return tx<
		{
			id: string;
			alias: string;
			skill: keyof typeof catalog;
			favorite: boolean;
			votes: number;
		}[]
	>`
 select s.*,exists(select from local_faves where owner_id=${a.id} and worker=s.id) favorite,
 (select count(*)::int from local_faves l where l.worker=s.id and neighbor(${a.id},l.owner_id) and neighbor(l.owner_id,s.id)) votes
 from community_services s where neighbor(${a.id},s.id)
 and not exists(select from guardian_links where child=s.id and guardian=${a.id} and ${a.role}='HOMEOWNER')
 order by alias,skill`;
}
async function alert(tx: Tx, a: Actor, recipient: string, post?: string) {
	const event = crypto.randomUUID();
	await tx`insert into outbox_events(id,kind,payload,due_at) values(${event},'community.changed',${JSON.stringify({ actor: a.id, post })}::text::jsonb,now())`;
	await tx`insert into notification_deliveries(event_id,recipient,child,topic)
 select ${event},${recipient},(select child from guardian_policies where child=${recipient}),'Neighborhood activity'`;
}
async function media(tx: Tx, a: Actor, id: string | null = null) {
	await tx`set local jit=off`;
	const admin = a.role === "ADMIN";
	return tx`select u.alias,m.id,m.kind,m.status,m.storage,m.skill,m.post,m.job,m.owner_id=${a.id} as mine,
 case when ${id}::uuid is not null then m.content end as content
 from media_assets m join users u on u.id=m.owner_id
 where (${id}::uuid is null or m.id=${id}) and u.neighborhood=${a.neighborhood}
 and neighbor(${a.id},m.owner_id)
 and (m.status='approved' or m.owner_id=${a.id} or ${admin})
 and (m.kind<>'feed' or (exists(select from feature_flags where name='feed' and enabled) and post_visible(${a.id},m.post)))
 and (m.kind<>'service' or exists(select from community_services where id=m.owner_id and skill=m.skill))
 and (m.kind<>'proof' or exists(select from jobs j where j.id=m.job and not j.frozen and neighbor(j.worker,j.owner_id)
 and (${admin} or ${a.id} in(j.owner_id,j.worker) or exists(select from guardian_links where child=j.worker and guardian=${a.id}))))
 order by m.id`;
}
export async function imageBytes(tx: Tx, a: Actor, id: string) {
	const [row] = await media(tx, a, id);
	check(row && row.status !== "rejected", "NOT_FOUND", 404);
	return row.content as Buffer;
}
async function feedItem(tx: Tx, a: Actor, id: string) {
	const [post] =
		await tx`select * from feed_posts where id=${id} and post_visible(${a.id},id)`;
	check(post, "POST_HIDDEN", 404);
	return post;
}
export async function mutate(
	tx: Tx,
	a: Actor,
	b: CommunityCommand,
	prod: boolean,
) {
	const flags = await permissions(tx, a, prod);
	const admin = a.role === "ADMIN";
	const owner = a.role === "HOMEOWNER" && a.adult_verified;
	if (b.action === "feature") {
		check(admin);
		check(!prod || b.name !== "sms", "FEATURE_LOCKED_BY_DEPLOYMENT");
		await tx`insert into feature_flags values(${b.name},${b.enabled}) on conflict(name) do update set enabled=excluded.enabled`;
		return;
	}
	if (b.action === "resolve") {
		check(admin);
		const [r] =
			await tx`update community_reports r set reviewer=${a.id},decision=${b.hide ? "hide" : "dismiss"} from feed_posts p where p.id=r.post and p.neighborhood=${a.neighborhood} and p.author<>${a.id} and r.id=${b.id} and r.reviewer is null returning r.post`;
		check(r, "REPORT_CLOSED", 409);
		if (b.hide) await tx`update feed_posts set hidden=true where id=${r.post}`;
		return;
	}
	if (b.action === "reviewMedia") {
		check(admin);
		const [asset] = await media(tx, a, b.id);
		check(
			asset && !asset.mine && asset.status === "quarantine",
			"REVIEW_UNAVAILABLE",
			409,
		);
		await tx`update media_assets set status=${b.approve ? "approved" : "rejected"},reviewer=${a.id} where id=${b.id}`;
		return;
	}
	if (b.action === "subscribe") {
		if (!b.enabled) {
			await tx`delete from channel_subscriptions where recipient=${a.id} and channel=${b.channel}`;
			return;
		}
		check(b.channel !== "sms" || flags.sms, "FEATURE_LOCKED_BY_DEPLOYMENT");
		check(flags.eligible);
		await tx`insert into channel_subscriptions(recipient,channel) values(${a.id},${b.channel}) on conflict do nothing`;
		return;
	}
	if (b.action === "forget") {
		await tx`delete from saved_searches where id=${b.id} and owner_id=${a.id}`;
		return;
	}
	check(flags.eligible, "CONSENT_REQUIRED");
	if (b.action === "testAlert") return alert(tx, a, a.id);
	if (b.action === "saveSearch") {
		check(flags.search);
		const { query, skill, kind } = b.filters;
		const words =
			"fictional worker backup homeowner guardian admin rake leaves water plants sweep path a hand broom can neighborhood update showcase recommendation weekend cleanup planned garden care day thank you for helping outdoor work postponed great thanks sharing count me in stay safe service".split(
				" ",
			);
		check(
			query
				.toLowerCase()
				.split(/\s+/)
				.every((w) => !w || words.includes(w)),
			"USE_CATALOG_TERMS",
			422,
		);
		await tx`insert into saved_searches(owner_id,query,skill,kind) values(${a.id},${query},${skill},${kind}) on conflict do nothing`;
		return;
	}
	if (b.action === "upload") {
		if (b.kind === "service")
			check(
				b.skill &&
					(await services(tx, a)).some(
						(w) => w.id === a.id && w.skill === b.skill,
					),
			);
		if (b.kind === "feed")
			check(
				flags.feed && b.id && (await feedItem(tx, a, b.id)).author === a.id,
			);
		if (b.kind === "proof")
			check(
				b.id &&
					a.role === "WORKER" &&
					(
						await tx`select from jobs where id=${b.id} and worker=${a.id} and state in ('Working','Confirm completion') and not frozen and neighbor(worker,owner_id)`
					).length,
			);
		const data = await normalizeImage(b.mime, b.image).catch(() => null);
		check(data, "INVALID_IMAGE", 422);
		const id = crypto.randomUUID();
		const store = prod ? "database" : await mirror(id, data);
		await tx`insert into media_assets(id,owner_id,kind,skill,post,job,content,storage) values(${id},${a.id},${b.kind},${b.kind === "service" ? (b.skill ?? null) : null},${b.kind === "feed" ? (b.id ?? null) : null},${b.kind === "proof" ? (b.id ?? null) : null},${data},${store})`;
		return id;
	}
	if (b.action === "fave") {
		check(flags.faves && owner);
		const w = (await services(tx, a)).find((s) => token(s.id) === b.worker);
		check(w && w.id !== a.id);
		if (!b.enabled)
			await tx`delete from local_faves where owner_id=${a.id} and worker=${w.id}`;
		else if (
			(
				await tx`insert into local_faves values(${a.id},${w.id}) on conflict do nothing returning worker`
			).length
		)
			await alert(tx, a, w.id);
		return;
	}
	check(flags.feed);
	if ("id" in b) {
		const p = await feedItem(tx, a, b.id);
		if (b.action === "report") {
			await tx`insert into community_reports(post,reporter,evidence) select id,${a.id},to_jsonb(p) from feed_posts p where id=${b.id} on conflict do nothing`;
			return;
		}
		if (b.action === "blockAuthor") {
			check(a.id !== p.author);
			await tx`insert into blocks values(${a.id},${p.author}) on conflict do nothing`;
			await tx`insert into block_owners values(${a.id},${p.author},${a.id}) on conflict do nothing`;
			const affected =
				await tx`select id from jobs where (worker=${a.id} and owner_id=${p.author}) or (owner_id=${a.id} and worker=${p.author}) order by id for update`;
			for (const row of affected) {
				await stop(tx, await load(tx, row.id), a, "Contact blocked");
				await audit(tx, a, row.id, "contact-blocked");
			}
			await protectJobs(tx, a);
			return;
		}
		if (b.action === "comment") {
			check(!p.parent);
			await tx`insert into feed_posts(author,neighborhood,kind,body,parent) values(${a.id},${a.neighborhood},'comment',${b.body},${p.id})`;
		} else if (b.reaction)
			await tx`insert into feed_reactions values(${b.id},${a.id},${b.reaction}) on conflict(post,actor) do update set reaction=excluded.reaction`;
		else
			await tx`delete from feed_reactions where post=${b.id} and actor=${a.id}`;
		if (p.author !== a.id) await alert(tx, a, p.author, p.id);
		return;
	}
	let worker: string | null = null,
		skill: string | null = null,
		body: string;
	if (b.action === "update") body = b.body;
	else {
		const match = (await services(tx, a)).find(
			(w) =>
				w.skill === b.skill &&
				(b.action === "showcase"
					? a.role === "WORKER" && w.id === a.id
					: owner && token(w.id) === b.worker),
		);
		check(match);
		worker = match.id;
		skill = match.skill;
		body = `${catalog[match.skill].label} · ${b.action === "showcase" ? "Service showcase" : "Neighborhood recommendation"}`;
	}
	const [row] =
		await tx`insert into feed_posts(author,neighborhood,kind,body,worker,skill) values(${a.id},${a.neighborhood},${b.action},${body},${worker},${skill}) returning id`;
	return row.id as string;
}

export async function community(tx: Tx, a: Actor, f: Filters, prod: boolean) {
	const flags = await permissions(tx, a, prod);
	const admin = a.role === "ADMIN";
	check((!f.query && !f.skill && !f.kind) || flags.search, "SEARCH_DISABLED");
	const candidates =
		flags.eligible && (flags.faves || flags.search || flags.feed)
			? await services(tx, a)
			: [];
	const matches =
		await tx`select id,skill from community_services where neighbor(${a.id},id)
 and (${f.skill}='' or skill=${f.skill})
 and (${f.query}='' or to_tsvector('english',alias||' '||case skill when 'leaves' then 'rake leaves hand rake' when 'water' then 'water plants watering can' else 'sweep path broom' end)
 @@ plainto_tsquery('english',${f.query}))`;
	const directory = candidates
		.filter(
			(w) =>
				["", "worker", "service", "faves"].includes(f.kind) &&
				(f.kind !== "faves" || (flags.faves && w.favorite)) &&
				matches.some((m) => m.id === w.id && m.skill === w.skill),
		)
		.map((w) => ({
			worker: token(w.id),
			alias: w.alias,
			skill: w.skill,
			mine: a.id === w.id,
			favorite: flags.faves && w.favorite,
			votes: flags.faves ? w.votes : 0,
		}));
	const posts =
		flags.feed && flags.eligible
			? await tx`
 with visible as (select p.*,u.alias,w.alias as subject from feed_posts p join users u on u.id=p.author left join users w on w.id=p.worker where p.neighborhood=${a.neighborhood} and post_visible(${a.id},p.id)),
 roots as (select p.id from visible p where p.parent is null and (${f.kind}='' or p.kind=${f.kind}) and (${f.skill}='' or p.skill=${f.skill})
 and (${f.query}='' or to_tsvector('english',concat_ws(' ',p.body,p.alias,p.subject,p.kind)) @@ plainto_tsquery('english',${f.query})))
 select p.id,p.parent,p.kind,p.body,p.alias,p.subject,p.author=${a.id} as mine,
 (select count(*)::int from feed_reactions r where r.post=p.id and neighbor(${a.id},r.actor) and post_visible(r.actor,p.id)) as reactions,
 (select reaction from feed_reactions where post=p.id and actor=${a.id}) as reaction
 from visible p join roots on roots.id=coalesce(p.parent,p.id) order by p.created_at desc`
			: [];
	const saved =
		flags.search && flags.eligible
			? await tx`select id,query,skill,kind from saved_searches where owner_id=${a.id} order by query`
			: [];
	const reports = admin
		? await tx`select r.id,p.body,p.kind,r.decision from community_reports r join feed_posts p on p.id=r.post where p.neighborhood=${a.neighborhood} and p.author<>${a.id}`
		: [];
	const subscriptions = (
		await tx`select channel from channel_subscriptions where recipient=${a.id}`
	).map((r) => r.channel);
	const deliveries =
		await tx`select d.event_id,d.channel,d.status,d.attempts,c.via,c.payload from notification_deliveries d join outbox_events e on e.id=d.event_id left join channel_captures c using(event_id,recipient,channel) where d.recipient=${a.id} order by e.due_at desc limit 40`;
	const assets = (await media(tx, a)).map((r) => ({
		alias: r.alias,
		id: r.id,
		kind: r.kind,
		mine: r.mine,
		post: r.post,
		job: r.job,
		skill: r.skill,
		status: r.status,
		storage: r.storage,
	}));
	const proofs =
		a.role === "WORKER"
			? await tx`select id,skill,service_date::text as day from jobs where worker=${a.id} and state in ('Working','Confirm completion') and not frozen and neighbor(worker,owner_id)`
			: [];
	return {
		area: a.neighborhood,
		role: a.role,
		flags,
		directory,
		posts,
		saved,
		reports,
		subscriptions,
		deliveries,
		assets,
		proofs,
	};
}

export async function tracker(tx: Tx, a: Actor) {
	await tx`set local jit=off`;
	check(await active(tx, a.id, a.neighborhood));
	const episodes =
		await tx`select id,metric,started_at,ended_at,peak,reset_hours,through_at from weather_episodes where neighborhood=${a.neighborhood} order by started_at desc limit 8`;
	const observations =
		await tx`select distinct on (o.interval_end,o.metric,s.role) o.interval_end,o.value,o.unit,o.metric,o.revision,o.quality_status,s.role,o.measurement_type from weather_observations o join weather_stations s using(source_id,station_or_grid_id) where s.neighborhood=${a.neighborhood} order by o.interval_end desc,o.metric,s.role,o.revision desc limit 24`;
	const rules =
		await tx`select distinct on (v.subscription) v.subscription,v.outcome,v.evidence->'rule' as rule,v.evidence->'reading'->'value' as value from weather_evaluations v
 join service_subscriptions s on s.id=v.subscription and s.revision=v.revision
 join subscription_revisions r on r.subscription=v.subscription and r.revision=v.revision
 where s.neighborhood=${a.neighborhood} and s.status='ACTIVE' and
 (${a.role}='ADMIN' or (s.owner_id=${a.id} and ${a.role}='HOMEOWNER') or
 exists(select from visible_workers w where w.id in (r.primary_worker,r.backup) and neighbor(w.id,s.owner_id) and
 (w.id=${a.id} or (${a.role}='GUARDIAN' and exists(select from guardian_links where child=w.id and guardian=${a.id})))))
 order by v.subscription,v.id desc`;
	const [area] =
		await tx`select dangerous from weather_safety where neighborhood=${a.neighborhood}`;
	for (const e of episodes)
		e.covered = !!(await readings(
			tx,
			a.neighborhood,
			e.metric,
			+e.through_at - 43200000,
			+e.through_at,
		));
	return {
		area: a.neighborhood,
		episodes,
		observations,
		rules,
		dangerous: !!area?.dangerous,
	};
}
