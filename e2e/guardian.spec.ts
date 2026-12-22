import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("guardian links child, grants and revokes visibility across sessions", async ({
	browser,
	page,
}) => {
	const owner = await browser.newPage({
		viewport: test.info().project.use.viewport,
	});
	await owner.goto("http://localhost:3000/");
	await owner.getByRole("button", { name: "Homeowner", exact: true }).click();
	await expect(owner.getByText("No workers visible")).toBeVisible();
	await page.goto("/");
	const click = (name: string) =>
		page.getByRole("button", { name, exact: true }).click();
	await click("Worker");
	await click("Create link code");
	const code = await page.getByTestId("code").innerText();
	await click("Guardian");
	await page.getByLabel("Link code").fill(code);
	await page.getByRole("checkbox").check();
	await click("Link child");
	await click("Grant consent");
	await expect(page.getByText(/Consent active/)).toBeVisible();
	await owner.reload();
	await expect(
		owner.getByText("Fictional WORKER", { exact: true }),
	).toBeVisible();
	expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
	await click("Revoke consent");
	await expect(page.getByText(/Consent off/)).toBeVisible();
	await owner.reload();
	await expect(owner.getByText("No workers visible")).toBeVisible();
	await expect(
		owner.getByText("Fictional WORKER", { exact: true }),
	).toHaveCount(0);
	await page.getByText("Child policy").click();
	await click("Unlink child");
	await expect(page.getByLabel("Link code")).toBeVisible();
	await owner.close();
});

test("homeowner sees only eligible workers for the previewed service and hour", async ({
	browser,
	page,
}) => {
	const context = await browser.newContext({
		viewport: test.info().project.use.viewport,
	});
	const owner = await context.newPage();
	test.setTimeout(120000);
	const click = (name: string) =>
		page.getByRole("button", { name, exact: true }).click();
	await page.goto("/");
	await click("Worker");
	await click("Create link code");
	const code = await page.getByTestId("code").innerText();
	await click("Guardian");
	await page.getByLabel("Link code").fill(code);
	await page.getByRole("checkbox").check();
	await click("Link child");
	await click("Grant consent");
	await expect(page.getByText(/Consent active/)).toBeVisible();
	await owner.goto("http://localhost:3000/");
	await owner.getByRole("button", { name: "Homeowner", exact: true }).click();
	const alias = owner.getByText("Fictional WORKER", { exact: true });
	await expect(alias).toBeVisible();
	const press = async (name: string) =>
		owner.getByRole("button", { name, exact: true }).click();
	await owner.getByLabel("Job title").fill("Weekend help");
	await owner
		.getByLabel("What do you need help with?")
		.fill("Please rake the leaves");
	await press("Location");
	await owner.getByLabel("Address or cross-street").fill("Maple Lane");
	await owner.getByRole("button", { name: /^Willow Park/ }).click();
	await press("Zoom in");
	await owner.getByRole("button", { name: /^Drop a pin/ }).click();
	await expect(owner.getByText(/Private demo pin/)).toBeVisible();
	expect((await new AxeBuilder({ page: owner }).analyze()).violations).toEqual(
		[],
	);
	await press("Attach location");
	await expect(owner.getByText("Private pin attached")).toBeVisible();
	await press("Time");
	const duration = owner.getByRole("spinbutton", { name: "Minutes" });
	await duration.press("ArrowDown");
	await expect(duration).toHaveAttribute("aria-valuenow", "45");
	await duration.click({ position: { x: 38, y: 72 } });
	await expect(duration).toHaveAttribute("aria-valuenow", "30");
	expect((await new AxeBuilder({ page: owner }).analyze()).violations).toEqual(
		[],
	);
	await press("Done");
	await expect(owner.getByText(/· 30 min/).first()).toBeVisible();
	const preview = async (service: string, hour: string) => {
		await press("Category");
		await owner
			.getByRole("combobox", { name: "Service", exact: true })
			.selectOption(service);
		await press("Done");
		await press("Time");
		const wheel = owner.getByRole("spinbutton", { name: "Start hour" });
		await wheel.press("Home");
		for (let i = service === "water" ? 9 : 10; i < Number(hour); i++)
			await wheel.press("ArrowUp");
		await expect(wheel).toHaveAttribute("aria-valuenow", hour);
		await press("Done");
		const response = owner.waitForResponse((r) =>
			r.url().endsWith("/api/board/preview"),
		);
		await owner.getByRole("button", { name: "Preview matches" }).click();
		expect((await response).ok()).toBeTruthy();
	};
	await preview("water", "10");
	await expect(owner.getByRole("heading", { name: "My draft" })).toBeVisible();
	await expect(alias).toBeVisible();
	await preview("sweep", "10");
	await expect(owner.getByText("No workers visible")).toBeVisible();
	await expect(alias).toHaveCount(0);
	await preview("leaves", "15");
	await expect(owner.getByText("No workers visible")).toBeVisible();
	await expect(alias).toHaveCount(0);
	await preview("leaves", "14");
	await expect(alias).toBeVisible();
	expect((await new AxeBuilder({ page: owner }).analyze()).violations).toEqual(
		[],
	);
	await click("Revoke consent");
	await expect(page.getByText(/Consent off/)).toBeVisible();
	await expect(owner.getByText("No workers visible")).toBeVisible({
		timeout: 12000,
	});
	await page.getByText("Child policy").click();
	await click("Unlink child");
	await expect(page.getByLabel("Link code")).toBeVisible();
	await context.close();
});

test("worker saves and removes a private day off", async ({ page }) => {
	await page.goto("/");
	await page.getByRole("button", { name: "Worker", exact: true }).click();
	const editor = page.getByText("My services and availability");
	await editor.click();
	await expect(
		page.getByRole("checkbox", { name: /Sweep a path/ }),
	).toBeDisabled();
	await page.getByLabel("Add day off").fill("2099-01-03");
	const save = page.getByRole("button", { name: "Save services" });
	await save.click();
	await expect(save).toBeHidden();
	await page.reload();
	await editor.click();
	const day = page.getByLabel("Day off", { exact: true });
	await expect(day).toHaveValue("2099-01-03");
	expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
	await day.fill("");
	await save.click();
	await expect(save).toBeHidden();
	await editor.click();
	await expect(day).toHaveCount(0);
});
