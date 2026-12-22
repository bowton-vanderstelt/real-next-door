"use client";
import type { Schedule } from "../../../packages/contracts/catalog";
import {
	catalog,
	type Draft,
	type Skill,
} from "../../../packages/domain/catalog";
import { Composer } from "./composer";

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

export function Board({
	listing,
	owner,
	publish,
	send,
}: {
	listing: Listing;
	owner: boolean;
	publish: (data: object) => Promise<boolean>;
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
