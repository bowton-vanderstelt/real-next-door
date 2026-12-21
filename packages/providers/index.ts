import { MockPaymentProvider, type PaymentProvider } from "./payments.ts";
export {
	type PaymentProvider,
	MockPaymentProvider,
	StripeProvider,
} from "./payments.ts";
export interface Provider<I, O> {
	simulate(input: I): Promise<O>;
}
export type WeatherProvider = Provider<Date, { snowMm: number }>;
export type NotificationProvider = Provider<string, boolean>;
export type StorageProvider = Provider<Uint8Array, string>;
export const mocks: {
	payment: PaymentProvider;
	weather: WeatherProvider;
	notification: NotificationProvider;
	storage: StorageProvider;
} = {
	payment: new MockPaymentProvider(),
	weather: {
		async simulate() {
			return { snowMm: 0 };
		},
	},
	notification: {
		async simulate() {
			return true;
		},
	},
	storage: {
		async simulate() {
			return "mock://fixture";
		},
	},
};
