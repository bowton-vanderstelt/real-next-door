import { hourMs } from "../domain/recurrence.ts";
export type Scenario =
	| "exact"
	| "continuous"
	| "missing"
	| "correctDown"
	| "correctUp"
	| "correctPeak"
	| "dry"
	| "next";
export const recommendationSources = [
	{ name: "NWS", automatic: false, reason: "Station coverage unverified" },
	{ name: "Open-Meteo", automatic: false, reason: "Modeled values" },
] as const;
// The same scenario and anchor always identify the same source intervals.
export function storm(anchor: number, scenario: Scenario) {
	const end = {
		exact: 12,
		continuous: 30,
		missing: 12,
		correctDown: 12,
		correctUp: 12,
		correctPeak: 30,
		dry: 36,
		next: 48,
	}[scenario];
	const samples = [];
	for (let i = 1; i <= end; i++) {
		if (scenario === "missing" && i === 12) continue;
		const correction =
			scenario === "correctPeak"
				? i === 30
				: i === 12 && scenario.startsWith("correct");
		samples.push({
			start: anchor + (i - 1) * hourMs,
			end: anchor + i * hourMs,
			value: correction
				? scenario === "correctDown"
					? 0
					: 1
				: i > 30 && i <= 36
					? 0
					: 0.25,
			revision: correction ? (scenario === "correctDown" ? 2 : 3) : 1,
		});
	}
	return { samples, end: anchor + end * hourMs };
}
