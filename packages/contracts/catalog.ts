import { z } from "zod";
import { catalog } from "../domain/catalog";
const skill = z.enum(
	Object.keys(catalog) as [keyof typeof catalog, ...(keyof typeof catalog)[]],
);
export const draft = z.strictObject({
	skill,
	date: z.iso.date(),
	hour: z.number().int(),
	equipment: z.string().max(32),
	indoor: z.literal(false),
});
const slot = z
	.strictObject({
		day: z.union([z.literal(6), z.literal(0)]),
		start: z.number().int().min(9),
		end: z.number().int().max(16),
	})
	.refine((s) => s.start < s.end);
export const schedule = z
	.strictObject({
		action: z.literal("schedule"),
		revision: z.number().int().nonnegative(),
		skills: z.array(skill).max(3),
		slots: z.array(slot).max(2),
		exceptions: z.array(z.iso.date()).max(30),
	})
	.refine(
		(s) =>
			new Set(s.skills).size === s.skills.length &&
			new Set(s.slots.map((x) => x.day)).size === s.slots.length &&
			new Set(s.exceptions).size === s.exceptions.length,
	);
export type Schedule = z.infer<typeof schedule>;
