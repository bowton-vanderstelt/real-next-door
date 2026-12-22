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
export function Composer({
	listing,
	publish,
}: {
	listing: Listing;
	publish: (data: object) => Promise<boolean>;
}) {
	const [skill, setSkill] = useState<Skill>(listing.services[0]);
	const [date, setDate] = useState(listing.saturday),
		[hour, setHour] = useState(10),
		[estimate, setEstimate] = useState(60);
	const [title, name] = useState(""),
		[description, describe] = useState(""),
		[price, pay] = useState("50");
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
			body: JSON.stringify(draft),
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
	}, [draft, listing]);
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
	const shown = draft ? matches : listing.workers;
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
	return (
		<>
			<div className="postBox">
				<header>
					<div className="byline">
						<b className="avatar">H</b>
						<div>
							<b>Homeowner</b>
							<small>{listing.neighborhood} · Neighbors only</small>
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
								<small>{pin ? "Private pin attached" : "Area only"}</small>
							)}
						</button>
					))}
				</div>
				<div className="postTools">
					{(Object.keys(paths) as Tool[]).map((k) => (
						<button
							key={k}
							type="button"
							aria-label={k}
							onClick={() => open(k)}
						>
							<Icon name={k} />
							{k}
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
						Preview matches
					</button>
					<button
						type="button"
						className="attach"
						disabled={!valid || !!message}
						onClick={async () => {
							const ok = await publish({
								action: "post",
								draft: request,
								cents,
								post: { title, description, pin, estimate },
							});
							feedbackText(
								ok
									? `Posted to ${listing.neighborhood}`
									: "Could not publish. Check your service, date and pay.",
							);
							if (ok) {
								name("");
								describe("");
								locate(undefined);
								setDraft(null);
								setMessage("");
							}
						}}
					>
						Post job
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
						<h3 id="pickerHeading">{tool}</h3>
						<button type="button" aria-label="Close picker" onClick={close}>
							×
						</button>
					</header>
					{tool === "Location" && (
						<LocationPicker
							initial={pin}
							apply={(point) => {
								locate(point);
								close();
							}}
						/>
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
			<article aria-live="polite">
				<h3>{draft ? "My draft" : "Sample request"}</h3>
				<p>
					{draft ? labels.Category : catalog[listing.services[0]].label} ·{" "}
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
			</article>
		</>
	);
}
