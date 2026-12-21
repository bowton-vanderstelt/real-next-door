import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import sharp from "sharp";
import { visitFixture } from "./visit-fixture";

test("community discovery, moderation, local delivery and weather", async ({
	browser,
}) => {
	test.setTimeout(240000);
	const { primary, owner, guardian, admin, backup, open, click } =
		await visitFixture(browser);
	for (const page of [primary, owner, guardian, admin])
		page.setDefaultTimeout(30000);
	const scan = async (page: Page) =>
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
	async function press(p: Page, name: string) {
		const response = p.waitForResponse(
			(r) =>
				r.request().method() === "POST" && r.url().endsWith("/api/community"),
		);
		await p.getByRole("button", { name, exact: true }).first().click();
		const res = await response;
		expect(res.ok(), String(res.status())).toBeTruthy();
	}
	await open(admin);
	await click(admin, "Replay 12 hours");
	await admin.goto("/community");
	for (const name of ["feed", "search", "faves", "sms"])
		await press(admin, `Enable ${name}`);
	await primary.goto("/community");
	await press(primary, "Showcase leaves");
	await primary.getByLabel("Choose photo").setInputFiles({
		name: "sample.png",
		mimeType: "image/png",
		buffer: await sharp({
			create: { width: 40, height: 40, channels: 3, background: "green" },
		})
			.png()
			.toBuffer(),
	});
	await press(primary, "Submit for review");
	await expect(primary.getByText(/profile\s+· quarantine/)).toBeVisible({
		timeout: 15000,
	});
	await scan(primary);
	await admin.reload();
	await press(admin, "Approve photo");
	await owner.goto("/community");
	await expect(owner.getByRole("img")).toBeVisible({ timeout: 15000 });
	await owner.getByLabel(/Search services/).fill("rake");
	await owner.getByRole("button", { name: "Search", exact: true }).click();
	await expect(owner.getByText(/Fictional WORKER · leaves/)).toBeVisible({
		timeout: 15000,
	});
	await press(owner, "Save current search");
	await expect(owner.getByRole("button", { name: "Run rake" })).toBeVisible({
		timeout: 15000,
	});
	await press(owner, "Add fave");
	await expect(
		owner.getByRole("button", { name: "Remove fave" }).first(),
	).toBeVisible({ timeout: 15000 });
	await press(owner, "Recommend");
	for (const channel of ["push", "email", "sms"])
		await press(owner, `Subscribe ${channel}`);
	await press(owner, "Send test alert");
	for (const channel of ["push", "email", "sms"])
		await expect(owner.getByText(`${channel} · delivered`).first()).toBeVisible(
			{ timeout: 20000 },
		);
	await scan(owner);
	await guardian.goto("/community");
	await guardian.getByText("Reply", { exact: true }).first().click();
	await press(guardian, "Great work");
	await press(guardian, "Helpful");
	await expect(
		guardian.locator("p").filter({ hasText: "Great work" }),
	).toBeVisible({ timeout: 15000 });
	await scan(guardian);
	await press(guardian, "Report");
	await admin.reload();
	await press(admin, "Hide");
	await scan(admin);
	await owner.goto("/weather");
	await expect(owner.getByText(/· snowfall/).first()).toBeVisible({
		timeout: 15000,
	});
	await scan(owner);
	for (const p of [admin, owner, guardian, primary, backup])
		await p.context().close();
});
