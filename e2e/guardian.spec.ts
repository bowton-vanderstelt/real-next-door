import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test("guardian links child, grants and revokes visibility across sessions", async ({
	browser,
	page,
}) => {
	const owner = await browser.newPage();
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
