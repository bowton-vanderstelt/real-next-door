"use client";
import { useState } from "react";
import { concerns, replies } from "../../../packages/contracts/jobs";
import { catalog, type Skill } from "../../../packages/domain/catalog";

type Card = {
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
	choices: { candidate: string; alias: string }[];
	votes: string[];
	reports: { id: string; reason: string }[];
	messages: { seq: string; readers: number; role: string; preset: string }[];
	reviews: { role: string; stars: number; preset: string }[];
	earned: number;
	refund: number;
	fee: number;
};
export type Work = {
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
export function Jobs({
	work,
	safety,
	text,
	send,
	demo,
}: {
	work: Work;
	safety: Send;
	text: boolean;
	send: Send;
	demo: boolean;
}) {
	return (
		<div className="portfolio">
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
							Simulate withdrawal
						</button>
					)}
				</p>
			))}
			{work.cards.length > 0 && <h3>One-off jobs</h3>}
			{work.cards.map((c) => (
				<Job
					safety={safety}
					text={text}
					key={c.id}
					c={c}
					demo={demo}
					send={send}
				/>
			))}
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
			<h4>
				{catalog[c.skill].label} · {money(c.cents)}
			</h4>
			<p>
				{c.neighborhood} · {c.date} at {c.hour}:00 Denver · 1 hour
			</p>
			<p>
				<b>{c.state}</b> · {c.payment}
			</p>
			{c.child && <p>Child · {c.child}</p>}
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
					Offer {c.revision} · Approved by {c.votes.join(", ")}
				</p>
			)}
			{inState("Paid", "Refunded") && (
				<p>
					Earned {money(c.earned)} · Fee {money(c.fee)} · Refunded{" "}
					{money(c.refund)}
				</p>
			)}
			<div className="row">
				{c.choices.map((w) => (
					<button
						type="button"
						key={w.candidate}
						onClick={() => dispatch("invite", { candidate: w.candidate })}
					>
						Invite {w.alias}
					</button>
				))}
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
							Repost for another worker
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
						{button("Allow conversation", "allow")}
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
					button("Simulate prepayment", "pay")}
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
			</div>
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
			{c.pendingText.map((q) => (
				<article key={q.id}>
					<h4>Review message · {q.role}</h4>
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
					<b>{m.role}</b> · {m.preset} · Read by {m.readers}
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
