export type Metric =
	"snowfall" | "rainfall" | "gust" | "minimumTemperature" | "snowDepth";
export type Rule = {
	metric: Metric;
	operator: "GT" | "GTE";
	threshold: number;
	hours: number;
	cooldown: number;
};
export type Reading = {
	start: number;
	end: number;
	value: number;
	station: string;
	revision: number;
	quality: string;
	type: string;
};
export const crosses = (value: number, rule: Rule) =>
	rule.operator === "GT" ? value > rule.threshold : value >= rule.threshold;
export function explain(rule: Rule) {
	return `${rule.metric} ${rule.operator === "GT" ? ">" : "≥"} ${rule.threshold} ${unit(rule.metric)} over ${rule.hours}h`;
}
export const unit = (metric: Metric) =>
	metric === "gust" ? "mph" : metric === "minimumTemperature" ? "°F" : "in";
// Sum decimal source values without accumulating binary floating point error.
function sum(values: number[]) {
	const parts = values
		.map((n) => String(n).split(/[eE]/))
		.map(([v, e]) => ({
			coefficient: BigInt(v.replace(".", "")),
			scale: (v.split(".")[1]?.length ?? 0) - Number(e ?? 0),
		}));
	const scale = Math.max(0, ...parts.map((p) => p.scale));
	const total = parts.reduce(
		(a, p) => a + p.coefficient * BigInt(10) ** BigInt(scale - p.scale),
		BigInt(0),
	);
	return Number(`${total}e-${scale}`);
}
export function aggregate(
	rows: Reading[],
	metric: Metric,
	from: number,
	to: number,
) {
	const latest = new Map<string, Reading>();
	for (const r of rows) {
		if (r.end <= from || r.end > to || r.start < from || r.start >= r.end)
			continue;
		const id = `${r.station}/${r.start}/${r.end}`;
		if ((latest.get(id)?.revision ?? 0) < r.revision) latest.set(id, r);
	}
	const intervals = [...latest.values()]
		.filter(
			(r) =>
				r.type === "OBSERVED" && r.quality === "OK" && Number.isFinite(r.value),
		)
		.sort((a, b) => a.end - b.end || b.start - a.start);
	if (new Set(intervals.map((i) => i.station)).size !== 1) return null;
	// Only extend a fully covered prefix. Overlapping cumulative totals never stack.
	const paths = new Map<number, Reading[]>([[from, []]]);
	for (const r of intervals) {
		const before = paths.get(r.start);
		if (before && !paths.has(r.end)) paths.set(r.end, [...before, r]);
	}
	const path = paths.get(to);
	if (!path?.length) return null;
	const values = path.map((r) => r.value);
	const value =
		metric === "gust"
			? Math.max(...values)
			: metric === "minimumTemperature"
				? Math.min(...values)
				: metric === "snowDepth"
					? values[values.length - 1]
					: sum(values);
	return {
		value,
		station: path[0].station,
		intervals: path.map(({ start, end, revision }) => ({
			start,
			end,
			revision,
		})),
	};
}
