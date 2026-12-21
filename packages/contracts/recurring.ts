import { z } from "zod";
const ref = { id: z.uuid(), revision: z.int().positive() };
const fields = {
	weather: z
		.strictObject({
			metric: z.enum([
				"snowfall",
				"rainfall",
				"gust",
				"minimumTemperature",
				"snowDepth",
			]),
			operator: z.enum(["GT", "GTE"]),
			threshold: z.number().positive().max(1000),
			hours: z.int().min(1).max(12),
			cooldown: z.int().min(0).max(720),
		})
		.optional(),
	primary: z.string().length(64),
	backup: z.string().length(64).nullable(),
	broadcast: z.boolean(),
	skill: z.enum(["leaves", "water", "sweep"]),
	first: z.iso.date(),
	last: z.iso.date(),
	hour: z.int().min(9).max(15),
	cadence: z.enum(["weekly", "alternating", "monthly"]),
	cents: z.int().min(1).max(100000),
	cap: z.int().min(0).max(10000000),
	exceptions: z.array(z.iso.date()).max(40).default([]),
	requireAction: z.boolean().default(false),
};
export const recurring = z.discriminatedUnion("action", [
	z.strictObject({
		action: z.literal("storm"),
		scenario: z.enum([
			"exact",
			"continuous",
			"missing",
			"correctDown",
			"correctUp",
			"correctPeak",
			"dry",
			"next",
			"danger",
			"safe",
		]),
		metric: z
			.enum(["snowfall", "rainfall", "gust", "minimumTemperature", "snowDepth"])
			.default("snowfall"),
	}),
	z.strictObject({
		action: z.literal("trigger"),
		...ref,
		confirmed: z.boolean(),
	}),
	z.strictObject({ action: z.literal("create"), ...fields }),
	z.strictObject({ action: z.literal("edit"), ...ref, ...fields }),
	z.strictObject({
		action: z.literal("approve"),
		...ref,
		candidate: z.string().length(64),
	}),
	z.strictObject({
		action: z.enum(["pause", "resume", "skip", "cancel"]),
		...ref,
	}),
	z.strictObject({
		action: z.enum(["authorize", "accept", "decline"]),
		offer: z.uuid(),
	}),
	z.strictObject({ action: z.literal("backupFixture") }),
]);
export type Recurring = z.infer<typeof recurring>;
