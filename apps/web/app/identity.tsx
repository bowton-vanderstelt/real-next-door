"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { Board, type Listing } from "./board";
import { Finance, type FinancialView } from "./finance";
import { Controls, Hub, type HubData, type Limits } from "./hub";
import { Jobs, type Work } from "./jobs";
import { type Calendar, Recurring } from "./recurring";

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
	demo,
	apiPort,
}: {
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
			<h1>Neighborhood access</h1>
			<p>Use fictional accounts only. No real names or addresses.</p>
			<fieldset disabled={busy}>
				{demo && (
					<>
						<h2>Explore a demo role</h2>
						<div className="row">
							{roles.map((role) => (
								<button
									type="button"
									key={role}
									aria-pressed={me?.role === role.toUpperCase()}
									onClick={() => post("demo", { role: role.toUpperCase() })}
								>
									{role}
								</button>
							))}
						</div>
					</>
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
											{r}
										</option>
									))}
								</select>
							</label>
							<button type="submit">Sign in</button>
						</form>
					</details>
				) : (
					<>
						<h2>
							{me.id} · {me.role}
						</h2>
						<p data-testid="live">
							{live ? "Live updates connected" : "Checking for updates"}
						</p>
						{me.recurring && (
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
						{me.finance && (
							<Finance
								data={me.finance}
								demo={demo}
								admin={me.role === "ADMIN"}
								send={(data) => post("finance", data)}
							/>
						)}
						{me.hub && (
							<Hub data={me.hub} send={safety} admin={me.role === "ADMIN"} />
						)}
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
						{!me.enabled ? (
							<p>Membership suspended</p>
						) : (
							<>
								{me.role === "WORKER" && (
									<article>
										<h3>Guardian invitation</h3>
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
								{me.role === "GUARDIAN" && (
									<>
										<h2>Guardian hub</h2>
										{me.children.map((c) => {
											const target = { child: c.child, version: c.version };
											return (
												<article key={c.child}>
													<h3>{c.alias}</h3>
													<Controls child={c} send={safety} />
													<p>
														{c.designated
															? "Designated approver"
															: "Linked guardian"}{" "}
														· {c.consent ? "Consent active" : "Consent off"}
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
															{c.consent ? "Revoke consent" : "Grant consent"}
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
																	const data = new FormData(e.currentTarget);
																	send({
																		...target,
																		action: "policy",
																		curfewHour: Number(data.get("curfew")),
																		weeklyHours: Number(data.get("hours")),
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
																	Curfew hour (Denver, 24-hour clock)
																	<input
																		type="number"
																		name="curfew"
																		required
																		min="12"
																		max="20"
																		defaultValue={c.curfew_hour}
																	/>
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
										<details open={!me.children.length}>
											<summary>Link a fictional child</summary>
											<form
												onSubmit={(e) => {
													e.preventDefault();
													send({
														action: "link",
														child: new FormData(e.currentTarget).get("child"),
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
									</>
								)}
								{me.work && (
									<Jobs
										work={me.work}
										safety={safety}
										text={!!me.hub?.freeText}
										demo={demo}
										send={(data) => post("jobs", data)}
									/>
								)}
								{me.listing && (
									<Board
										key={me.id + me.role}
										listing={me.listing}
										publish={(data) => post("jobs", data)}
										owner={me.role === "HOMEOWNER"}
										send={send}
									/>
								)}
								{me.role === "ADMIN" ? (
									<>
										<h3>Verification requests</h3>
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
										<h3>Active memberships</h3>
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
					</>
				)}
			</fieldset>
		</section>
	);
}
