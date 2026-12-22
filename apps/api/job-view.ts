import { State as S } from "../../packages/domain/index.ts";
import { safeCopy } from "../../packages/domain/post.ts";
import type { Actor } from "./authority.ts";
import { authority, balance, type Job, options, type Tx } from "./job-data.ts";

export async function dashboard(tx: Tx, a: Actor) {
	const children =
		a.role === "GUARDIAN" && a.adult_verified
			? await tx`select child,designated from guardian_links where guardian=${a.id}`
			: [];
	const wallets = [];
	for (const row of children)
		wallets.push({
			child: row.child,
			designated: row.designated,
			cents: await balance(tx, row.child),
		});
	const cards = [];
	const jobs = await tx<
		Job[]
	>`select *,service_date::text as date from jobs where neighborhood=${a.neighborhood} order by created_at desc`;
	for (const j of jobs) {
		const {
			party,
			invited,
			admin,
			owner,
			approver,
			guardian,
			contact,
			worker,
		} = await authority(tx, a, j);
		const open = [S.Posted, S.Requested].includes(j.state);
		const matches =
			open && (owner || a.role === "WORKER") ? await options(tx, j) : [];
		const discover = a.role === "WORKER" && matches.some((m) => m.id === a.id);
		if (!party && !admin && !discover) continue;
		const reports = admin
			? await tx`select r.id,r.reason from reports r left join moderation_actions m on m.report=r.id where job=${j.id} and m.report is null`
			: [];
		const pendingText = admin
			? await tx`select q.id,q.role,q.body from text_queue q left join text_decisions d on d.submission=q.id where job=${j.id} and d.submission is null order by submitted_at`
			: [];
		if (
			admin &&
			!pendingText.length &&
			!reports.length &&
			j.state !== S.Disputed
		)
			continue;
		const pending =
			owner && open
				? await tx`select worker from job_invitations where job=${j.id} and status='pending'`
				: [];
		const interests = open
			? await tx`select helper from job_interest where job=${j.id} and (${owner} or helper=${a.id})`
			: [];
		const [helper] =
			j.worker && contact
				? await tx`select alias from users where id=${worker ? j.owner_id : j.worker}`
				: [];
		const choices = owner
			? matches
					.filter((w) => !pending.some((i) => i.worker === w.id))
					.map(({ alias, candidate, id }) => ({
						alias,
						candidate,
						interested: interests.some((i) => i.helper === id),
					}))
			: [];
		const hidden =
			await tx`select 1 from moderation_actions m join reports r on r.id=m.report where r.job=${j.id} and m.hide`;
		const messages =
			admin || (party && contact && !hidden.length)
				? await tx`select seq,role,preset,sender<>${a.id} and not exists(select from thread_reads where job=m.job and reader=${a.id} and seq>=m.seq) as unread,(select count(*)::int from thread_reads r where r.job=m.job and r.seq>=m.seq and reader<>m.sender) as readers from job_messages m where job=${j.id} order by seq`
				: [];
		const votes =
			await tx`select role from job_votes where job=${j.id} and revision=${j.revision} order by role`;
		const reviews =
			hidden.length && !admin
				? []
				: await tx`select stars,preset,case when reviewer=${j.owner_id} then 'HOMEOWNER' else 'WORKER' end as role from job_reviews where job=${j.id}`;
		const [result] =
			await tx`select coalesce(-sum(cents) filter(where account like 'worker:%' or account like 'WORKER_PAYABLE:%'),0)::int as earned,coalesce(-sum(cents) filter(where account in ('refund','PENDING_REFUNDS') and kind in ('refund','settlement')),0)::int as refund,coalesce(-sum(cents) filter(where account in ('revenue','PLATFORM_REVENUE')),0)::int as fee from ledger_entries e join ledger_transactions t on t.id=e.header where job=${j.id}`;
		const {
			id,
			skill,
			date,
			hour,
			cents,
			version,
			revision,
			state,
			payment,
			neighborhood,
		} = j;
		const [post] =
			await tx`select title,description,estimate,pin_x is not null as located from job_posts where job=${id}`;
		cards.push({
			post:
				post && !hidden.length
					? {
							title: owner ? post.title : safeCopy(post.title),
							description: owner
								? post.description
								: safeCopy(post.description),
							estimate: post.estimate,
							located: post.located,
						}
					: null,
			alias: helper?.alias,
			interested: interests.some((i) => i.helper === a.id),
			frozen: j.frozen,
			pendingText,
			child: guardian ? j.worker : null,
			id,
			skill,
			date,
			hour,
			cents,
			version,
			revision,
			state,
			payment,
			neighborhood,
			choices,
			invited,
			admin,
			owner,
			worker,
			guardian,
			approver,
			contact,
			threadHidden: !!hidden.length,
			assigned: !!j.worker,
			reports,
			messages,
			reviews,
			votes: votes.map((r) => r.role),
			...result,
		});
	}
	return {
		drafts:
			a.role === "HOMEOWNER"
				? await tx`select id,content #- '{post,pin}' as content, (content#>'{post,pin}') is not null as located from job_drafts where author=${a.id} and neighborhood=${a.neighborhood}`
				: [],
		cards,
		wallets,
		available: a.role === "WORKER" ? await balance(tx, a.id) : null,
	};
}
