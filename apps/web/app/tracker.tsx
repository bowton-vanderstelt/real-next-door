"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { explain, type Rule } from "../../../packages/domain/weather";

type Forecast = {
	area: string;
	dangerous: boolean;
	episodes: {
		id: string;
		metric: string;
		started_at: string;
		ended_at: string | null;
		covered: boolean;
	}[];
	rules: {
		subscription: string;
		rule: Rule;
		value: number | null;
		outcome: string;
	}[];
	observations: {
		metric: string;
		value: string;
		unit: string;
		interval_end: string;
		quality_status: string;
		role: string;
		revision: number;
		measurement_type: string;
	}[];
};
const localTime = (at: string) =>
	new Date(at).toLocaleString("en-US", { timeZone: "America/Denver" });
export function useLive<T>(url: string, revision = 0) {
	const [state, set] = useState<{ key: string; data: T | null }>();
	useEffect(() => {
		let current = revision;
		async function load() {
			const n = ++current;
			const data = await fetch(url, { cache: "no-store" })
				.then((r) => (r.ok ? r.json() : null))
				.catch(() => null);
			if (n === current) set({ key: url, data });
		}
		load();
		const t = setInterval(load, 5000);
		window.addEventListener("focus", load);
		function invalidate() {
			set(undefined);
			void load();
		}
		window.addEventListener("authority-change", invalidate);
		return () => {
			current++;
			clearInterval(t);
			window.removeEventListener("focus", load);
			window.removeEventListener("authority-change", invalidate);
		};
	}, [url, revision]);
	return state?.key === url ? state.data : undefined;
}
export function Tracker({ full = false }: { full?: boolean }) {
	const d = useLive<Forecast>("/api/weather");
	if (!d)
		return (
			<p>
				{d === null
					? "Sign in with an active neighborhood membership."
					: "Checking observations…"}
			</p>
		);
	return (
		<section className="tracker">
			<h2>{d.area.replace(" Demo", "")} · Weather</h2>
			<p>
				{d.dangerous
					? "Hazard alert · work paused"
					: "No active work restriction"}
			</p>
			{d.episodes.length === 0 && <p>Waiting for observations</p>}
			{d.episodes.slice(0, full ? 8 : 1).map((e) => (
				<article key={e.id}>
					<b>
						{e.ended_at ? "Recent" : "Active"} · {e.metric}
					</b>
					<p>Started {localTime(e.started_at)} MT</p>
					{e.covered
						? "12h coverage verified"
						: "Incomplete coverage · homeowner confirmation required"}
				</article>
			))}
			{d.rules.map((r) => (
				<article key={r.subscription}>
					<b>{explain(r.rule)}</b>
					<p>
						{r.outcome} ·{" "}
						{r.value == null ? "Homeowner confirmation applies" : r.value}
					</p>
					{r.value != null && r.rule.threshold > 0 && (
						<progress
							aria-label={explain(r.rule)}
							max={r.rule.threshold}
							value={Math.max(0, Math.min(r.value, r.rule.threshold))}
						/>
					)}
				</article>
			))}
			{d.observations.slice(0, full ? 24 : 1).map((o) => (
				<p key={[o.interval_end, o.role, o.metric].join()}>
					{o.metric} · {o.value} {o.unit} · {o.quality_status}
					<br />
					<small>
						{o.role} · {o.measurement_type} · r{o.revision} ·{" "}
						{localTime(o.interval_end)} MT
					</small>
				</p>
			))}
			{!full && <Link href="/weather">View weather alerts</Link>}
		</section>
	);
}
