"use client";
import { useState } from "react";
import { concerns, replies } from "../../../packages/contracts/jobs";
import { catalog, type Skill } from "../../../packages/domain/catalog";

type Card = {
	alias?: string;
	interested?: boolean;
	post?: {
		title: string;
		description: string;
		estimate: number;
		located: boolean;
	} | null;
	child: string | null;
	frozen: boolean;
	pendingText: { id: string; role: string; body: string }[];
	id: string;
	version: number;
	revision: number;
	state: string;
	payment: string;
	skill: Skill;
	date: string;
	hour: number;
	cents: number;
	neighborhood: string;
	owner: boolean;
	worker: boolean;
	guardian: boolean;
	approver: boolean;
	admin: boolean;
	invited: boolean;
	contact: boolean;
	threadHidden: boolean;
	assigned: boolean;
	choices: { interested?: boolean; candidate: string; alias: string }[];
	votes: string[];
	reports: { id: string; reason: string }[];
	messages: {
		unread?: boolean;
		seq: string;
		readers: number;
		role: string;
		preset: string;
	}[];
	reviews: { role: string; stars: number; preset: string }[];
	earned: number;
	refund: number;
	fee: number;
};
export type Work = {
	drafts?: import("./composer").Saved[];
	cards: Card[];
	available: number | null;
	wallets: { child: string; cents: number; designated: boolean }[];
};
type Send = (data: object) => void;
function PrivatePin({ id }: { id: string }) {
	const [point, set] = useState<{ x: number; y: number } | null>();
	return (
		<>
			<button
				type="button"
				onClick={async () => {
					if (point) {
						set(undefined);
						return;
					}
					const data = await fetch(`/api/jobs/${id}`, { cache: "no-store" })
						.then((r) => (r.ok ? r.json() : null))
						.catch(() => null);
					set(data?.pin ?? null);
				}}
			>
				{point ? "Hide pin" : "View private pin"}
			</button>
			{point === null && <p>Pin unavailable</p>}
			{point && (
				<>
					<div className="areaMap">
						<b
							className="mapDot"
							style={{ left: `${point.x / 10}%`, top: `${point.y / 10}%` }}
						/>
					</div>
					<small>
						Demo grid · {point.x}, {point.y}
					</small>
				</>
			)}
		</>
	);
}
function money(cents: number) {
	return `$${(cents / 100).toFixed(2)}`;
}
const steps: Record<string, string> = {
	Posted: "Posted · waiting for a helper",
	Requested: "Helper invited",
	"Guardian review": "Waiting for guardian OK",
	Negotiating: "Agreeing on details",
	"Awaiting payment": "Waiting for payment",
	Scheduled: "Scheduled",
	Working: "In progress",
	"Confirm completion": "Please confirm it's done",
	Paid: "Done",
	Disputed: "Under review",
	Canceled: "Canceled",
	Refunded: "Refunded",
};
export function Jobs({
	view,
	work,
	safety,
	text,
	send,
	demo,
}: {
	view: string;
	work: Work;
	safety: Send;
	text: boolean;
	send: Send;
	demo: boolean;
}) {
	const wallet = view === "My Teen" || view === "Profile";
	const inbox = view === "Messages";
	const cards = work.cards.filter((c) => {
		const done = ["Paid", "Canceled", "Refunded"].includes(c.state);
		if (wallet) return false;
		if (inbox) return c.assigned && c.contact && !c.threadHidden;
		if (view === "Find Jobs") return !c.assigned;
		if (view === "Approvals") return !done;
		if (view === "Admin") return true;
		if (view === "Past") return done;
		if (view === "Upcoming") return c.state === "Scheduled";
		return !done && (c.owner || (c.worker && c.state !== "Scheduled"));
	});
	return (
		<div className="portfolio">
			{wallet && (
				<>
					{work.available !== null && (
						<p>
							Available earnings <b>{money(work.available)}</b>
						</p>
					)}
					{work.wallets.map((w) => (
						<p key={w.child}>
							{w.child} · {money(w.cents)} available{" "}
							{w.designated && w.cents > 0 && (
								<button
									type="button"
									onClick={() => send({ action: "withdraw", child: w.child })}
								>
									Withdraw (simulated)
								</button>
							)}
						</p>
					))}
				</>
			)}
			{!wallet && !cards.length && (
				<p>
					{inbox
						? "No conversations yet."
						: view === "Approvals"
							? "All caught up."
							: view === "Active" && work.available === null
								? "No jobs yet. Tap Post a Job to get started."
								: "No jobs here yet."}
				</p>
			)}
			{cards.map((c) =>
				inbox ? (
					<details key={c.id}>
						<summary>
							💬 {c.alias ?? "Neighbor"} · {catalog[c.skill].label}{" "}
							{c.messages.some((m) => m.unread) ? "● Unread" : ""} —{" "}
							{c.messages.at(-1)?.preset ?? "Open conversation"}
						</summary>
						<Job safety={safety} text={text} c={c} demo={demo} send={send} />
					</details>
				) : (
					<Job
						safety={safety}
						text={text}
						key={c.id}
						c={c}
						demo={demo}
						send={send}
					/>
				),
			)}
		</div>
	);
}
function Job({
	c,
	send,
	demo,
	safety,
	text,
}: {
	safety: Send;
	text: boolean;
	c: Card;
	send: Send;
	demo: boolean;
}) {
	const dispatch = (action: string, data: object = {}) =>
		send({
			action,
			id: c.id,
			revision: c.revision,
			version: c.version,
			...data,
		});
	const button = (text: string, action: string, data: object = {}) => (
		<button type="button" onClick={() => dispatch(action, data)}>
			{text}
		</button>
	);
	const inState = (...states: string[]) => states.includes(c.state);
	const party = c.owner || c.guardian || c.worker;
	const voter = c.owner || c.worker || c.approver;
	const role = c.owner ? "HOMEOWNER" : c.worker ? "WORKER" : "GUARDIAN";
	const funded = c.payment === "CAPTURED";
	return (
		<article id={`job-${c.id}`} data-testid="job">
			{c.post && (
				<>
					{c.post.title && <strong>{c.post.title}</strong>}
					{c.post.description && (
						<p style={{ whiteSpace: "pre-wrap" }}>{c.post.description}</p>
					)}
					<small>Estimate · {c.post.estimate} min</small>
					{c.post.located && (
						<>
							<div className="areaMap" aria-hidden="true" />
							<small>Approximate area · {c.neighborhood}</small>
							{(c.worker || c.guardian) &&
								funded &&
								c.contact &&
								!c.threadHidden &&
								inState("Scheduled", "Working") && (
									<PrivatePin key={c.version} id={c.id} />
								)}
						</>
					)}
				</>
			)}
			<h2>
				<b aria-hidden="true">
					{{ leaves: "🍂", sweep: "🧹", water: "🪴" }[c.skill]}
				</b>{" "}
				{catalog[c.skill].label} · {money(c.cents)}
			</h2>
			<p>
				{c.neighborhood} ·{" "}
				{new Date(c.date + "T12:00").toLocaleDateString("en-US", {
					weekday: "short",
					month: "short",
					day: "numeric",
				})}{" "}
				at {c.hour}:00 Denver · 1 hour
			</p>
			<p>
				<b className="stage" data-done={c.state === "Paid"}>
					{steps[c.state]}
				</b>
				{c.payment === "CAPTURED" && " · Paid in advance"}
			</p>
			{c.alias && (
				<p>
					{c.alias}{" "}
					{c.guardian && inState("Guardian review")
						? "wants to accept this job."
						: ""}
				</p>
			)}
			{!c.assigned &&
				!c.owner &&
				!c.admin &&
				!c.invited &&
				(c.interested ? (
					<p>Interest sent</p>
				) : (
					button("I'm interested", "interest")
				))}
			{c.frozen && funded && (
				<p>
					On hold. Cancel for a full refund or wait for the scheduled start
					refund.
				</p>
			)}
			{c.assigned && c.contact && (
				<p>Authorized guardians can read and join this conversation.</p>
			)}
			{c.revision > 0 && (
				<p>
					Offer {c.revision} · Approved by{" "}
					{c.votes
						.map((r) => (r === "WORKER" ? "Helper" : r.toLowerCase()))
						.join(", ")}
				</p>
			)}
			{inState("Paid", "Refunded") && (
				<p>
					Earned {money(c.earned)} · Fee {money(c.fee)} · Refunded{" "}
					{money(c.refund)}
				</p>
			)}
			<div className="row">
				{c.choices.length > 0 && (
					<details>
						<summary>Invite a helper</summary>
						{c.choices.map((w) => (
							<button
								type="button"
								key={w.candidate}
								onClick={() => dispatch("invite", { candidate: w.candidate })}
							>
								Invite {w.alias}
								{w.interested ? " · Interested" : ""}
							</button>
						))}
					</details>
				)}
				{c.owner &&
					!c.contact &&
					c.assigned &&
					inState("Refunded", "Canceled") && (
						<button
							type="button"
							onClick={() =>
								send({
									action: "post",
									cents: c.cents,
									draft: {
										skill: c.skill,
										equipment: catalog[c.skill].equipment,
										indoor: false,
										date: c.date,
										hour: c.hour,
									},
								})
							}
						>
							Repost for another helper
						</button>
					)}
				{c.invited && (
					<>
						{button("Accept invitation", "accept")}
						{button("Decline", "decline")}
					</>
				)}
				{inState("Guardian review") && c.approver && (
					<>
						{button("Allow", "allow")}
						{button("Decline", "decline")}
					</>
				)}
				{inState("Negotiating") &&
					voter &&
					c.contact &&
					c.revision > 0 &&
					!c.votes.includes(role) &&
					button("Approve offer", "agree")}
				{inState("Awaiting payment") &&
					c.owner &&
					c.contact &&
					button("Pay (simulated)", "pay")}
				{inState("Scheduled") && c.worker && c.contact && (
					<>
						{button("Start work", "start")}
						{demo && button("Simulate scheduled start", "simulateStart")}
					</>
				)}
				{inState("Working") && c.worker && button("Finish work", "finish")}
				{inState("Confirm completion") &&
					c.owner &&
					c.contact &&
					button("Confirm and release", "release")}
			</div>
			<details open={inState("Negotiating") && !c.revision && voter}>
				<summary>
					{inState("Negotiating") && !c.revision
						? "Make an offer"
						: "More options"}
				</summary>
				<ol className="timeline">
					{Object.entries(steps)
						.slice(0, 9)
						.map(([id, name]) => (
							<li key={id} aria-current={id === c.state ? "step" : undefined}>
								{name}
							</li>
						))}
				</ol>
				{inState("Working", "Confirm completion") &&
					party &&
					button("Dispute", "dispute")}
				{inState(
					"Posted",
					"Requested",
					"Guardian review",
					"Negotiating",
					"Awaiting payment",
					"Scheduled",
				) &&
					party &&
					button(funded ? "Cancel and refund" : "Cancel job", "cancel")}

				{voter &&
					c.contact &&
					inState("Negotiating", "Awaiting payment", "Scheduled") && (
						<form
							className="row terms"
							key={c.revision}
							onSubmit={(e) => {
								e.preventDefault();
								const data = new FormData(e.currentTarget);
								dispatch("offer", {
									date: data.get("date"),
									hour: Number(data.get("hour")),
									cents: Math.round(Number(data.get("price")) * 100),
								});
							}}
						>
							<label>
								Price (USD)
								<input
									type="number"
									name="price"
									defaultValue={c.cents / 100}
									min=".01"
									max="1000"
									step=".01"
									required
									readOnly={funded}
								/>
							</label>
							<label>
								Date
								<input type="date" required name="date" defaultValue={c.date} />
							</label>
							<label>
								Start hour
								<input
									type="number"
									min="9"
									max="15"
									required
									name="hour"
									defaultValue={c.hour}
								/>
							</label>
							<button type="submit">
								{funded ? "Propose reschedule" : "Send offer"}
							</button>
						</form>
					)}
			</details>
			{c.pendingText.map((q) => (
				<article key={q.id}>
					<h2>Review message · {q.role}</h2>
					<p>{q.body}</p>
					<p>
						Check the thread for personal details, off-platform contact,
						pressure and changes to terms.
					</p>
					{[true, false].map((approve) => (
						<button
							type="button"
							key={String(approve)}
							onClick={() =>
								safety({
									action: "reviewText",
									job: c.id,
									submission: q.id,
									approve,
								})
							}
						>
							{approve ? "Approve message" : "Reject message"}
						</button>
					))}
				</article>
			))}
			{c.messages.map((m) => (
				<p key={m.seq}>
					<b>{m.role === "WORKER" ? "Helper" : m.role.toLowerCase()}</b> ·{" "}
					{m.preset} · Read by {m.readers}
				</p>
			))}
			{party && c.contact && c.messages.length > 0 && (
				<button
					type="button"
					onClick={() =>
						safety({
							action: "receipt",
							job: c.id,
							seq: c.messages.at(-1)?.seq,
						})
					}
				>
					Mark conversation read
				</button>
			)}
			{!c.threadHidden &&
				party &&
				c.contact &&
				inState(
					"Negotiating",
					"Awaiting payment",
					"Scheduled",
					"Working",
					"Confirm completion",
				) && (
					<details>
						<summary>Preset replies</summary>
						{text && (
							<form
								onSubmit={(e) => {
									e.preventDefault();
									safety({
										action: "submit",
										job: c.id,
										body: new FormData(e.currentTarget).get("body"),
									});
									e.currentTarget.reset();
								}}
							>
								<label>
									Message for admin review · fictional details only
									<input required name="body" maxLength={240} />
								</label>
								<button type="submit">Submit for review</button>
							</form>
						)}
						<div className="row">
							{replies.map((preset) => (
								<button
									type="button"
									key={preset}
									onClick={() => dispatch("message", { preset })}
								>
									{preset}
								</button>
							))}
						</div>
					</details>
				)}
			{party && c.assigned && (
				<details>
					<summary>Safety controls</summary>
					<form
						onSubmit={(e) => {
							e.preventDefault();
							dispatch("report", {
								reason: new FormData(e.currentTarget).get("reason"),
							});
						}}
					>
						<label>
							Concern
							<select name="reason">
								{concerns.map((c) => (
									<option key={c}>{c}</option>
								))}
							</select>
						</label>
						<button type="submit">Report concern</button>
					</form>
					{button("Block contact", "block")}
				</details>
			)}
			{c.reviews.map((r) => (
				<p key={r.role}>
					{r.stars}/5 · {r.preset}
				</p>
			))}
			{inState("Paid") &&
				c.contact &&
				(c.owner || c.worker) &&
				!c.reviews.some((r) => r.role === role) &&
				button("Give five stars", "reviewJob", {
					stars: 5,
					preset: "Great work",
				})}
			{c.reports.map((r) => (
				<p key={r.id}>
					Safety report · {r.reason}{" "}
					{button("Hide thread", "moderate", { report: r.id, hide: true })}
					{button("Resolve report", "moderate", { report: r.id, hide: false })}
				</p>
			))}
			{c.admin && inState("Disputed") && (
				<form
					onSubmit={(e) => {
						e.preventDefault();
						const award = Math.round(
							Number(new FormData(e.currentTarget).get("award")) * 100,
						);
						dispatch("settle", {
							award,
							reason:
								award === 0
									? "Unfulfilled"
									: award === c.cents
										? "Completed"
										: "Partial work",
						});
					}}
				>
					<label>
						Gross award (USD)
						<input
							type="number"
							name="award"
							required
							min="0"
							max={c.cents / 100}
							step=".01"
						/>
					</label>
					<button type="submit">Settle dispute</button>
				</form>
			)}
		</article>
	);
}
