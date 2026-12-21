import { test, expect, type Page } from "@playwright/test";
import { setTimeout as wait } from "node:timers/promises";
import AxeBuilder from "@axe-core/playwright";

test("recurring weekly service, pause, skip, approved backup and funding", async ({
	browser,
}) => {
	test.setTimeout(150000);
	const origin = "http://localhost:3000";
	async function post(p: Page, path: string, data: object) {
		const request = () =>
			p.request.post(`${origin}/api/${path}`, {
				data,
				headers: { origin, "Idempotency-Key": crypto.randomUUID() },
			});
		// Fast CI runs share the demo login quota across browser contexts.
		// Honor one server cooldown only for fixture sign-in. Never replay commands.
		let res = await request();
		if (path === "demo" && res.status() === 429) {
			const seconds = Number(res.headers()["retry-after"] ?? 60);
			expect(seconds).toBeGreaterThanOrEqual(0);
			expect(seconds).toBeLessThanOrEqual(60);
			await wait(1000 * (seconds + 1));
			res = await request();
		}
		expect(res.ok(), await res.text()).toBeTruthy();
		return res.json();
	}
	async function login(role: string) {
		const p = await (await browser.newContext()).newPage();
		if (role === "BACKUP")
			await post(p, "login", {
				user: "demo-BACKUP",
				role: "WORKER",
				password: "fictional-worker",
			});
		else await post(p, "demo", { role });
		return p;
	}
	const admin = await login("ADMIN");
	await post(admin, "recurring", { action: "backupFixture" });
	const owner = await login("HOMEOWNER"),
		guardian = await login("GUARDIAN"),
		primary = await login("WORKER"),
		backup = await login("BACKUP");
	async function policy(child: string) {
		const me = await (await guardian.request.get(`${origin}/api/me`)).json();
		return me.children.find((c: { child: string }) => c.child === child);
	}
	for (const [child, p] of [
		["demo-WORKER", primary],
		["demo-BACKUP", backup],
	] as const) {
		if (!(await policy(child))) {
			const { code } = await post(p, "command", { action: "code" });
			await post(guardian, "command", {
				action: "link",
				child,
				code,
				confirmed: true,
			});
		}
		const row = await policy(child);
		if (!row.consent)
			await post(guardian, "command", {
				action: "consent",
				child,
				grant: true,
				version: row.version,
			});
	}
	async function open(p: Page) {
		await p.goto(origin);
		await p.getByText("Recurring service", { exact: true }).click();
	}
	async function click(p: Page, name: string) {
		const response = p.waitForResponse((r) =>
			r.url().endsWith("/api/recurring"),
		);
		await p.getByRole("button", { name, exact: true }).first().click();
		const r = await response;
		expect(r.ok(), await r.text()).toBeTruthy();
	}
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
