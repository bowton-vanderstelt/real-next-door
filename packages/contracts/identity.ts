import { z } from "zod";
const id = z.string().min(1).max(64);
export const role = z.enum(["ADMIN", "GUARDIAN", "WORKER", "HOMEOWNER"]);
export const login = z.strictObject({
	user: id,
	password: z.string().min(1).max(128),
	role,
});
const child = { child: id, version: z.number().int().nonnegative() };
export const command = z.discriminatedUnion("action", [
	z.strictObject({ action: z.literal("code") }),
	z.strictObject({
		action: z.literal("link"),
		child: id,
		code: z.string().regex(/^\d{8}$/),
		confirmed: z.literal(true),
	}),
	z.strictObject({
		action: z.literal("consent"),
		...child,
		grant: z.boolean(),
	}),
	z.strictObject({
		action: z.literal("policy"),
		...child,
		weeklyHours: z.number().int().min(0).max(20),
		curfewHour: z.number().int().min(12).max(20),
	}),
	z.strictObject({ action: z.literal("designate"), ...child, guardian: id }),
	z.strictObject({ action: z.literal("unlink"), ...child, guardian: id }),
	z.strictObject({
		action: z.literal("verify"),
		point: z.enum(["west", "east"]),
	}),
	z.strictObject({
		action: z.literal("review"),
		request: z.uuid(),
		approve: z.boolean(),
	}),
	z.strictObject({ action: z.literal("suspend"), user: id, neighborhood: id }),
]);
export type Command = z.infer<typeof command>;
