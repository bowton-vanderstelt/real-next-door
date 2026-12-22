import { setTimeout as wait } from "node:timers/promises";
import { type Browser, expect, type Page, test } from "@playwright/test";
export async function visitFixture(browser: Browser) {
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
		if ((path === "demo" || path === "login") && res.status() === 429) {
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
		const p = await (
			await browser.newContext({ viewport: test.info().project.use.viewport })
		).newPage();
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
		if (p === owner) {
			await p.getByRole("button", { name: "My Jobs", exact: true }).click();
			await p
				.getByRole("button", { name: "Repeat & weather jobs", exact: true })
				.click();
		}
		await p
			.locator("summary")
			.filter({ hasText: "Repeat & weather jobs" })
			.click();
	}
	async function click(p: Page, name: string) {
		const response = p.waitForResponse((r) =>
			r.url().endsWith("/api/recurring"),
		);
		await p.getByRole("button", { name, exact: true }).first().click();
		const r = await response;
		expect(r.ok(), await r.text()).toBeTruthy();
	}
	return { admin, primary, owner, backup, guardian, open, click, origin };
}
