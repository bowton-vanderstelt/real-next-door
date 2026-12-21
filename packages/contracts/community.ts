import { z } from "zod";
export const posts = [
	"Weekend cleanup planned",
	"Garden care day",
	"Thank you for helping",
	"Outdoor work postponed",
] as const;
export const replies = [
	"Count me in",
	"Thanks for sharing",
	"Great work",
	"Stay safe",
] as const;
export const reactions = ["Helpful", "Celebrate", "Thanks"] as const;
const skill = z.enum(["leaves", "water", "sweep"]);
export const filters = z.strictObject({
	query: z.string().trim().max(64).default(""),
	skill: skill.or(z.literal("")).default(""),
	kind: z
		.enum([
			"",
			"showcase",
			"recommendation",
			"update",
			"worker",
			"service",
			"faves",
		])
		.default(""),
});
export type Filters = z.infer<typeof filters>;
const id = z.uuid();
const worker = z.string().length(64);
export const communityCommand = z.discriminatedUnion("action", [
	z.strictObject({
		action: z.literal("feature"),
		name: z.enum(["feed", "faves", "search", "sms"]),
		enabled: z.boolean(),
	}),
	z.strictObject({
		action: z.literal("subscribe"),
		channel: z.enum(["push", "email", "sms"]),
		enabled: z.boolean(),
	}),
	z.strictObject({ action: z.literal("testAlert") }),
	z.strictObject({ action: z.literal("saveSearch"), filters }),
	z.strictObject({ action: z.literal("forget"), id }),
	z.strictObject({ action: z.literal("fave"), worker, enabled: z.boolean() }),
	z.strictObject({ action: z.literal("showcase"), skill }),
	z.strictObject({ action: z.literal("recommendation"), worker, skill }),
	z.strictObject({ action: z.literal("update"), body: z.enum(posts) }),
	z.strictObject({ action: z.literal("comment"), id, body: z.enum(replies) }),
	z.strictObject({
		action: z.literal("react"),
		id,
		reaction: z.enum(reactions).nullable(),
	}),
	z.strictObject({ action: z.literal("report"), id }),
	z.strictObject({ action: z.literal("blockAuthor"), id }),
	z.strictObject({ action: z.literal("resolve"), id, hide: z.boolean() }),
	z.strictObject({
		action: z.literal("upload"),
		kind: z.enum(["service", "profile", "feed", "proof"]),
		id: id.optional(),
		skill: skill.optional(),
		mime: z.enum(["image/jpeg", "image/png"]),
		image: z.string().max(700000),
	}),
	z.strictObject({
		action: z.literal("reviewMedia"),
		id,
		approve: z.boolean(),
	}),
]);
export type CommunityCommand = z.infer<typeof communityCommand>;
