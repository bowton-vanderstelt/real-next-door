import { defineConfig } from "@playwright/test";
export default defineConfig({
	testDir: "e2e",
	workers: 1,
	use: {
		baseURL: "http://localhost:3000",
		launchOptions: { executablePath: process.env.CHROMIUM_PATH },
	},
	webServer: {
		command: "VISIT_TEST_DAYTIME=true pnpm run dev",
		url: "http://localhost:3000",
		reuseExistingServer: !process.env.CI,
		timeout: 120000,
	},
});
