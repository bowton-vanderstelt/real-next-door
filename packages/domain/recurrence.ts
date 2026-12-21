export const zone = "America/Denver";
const fmt = new Intl.DateTimeFormat("sv-SE", {
	timeZone: zone,
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
});
export const local = (time: Date) => fmt.format(time).replace(" ", "T");
export const hourMs = 3600000;
export function addDays(day: string, count: number) {
	const d = new Date(`${day}T00:00Z`);
	d.setUTCDate(d.getUTCDate() + count);
	return d.toISOString().slice(0, 10);
}
// Denver's two contemporary offsets, ordered from the first instant of a fold.
export function instant(day: string, hour: number, minute = 0) {
	let wall = Date.parse(`${day}T00:00Z`) + hour * hourMs + minute * 60000;
	for (let step = 0; step <= 60; step++, wall += 60000) {
		for (const offset of [6, 7]) {
			const candidate = new Date(wall + offset * hourMs);
			if (local(candidate) === new Date(wall).toISOString().slice(0, 16))
				return candidate;
		}
	}
	throw Error("Invalid Denver time");
}
export function visits(
	first: string,
	last: string,
	cadence: "weekly" | "alternating" | "monthly",
) {
	const result: string[] = [];
	for (
		let day = first;
		day <= last;
		day = addDays(
			day,
			cadence === "weekly" ? 7 : cadence === "alternating" ? 14 : 1,
		)
	) {
		if (cadence !== "monthly" || day.slice(8) === first.slice(8))
			result.push(day);
	}
	return result;
}
export type Hours = {
	quiet_start: number;
	quiet_end: number;
	curfew_hour: number;
};
export function nextWindow(now: Date, h: Hours) {
	const today = local(now).slice(0, 10);
	for (let i = 0; i < 8; i++) {
		const day = addDays(today, i);
		const weekend = [6, 0].includes(new Date(day).getUTCDay());
		const start = instant(day, Math.max(weekend ? 9 : 16, h.quiet_end));
		const end = instant(
			day,
			Math.min(h.curfew_hour, h.quiet_start, weekend ? 16 : 18),
		);
		if (+end > Math.max(+start, +now))
			return { start: new Date(Math.max(+now, +start)), end };
	}
	return null;
}
export function actionableDeadline(
	now: Date,
	h: Hours,
	cutoff: Date,
	work: boolean,
) {
	let left = 2 * hourMs;
	let cursor = now;
	for (let i = 0; i < 10 && cursor < cutoff; i++) {
		const day = local(cursor).slice(0, 10);
		const window = work
			? nextWindow(cursor, h)
			: {
					start: new Date(Math.max(+cursor, +instant(day, h.quiet_end))),
					end: instant(day, h.quiet_start),
				};
		if (!window) break;
		const span = Math.max(0, +window.end - +window.start);
		if (span >= left) return new Date(Math.min(+window.start + left, +cutoff));
		left -= span;
		cursor = instant(addDays(local(window.end).slice(0, 10), 1), 0);
	}
	return cutoff;
}
