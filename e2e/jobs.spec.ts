import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("one-off completion, cancellation and partial settlement across four sessions", async ({
	browser,
}) => {
	test.setTimeout(150000);
	const origin = "http://localhost:3000";
	async function signIn(role: string) {
		const context = await browser.newContext();
		const page = await context.newPage();
		const result = await context.request.post(`${origin}/api/login`, {
			headers: { origin },
			data: {
				role,
				user: `demo-${role}`,
				password: `fictional-${role.toLowerCase()}`,
			},
		});
		expect(result.ok()).toBeTruthy();
		return page;
	}
	const owner = await signIn("HOMEOWNER"),
		worker = await signIn("WORKER"),
		guardian = await signIn("GUARDIAN"),
		admin = await signIn("ADMIN");
	async function identity(p: Page, data: object) {
		const r = await p.request.post(`${origin}/api/command`, {
			headers: { origin, "Idempotency-Key": crypto.randomUUID() },
			data,
		});
		expect(r.ok(), await r.text()).toBeTruthy();
		return r.json();
	}
	const { code } = await identity(worker, { action: "code" });
	const child = "demo-WORKER";
	await identity(guardian, { action: "link", code, child, confirmed: true });
	const profile = await (await guardian.request.get(`${origin}/api/me`)).json();
	await identity(guardian, {
		action: "consent",
		grant: true,
		child,
		version: profile.children[0].version,
	});
	const latest = (p: Page) => p.getByTestId("job").first();
	async function action(p: Page, label: string, visit = true) {
		if (visit) await p.goto(origin);
		const button =
			label === "Post job"
				? p.getByRole("button", { name: label, exact: true })
				: latest(p).getByRole("button", { name: label, exact: true });
		const response = p.waitForResponse((r) => r.url().endsWith("/api/jobs"));
		await button.click();
		const res = await response;
		expect(res.ok(), label + (await res.text())).toBeTruthy();
		await expect(
			p.getByRole("status").filter({ hasText: "Job updated." }),
		).toBeVisible();
	}
	async function schedule() {
		await owner.goto(origin);
		await owner.getByRole("button", { name: "Preview matches" }).click();
		await action(owner, "Post job", false);
		await expect(latest(owner)).toContainText("Posted");
		await action(owner, "Invite Fictional WORKER", false);
		await action(worker, "Accept invitation");
		await action(guardian, "Allow conversation");
		await action(worker, "Send offer");
		await action(guardian, "Approve offer");
		await action(owner, "Approve offer");
		await action(owner, "Simulate prepayment", false);
		await expect(latest(owner)).toContainText("Scheduled");
	}
	await schedule();
	await action(worker, "Simulate scheduled start");
	await action(worker, "Finish work", false);
	await action(owner, "Confirm and release");
	await expect(latest(owner)).toContainText(
		"Earned $45.00 · Fee $5.00 · Refunded $0.00",
	);
	await worker.reload();
	await expect(worker.getByText("Available earnings $45.00")).toBeVisible();
	await schedule();
	await action(owner, "Cancel and refund", false);
	await expect(latest(owner)).toContainText(
		"Earned $0.00 · Fee $0.00 · Refunded $50.00",
	);
	await schedule();
	await action(worker, "Simulate scheduled start");
	await action(guardian, "Dispute");
	await admin.goto(origin);
	await latest(admin).getByLabel("Gross award (USD)").fill("20");
	await action(admin, "Settle dispute", false);
	await owner.reload();
	await expect(latest(owner)).toContainText(
		"Earned $18.00 · Fee $2.00 · Refunded $30.00",
	);
	expect((await new AxeBuilder({ page: owner }).analyze()).violations).toEqual(
		[],
	);
	for (const p of [owner, worker, guardian, admin]) await p.context().close();
});
