"use client";
import Link from "next/link";
import { useState } from "react";
import { catalog, type Skill } from "../../../packages/domain/catalog";
import type { Listing } from "./board";
import type { Work } from "./jobs";
import { Tracker, useLive } from "./tracker";

const icons = { leaves: "🍂", water: "🪴", sweep: "🧹" };
export function Home({
	listing,
	work,
	start,
	jobs,
}: {
	listing: Listing;
	work: Work | null;
	start: (skill?: Skill, name?: string) => void;
	jobs: () => void;
}) {
	const [q, search] = useState("");
	const data = useLive<{
		flags: Record<string, boolean>;
		directory: { alias: string; skill: Skill; votes: number; worker: string }[];
	}>("/api/community?query=&kind=&skill=");
	const directory = data?.directory.length
		? data.directory
		: listing.workers.map((w) => ({
				...w,
				worker: w.alias,
				skill: listing.services[0],
				votes: 0,
			}));
	const people = directory.filter(
		(m, i) => directory.findIndex((x) => x.worker === m.worker) === i,
	);
	const area = listing.neighborhood.replace(" Demo", "");
	return (
		<>
			<div className="welcome">
				<small>☀ {area} · Neighborhood help</small>
				<h1>Hi! What do you need help with in {area}?</h1>
				<div className="row">
					{data?.flags.search && (
						<input
							type="search"
							aria-label="Find help"
							placeholder="Try 'rake leaves' or 'water plants'"
							value={q}
							onChange={(e) => search(e.target.value)}
						/>
					)}
					<button type="button" className="sun" onClick={() => start()}>
						+ Post a Job
					</button>
				</div>
			</div>
			<div className="tiles">
				{listing.services.map((s) => (
					<button type="button" key={s} onClick={() => start(s)}>
						<b>{icons[s]}</b> {catalog[s].label}
					</button>
				))}
			</div>
			<h2>Helpers near you</h2>
			<div className="people">
				{people.map((m) => {
					const skills = directory
						.filter((w) => w.worker === m.worker)
						.map((w) => w.skill);
					const match = skills.find((s) =>
						(catalog[s].label + " " + m.alias)
							.toLowerCase()
							.includes(q.trim().toLowerCase()),
					);
					if (!match) return null;
					return (
						<article key={m.worker}>
							<div className="byline">
								<b className="avatar">{m.alias[0]}</b>
								<strong>{m.alias}</strong>
							</div>
							<p>
								{skills.map((s) => (
									<span key={s}>{catalog[s].label}</span>
								))}
							</p>
							{data?.flags.faves && <p>Neighborhood favorite ♥ {m.votes}</p>}
							<details>
								<summary>View profile</summary>
								{area} · Weekend help · Check availability for your chosen hour.
								Guardian approval required.
							</details>
							<button type="button" onClick={() => start(match, m.alias)}>
								Invite to a job
							</button>
						</article>
					);
				})}
			</div>
			{!directory.some((m) =>
				(catalog[m.skill].label + " " + m.alias)
					.toLowerCase()
					.includes(q.trim().toLowerCase()),
			) && <p>No helpers available. Try another service or post for later.</p>}
			<div className="pair">
				<article>
					<h2>Active jobs</h2>
					{work?.cards
						.filter((c) => !["Paid", "Canceled", "Refunded"].includes(c.state))
						.slice(0, 3)
						.map((c) => (
							<p key={c.id}>
								{icons[c.skill]} {catalog[c.skill].label} · {c.date}
							</p>
						))}
					<button type="button" onClick={jobs}>
						View my jobs →
					</button>
				</article>
				<article>
					<Tracker />
				</article>
			</div>
			{data?.flags.feed && (
				<Link href="/community">What's happening in {area} →</Link>
			)}
		</>
	);
}
