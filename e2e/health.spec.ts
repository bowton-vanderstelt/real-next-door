import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
for (const width of [375, 1280])
	test(`health and accessibility ${width}`, async ({ page }) => {
		await page.setViewportSize({ width, height: 800 });
		await page.goto("/");
		await expect(
			page.getByRole("heading", { name: "API healthy" }),
		).toBeVisible();
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
	});
