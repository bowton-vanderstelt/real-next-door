export type Operation = {
	id: string;
	kind: "capture" | "refund" | "transfer" | "payout";
	cents: number;
};
export type Outcome = {
	success: boolean;
	cents: number;
	processorFee?: number;
};
export interface PaymentProvider {
	execute(operation: Operation): Promise<Outcome>;
}
export class MockPaymentProvider implements PaymentProvider {
	async execute({ cents }: Operation) {
		return { success: true, cents };
	}
}
export class StripeProvider implements PaymentProvider {
	async execute(_operation: Operation): Promise<never> {
		throw Error("FEATURE_LOCKED_BY_DEPLOYMENT");
	}
}
