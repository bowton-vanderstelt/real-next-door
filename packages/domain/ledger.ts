import { fee } from "./index.ts";
export type Movement =
	"capture" | "release" | "refund" | "settlement" | "withdrawal";
export function postings(
	kind: Movement,
	job: string | null,
	worker: string,
	cents: number,
	award = 0,
) {
	if (
		!Number.isSafeInteger(cents) ||
		cents <= 0 ||
		!Number.isSafeInteger(award) ||
		award < 0 ||
		award > cents
	)
		throw RangeError("Invalid cents");
	const payable = `WORKER_PAYABLE:${worker}`;
	const liability = `JOB_PAYMENT_LIABILITY:${job}`;
	if (kind === "capture")
		return { PROCESSOR_CLEARING: cents, [liability]: -cents };
	if (kind === "withdrawal")
		return { [payable]: cents, PROCESSOR_CLEARING: -cents };
	const gross = kind === "release" ? cents : kind === "refund" ? 0 : award;
	const commission = fee(gross);
	return {
		[liability]: cents,
		[payable]: commission - gross,
		PLATFORM_REVENUE: -commission,
		PENDING_REFUNDS: gross - cents,
	};
}
