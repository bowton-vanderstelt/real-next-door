import { setTimeout as wait } from "node:timers/promises";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("public offline shell isolates signed-in requests and supports keyboard navigation", async ({
	page,
	context,
}) => {
	test.setTimeout(150000);
	const origin = "http://localhost:3000";
	const signin = () =>
		page.request.post(`${origin}/api/demo`, {
			headers: { origin },
			data: { role: "HOMEOWNER" },
		});
	let res = await signin();
	if (res.status() === 429) {
		await wait(1000 * (1 + Number(res.headers()["retry-after"] ?? 60)));
		res = await signin();
	}
	expect(res.ok()).toBeTruthy();
	await page.goto("/");
	await page.evaluate(async () => {
		await navigator.serviceWorker.ready;
	});
	await page.reload();
	await expect(page.getByRole("heading", { name: /Hi!/ })).toBeVisible();
	await page.keyboard.press("Tab");
	await expect(page.getByText("Skip to content")).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(page.locator("#workspace")).toBeFocused();
	const nav = page.getByRole("navigation", { name: "Main" });
	await expect(nav.getByRole("button")).toHaveCount(4);
	expect(
		await nav
			.locator("button")
			.evaluateAll((nodes) =>
				nodes.every((n) => n.clientHeight >= 44 && n.clientWidth >= 44),
			),
	).toBeTruthy();
	await nav.getByRole("button", { name: "Profile" }).click();
	await page.getByText("Neighborhood & photos").focus();
	await page.keyboard.press("Enter");
	await expect(page.getByText("Delivery history")).toBeVisible();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	expect(
		await nav
			.locator("a")
			.evaluateAll((links) =>
				links.every((a) => a.clientWidth >= 44 && a.clientHeight >= 44),
			),
	).toBeTruthy();
	const job = await page.evaluate(
		async () => (await (await fetch("/api/me")).json()).work.cards[0]?.id,
	);
	const paths = [
		"/api/me",
		...(job ? [`/api/jobs/${job}`] : []),
		"/api/community",
		"/api/finance",
		"/api/weather",
	];
	expect(
		await page.evaluate(
			async (urls) =>
				Promise.all(urls.map(async (url) => (await fetch(url)).status)),
			paths,
		),
	).toEqual(paths.map(() => 200));
	expect(
		await page.evaluate(async () => {
			const keys = await caches.keys();
			return Promise.all(
				keys.map(async (k) =>
					(await (await caches.open(k)).keys())
						.map((r) => new URL(r.url).pathname)
						.sort(),
				),
			);
		}),
	).toEqual([["/icon-192.png", "/icon-512.png", "/offline.html"]]);
	await context.setOffline(true);
	expect(
		await page.evaluate(
			async (urls) =>
				Promise.all(
					urls.map((url) =>
						fetch(url).then(
							() => false,
							() => true,
						),
					),
				),
			paths,
		),
	).toEqual(paths.map(() => true));
	await page.goto("/weather");
	await expect(
		page.getByRole("heading", { name: "You’re offline" }),
	).toBeVisible();
	expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
