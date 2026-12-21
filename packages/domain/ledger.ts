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
	const payable = `worker:${worker}`;
	const liability = `job:${job}`;
	if (kind === "capture") return { clearing: cents, [liability]: -cents };
	if (kind === "withdrawal") return { [payable]: cents, clearing: -cents };
	const gross = kind === "release" ? cents : kind === "refund" ? 0 : award;
	const commission = fee(gross);
	return {
		[liability]: cents,
		[payable]: commission - gross,
		revenue: -commission,
		refund: gross - cents,
	};
}
