"use client";
import Link from "next/link";
import { useState } from "react";
import {
	type CommunityCommand,
	communityCommand,
	type Filters,
	filters,
	posts,
	reactions,
	replies,
} from "../../../../packages/contracts/community";
import { useLive } from "../tracker";

type Item = {
	id: string;
	body: string;
	alias: string;
	mine: boolean;
	parent: string | null;
	subject: string | null;
	reactions: number;
	reaction: string;
};
type View = {
	area: string;
	role: string;
	flags: Record<string, boolean>;
	directory: {
		worker: string;
		alias: string;
		skill: Filters["skill"];
		mine: boolean;
		votes: number;
		favorite: boolean;
	}[];
	posts: Item[];
	saved: (Filters & { id: string })[];
	reports: { id: string; body: string; decision: string | null }[];
	subscriptions: string[];
	deliveries: {
		channel: string;
		status: string;
		attempts: number;
		via: string;
		event_id: string;
	}[];
	assets: {
		id: string;
		alias: string;
		kind: string;
		skill: string;
		mine: boolean;
		status: string;
		storage: string;
		post: string;
	}[];
	proofs: { id: string; skill: string; day: string }[];
};
const empty = filters.parse({});
export default function Community() {
	const [query, search] = useState(empty),
		[version, refresh] = useState(0),
		[notice, say] = useState(""),
		[busy, wait] = useState(false);
	const d = useLive<View>(
		`/api/community?${new URLSearchParams(query)}`,
		version,
	);
	async function send(cmd: CommunityCommand) {
		wait(true);
		say("Saving…");
		try {
			const res = await fetch("/api/community", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"Idempotency-Key": crypto.randomUUID(),
				},
				body: JSON.stringify(cmd),
			});
			const result = await res.json();
			say(res.ok ? "Saved" : result.error || "Action unavailable");
			if (cmd.action === "feature") search(empty);
		} catch {
			say("Connection lost. Check the current state before retrying.");
		} finally {
			wait(false);
			refresh((n) => n + 1);
		}
	}
	function action(label: string, cmd: CommunityCommand) {
		return (
			<button
				key={label}
				type="button"
				disabled={busy}
				onClick={() => send(cmd)}
			>
				{label}
			</button>
		);
	}
	function item(p: Item) {
		const id = p.id;
		return (
			<article key={id}>
				<b>{p.alias}</b>
				<p>
					{p.body} {p.subject}
				</p>
				<small>{p.reactions} reactions </small>
				{reactions.map((r) =>
					action(p.reaction === r ? `Remove ${r}` : r, {
						action: "react",
						id,
						reaction: p.reaction === r ? null : r,
					}),
				)}
				{!p.mine && (
					<>
						{action("Report", { action: "report", id })}
						{action("Block author", { action: "blockAuthor", id })}
					</>
				)}
				{!p.parent && (
					<>
						<details>
							<summary>Reply</summary>
							{replies.map((body) =>
								action(body, { action: "comment", id, body }),
							)}
						</details>
						{d?.posts.filter((c) => c.parent === id).map(item)}
					</>
				)}
			</article>
		);
	}
	const admin = d?.role === "ADMIN",
		owner = d?.role === "HOMEOWNER";
	return (
		<main className="community">
			<header>
				<Link href="/">BowTon Jobs</Link>
				<span>Demo · {d?.role === "WORKER" ? "Helper" : d?.role}</span>
			</header>
			<h1>
				{admin
					? "Moderation & photos"
					: d?.flags.feed
						? "What's happening in " + d.area.replace(" Demo", "")
						: "Neighborhood"}
			</h1>
			<p role="status">{notice}</p>
			{!d ? (
				<p>
					{d === null
						? "Check your membership or clear the filters."
						: "Loading…"}{" "}
					<button type="button" onClick={() => search(empty)}>
						Clear filters
					</button>
				</p>
			) : (
				<div className="columns">
					<div>
						{admin && (
							<section>
								<h2>Trust &amp; safety</h2>
								{(["feed", "search", "faves", "sms"] as const).map((name) =>
									action((d.flags[name] ? "Disable " : "Enable ") + name, {
										action: "feature",
										name,
										enabled: !d.flags[name],
									}),
								)}
								{d.reports.map((r) => (
									<article key={r.id}>
										{r.body} · {r.decision || "Reported"}
										{!r.decision && (
											<>
												{action("Hide", {
													action: "resolve",
													id: r.id,
													hide: true,
												})}
												{action("Dismiss", {
													action: "resolve",
													id: r.id,
													hide: false,
												})}
											</>
										)}
									</article>
								))}
							</section>
						)}
						{d.flags.eligible ? (
							<>
								<section>
									<h2>Explore {d.area}</h2>
									{d.flags.search && (
										<>
											<form
												key={JSON.stringify(query)}
												onSubmit={(e) => {
													e.preventDefault();
													search(
														filters.parse(
															Object.fromEntries(new FormData(e.currentTarget)),
														),
													);
												}}
											>
												<label>
													Search services, helpers or posts
													<input
														name="query"
														maxLength={64}
														defaultValue={query.query}
														placeholder="Try rake or garden"
													/>
												</label>
												<label>
													Skill
													<select name="skill" defaultValue={query.skill}>
														<option value="">All skills</option>
														{["leaves", "water", "sweep"].map((s) => (
															<option key={s}>{s}</option>
														))}
													</select>
												</label>
												<label>
													Type
													<select name="kind" defaultValue={query.kind}>
														<option value="">All types</option>
														{[
															"showcase",
															"recommendation",
															"update",
															"worker",
															"service",
															"faves",
														].map((s) => (
															<option key={s}>{s}</option>
														))}
													</select>
												</label>
												<button type="submit">Search</button>
											</form>
											<button type="button" onClick={() => search(empty)}>
												Reset filters
											</button>
											{action("Save current search", {
												action: "saveSearch",
												filters: query,
											})}
											<p>
												Only catalog terms can be saved. Keep contact details
												private.
											</p>
											{d.saved.map(({ id, ...f }) => (
												<div key={id}>
													<button type="button" onClick={() => search(f)}>
														Run {f.query} {f.skill} {f.kind}
													</button>
													{action("Forget", { action: "forget", id })}
												</div>
											))}
										</>
									)}
									{d.directory.map(
										({ worker, alias, skill, votes, favorite, mine }) =>
											skill && (
												<article key={worker + skill}>
													<b>
														{alias} · {skill}
													</b>
													{d.flags.faves && (
														<p>
															Local Faves · {votes}{" "}
															{owner &&
																action(favorite ? "Remove fave" : "Add fave", {
																	action: "fave",
																	worker,
																	enabled: !favorite,
																})}
														</p>
													)}
													{d.flags.feed &&
														mine &&
														action(`Showcase ${skill}`, {
															action: "showcase",
															skill,
														})}
													{d.flags.feed &&
														owner &&
														action("Recommend", {
															action: "recommendation",
															worker,
															skill,
														})}
												</article>
											),
									)}
									{!d.directory.length && <p>No matching services</p>}
								</section>
								{d.flags.feed && (
									<section>
										<h2>Neighborhood feed</h2>
										<details>
											<summary>Share an update</summary>
											{posts.map((body) =>
												action(body, { action: "update", body }),
											)}
										</details>
										{d.posts.filter((p) => !p.parent).map(item)}
									</section>
								)}
								<section>
									<h2>Photo review</h2>
									<p>
										Fictional images only. No people, addresses or contact
										details. JPEG or PNG up to 512 KiB.
									</p>
									<form
										onSubmit={(e) => {
											e.preventDefault();
											const form = new FormData(e.currentTarget),
												file = form.get("image") as File;
											if (!file.size || file.size > 524288)
												return say("Choose a photo up to 512 KiB");
											const reader = new FileReader();
											reader.onload = () => {
												const cmd = communityCommand.safeParse({
													action: "upload",
													...JSON.parse(String(form.get("target"))),
													mime: file.type,
													image: String(reader.result).split(",")[1],
												});
												if (cmd.success) send(cmd.data);
												else say("Choose a PNG or JPEG");
											};
											reader.readAsDataURL(file);
										}}
									>
										<label>
											Attach to
											<select name="target">
												<option value={JSON.stringify({ kind: "profile" })}>
													Profile
												</option>
												{d.directory
													.filter((w) => w.mine)
													.map((w) => (
														<option
															key={w.skill}
															value={JSON.stringify({
																kind: "service",
																skill: w.skill,
															})}
														>
															Service · {w.skill}
														</option>
													))}
												{d.posts
													.filter((p) => p.mine && !p.parent)
													.map((p) => (
														<option
															key={p.id}
															value={JSON.stringify({ kind: "feed", id: p.id })}
														>
															{p.body}
														</option>
													))}
												{d.proofs.map((j) => (
													<option
														key={j.id}
														value={JSON.stringify({ kind: "proof", id: j.id })}
													>
														Proof · {j.skill} {j.day}
													</option>
												))}
											</select>
										</label>
										<label>
											Choose photo
											<input
												type="file"
												name="image"
												accept="image/jpeg,image/png"
												required
											/>
										</label>
										<button type="submit" disabled={busy}>
											Submit for review
										</button>
									</form>
									{admin && (
										<p>
											Reject identifying details, text, people and unsafe
											content before sharing.
										</p>
									)}
									{d.assets.map((a) => (
										<article key={a.id}>
											<p>
												{a.alias} ·{" "}
												{[
													a.kind,
													a.skill,
													d.posts.find((p) => p.id === a.post)?.body,
												]
													.filter(Boolean)
													.join(" ")}{" "}
												· {a.status} · {a.storage}
											</p>
											{a.status !== "rejected" && (
												<img
													width="180"
													src={`/api/media/${a.id}`}
													alt={`${a.kind} by ${a.alias}`}
												/>
											)}
											{admin && !a.mine && a.status === "quarantine" && (
												<>
													{action("Approve photo", {
														action: "reviewMedia",
														id: a.id,
														approve: true,
													})}
													{action("Reject photo", {
														action: "reviewMedia",
														id: a.id,
														approve: false,
													})}
												</>
											)}
										</article>
									))}
								</section>
							</>
						) : (
							<p>Participation is paused.</p>
						)}
						<section>
							<h2>Delivery history</h2>
							<p>Local simulations only. Quiet hours postpone delivery.</p>
							{(["push", "email", "sms"] as const).map((channel) => {
								const on = d.subscriptions.includes(channel);
								return (
									(channel !== "sms" || d.flags.sms || on) &&
									action((on ? "Stop " : "Subscribe ") + channel, {
										action: "subscribe",
										channel,
										enabled: !on,
									})
								);
							})}
							{d.flags.eligible &&
								action("Send test alert", { action: "testAlert" })}
							{d.deliveries.map((r) => (
								<p key={r.event_id + r.channel}>
									{r.channel} · {r.status} · {r.attempts} attempts {r.via}
								</p>
							))}
						</section>
					</div>
				</div>
			)}
		</main>
	);
}
