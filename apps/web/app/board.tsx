"use client";
import type { Schedule } from "../../../packages/contracts/catalog";
import {
	catalog,
	type Draft,
	type Skill,
} from "../../../packages/domain/catalog";

type Match = { alias: string };
export type Listing = {
	services: Skill[];
	neighborhood: string;
	saturday: string;
	items: Draft[];
	workers: Match[];
	schedule: (Omit<Schedule, "action"> & { age: number }) | null;
};
export function ScheduleForm({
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
								<select
									aria-label={label + " from"}
									name={`from${day}`}
									defaultValue={slot?.start ?? 10}
								>
									{[0, 1, 2, 3, 4, 5, 6].map((i) => (
										<option value={i + 9} key={i + 9}>
											{i + 9}:00
										</option>
									))}
								</select>
							</label>
							<label>
								Until
								<select
									aria-label={label + " to"}
									name={`to${day}`}
									defaultValue={slot?.end ?? 12}
								>
									{[0, 1, 2, 3, 4, 5, 6].map((i) => (
										<option value={i + 10} key={i + 9}>
											{i + 10}:00
										</option>
									))}
								</select>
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
