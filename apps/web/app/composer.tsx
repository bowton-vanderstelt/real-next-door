"use client";
import { useLayoutEffect, useRef, useState } from "react";
import {
	allowed,
	catalog,
	type Draft,
	type Skill,
} from "../../../packages/domain/catalog";
import { safeCopy } from "../../../packages/domain/post";
import type { Listing } from "./board";
import { LocationPicker, type Pin, Wheel } from "./picker";
import "./composer.css";

const paths = {
	Location:
		"M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
	Time: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 6v6l4 3",
	Category: "M3 3h9l10 10-9 9L3 12Z M8 8h.1",
	Pay: "M3 5h18v14H3z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M6 12h.1 M18 12h.1",
};
type Tool = keyof typeof paths;
function Icon({ name }: { name: Tool }) {
	return (
		<svg
			aria-hidden="true"
			width="22"
			height="22"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.9"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d={paths[name]} />
		</svg>
	);
}
export type Saved = {
	id: string;
	located: boolean;
	content: {
		draft: Draft;
		cents: number;
		post: { title: string; description: string; estimate: number };
	};
};
export function Composer({
	initial,
	preferred,
	saved,
	listing,
	publish,
}: {
	initial?: Skill;
	preferred?: string;
	saved?: Saved;
	listing: Listing;
	publish: (data: object) => Promise<boolean>;
}) {
	const [skill, setSkill] = useState<Skill>(
		saved?.content.draft.skill ?? initial ?? listing.services[0],
	);
	const [date, setDate] = useState(
			saved?.content.draft.date ?? listing.saturday,
		),
		[hour, setHour] = useState(saved?.content.draft.hour ?? 10),
		[estimate, setEstimate] = useState(saved?.content.post.estimate ?? 60);
	const [title, name] = useState(saved?.content.post.title ?? ""),
		[description, describe] = useState(saved?.content.post.description ?? ""),
		[price, pay] = useState(String((saved?.content.cents ?? 5000) / 100));
	const [review, confirm] = useState(false),
		[invite, select] = useState<string>();
	const [feedback, feedbackText] = useState("");
	const [pin, locate] = useState<Pin>();
	const [tool, open] = useState<Tool>();
	const dialog = useRef<HTMLDialogElement>(null);
	const [draft, setDraft] = useState<Draft | null>(null),
		[matches, setMatches] = useState(listing.workers),
		[message, setMessage] = useState("");
	useLayoutEffect(() => {
		if (tool) dialog.current?.showModal();
	}, [tool]);
	useLayoutEffect(() => {
		if (!draft || !listing.neighborhood) return;
		const controller = new AbortController();
		fetch("/api/board/preview", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				...draft,
				cents: Math.round(Number(price) * 100),
			}),
			signal: controller.signal,
		})
			.then(async (res) => {
				if (!res.ok) throw Error();
				const data = await res.json();
				if (!controller.signal.aborted) {
					setMatches(data.workers);
					setMessage("");
				}
			})
			.catch(() => {
				if (!controller.signal.aborted)
					setMessage("Select a future weekend during service hours.");
			});
		return () => controller.abort();
	}, [draft, listing, price]);
	if (!listing.services.length) return <p>No services available.</p>;
	const rule = catalog[skill];
	const request = {
		skill,
		date,
		hour,
		indoor: false,
		equipment: rule.equipment,
	};
	const cents = Math.round(Number(price) * 100);
	const valid =
		Number.isFinite(cents) &&
		cents >= 1 &&
		cents <= 100000 &&
		/^\d+(\.\d{1,2})?$/.test(price) &&
		allowed(
			request,
			new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Denver" }).format(
				new Date(),
			),
		);
	const days = Array.from({ length: 16 }, (_, i) =>
		new Date(
			Date.parse(listing.saturday) +
				86400000 * (Math.floor(i / 2) * 7 + (i % 2)),
		)
			.toISOString()
			.slice(0, 10),
	);
	if (date && !days.includes(date)) days.push(date);
	function submit(saveDraft = false) {
		return publish({
			action: "post",
			draft: request,
			cents,
			post: { title, description, pin, estimate },
			inviteAlias: saveDraft ? undefined : invite,
			saveDraft,
			draftId: saved?.id,
		});
	}
	function back() {
		setDraft(null);
		setMessage("");
		confirm(false);
		select(undefined);
	}
	const labels = {
		Category: rule.label,
		Time: `${new Date(`${date}T12:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} · ${hour}:00 · ${estimate} min`,
		Pay: `$${(cents / 100).toFixed(2)}`,
		Location: listing.neighborhood,
	};
	function close() {
		dialog.current?.close();
		open(undefined);
	}
	if (draft)
		return (
			<article className="flow">
				<button
					type="button"
					onClick={() => (review ? confirm(false) : back())}
				>
					Back
				</button>
				<small> Step {review ? 3 : 2} of 3</small>
				<h1>{review ? "Looks good?" : "See who's available"}</h1>
				<strong>{title || labels.Category}</strong>
				<p>{description}</p>
				<p>
					{labels.Category} · {labels.Time} · {labels.Pay}
				</p>
				<div className="areaMap" />
				<p>{labels.Location} · Neighborhood only</p>
				{review ? (
					<>
						<p>{invite ? "Invite " + invite : "Open to matching helpers"}</p>
						<button type="button" className="sun" onClick={() => submit()}>
							Post job
						</button>
					</>
				) : message ? (
					<p role="status">{message}</p>
				) : (
					<>
						{preferred && !matches.some((m) => m.alias === preferred) && (
							<p>{preferred} is unavailable for this time.</p>
						)}
						{!matches.length && <p>No helpers available</p>}
						{matches.map(({ alias }) => (
							<article key={alias}>
								<b className="avatar">{alias[0]}</b>
								<strong>{alias}</strong>
								<p>{labels.Category} · Available for this hour</p>
								<button
									type="button"
									onClick={() => {
										select(alias);
										confirm(true);
									}}
								>
									Invite {alias}
								</button>
							</article>
						))}
						<button
							type="button"
							className="sun"
							onClick={() => {
								select(undefined);
								confirm(true);
							}}
						>
							Post for any matching helper
						</button>
					</>
				)}
			</article>
		);
	return (
		<>
			<small>Step 1 of 3</small>
			<h1>Write your post</h1>
			<div className="postBox">
				<header>
					<div className="byline">
						<b className="avatar">H</b>
						<div>
							<b>
								Posting as Homeowner ·{" "}
								{listing.neighborhood.replace(" Demo", "")}
							</b>
							<small>Neighbors only</small>
						</div>
					</div>
					<small>New job</small>
				</header>
				<input
					aria-label="Job title"
					className="postTitle"
					placeholder="Add a title (optional)"
					maxLength={80}
					value={title}
					onChange={(e) => name(e.target.value)}
				/>
				<textarea
					aria-label="What do you need help with?"
					rows={4}
					placeholder="What do you need help with?"
					value={description}
					maxLength={600}
					onChange={(e) => describe(e.target.value)}
				/>
				<small>
					{safeCopy(title) !== title || safeCopy(description) !== description
						? "Only you can see text outside the task vocabulary. Neighbors see the service and safe fields."
						: "Keep addresses and contact details out of your post."}
				</small>
				<div className="chips">
					{(["Category", "Pay", "Time", "Location"] as const).map((k) => (
						<button
							key={k}
							type="button"
							onClick={() => open(k)}
							className={k === "Location" ? "mapChip" : ""}
						>
							{k === "Location" && <div className="areaMap" />}
							<Icon name={k} />
							{labels[k]}
							{k === "Location" && (
								<small>
									{pin || saved?.located ? "Private pin attached" : "Area only"}
								</small>
							)}
						</button>
					))}
				</div>
				<div className="postTools">
					{(Object.keys(paths) as Tool[]).map((k) => (
						<button
							key={k}
							type="button"
							aria-label={k === "Category" ? "Job type" : k}
							onClick={() => open(k)}
						>
							<Icon name={k} />
							{k === "Category" ? "Job type" : k}
						</button>
					))}
				</div>
				<div className="postActions">
					<button
						type="button"
						disabled={!valid}
						onClick={() => {
							setDraft(request);
							setMessage("Checking eligibility…");
						}}
					>
						See who's available
					</button>
					<button
						type="button"
						disabled={!valid}
						onClick={async () => {
							if (!(await submit(true))) feedbackText("Check date and price.");
						}}
					>
						Save draft
					</button>
				</div>
				<div aria-live="polite">{feedback}</div>
				{!valid && (
					<p role="alert">
						Choose a future weekend and pay between $0.01 and $1,000.
					</p>
				)}
				<dialog
					ref={dialog}
					aria-labelledby="pickerHeading"
					onCancel={() => open(undefined)}
				>
					<header>
						<h2 id="pickerHeading">
							{tool === "Category" ? "Job type" : tool}
						</h2>
						<button type="button" aria-label="Close picker" onClick={close}>
							×
						</button>
					</header>
					{tool === "Location" && (
						<>
							<p>
								Only the helper you hire will see the exact spot, after guardian
								approval and payment.
							</p>
							<small>Authorized guardians can also see it for safety.</small>
							<LocationPicker
								initial={pin}
								apply={(point) => {
									locate(point);
									close();
								}}
							/>
						</>
					)}
					{tool === "Category" && (
						<>
							<label>
								Service
								<select
									value={skill}
									onChange={(e) => {
										const s = e.target.value as Skill;
										setSkill(s);
										setHour(10);
										setDraft(null);
										setMessage("");
									}}
								>
									{listing.services.map((s) => (
										<option value={s} key={s}>
											{catalog[s].label}
										</option>
									))}
								</select>
							</label>
							<p>Outdoors · {rule.equipment} only</p>
						</>
					)}
					{tool === "Pay" && (
						<>
							<label>
								Job price (USD)
								<input
									type="number"
									inputMode="decimal"
									min="0.01"
									max="1000"
									step="0.01"
									value={price}
									onChange={(e) => pay(e.target.value)}
								/>
							</label>
							<p>Flat price · Simulated prepayment</p>
						</>
					)}
					{tool === "Time" && (
						<>
							<label>
								Weekend date
								<input
									type="date"
									value={date}
									onChange={(e) => {
										setDate(e.target.value);
										setMessage("");
										setDraft(null);
									}}
								/>
							</label>
							<div className="wheels">
								<Wheel
									label="Day"
									values={days.map((_, i) => i)}
									format={(i) =>
										new Date(days[i] + "T12:00").toLocaleDateString("en-US", {
											weekday: "short",
											day: "numeric",
										})
									}
									value={Math.max(0, days.indexOf(date))}
									change={(i) => {
										setDate(days[i]);
										back();
									}}
								/>
								<Wheel
									label="Start hour"
									values={Array.from(
										{ length: rule.closes - rule.opens },
										(_, i) => rule.opens + i,
									)}
									value={hour}
									change={(n) => {
										setHour(n);
										setDraft(null);
										setMessage("");
									}}
								/>
								<Wheel
									label="Minutes"
									values={[15, 30, 45, 60]}
									value={estimate}
									change={setEstimate}
								/>
							</div>
							<p>
								Denver time · We reserve one full hour for the estimated work.
							</p>
						</>
					)}
					{tool && tool !== "Location" && (
						<button type="button" className="attach" onClick={close}>
							Done
						</button>
					)}
				</dialog>
			</div>
		</>
	);
}
