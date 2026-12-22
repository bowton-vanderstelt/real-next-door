import { z } from "zod";
export const health = z.object({
	status: z.literal("ok"),
	simulation: z.literal(true),
});
export const locks = [
	"LIVE_PAYMENTS_ENABLED",
	"PUBLIC_SIGNUP_ENABLED",
	"REAL_MINORS_ENABLED",
	"REAL_ADDRESSES_ENABLED",
] as const;
export function config(env: Record<string, string | undefined> = process.env) {
	const settings = z
		.object({
			APP_ENV: z.enum(["development", "demo", "test", "production"]),
			DATABASE_URL: z.url().regex(/^postgres(ql)?:\/\//),
			API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
		})
		.parse(env);
	for (const key of locks)
		if ((env[key] ?? "false") !== "false")
			throw Error("FEATURE_LOCKED_BY_DEPLOYMENT");
	return settings;
}
export function requireDemo(
	settings: ReturnType<typeof config>,
	action: string,
) {
	if (
		settings.APP_ENV === "production" ||
		!["tour", "reset", "storm", "advance", "role", "setup"].includes(action)
	)
		throw Error("FEATURE_LOCKED_BY_DEPLOYMENT");
}
export const errorCode = z.enum([
	"JOB_VERSION_CONFLICT",
	"TERMS_REVISION_STALE",
	"GUARDIAN_APPROVAL_REQUIRED",
	"GUARDIAN_CONSENT_REVOKED",
	"SELF_DEALING_NOT_ALLOWED",
	"WORKER_CAPACITY_EXCEEDED",
	"MONTHLY_CAP_EXCEEDED",
	"DISPATCH_OFFER_EXPIRED",
	"DISPATCH_ALREADY_ASSIGNED",
	"PAYMENT_ACTION_REQUIRED",
	"PAYMENT_NOT_FUNDED",
	"SERVICE_WINDOW_INVALID",
	"UNSAFE_WEATHER",
	"INSUFFICIENT_BALANCE",
	"FEATURE_LOCKED_BY_DEPLOYMENT",
	"DEMO_RESET_REFUSED",
	"AUTH_REQUIRED",
]);
export type ErrorCode = z.infer<typeof errorCode>;
export type Health = z.infer<typeof health>;
