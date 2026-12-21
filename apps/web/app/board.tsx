"use client";
import { useState, useEffect } from "react";
import {
	catalog,
	type Draft,
	type Skill,
} from "../../../packages/domain/catalog";
import type { Schedule } from "../../../packages/contracts/catalog";

type Match = { alias: string };
export type Listing = {
	services: Skill[];
	neighborhood: string;
	saturday: string;
	items: Draft[];
	workers: Match[];
	schedule: (Omit<Schedule, "action"> & { age: number }) | null;
};
function ScheduleForm({
	listing,
	send,
}: {
	listing: Listing;
	send: (data: Schedule) => void;
}) {
	const s = listing.schedule;
	if (!s) return null;
	return (
		<details>
			<summary>My services and availability</summary>
			<p>
				Only matching aliases are shared. Your weekly hours and days off stay
				private.
			</p>
			<form
				onSubmit={(e) => {
					e.preventDefault();
					const data = new FormData(e.currentTarget);
					const slots = ([6, 0] as const)
						.filter((day) => data.has(`day${day}`))
						.map((day) => ({
							day,
							start: Number(data.get(`from${day}`)),
							end: Number(data.get(`to${day}`)),
						}));
					const exceptions = data.getAll("away").map(String).filter(Boolean);
					send({
						action: "schedule",
						revision: s.revision,
						skills: data.getAll("skills") as Skill[],
						slots,
						exceptions,
					});
				}}
			>
				<fieldset>
					<legend>Outdoor services</legend>
					{listing.services.map((skill) => (
						<label key={skill}>
							<input
								type="checkbox"
								name="skills"
								value={skill}
								disabled={s.age < catalog[skill].minAge}
								defaultChecked={
									s.age >= catalog[skill].minAge && s.skills.includes(skill)
								}
							/>{" "}
							{catalog[skill].label} · ages {catalog[skill].minAge}–16
						</label>
					))}
				</fieldset>
				{([6, 0] as const).map((day) => {
					const slot = s.slots.find((x) => x.day === day);
					const label = day === 6 ? "Saturday" : "Sunday";
					return (
						<div className="row hours" key={day}>
							<label>
								<input
									type="checkbox"
									name={`day${day}`}
									defaultChecked={!!slot}
								/>{" "}
								{label}
							</label>
							<label>
								From
								<input
									aria-label={`${label} from`}
									type="number"
									name={`from${day}`}
									min="9"
									max="15"
									defaultValue={slot?.start ?? 10}
									required
								/>
							</label>
							<label>
								Until
								<input
									aria-label={`${label} until`}
									type="number"
									name={`to${day}`}
									min="10"
									max="16"
									defaultValue={slot?.end ?? 12}
									required
								/>
							</label>
						</div>
					);
				})}
				<p>Use Denver time, 9–16. Clear a date to remove an exception.</p>
				{s.exceptions.map((d) => (
					<label key={d}>
						Day off
						<input type="date" name="away" defaultValue={d} />
					</label>
				))}
				<label>
					Add day off
					<input type="date" name="away" />
				</label>
				<button type="submit">Save services</button>
			</form>
		</details>
	);
}

function Composer({
	listing,
	publish,
}: {
	listing: Listing;
	publish: (data: object) => void;
}) {
	const [skill, setSkill] = useState<Skill>(listing.services[0]);
	const [draft, setDraft] = useState<Draft | null>(null);
	const [matches, setMatches] = useState<Match[]>([]);
	const [message, setMessage] = useState("");
	// The parent supplies fresh profile data on focus and every five seconds.
	useEffect(() => {
		if (!draft) return;
		const controller = new AbortController();
		async function update() {
			try {
				const res = await fetch("/api/board/preview", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(draft),
					signal: controller.signal,
				});
				if (!res.ok) throw Error();
				const result = await res.json();
				if (!controller.signal.aborted) {
					setMatches(result.workers);
					setMessage("");
				}
			} catch {
				if (!controller.signal.aborted) {
					setMatches([]);
					setMessage(
						"Cannot match this request. Choose a future weekend within service hours or refresh your session.",
					);
				}
			}
		}
		if (listing.neighborhood) update();
		return () => controller.abort();
	}, [draft, listing]);
	if (!listing.services.length) return <p>No services available.</p>;
	const rule = catalog[skill];
	const shown = draft ? matches : listing.workers;
	return (
		<>
			<details open>
				<summary>Compose a job</summary>
				<p>Preview privately, then post to your neighborhood.</p>
				<form
					className="row composer"
					onSubmit={(e) => {
						e.preventDefault();
						const data = new FormData(e.currentTarget);
						setMatches([]);
						setMessage("Checking eligibility…");
						setDraft({
							skill,
							equipment: rule.equipment,
							indoor: false,
							date: String(data.get("date")),
							hour: Number(data.get("hour")),
						});
					}}
				>
					<label>
						Service
						<select
							aria-label="Service"
							value={skill}
							onChange={(e) => setSkill(e.target.value as Skill)}
						>
							{listing.services.map((k) => (
								<option value={k} key={k}>
									{catalog[k].label}
								</option>
							))}
						</select>
					</label>
					<label>
						Weekend date
						<input
							type="date"
							name="date"
							defaultValue={listing.saturday}
							required
						/>
					</label>
					<label>
						Start time
						<select key={skill} name="hour" defaultValue={10}>
							{Array.from(
								{ length: rule.closes - rule.opens },
								(_, i) => rule.opens + i,
							).map((h) => (
								<option value={h} key={h}>
									{h}:00
								</option>
							))}
						</select>
					</label>
					<p>{rule.equipment} only · Outdoors · 1 hour</p>
					<button type="submit">Preview matches</button>
				</form>
			</details>
			<article aria-live="polite">
				<h3>{draft ? "My draft" : "Sample request"}</h3>
				<p>
					{catalog[draft?.skill ?? listing.services[0]].label} ·{" "}
					{draft?.date ?? listing.saturday} at {draft?.hour ?? 10}:00 ·{" "}
					{listing.neighborhood}
				</p>
				{message ? (
					<p>{message}</p>
				) : (
					<>
						<h4>Eligible workers</h4>
						{shown.length ? (
							shown.map((w) => <p key={w.alias}>{w.alias}</p>)
						) : (
							<p>No workers visible</p>
						)}
					</>
				)}
				{draft && !message && (
					<form
						onSubmit={(e) => {
							e.preventDefault();
							publish({
								action: "post",
								draft,
								cents: Math.round(
									Number(new FormData(e.currentTarget).get("price")) * 100,
								),
							});
						}}
					>
						<label>
							Job price (USD)
							<input
								name="price"
								type="number"
								required
								min="0.01"
								step="0.01"
								max="1000"
								defaultValue="50"
							/>
						</label>
						<button type="submit">Post job</button>
					</form>
				)}
			</article>
		</>
	);
}
export function Board({
	listing,
	owner,
	publish,
	send,
}: {
	listing: Listing;
	owner: boolean;
	publish: (data: object) => void;
	send: (data: Schedule) => void;
}) {
	return (
		<div className="board">
			<h3>Neighborhood job board</h3>
			<p>{listing.neighborhood} · Denver time</p>
			{owner ? (
				<Composer
					publish={publish}
					key={listing.services.join()}
					listing={listing}
				/>
			) : (
				<ScheduleForm
					key={listing.schedule?.revision}
					listing={listing}
					send={send}
				/>
			)}
			<h4>{owner ? "Example jobs" : "Matching example jobs"}</h4>
			{listing.items.length === 0 && <p>No matching jobs right now.</p>}
			<ul>
				{listing.items.map((item) => (
					<li key={item.skill}>
						<b>{catalog[item.skill].label}</b> · {item.equipment}
						<br />
						{item.date} at {item.hour}:00 · 1 hour · {listing.neighborhood}
					</li>
				))}
			</ul>
		</div>
	);
}
