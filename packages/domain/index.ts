export function fee(n: number) {
	if (!Number.isSafeInteger(n + 5) || !Number.isSafeInteger(n) || n < 0)
		throw RangeError("invalid gross cents");
	return Math.floor((n + 5) / 10);
}
export enum State {
	Posted = "Posted",
	Requested = "Requested",
	Review = "Guardian review",
	Negotiating = "Negotiating",
	Awaiting = "Awaiting payment",
	Scheduled = "Scheduled",
	Working = "Working",
	Confirm = "Confirm completion",
	Disputed = "Disputed",
	Paid = "Paid",
	Refunded = "Refunded",
	Canceled = "Canceled",
}
const S = State;
const cancel = { cancel: S.Canceled, cancelFunded: S.Refunded };
export const transitions = {
	[S.Posted]: { invite: S.Requested, cancel: S.Canceled },
	[S.Requested]: { accept: S.Review, decline: S.Posted, cancel: S.Canceled },
	[S.Review]: { allow: S.Negotiating, decline: S.Posted, cancel: S.Canceled },
	[S.Negotiating]: {
		offer: S.Negotiating,
		agree: S.Awaiting,
		agreeFunded: S.Scheduled,
		restore: S.Scheduled,
		...cancel,
	},
	[S.Awaiting]: { pay: S.Scheduled, offer: S.Negotiating, cancel: S.Canceled },
	[S.Scheduled]: {
		start: S.Working,
		reschedule: S.Negotiating,
		cancel: S.Refunded,
	},
	[S.Working]: { finish: S.Confirm, dispute: S.Disputed },
	[S.Confirm]: { release: S.Paid, dispute: S.Disputed },
	[S.Disputed]: { award: S.Paid, refund: S.Refunded },
	[S.Paid]: {},
	[S.Refunded]: {},
	[S.Canceled]: {},
} satisfies Record<State, Record<string, State>>;
