// One-hour slots in America/Denver. Only low-risk daytime weekend tasks.
export const catalog = {
	leaves: {
		label: "Rake leaves",
		equipment: "Hand rake",
		minAge: 12,
		opens: 10,
		closes: 16,
	},
	water: {
		label: "Water plants",
		equipment: "Watering can",
		minAge: 12,
		opens: 9,
		closes: 15,
	},
	sweep: {
		label: "Sweep a path",
		equipment: "Broom",
		minAge: 15,
		opens: 10,
		closes: 16,
	},
} as const;
export type Skill = keyof typeof catalog;
export type Draft = {
	skill: Skill;
	date: string;
	hour: number;
	equipment: string;
	indoor: boolean;
};
export type Slot = { day: number; start: number; end: number };
export type Candidate = {
	active: boolean;
	consent: boolean;
	blocked: boolean;
	selfDealing: boolean;
	neighborhood: string;
	age: number;
	skills: Skill[];
	slots: Slot[];
	exceptions: string[];
	curfew: number;
	weeklyHours: number;
};
export function dayOf(date: string) {
	return new Date(`${date}T00:00:00Z`).getUTCDay();
}
export function nextSaturday(today: string) {
	const d = new Date(`${today}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + (6 - d.getUTCDay() || 7));
	return d.toISOString().slice(0, 10);
}
export function allowed(d: Draft, today: string) {
	const rule = catalog[d.skill];
	const date = new Date(`${d.date}T00:00:00Z`);
	return (
		Object.hasOwn(catalog, d.skill) &&
		d.indoor === false &&
		rule.equipment === d.equipment &&
		Number.isFinite(+date) &&
		date.toISOString().slice(0, 10) === d.date &&
		d.date > today &&
		[0, 6].includes(dayOf(d.date)) &&
		Number.isInteger(d.hour) &&
		d.hour >= rule.opens &&
		d.hour + 1 <= rule.closes
	);
}
export function eligible(c: Candidate, d: Draft, area: string, today: string) {
	return (
		allowed(d, today) &&
		c.active &&
		c.consent &&
		!c.blocked &&
		!c.selfDealing &&
		c.neighborhood === area &&
		Number.isInteger(c.age) &&
		c.age >= catalog[d.skill].minAge &&
		c.age <= 16 &&
		c.skills.includes(d.skill) &&
		c.weeklyHours >= 1 &&
		c.curfew >= d.hour + 1 &&
		!c.exceptions.includes(d.date) &&
		c.slots.some(
			(slot) =>
				slot.day === dayOf(d.date) &&
				slot.start <= d.hour &&
				slot.end >= d.hour + 1,
		)
	);
}
