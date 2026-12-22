import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { visitFixture } from "./visit-fixture";

test("weather replay respects cap, episode capacity and guardian alerts", async ({
	browser,
}) => {
	test.setTimeout(210000);
	const { admin, primary, owner, backup, guardian, open, click, origin } =
		await visitFixture(browser);
	for (const hour of [12, 14]) {
		await open(owner);
		await owner
			.getByLabel("Primary helper")
			.selectOption({ label: "Fictional WORKER" });
		await owner.getByLabel("Weather trigger").selectOption("snowfall");
		await owner
			.getByLabel("Start hour (9–15)", { exact: true })
			.fill(String(hour));
		await owner.getByLabel("Monthly cap").fill(hour === 12 ? "49" : "50");
		await click(owner, "Propose series");
		await open(primary);
		await click(primary, "Approve series for Fictional WORKER");
		await open(guardian);
		await click(guardian, "Approve series for Fictional WORKER");
	}
	await open(admin);
	await click(admin, "Replay 12 hours");
	await expect(
		admin.getByText("Qualified", { exact: true }).first(),
	).toBeVisible();
	expect((await new AxeBuilder({ page: admin }).analyze()).violations).toEqual(
		[],
	);
	for (const p of [guardian, primary]) {
		await open(p);
		await p.getByRole("button", { name: "Inbox", exact: true }).click();
		await p.getByRole("button", { name: "Updates", exact: true }).click();
		await expect(p.getByText(/Weather visit offered/).first()).toBeVisible({
			timeout: 20000,
		});
	}
	await open(primary);
	const claim = async (hour: number) => {
		const card = primary
			.locator("article")
			.filter({ hasText: "snowfall ≥ 3" })
			.filter({ hasText: new RegExp(`at ${hour}:00`) })
			.filter({ hasText: "Accept visit" });
		const response = primary.waitForResponse((r) =>
			r.url().endsWith("/api/recurring"),
		);
		await card.getByRole("button", { name: "Accept visit" }).click();
		return response;
	};
	expect(await (await claim(12)).json()).toMatchObject({
		error: "MONTHLY_CAP_EXCEEDED",
	});
	expect((await claim(14)).ok()).toBeTruthy();
	await click(admin, "Extend to 30 hours");
	await expect
		.poll(
			async () => {
				const data = await (await owner.request.get(`${origin}/api/me`)).json();
				return data.recurring.list
					.filter((p: { weather?: object }) => p.weather)
					.flatMap((p: { occurrences: { status: string }[] }) =>
						p.occurrences.map((o) => o.status),
					)
					.sort();
			},
			{ timeout: 20000 },
		)
		.toEqual(["ASSIGNED", "EXPIRED"]);
	await open(owner);
	await expect(
		owner.getByText(/No eligible candidate or capacity/).first(),
	).toBeVisible();
	expect((await new AxeBuilder({ page: owner }).analyze()).violations).toEqual(
		[],
	);
	for (const p of [admin, primary, owner, backup, guardian])
		await p.context().close();
});
