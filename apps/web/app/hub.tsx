"use client";
import { catalog, type Skill } from "../../../packages/domain/catalog";

type Send = (data: object) => void;
export type HubData = {
	enabled: boolean;
	freeText: boolean;
	alerts: { event_id: string; read_at: string | null; topic: string }[];
	blocks: { actor: string; target: string }[];
	suspended: { user_id: string }[];
	cases: {
		id: string;
		child: string;
		evidence: { guardian: string; designated: boolean }[];
	}[];
	history: {
		job: string;
		reason: string;
		hide: boolean;
		admin_id: string;
		created_at: string;
	}[];
	decisions: { job: string; approved: boolean; decided_at: string }[];
};
export type Limits = {
	child: string;
	version: number;
	designated: boolean;
	paused: boolean;
	categories: Skill[];
	offerings: Skill[];
	max_price: number;
	storm_capacity: number;
	quiet_start: number;
	quiet_end: number;
	local_scope: boolean;
	history:
		| { action: string; actor: string; at: string; consent: boolean }[]
		| null;
};
export function Hub({
	data: d,
	send,
	admin,
}: {
	data: HubData;
	send: Send;
	admin: boolean;
}) {
	return (
		<div className="oversight">
			<details open>
				<summary>
					Updates · {d.alerts.filter((n) => !n.read_at).length} unread
				</summary>
				<button
					type="button"
					onClick={() => send({ action: "preferences", enabled: !d.enabled })}
				>
					{d.enabled ? "Mute in-app alerts" : "Enable in-app alerts"}
				</button>
				{d.alerts.map((n) => (
					<p key={n.event_id}>
						{n.topic}{" "}
						{n.read_at ? (
							" · Read"
						) : (
							<button
								type="button"
								onClick={() => send({ action: "read", event: n.event_id })}
							>
								Mark read
							</button>
						)}
					</p>
				))}
			</details>
			{d.blocks.map((b) => (
				<p key={b.actor + b.target}>
					Contact blocked · {b.target}{" "}
					<button
						type="button"
						onClick={() => send({ action: "unblock", ...b })}
					>
						Remove my block
					</button>
				</p>
			))}
			{admin && (
				<details open>
					<summary>Trust and safety</summary>
					{d.suspended.map((s) => (
						<p key={s.user_id}>
							{s.user_id}{" "}
							<button
								type="button"
								onClick={() => send({ action: "resume", user: s.user_id })}
							>
								Resume membership
							</button>
						</p>
					))}
					{d.cases.map((c) => (
						<article key={c.id}>
							<h2>Authority paused · {c.child}</h2>
							{c.evidence.map((l) => (
								<p key={l.guardian}>
									{l.guardian} · {l.designated ? "Approver" : "Observer"}
								</p>
							))}
							<button
								type="button"
								onClick={() =>
									send({
										action: "verifyAuthority",
										caseId: c.id,
										child: c.child,
										confirmed: true,
									})
								}
							>
								Confirm verified demo links
							</button>
						</article>
					))}
					<h2>Moderation history</h2>
					{!d.history.length && !d.decisions.length && <p>No decisions yet.</p>}
					{d.history.map((h) => (
						<p key={h.job + h.created_at}>
							{h.created_at} · {h.reason} ·{" "}
							{h.hide ? "Thread hidden" : "Resolved"} by {h.admin_id}
						</p>
					))}
					{d.decisions.map((h) => (
						<p key={h.job + h.decided_at}>
							{h.decided_at} · Message {h.approved ? "approved" : "rejected"}
						</p>
					))}
				</details>
			)}
		</div>
	);
}
export function Controls({ child: c, send }: { child: Limits; send: Send }) {
	const target = { child: c.child, version: c.version };
	return (
		<details className="oversight">
			<summary>Safety · Services and limits</summary>
			<p>
				Offered skills ·{" "}
				{c.offerings.map((s) => catalog[s].label).join(", ") || "None"}
			</p>
			<form
				key={c.version}
				onSubmit={(e) => {
					e.preventDefault();
					const f = new FormData(e.currentTarget);
					send({
						...target,
						action: "limits",
						categories: f.getAll("skill"),
						local: f.has("local"),
						maxPrice: Math.round(Number(f.get("price")) * 100),
						capacity: Number(f.get("capacity")),
						start: Number(f.get("start")),
						end: Number(f.get("end")),
					});
				}}
			>
				<fieldset disabled={!c.designated || c.paused}>
					<legend>Standing approvals</legend>
					{Object.entries(catalog).map(([s, rule]) => (
						<label key={s}>
							<input
								type="checkbox"
								name="skill"
								value={s}
								defaultChecked={c.categories.includes(s as Skill)}
							/>
							{rule.label}
						</label>
					))}
					<label>
						<input
							type="checkbox"
							name="local"
							defaultChecked={c.local_scope}
						/>
						Allow discovery in verified neighborhood
					</label>
					<div className="row">
						<label>
							Maximum job price (USD)
							<input
								type="number"
								min=".01"
								max="1000"
								step=".01"
								name="price"
								required
								defaultValue={c.max_price / 100}
							/>
						</label>
						<label>
							Most storm jobs at once
							<input
								type="number"
								name="capacity"
								min="0"
								max="10"
								required
								defaultValue={c.storm_capacity}
							/>
						</label>
						<label>
							Quiet from (Denver hour)
							<input
								type="number"
								name="start"
								min="17"
								max="23"
								required
								defaultValue={c.quiet_start}
							/>
						</label>
						<label>
							Quiet until (Denver hour)
							<input
								type="number"
								name="end"
								min="5"
								max="12"
								required
								defaultValue={c.quiet_end}
							/>
						</label>
					</div>
					<button type="submit">Save limits</button>
				</fieldset>
			</form>
			{c.paused ? (
				<p>Authority paused pending review</p>
			) : (
				<button
					type="button"
					onClick={() => send({ ...target, action: "challenge" })}
				>
					Dispute authority and pause
				</button>
			)}
			<h3>Consent history</h3>
			{c.history?.map((h) => (
				<p key={h.at}>
					{h.at} · {h.actor} · {h.action} · {h.consent ? "Active" : "Off"}
				</p>
			))}
		</details>
	);
}
