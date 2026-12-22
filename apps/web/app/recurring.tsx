"use client";
import { useState } from "react";
import { catalog, type Skill } from "../../../packages/domain/catalog";
import { addDays } from "../../../packages/domain/recurrence";
import { explain, type Rule } from "../../../packages/domain/weather";

type Candidate = { candidate: string; alias: string };
type Evidence = {
	rule: Rule;
	reading: { value: number; station: string } | null;
	confirmed: boolean;
};
type Evaluation = { id: number; outcome: string; evidence: Evidence };
function Reading({ e }: { e: Evidence }) {
	return (
		<p>
			{explain(e.rule)} ·{" "}
			{e.reading
				? `${e.reading.station} measured ${e.reading.value}`
				: e.confirmed
					? "Homeowner confirmed"
					: "Incomplete station coverage"}
		</p>
	);
}
type Plan = {
	weather?: Rule;
	latest?: Evaluation;
	id: string;
	revision: number;
	owner: boolean;
	status: string;
	skill: Skill;
	hour: number;
	first: string;
	last: string;
	cadence: string;
	cents: number;
	cap: number;
	exceptions: string[];
	broadcast: boolean;
	requireAction: boolean;
	team: (Candidate & { backup: boolean; approve: boolean })[];
	occurrences: {
		id: string;
		day: string;
		status: string;
		reason: string | null;
		recovery: "PAYMENT_ACTION_REQUIRED" | null;
		job: string | null;
	}[];
};
export type Calendar = {
	history: Evaluation[];
	choices: Candidate[];
	list: Plan[];
	broadcast: boolean;
	offers: {
		weather?: Evidence;
		alias: string;
		id: string;
		day: string;
		skill: Skill;
		hour: number;
		cents: number;
		round: number;
		worker: boolean;
		authorize: boolean;
		approved: boolean;
		deadline: string;
		conflict: boolean;
	}[];
};
const money = (n: number) =>
	new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
		n / 100,
	);
export function Recurring({
	demo,
	data,
	role,
	saturday,
	send,
}: {
	data: Calendar;
	demo: boolean;
	role: string;
	saturday?: string;
	send: (b: object) => Promise<void>;
}) {
	const [metric, setMetric] = useState("snowfall");
	const [edit, setEdit] = useState<Plan>();
	const [expanded, setExpanded] = useState(false);
	const options = data.choices.map((w) => (
		<option key={w.candidate} value={w.candidate}>
			{w.alias}
		</option>
	));
	const first = saturday ? addDays(saturday, 7) : "";
	return (
		<details
			className="oversight"
			onToggle={(event) => setExpanded(event.currentTarget.open)}
		>
			<summary>Repeat & weather jobs</summary>
			<p>
				One-hour weekend visits · Denver time · Simulated prepayment per
				accepted visit
			</p>
			{demo && role === "ADMIN" && (
				<fieldset>
					<legend>Storm simulator · fictional station</legend>
					<label>
						Replay metric
						<select value={metric} onChange={(e) => setMetric(e.target.value)}>
							{[
								"snowfall",
								"rainfall",
								"gust",
								"minimumTemperature",
								"snowDepth",
							].map((m) => (
								<option key={m} value={m}>
									{m === "snowfall"
										? "Only when it snows"
										: m === "rainfall"
											? "Only when it rains"
											: m}
								</option>
							))}
						</select>
					</label>
					{Object.entries({
						missing: "Missing hour",
						exact: "Replay 12 hours",
						correctDown: "Correct below threshold",
						correctUp: "Correct above threshold",
						continuous: "Extend to 30 hours",
						correctPeak: "Revise peak",
						dry: "Six dry hours",
						next: "Next episode",
						danger: "Mark unsafe",
						safe: "Clear hazard",
					}).map(([scenario, label]) => (
						<button
							key={scenario}
							type="button"
							onClick={() => send({ action: "storm", metric, scenario })}
						>
							{label}
						</button>
					))}
					{data.history.map((row) => (
						<article key={row.id}>
							<strong>{row.outcome}</strong>
							<Reading e={row.evidence} />
						</article>
					))}
				</fieldset>
			)}
			{role === "ADMIN" && (
				<button type="button" onClick={() => send({ action: "backupFixture" })}>
					Prepare fictional backup
				</button>
			)}
			{expanded &&
				role === "HOMEOWNER" &&
				(options.length ? (
					<form
						key={edit?.id ?? "create"}
						onSubmit={async (e) => {
							e.preventDefault();
							const f = new FormData(e.currentTarget);
							const cents = (key: string) =>
								Math.round(100 * Number(f.get(key)));
							await send({
								...(edit
									? { action: "edit", id: edit.id, revision: edit.revision }
									: { action: "create" }),
								weather: f.get("metric")
									? {
											metric: f.get("metric"),
											threshold: Number(f.get("threshold")),
											operator: f.get("operator"),
											hours: Number(f.get("window")),
											cooldown: Number(f.get("cooldown")),
										}
									: undefined,
								primary: f.get("primary"),
								backup: f.get("backup") || null,
								skill: f.get("skill"),
								first: f.get("first"),
								last: f.get("last"),
								hour: Number(f.get("hour")),
								cadence: f.get("cadence"),
								cents: cents("amount"),
								cap: cents("cap"),
								exceptions: String(f.get("exceptions"))
									.split(",")
									.map((d) => d.trim())
									.filter(Boolean),
								broadcast: f.has("broadcast"),
								requireAction: f.has("requireAction"),
							});
							setEdit(undefined);
						}}
					>
						<fieldset>
							<legend>{edit ? "Revise future visits" : "Plan a series"}</legend>
							<label>
								Primary helper
								<select
									name="primary"
									required
									defaultValue={edit?.team.find((w) => !w.backup)?.candidate}
								>
									{options}
								</select>
							</label>
							<label>
								Backup helper
								<select
									name="backup"
									defaultValue={edit?.team.find((w) => w.backup)?.candidate}
								>
									<option value="">None</option>
									{options}
								</select>
							</label>
							{data.broadcast && (
								<label>
									<input
										type="checkbox"
										name="broadcast"
										defaultChecked={edit?.broadcast}
									/>
									Allow neighborhood fallback with fresh guardian approval
								</label>
							)}
							<label>
								Service
								<select name="skill" defaultValue={edit?.skill}>
									{Object.entries(catalog).map(([k, v]) => (
										<option key={k} value={k}>
											{v.label}
										</option>
									))}
								</select>
							</label>
							<label>
								Weather trigger or schedule
								<select
									name="metric"
									defaultValue={edit?.weather?.metric ?? ""}
								>
									<option value="">Repeat every week</option>
									{[
										"snowfall",
										"rainfall",
										"gust",
										"minimumTemperature",
										"snowDepth",
									].map((m) => (
										<option key={m} value={m}>
											{m === "snowfall"
												? "Only when it snows"
												: m === "rainfall"
													? "Only when it rains"
													: m}
										</option>
									))}
								</select>
							</label>
							{!edit && (
								<p>
									Default weather rule · When 3+ inches of snow or rain falls in
									12 hours.
								</p>
							)}
							<details>
								<summary>More options · Weather rules</summary>
								<label>
									Comparison
									<select
										name="operator"
										defaultValue={edit?.weather?.operator}
									>
										<option value="GTE">At least (≥)</option>
										<option value="GT">More than (&gt;)</option>
									</select>
								</label>
								<label>
									Threshold (inches, mph or °F)
									<input
										type="number"
										name="threshold"
										step="any"
										min="0.001"
										defaultValue={edit?.weather?.threshold ?? 3}
										required
									/>
								</label>
								<label>
									Window hours
									<input
										type="number"
										name="window"
										min="1"
										max="12"
										defaultValue={edit?.weather?.hours ?? 12}
										required
									/>
								</label>
								<label>
									Cooldown hours
									<input
										type="number"
										name="cooldown"
										min="0"
										max="720"
										defaultValue={edit?.weather?.cooldown ?? 0}
										required
									/>
								</label>
							</details>
							<label>
								Repeat
								<select name="cadence" defaultValue={edit?.cadence}>
									<option value="weekly">Weekly</option>
									<option value="alternating">Every other week</option>
									<option value="monthly">Monthly on the same date</option>
								</select>
							</label>
							<label>
								First weekend date
								<input
									required
									type="date"
									name="first"
									defaultValue={edit?.first ?? first}
								/>
							</label>
							<label>
								Through
								<input
									required
									type="date"
									name="last"
									defaultValue={edit?.last ?? addDays(first, 28)}
								/>
							</label>
							<label>
								Start hour (9–15)
								<input
									type="number"
									required
									name="hour"
									min={9}
									max={15}
									defaultValue={edit?.hour ?? 10}
								/>
							</label>
							<label>
								Skip dates (YYYY-MM-DD, comma separated)
								<input
									name="exceptions"
									defaultValue={edit?.exceptions.join(", ")}
								/>
							</label>
							<label>
								Visit price ($)
								<input
									type="number"
									name="amount"
									required
									min="0.01"
									step="0.01"
									defaultValue={edit ? edit.cents / 100 : 50}
								/>
							</label>
							<label>
								Monthly cap ($ before refunds)
								<input
									type="number"
									name="cap"
									required
									min="0"
									step="0.01"
									defaultValue={edit ? edit.cap / 100 : 200}
								/>
							</label>
							<label>
								<input
									type="checkbox"
									name="requireAction"
									defaultChecked={edit?.requireAction}
								/>
								Simulate payment needing attention
							</label>
							<button type="submit">
								{edit ? "Request new approvals" : "Propose series"}
							</button>
							{edit && (
								<button type="button" onClick={() => setEdit(undefined)}>
									Stop editing
								</button>
							)}
						</fieldset>
					</form>
				) : (
					<p>No eligible workers in this neighborhood.</p>
				))}
			{data.list.map((p) => {
				const ref = { id: p.id, revision: p.revision };
				const control = (action: string, label: string) => (
					<button type="button" onClick={() => send({ ...ref, action })}>
						{label}
					</button>
				);
				return (
					<article key={p.id}>
						<h2>
							{catalog[p.skill].label} ·{" "}
							{p.weather
								? "Weather"
								: p.cadence === "weekly"
									? "Every " +
										new Date(p.first + "T12:00").toLocaleDateString("en-US", {
											weekday: "long",
										})
									: p.cadence}{" "}
							· {p.hour}:00 · {p.team[0]?.alias} · {p.status}
						</h2>
						<p>
							{p.occurrences.find((x) => x.status === "PLANNED")?.day &&
								"Next visit " +
									p.occurrences.find((x) => x.status === "PLANNED")?.day +
									" · "}
							{p.first} through {p.last} at {p.hour}:00 · {money(p.cents)} per
							visit · {money(p.cap)} monthly cap · Revision {p.revision}
						</p>
						<p>
							{p.broadcast ? "Neighborhood fallback allowed" : "No broadcast"} ·
							Exceptions {p.exceptions.join(", ") || "none"}
						</p>
						{p.weather && (
							<>
								<p>
									{explain(p.weather)} · {p.weather.cooldown}h cooldown · One
									visit per episode after a six-hour dry reset
								</p>
								{p.latest && (
									<>
										<strong>{p.latest.outcome}</strong>
										<Reading e={p.latest.evidence} />
									</>
								)}
								{p.owner && p.status === "ACTIVE" && (
									<button
										type="button"
										onClick={() =>
											send({
												...ref,
												action: "trigger",
												confirmed:
													p.latest?.outcome ===
													"Homeowner confirmation required",
											})
										}
									>
										{p.latest?.outcome === "Homeowner confirmation required"
											? "I confirm the threshold was met locally"
											: "Check current episode"}
									</button>
								)}
							</>
						)}
						{p.team.map((w) => (
							<p key={w.candidate}>
								{w.backup ? "Backup" : "Primary"} · {w.alias}{" "}
								{p.status === "REVIEW" && w.approve && (
									<button
										type="button"
										onClick={() =>
											send({
												...ref,
												action: "approve",
												candidate: w.candidate,
											})
										}
									>
										Approve series for {w.alias}
									</button>
								)}
							</p>
						))}
						{p.status === "ACTIVE" &&
							(p.owner || role === "GUARDIAN") &&
							control("pause", "Pause series")}
						{p.owner &&
							p.status === "PAUSED" &&
							control("resume", "Resume series")}
						{p.owner &&
							["PAUSED", "ACTIVE"].includes(p.status) &&
							control("skip", "Skip next visit")}
						{p.owner && p.status !== "CANCELED" && (
							<>
								<button type="button" onClick={() => setEdit(p)}>
									Edit future visits
								</button>
								{control("cancel", "Cancel series")}
							</>
						)}
						<ul>
							{p.occurrences.map((v) => (
								<li key={v.id}>
									{v.day} · {v.status} {v.reason}
									{p.owner && v.recovery && (
										<a href={`#job-${v.job}`}>
											Fix payment using simulated prepayment
										</a>
									)}
								</li>
							))}
						</ul>
					</article>
				);
			})}
			{data.offers.map((o) => {
				const respond = (action: string, label: string) => (
					<button type="button" onClick={() => send({ action, offer: o.id })}>
						{label}
					</button>
				);
				return (
					<article key={o.id}>
						<h2>
							{["", "Primary", "Backup", "Neighborhood"][o.round]} offer ·{" "}
							{catalog[o.skill].label}
						</h2>
						<p>
							{o.alias} · {o.day} at {o.hour}:00 · {money(o.cents)} · Respond by{" "}
							{new Date(o.deadline).toLocaleString("en-US", {
								timeZone: "America/Denver",
							})}
						</p>
						{o.weather && <Reading e={o.weather} />}
						{o.conflict && <p>Capacity conflict</p>}
						{!o.approved && <p>Waiting for fresh guardian approval</p>}
						{o.authorize && respond("authorize", "Authorize visit")}
						{o.worker &&
							o.approved &&
							!o.conflict &&
							respond("accept", "Accept visit")}
						{o.worker && respond("decline", "Decline visit")}
					</article>
				);
			})}
		</details>
	);
}
