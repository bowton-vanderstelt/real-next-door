import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const width of [375, 1280])
	test(`health and accessibility ${width}`, async ({ page }) => {
		await page.setViewportSize({ width, height: 800 });
		await page.goto("/");
		expect(
			(await page.request.get("http://localhost:4000/health")).ok(),
		).toBeTruthy();
		await expect(
			page.getByRole("heading", { name: "Welcome to BowTon Jobs" }),
		).toBeVisible();
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
	});
