import { z } from "zod";
import { draft } from "./catalog";

const cents = z.number().int().min(1).max(100000);
const ref = {
	id: z.uuid(),
	version: z.number().int().positive(),
	revision: z.number().int().nonnegative(),
};
export const replies = [
	"Ready to help",
	"Please check the offer",
	"I need guardian help",
	"Work is complete",
] as const;
export const concerns = [
	"Unwanted contact",
	"Personal information",
	"Unsafe work",
	"Pressure or threats",
	"Other concern",
] as const;
export const jobCommand = z.discriminatedUnion("action", [
	z.strictObject({
		action: z.literal("interest"),
		...ref,
	}),
	z.strictObject({
		action: z.literal("report"),
		...ref,
		reason: z.enum(concerns).optional(),
	}),
	z.strictObject({
		action: z.literal("post"),
		inviteAlias: z.string().min(1).max(100).optional(),
		saveDraft: z.boolean().optional(),
		draftId: z.uuid().optional(),
		draft,
		cents,
		post: z
			.strictObject({
				title: z.string().trim().max(80),
				description: z.string().trim().max(600),
				estimate: z.union([
					z.literal(15),
					z.literal(30),
					z.literal(45),
					z.literal(60),
				]),
				pin: z
					.strictObject({
						x: z.int().min(0).max(1000),
						y: z.int().min(0).max(1000),
					})
					.optional(),
			})
			.optional(),
	}),
	z.strictObject({ action: z.literal("withdraw"), child: z.string().max(64) }),
	z.strictObject({
		action: z.literal("invite"),
		...ref,
		candidate: z.string().length(64),
	}),
	z.strictObject({
		action: z.literal("offer"),
		...ref,
		cents,
		date: z.iso.date(),
		hour: z.number().int(),
	}),
	z.strictObject({
		action: z.literal("message"),
		...ref,
		preset: z.enum(replies),
	}),
	z.strictObject({
		action: z.literal("reviewJob"),
		...ref,
		stars: z.number().int().min(1).max(5),
		preset: z.enum(["Great work", "Thanks", "Needs improvement"]),
	}),
	z.strictObject({
		action: z.literal("settle"),
		...ref,
		award: z.number().int().min(0).max(100000),
		reason: z.enum(["Partial work", "Completed", "Unfulfilled"]),
	}),
	z.strictObject({
		action: z.literal("moderate"),
		...ref,
		report: z.uuid(),
		hide: z.boolean(),
	}),
	z.strictObject({
		action: z.enum([
			"accept",
			"decline",
			"allow",
			"agree",
			"pay",
			"start",
			"simulateStart",
			"finish",
			"release",
			"cancel",
			"dispute",
			"block",
		]),
		...ref,
	}),
]);
export type JobCommand = z.infer<typeof jobCommand>;
