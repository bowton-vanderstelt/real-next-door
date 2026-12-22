import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const tab = (p: Page, name: string) =>
	p.getByRole("button", { name, exact: true }).first().click();
test("one-off completion, cancellation and partial settlement across four sessions", async ({
	browser,
}) => {
	test.setTimeout(210000);
	const origin = "http://localhost:3000";
	async function signIn(role: string) {
		const context = await browser.newContext({
			viewport: test.info().project.use.viewport,
		});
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
		if (visit) {
			await p.goto(origin);
			if (p === owner || (p === worker && label !== "Accept invitation"))
				await tab(p, "My Jobs");
			if (label === "Simulate scheduled start") await tab(p, "Upcoming");
		}
		if (label.startsWith("Invite "))
			await latest(p).getByText("Invite a helper", { exact: true }).click();
		if (["Cancel and refund", "Dispute"].includes(label))
			await latest(p).getByText("More options").click();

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
	async function schedule(attach = false) {
		await owner.goto(origin);
		await owner
			.getByRole("button", { name: "+ Post a Job", exact: true })
			.last()
			.click();
		if (attach) {
			const press = (name: string) =>
				owner.getByRole("button", { name, exact: true }).click();
			await owner.getByLabel("Job title").fill("Weekend help");
			await owner
				.getByLabel("What do you need help with?")
				.fill("Please rake the leaves");
			await press("Location");
			await owner.getByRole("button", { name: /^Willow Park/ }).click();
			await press("Attach location");
			await press("Time");
			await owner
				.getByRole("spinbutton", { name: "Minutes" })
				.press("ArrowDown");
			await press("Done");
			await press("Pay");
			await owner.getByLabel("Job price (USD)").fill("50.00");
			await press("Done");
		}
		await owner.getByRole("button", { name: "See who's available" }).click();
		await tab(owner, "Post for any matching helper");
		await expect(owner.getByText("Looks good?")).toBeVisible();
		await expect(owner.getByText(/Service health|Storm simulator/)).toHaveCount(
			0,
		);
		await expect(
			owner.getByRole("navigation", { name: "Main" }).getByRole("button"),
		).toHaveCount(4);
		await action(owner, "Post job", false);
		await expect(latest(owner)).toContainText("Posted");
		await action(owner, "Invite Fictional WORKER", false);
		await action(worker, "Accept invitation");
		await tab(worker, "My Jobs");
		if (attach) {
			await expect(latest(worker)).toContainText("Please rake the leaves");
			await expect(latest(worker)).toContainText("45 min");
			await expect(latest(worker)).not.toContainText("Maple Lane");
			await expect(latest(worker)).not.toContainText("View private pin");
		}
		await action(guardian, "Allow");
		await action(worker, "Send offer");
		await action(guardian, "Approve offer");
		await action(owner, "Approve offer");
		await action(owner, "Pay (simulated)", false);
		await expect(latest(owner)).toContainText("Scheduled");
	}
	await schedule(true);
	await worker.reload();
	await tab(worker, "My Jobs");
	await tab(worker, "Upcoming");
	await latest(worker)
		.getByRole("button", { name: "View private pin" })
		.click();
	await expect(latest(worker)).toContainText("Demo grid · 195, 240");
	await action(worker, "Simulate scheduled start");
	await tab(worker, "Active");
	await action(worker, "Finish work", false);
	await action(owner, "Confirm and release");
	await tab(owner, "Past");
	await expect(latest(owner)).toContainText(
		"Earned $45.00 · Fee $5.00 · Refunded $0.00",
	);
	await worker.reload();
	await tab(worker, "Profile");
	await expect(worker.getByText("Available earnings $45.00")).toBeVisible();
	await schedule();
	await action(owner, "Cancel and refund", false);
	await tab(owner, "Past");
	await expect(latest(owner)).toContainText(
		"Earned $0.00 · Fee $0.00 · Refunded $50.00",
	);
	await schedule();
	await action(worker, "Simulate scheduled start");
	await action(guardian, "Dispute");
	await admin.goto(origin);
	await expect(admin.getByText(/Service health/)).toBeVisible();
	await expect(admin.getByRole("button", { name: "+ Post a Job" })).toHaveCount(
		0,
	);
	await latest(admin).getByLabel("Gross award (USD)").fill("20");
	await action(admin, "Settle dispute", false);
	await owner.reload();
	await tab(owner, "My Jobs");
	await tab(owner, "Past");
	await expect(latest(owner)).toContainText(
		"Earned $18.00 · Fee $2.00 · Refunded $30.00",
	);
	expect((await new AxeBuilder({ page: owner }).analyze()).violations).toEqual(
		[],
	);
	await guardian.reload();
	await tab(guardian, "My Teen");
	await guardian.getByRole("button", { name: "Withdraw (simulated)" }).click();
	await guardian.getByText(/Payment activity · Demo/).click();
	await expect(guardian.getByText("payout · $63.00 · succeeded")).toBeVisible({
		timeout: 20000,
	});
	await admin.reload();
	await admin.getByText(/Financial review · Demo/).click();
	await expect(admin.getByText("refund · $30.00 · succeeded")).toBeVisible();
	await admin
		.getByRole("button", { name: "Simulate chargeback" })
		.first()
		.click();
	await expect(admin.getByText("Post-completion chargeback")).toBeVisible();
	for (const page of [admin, guardian])
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
	await admin.getByRole("button", { name: "Reverse chargeback" }).click();
	await expect(admin.getByText("Chargeback reversed")).toBeVisible();
	await admin.getByRole("button", { name: "Acknowledge review" }).click();
	await expect(admin.getByText("No outstanding differences")).toBeVisible();
	for (const p of [owner, worker, guardian, admin]) await p.context().close();
});

test("guardian revocation disconnects live chat before polling and preserves safety access", async ({
	browser,
}) => {
	test.setTimeout(90000);
	const origin = "http://localhost:3000";
	const pages: Page[] = [];
	for (const role of ["WORKER", "GUARDIAN", "HOMEOWNER", "ADMIN"]) {
		const p = await (
			await browser.newContext({ viewport: test.info().project.use.viewport })
		).newPage();
		const r = await p.request.post(`${origin}/api/login`, {
			headers: { origin },
			data: {
				role,
				user: `demo-${role}`,
				password: `fictional-${role.toLowerCase()}`,
			},
		});
		expect(r.ok()).toBeTruthy();
		pages.push(p);
	}
	const [worker, guardian, owner, admin] = pages;
	async function post(p: Page, path: string, data: object) {
		const r = await p.request.post(`${origin}/api/${path}`, {
			headers: { origin, "Idempotency-Key": crypto.randomUUID() },
			data,
		});
		expect(r.ok(), await r.text()).toBeTruthy();
		return r.json();
	}
	const me = async (p: Page) =>
		(await p.request.get(`${origin}/api/me`)).json();
	const child = "demo-WORKER";
	if (!(await me(guardian)).children.length) {
		const { code } = await post(worker, "command", { action: "code" });
		await post(guardian, "command", {
			action: "link",
			child,
			code,
			confirmed: true,
		});
	}
	const policy = (await me(guardian)).children[0];
	if (!policy.consent)
		await post(guardian, "command", {
			action: "consent",
			grant: true,
			child,
			version: policy.version,
		});
	const date = (await me(owner)).listing.saturday;
	const { id } = await post(owner, "jobs", {
		action: "post",
		cents: 5000,
		draft: {
			skill: "leaves",
			date,
			hour: 10,
			equipment: "Hand rake",
			indoor: false,
		},
	});
	async function job(p: Page, action: string, extra: object = {}) {
		const { version, revision, choices } = (await me(owner)).work.cards.find(
			(c: { id: string }) => c.id === id,
		);
		return post(p, "jobs", {
			action,
			id,
			version,
			revision,
			...(action === "invite" ? { candidate: choices[0].candidate } : extra),
		});
	}
	await job(owner, "invite");
	await job(worker, "accept");
	await job(guardian, "allow");
	const frames: string[] = [];
	owner.on("websocket", (ws) => {
		if (ws.url().includes("socket.io"))
			ws.on("framereceived", (e) => frames.push(String(e.payload)));
	});
	await owner.goto(origin);
	await expect(owner.getByTestId("live")).toHaveText("Live updates connected");
	await guardian.goto(origin);
	await tab(guardian, "My Teen");
	await guardian.getByText("Safety · Services and limits").click();
	await tab(owner, "Inbox");
	await owner.locator(".portfolio summary").first().click();
	await job(guardian, "message", { preset: "Ready to help" });
	const card = owner.getByTestId("job").first();
	await expect(card).toContainText("guardian · Ready to help", {
		timeout: 4000,
	});
	await job(worker, "report");
	await admin.goto(origin);
	await expect(admin.getByText(/Service health/)).toBeVisible();
	await expect(admin.getByRole("button", { name: "+ Post a Job" })).toHaveCount(
		0,
	);
	await expect(admin.getByText(/Safety report/).first()).toBeVisible();
	for (const page of [guardian, admin])
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
	await guardian.getByRole("button", { name: "Revoke consent" }).click();
	await expect
		.poll(() => frames.some((f) => f.includes("revoked")), { timeout: 4000 })
		.toBe(true);
	await tab(owner, "My Jobs");
	await tab(owner, "Past");
	await expect(card).toContainText("Canceled");
	await expect(card).not.toContainText("Ready to help");
	await expect(card.getByText("Safety controls")).toBeVisible();
	expect(frames.join(" ")).not.toMatch(
		/Ready to help|address|Solterra|demo-WORKER/i,
	);
	for (const page of pages) await page.context().close();
});
