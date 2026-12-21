export interface Provider<I, O> {
	simulate(input: I): Promise<O>;
}
export type PaymentProvider = Provider<{ cents: number }, "simulated">;
export type WeatherProvider = Provider<Date, { snowMm: number }>;
export type NotificationProvider = Provider<string, boolean>;
export type StorageProvider = Provider<Uint8Array, string>;
export const mocks: {
	payment: PaymentProvider;
	weather: WeatherProvider;
	notification: NotificationProvider;
	storage: StorageProvider;
} = {
	payment: {
		async simulate() {
			return "simulated";
		},
	},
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
