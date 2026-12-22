"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { catalog, type Skill } from "../../../packages/domain/catalog";
import { type Listing, ScheduleForm } from "./board";
import { Composer, type Saved } from "./composer";
import { Finance, type FinancialView } from "./finance";
import { Home } from "./home";
import { Controls, Hub, type HubData, type Limits } from "./hub";
import { Jobs, type Work } from "./jobs";
import { type Calendar, Recurring } from "./recurring";
import { useLive } from "./tracker";

function Photos() {
	const d = useLive<{
		assets: { id: string; kind: string; mine: boolean; status: string }[];
	}>("/api/community");
	const photos = d?.assets.filter(
		(a) =>
			a.mine &&
			a.status === "approved" &&
			["profile", "service"].includes(a.kind),
	);
	return (
		<details>
			<summary>Approved photos</summary>
			{photos?.length ? (
				photos.map((a) => (
					<a key={a.id} href={`/api/media/${a.id}`}>
						View {a.kind} photo
					</a>
				))
			) : (
				<p>No approved photos yet. Add one in Neighborhood &amp; photos.</p>
			)}
		</details>
	);
}
type Profile = {
	recurring: Calendar | null;
	finance: FinancialView | null;
	id: string;
	role: string;
	enabled: boolean;
	roles: { role: string }[];
	memberships: { neighborhood: string; status: string }[];
	hub: HubData | null;
	children: (Limits & {
		child: string;
		alias: string;
		version: number;
		designated: boolean;
		others: string[];
		consent: boolean;
		weekly_hours: number;
		curfew_hour: number;
	})[];
	listing: Listing | null;
	work: Work | null;
	requests: { id: string; applicant: string; neighborhood: string }[];
	members: { user_id: string; neighborhood: string }[];
};
const roles = ["Worker", "Guardian", "Homeowner", "Admin"];
export function Identity({
	healthy,
	demo,
	apiPort,
}: {
	healthy: boolean;
	demo: boolean;
	apiPort: number;
}) {
	const [me, setMe] = useState<Profile | null>(null);
	const [code, setCode] = useState("");
	const [notice, setNotice] = useState("");
	const [busy, setBusy] = useState(false);
	const epoch = useRef(0);
	const [live, setLive] = useState(false);
	const refresh = useCallback(async () => {
		const request = ++epoch.current;
		const res = await fetch("/api/me", { cache: "no-store" });
		const profile = res.ok ? await res.json() : null;
		if (request === epoch.current) setMe(profile);
	}, []);
	useEffect(() => {
		const update = () => refresh().catch(() => setMe(null));
		update();
		window.addEventListener("focus", update);
		const timer = me?.role ? window.setInterval(update, 5000) : undefined;
		return () => {
			window.clearInterval(timer);
			window.removeEventListener("focus", update);
		};
	}, [refresh, me?.role]);
	const identity = `${me?.id}-${me?.role}`;
	useEffect(() => {
		if (!me?.enabled || !identity) return;
		const socket = io(
			location.hostname === "localhost"
				? `http://localhost:${apiPort}`
				: location.origin,
			{ transports: ["websocket"] },
		);
		const update = () => refresh().catch(() => setMe(null));
		socket.on("connect", () => {
			setLive(true);
			update();
		});
		socket.on("refresh", update);
		socket.on("revoked", () => {
			setLive(false);
			setMe(null);
			update();
		});
		socket.on("disconnect", () => {
			setLive(false);
			setMe(null);
			update();
		});
		return () => {
			socket.removeAllListeners();
			socket.disconnect();
			setLive(false);
		};
	}, [identity, me?.enabled, refresh, apiPort]);
	const [tab, choose] = useState(0),
		[group, show] = useState("Active");
	const [compose, setCompose] = useState<{
		skill?: Skill;
		name?: string;
		saved?: Saved;
	}>();
	const owner = me?.role === "HOMEOWNER",
		teen = me?.role === "WORKER",
		guardian = me?.role === "GUARDIAN",
		admin = me?.role === "ADMIN";
	const tabs = admin
		? ["Admin", "Profile"]
		: guardian
			? ["Approvals", "My Teen", "Inbox", "Profile"]
			: [owner ? "Home" : "Find Jobs", "My Jobs", "Inbox", "Profile"];
	const current = tabs[tab] ?? tabs[0];
	const profile = current === "Profile",
		inbox = current === "Inbox",
		my = current === "My Jobs",
		kids = current === "My Teen";
	function navigate(i: number, g = "Active") {
		setCompose(undefined);
		choose(i);
		show(g);
		setNotice("");
		window.scrollTo(0, 0);
	}
	function start(skill?: Skill, name?: string, saved?: Saved) {
		navigate(1);
		setCompose({ skill, name, saved });
	}
	const safety = (data: object) => post("safety", data);
	async function post(path: string, data: object) {
		setBusy(true);
		setNotice("");
		setCode("");
		try {
			const res = await fetch(`/api/${path}`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"Idempotency-Key": crypto.randomUUID(),
				},
				body: JSON.stringify(data),
			});
			const body = await res.json();
			if (
				res.ok &&
				["demo", "login", "logout", "role", "command", "safety"].includes(path)
			)
				window.dispatchEvent(new Event("authority-change"));
			if (!res.ok)
				setNotice(
					body.error === "INVALID_CODE"
						? "Invalid or expired code. Request a new code."
						: `Request declined. ${body.error}`,
				);
			else if (body.code) setCode(body.code);
			else if (body.status) setNotice(`Payment request · ${body.status}`);
			else if (path === "jobs")
				setNotice(
					body.withdrawn ? "Simulated withdrawal complete." : "Job updated.",
				);
			else if (path === "command" || path === "safety")
				setNotice("Changes saved.");
			if (res.ok && ["login", "demo", "logout", "role"].includes(path))
				navigate(0);
			if (
				res.ok &&
				path === "command" &&
				"action" in data &&
				data.action === "link"
			)
				navigate(1);
			await refresh();
			return res.ok;
		} catch {
			setMe(null);
			setNotice("Service unavailable. Reload to retry.");
			return false;
		} finally {
			setBusy(false);
		}
	}
	const send = (data: object) => post("command", data);
	return (
		<section className="account">
			<fieldset disabled={busy}>
				<header className="mast">
					<strong>🏡 BowTon Jobs</strong>
					{demo && <span>Demo</span>}
					{me && (
						<nav aria-label="Main">
							{tabs.map((t, i) => (
								<button
									type="button"
									key={t}
									aria-current={current === t ? "page" : undefined}
									onClick={() =>
										navigate(i, t === "Inbox" ? "Messages" : "Active")
									}
								>
									<svg
										aria-hidden="true"
										width="21"
										height="21"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										strokeWidth="1.85"
										strokeLinecap="round"
										strokeLinejoin="round"
									>
										<path
											d={
												t === "Profile"
													? "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21c0-8 16-8 16 0"
													: t === "Inbox"
														? "M3 4h18v13H9l-6 4z M8 9h8 M8 13h4"
														: i === 0
															? "M2 11 12 3l10 8M5 10v11h5v-7h4v7h5V10"
															: "M3 7h18v14H3zM9 7V4h6v3M3 12h18M11 12v2h2v-2"
											}
										/>
									</svg>
									{t}
								</button>
							))}
						</nav>
					)}
					{owner && (
						<button type="button" className="sun" onClick={() => start()}>
							+ Post a Job
						</button>
					)}
				</header>
				{!me && (
					<div className="welcome">
						<h1>Welcome to BowTon Jobs</h1>
						<p>Small jobs. Big opportunities.</p>
						<p>Use fictional accounts only. No real names or addresses.</p>
						{demo && (
							<button
								className="sun"
								type="button"
								onClick={() => post("demo", { role: "HOMEOWNER" })}
							>
								Explore the demo
							</button>
						)}
					</div>
				)}
				<p role="status">{notice}</p>
				{!me ? (
					<details open={!demo}>
						<summary>Sign in with a password</summary>
						<form
							onSubmit={(e) => {
								e.preventDefault();
								post(
									"login",
									Object.fromEntries(new FormData(e.currentTarget)),
								);
							}}
						>
							<label>
								Account ID
								<input required name="user" autoComplete="username" />
							</label>
							<label>
								Password
								<input
									required
									type="password"
									name="password"
									autoComplete="current-password"
								/>
							</label>
							<label>
								Role
								<select name="role">
									{roles.map((r) => (
										<option key={r} value={r.toUpperCase()}>
											{r === "Worker" ? "Helper" : r}
										</option>
									))}
								</select>
							</label>
							<button type="submit">Sign in</button>
						</form>
					</details>
				) : (
					<>
						<div key={identity}>
							{!compose && current !== "Home" && <h1>{current}</h1>}
							{profile && (
								<>
									{demo && (
										<>
											<h2>Preview as</h2>
											<div className="row">
												{roles.map((role) => (
													<button
														type="button"
														key={role === "Worker" ? "Helper" : role}
														aria-pressed={me?.role === role.toUpperCase()}
														onClick={() =>
															post("demo", { role: role.toUpperCase() })
														}
													>
														{role === "Worker" ? "Helper" : role}
													</button>
												))}
											</div>
										</>
									)}
									<p>
										{me.id} · {teen ? "Helper" : me.role.toLowerCase()}
									</p>
								</>
							)}
							<p className="connection" data-testid="live">
								{live ? "Live updates connected" : "Checking for updates"}
							</p>
							{current === "Admin" && (
								<>
									<h2>
										Service health · API {healthy ? "healthy" : "unavailable"}
									</h2>
									<Link href="/community">
										Moderation, photos & delivery logs
									</Link>
								</>
							)}
							{profile && (
								<div className="row">
									<Link href="/community">Neighborhood & photos</Link>
									<Link href="/weather">Weather alerts</Link>
								</div>
							)}
							{me.enabled && owner && me.listing && current === "Home" && (
								<Home
									listing={me.listing}
									work={me.work}
									start={start}
									jobs={() => navigate(1)}
								/>
							)}
							{my && !compose && (
								<>
									<div className="row filters">
										{[
											"Active",
											owner ? "Drafts" : "Upcoming",
											"Past",
											"Repeat & weather jobs",
										].map((g) => (
											<button
												key={g}
												type="button"
												aria-pressed={group === g}
												onClick={() => show(g)}
											>
												{g}
											</button>
										))}
									</div>
									{owner && (
										<button
											type="button"
											className="sun"
											onClick={() => start()}
										>
											+ Post a Job
										</button>
									)}
									{group === "Drafts" &&
										(!me.work?.drafts?.length ? (
											<p>No saved drafts yet.</p>
										) : (
											me.work.drafts.map((d) => (
												<article key={d.id}>
													{d.content.post.title ||
														catalog[d.content.draft.skill].label}{" "}
													· {d.content.draft.date}{" "}
													<button
														type="button"
														onClick={() => start(undefined, undefined, d)}
													>
														Resume draft
													</button>
												</article>
											))
										))}
								</>
							)}
							{compose && owner && me.enabled && me.listing && (
								<div className="board">
									<button type="button" onClick={() => navigate(1)}>
										Close composer
									</button>
									<Composer
										listing={me.listing}
										initial={compose.skill}
										preferred={compose.name}
										saved={compose.saved}
										publish={async (data) => {
											const ok = await post("jobs", data);
											if (ok) {
												const saving = "saveDraft" in data && data.saveDraft;
												navigate(1, saving ? "Drafts" : "Active");
												setNotice(saving ? "Draft saved." : "Job updated.");
											}
											return ok;
										}}
									/>
								</div>
							)}
							{inbox && (
								<div className="row filters">
									{["Messages", "Updates"].map((g) => (
										<button
											type="button"
											key={g}
											aria-pressed={g === group}
											onClick={() => show(g)}
										>
											{g}
										</button>
									))}
								</div>
							)}
							{!compose &&
								((my && group === "Repeat & weather jobs") ||
									(!owner && tab === 0)) &&
								me.recurring && (
									<Recurring
										demo={demo}
										key={me.id + me.role}
										data={me.recurring}
										role={me.role}
										saturday={me.listing?.saturday}
										send={async (data) => {
											await post("recurring", data);
										}}
									/>
								)}
							{(kids || profile || current === "Admin") && me.finance && (
								<Finance
									data={me.finance}
									demo={demo}
									admin={me.role === "ADMIN"}
									send={(data) => post("finance", data)}
								/>
							)}
							{(current === "Admin" || (inbox && group === "Updates")) &&
								me.hub && (
									<Hub
										data={me.hub}
										send={safety}
										admin={me.role === "ADMIN"}
									/>
								)}
							{profile && (
								<>
									{me.memberships.map((m) => (
										<p key={m.neighborhood}>
											{m.neighborhood} · {m.status}
										</p>
									))}
									{me.roles
										.filter((r) => r.role !== me.role)
										.map((r) => (
											<button
												type="button"
												key={r.role}
												onClick={() => post("role", r)}
											>
												Use {r.role} role
											</button>
										))}
								</>
							)}
							{!me.enabled ? (
								<p>Membership suspended</p>
							) : (
								<>
									{teen && profile && (
										<article>
											<Photos />
											<h2>Guardian invitation</h2>
											<button
												type="button"
												onClick={() => send({ action: "code" })}
											>
												Create link code
											</button>
											{code && (
												<p>
													Share with your guardian within 10 minutes.{" "}
													<strong data-testid="code">{code}</strong>
												</p>
											)}
										</article>
									)}
									{guardian && (kids || profile) && (
										<>
											{kids && (
												<>
													{me.children.map((c) => {
														const target = {
															child: c.child,
															version: c.version,
														};
														return (
															<article key={c.child}>
																<h2>{c.alias}</h2>
																<Controls child={c} send={safety} />
																<p>
																	{c.designated
																		? "Designated approver"
																		: "Linked guardian"}{" "}
																	·{" "}
																	{c.consent ? "Consent active" : "Consent off"}
																</p>
																{(c.designated || c.consent) && (
																	<button
																		type="button"
																		onClick={() =>
																			send({
																				...target,
																				action: "consent",
																				grant: !c.consent,
																			})
																		}
																	>
																		{c.consent
																			? "Revoke consent"
																			: "Grant consent"}
																	</button>
																)}
																{c.designated && (
																	<details>
																		<summary>Child policy</summary>
																		{c.others.map((guardian) => (
																			<p key={guardian}>
																				<button
																					type="button"
																					onClick={() =>
																						send({
																							...target,
																							action: "designate",
																							guardian,
																						})
																					}
																				>
																					Designate {guardian} and pause consent
																				</button>
																				<button
																					type="button"
																					onClick={() =>
																						send({
																							...target,
																							action: "unlink",
																							guardian,
																						})
																					}
																				>
																					Remove {guardian} and pause consent
																				</button>
																			</p>
																		))}
																		<form
																			key={c.version}
																			onSubmit={(e) => {
																				e.preventDefault();
																				const data = new FormData(
																					e.currentTarget,
																				);
																				send({
																					...target,
																					action: "policy",
																					curfewHour: Number(
																						data.get("curfew"),
																					),
																					weeklyHours: Number(
																						data.get("hours"),
																					),
																				});
																			}}
																		>
																			<label>
																				Weekly hours
																				<input
																					type="number"
																					name="hours"
																					required
																					min="0"
																					max="20"
																					defaultValue={c.weekly_hours}
																				/>
																			</label>
																			<label>
																				Finish work by
																				<select
																					name="curfew"
																					defaultValue={c.curfew_hour}
																				>
																					{[0, 1, 2, 3, 4, 5, 6, 7, 8].map(
																						(i) => (
																							<option
																								key={12 + i}
																								value={12 + i}
																							>
																								{12 + i}:00
																							</option>
																						),
																					)}
																				</select>
																			</label>
																			<button type="submit">Save policy</button>
																		</form>
																		<button
																			type="button"
																			onClick={() =>
																				send({
																					...target,
																					action: "unlink",
																					guardian: me.id,
																				})
																			}
																		>
																			Unlink child
																		</button>
																	</details>
																)}
															</article>
														);
													})}
												</>
											)}
											{profile && (
												<details open={!me.children.length}>
													<summary>Link a fictional child</summary>
													<form
														onSubmit={(e) => {
															e.preventDefault();
															send({
																action: "link",
																child: new FormData(e.currentTarget).get(
																	"child",
																),
																confirmed: true,
																code: new FormData(e.currentTarget).get("code"),
															});
														}}
													>
														<label>
															Fictional child account
															<input
																required
																name="child"
																defaultValue="demo-WORKER"
																maxLength={64}
															/>
														</label>
														<label>
															Link code
															<input
																name="code"
																inputMode="numeric"
																pattern="[0-9]{8}"
																required
															/>
														</label>
														<label>
															<input required type="checkbox" /> I confirm I am
															linking the fictional child listed above.
														</label>
														<button type="submit">Link child</button>
													</form>
												</details>
											)}
										</>
									)}
									{!compose &&
										(current === "Admin" ||
											current === "Approvals" ||
											kids ||
											current === "Find Jobs" ||
											(teen && profile) ||
											(inbox && group === "Messages") ||
											(my && ["Active", "Past", "Upcoming"].includes(group))) &&
										me.work && (
											<Jobs
												view={my || inbox ? group : current}
												work={me.work}
												safety={safety}
												text={!!me.hub?.freeText}
												demo={demo}
												send={(data) => post("jobs", data)}
											/>
										)}
									{profile && teen && me.listing && (
										<ScheduleForm
											listing={me.listing}
											send={send}
											key={me.listing.schedule?.revision}
										/>
									)}
									{current === "Admin" ? (
										<>
											<h2>Verification requests</h2>
											{me.requests.map((r) => (
												<article key={r.id}>
													{r.applicant} · {r.neighborhood}
													{["Approve", "Reject"].map((label) => (
														<button
															type="button"
															key={label}
															onClick={() =>
																send({
																	action: "review",
																	request: r.id,
																	approve: label === "Approve",
																})
															}
														>
															{label}
														</button>
													))}
												</article>
											))}
											<h2>Active memberships</h2>
											{me.members.map((m) => (
												<article key={m.user_id + m.neighborhood}>
													{m.user_id} · {m.neighborhood}{" "}
													<button
														type="button"
														onClick={() =>
															send({
																action: "suspend",
																user: m.user_id,
																neighborhood: m.neighborhood,
															})
														}
													>
														Suspend
													</button>
												</article>
											))}
										</>
									) : (
										profile &&
										!admin &&
										!me.memberships.some(
											(m) => m.neighborhood === "Maple Grove Demo",
										) && (
											<details>
												<summary>Neighborhood verification</summary>
												<button
													type="button"
													onClick={() =>
														send({ action: "verify", point: "east" })
													}
												>
													Request Maple Grove Demo access
												</button>
											</details>
										)
									)}
								</>
							)}
							{profile && (
								<div className="row">
									<button
										type="button"
										onClick={() => post("logout", { all: false })}
									>
										Sign out
									</button>
									<button
										type="button"
										onClick={() => post("logout", { all: true })}
									>
										Sign out everywhere
									</button>
								</div>
							)}
						</div>
					</>
				)}
			</fieldset>
		</section>
	);
}
