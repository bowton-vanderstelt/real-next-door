import { test, expect } from "@playwright/test";
import { visitFixture } from "./visit-fixture";
import AxeBuilder from "@axe-core/playwright";

test("recurring weekly service, pause, skip, approved backup and funding", async ({
	browser,
}) => {
	test.setTimeout(150000);
	const { admin, primary, owner, backup, guardian, open, click, origin } =
		await visitFixture(browser);
	await open(owner);
	await owner
		.getByLabel("Primary worker")
		.selectOption({ label: "Fictional WORKER" });
	await owner
		.getByLabel("Backup worker")
		.selectOption({ label: "Fictional Backup" });
	expect((await new AxeBuilder({ page: owner }).analyze()).violations).toEqual(
		[],
	);
	await click(owner, "Propose series");
	await open(primary);
	await click(primary, "Approve series for Fictional WORKER");
	await open(backup);
	await click(backup, "Approve series for Fictional Backup");
	await open(guardian);
	await click(guardian, "Approve series for Fictional WORKER");
	await click(guardian, "Approve series for Fictional Backup");
	await open(owner);
	await click(owner, "Pause series");
	await click(owner, "Skip next visit");
	await expect(owner.getByText(/SKIPPED ·? ?Skip next/)).toBeVisible();
	await click(owner, "Resume series");
	await open(primary);
	await click(primary, "Decline visit");
	await open(backup);
	await expect(backup.getByText(/Backup offer/)).toBeVisible();
	expect((await new AxeBuilder({ page: backup }).analyze()).violations).toEqual(
		[],
	);
	await click(backup, "Accept visit");
	await expect
		.poll(
			async () => {
				const r = await owner.request.get(`${origin}/api/me`);
				return (await r.json()).recurring.list[0].occurrences.map(
					(v: { status: string }) => v.status,
				);
			},
			{ timeout: 15000 },
		)
		.toContain("ASSIGNED");
	await open(owner);
	await expect(owner.getByText(/· ASSIGNED/)).toBeVisible();
	for (const page of [admin, owner, primary, backup, guardian])
		await page.context().close();
});
