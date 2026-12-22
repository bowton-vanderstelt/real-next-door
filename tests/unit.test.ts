import assert from "node:assert/strict";
import { test } from "node:test";
import { config } from "../packages/contracts/index.ts";
import { fee, State, transitions } from "../packages/domain/index.ts";
import { FakeClock, Runner } from "../packages/test-support/index.ts";

test("missing-env", () => {
	assert.throws(() => config({ APP_ENV: "test" }), /DATABASE_URL/);
	assert.throws(
		() => config({ DATABASE_URL: "postgres://localhost/demo" }),
		/APP_ENV/,
	);
});
test("fee parity and invalid inputs", () => {
	assert.deepEqual([0, 104, 105, 2000, 5000].map(fee), [0, 10, 11, 200, 500]);
	for (const n of [-1, 1.5, NaN, Number.MAX_SAFE_INTEGER])
		assert.throws(() => fee(n));
});
test("12 states and terminal results", () => {
	assert.equal(Object.keys(transitions).length, 12);
	for (const state of [State.Paid, State.Refunded, State.Canceled])
		assert.deepEqual(transitions[state], {});
});
test("runner orders by due time then insertion", async () => {
	const clock = new FakeClock(),
		runner = new Runner(),
		seen: number[] = [];
	for (const [n, delay] of [5, 1, 1].entries()) {
		runner.schedule(new Date(+clock.now() + delay), async () => {
			seen.push(n);
		});
	}
	clock.advance(1);
	await runner.drain(clock.now);
	assert.deepEqual(seen, [1, 2]);
	clock.advance(4);
	await runner.drain(clock.now);
	assert.deepEqual(seen, [1, 2, 0]);
});

import {
	allowed,
	type Candidate,
	type Draft,
	eligible,
	nextSaturday,
} from "../packages/domain/catalog.ts";

const today = "2026-12-25";
const job: Draft = {
	skill: "leaves",
	hour: 10,
	date: "2026-12-26",
	equipment: "Hand rake",
	indoor: false,
};
const candidate: Candidate = {
	active: true,
	consent: true,
	blocked: false,
	selfDealing: false,
	age: 14,
	weeklyHours: 1,
	curfew: 11,
	neighborhood: "A",
	skills: ["leaves", "water"],
	slots: [{ day: 6, start: 10, end: 11 }],
	exceptions: [],
};
test("catalog only allows future outdoor weekend work with approved tools", () => {
	assert.equal(nextSaturday(today), job.date);
	assert.equal(nextSaturday(job.date), "2027-01-02");
	assert.ok(allowed(job, today));
	assert.ok(!allowed(job, job.date));
	for (const patch of [
		{ indoor: true },
		{ equipment: "Leaf blower" },
		{ hour: 9 },
		{ hour: 16 },
		{ date: "2026-12-28" },
		{ date: "2027-02-30" },
	]) {
		assert.equal(allowed({ ...job, ...patch }, today), false);
	}
});
test("eligibility requires all gates and the complete hour", () => {
	assert.ok(eligible(candidate, job, "A", today));
	const failures: Partial<Candidate>[] = [
		{ active: false },
		{ consent: false },
		{ blocked: true },
		{ selfDealing: true },
		{ age: 11 },
		{ age: 17 },
		{ weeklyHours: 0 },
		{ curfew: 10 },
		{ neighborhood: "B" },
		{ skills: ["water"] },
		{ slots: [] },
		{ exceptions: [job.date] },
		{ slots: [{ day: 6, start: 9, end: 10 }] },
	];
	for (const patch of failures)
		assert.equal(
			eligible({ ...candidate, ...patch }, job, "A", today),
			false,
			JSON.stringify(patch),
		);
	const sweep: Draft = { ...job, skill: "sweep", equipment: "Broom" };
	for (const age of [14, 15, 16])
		assert.equal(
			eligible({ ...candidate, age, skills: ["sweep"] }, sweep, "A", today),
			age >= 15,
		);
});

import { postings } from "../packages/domain/ledger.ts";

test("mock ledger conserves cents for every disposition", () => {
	for (const amount of [1, 5, 105, 2000, 5000]) {
		for (const kind of [
			"capture",
			"refund",
			"release",
			"settlement",
			"withdrawal",
		] as const) {
			const entries = postings(
				kind,
				kind === "withdrawal" ? null : "example",
				"fictional",
				5000,
				amount,
			);
			assert.equal(
				Object.values(entries).reduce((sum, n) => sum + n, 0),
				0,
			);
		}
	}
	assert.throws(() =>
		postings("settlement", "example", "fictional", 5000, 5001),
	);
});

import {
	MockPaymentProvider,
	StripeProvider,
} from "../packages/providers/index.ts";

test("payment adapters default to simulation and refuse live execution", async () => {
	const request = { id: "test", cents: 5000, kind: "capture" as const };
	assert.deepEqual(await new MockPaymentProvider().execute(request), {
		success: true,
		cents: 5000,
	});
	await assert.rejects(
		new StripeProvider().execute(request),
		/FEATURE_LOCKED_BY_DEPLOYMENT/,
	);
});

import {
	actionableDeadline,
	instant,
	visits,
} from "../packages/domain/recurrence.ts";

test("Denver folds use first instant and gaps advance to the next local minute", () => {
	assert.equal(
		instant("2026-11-01", 1, 30).toISOString(),
		"2026-11-01T07:30:00.000Z",
	);
	assert.equal(
		instant("2026-03-08", 2, 30).toISOString(),
		"2026-03-08T09:00:00.000Z",
	);
	assert.equal(
		+instant("2026-03-14", 10) - +instant("2026-03-07", 10),
		167 * 3600000,
	);
});
test("month end skips missing dates and alternating weeks cross seasons", () => {
	assert.deepEqual(visits("2026-01-31", "2026-04-30", "monthly"), [
		"2026-01-31",
		"2026-03-31",
	]);
	assert.deepEqual(visits("2026-12-26", "2027-01-11", "alternating"), [
		"2026-12-26",
		"2027-01-09",
	]);
	assert.deepEqual(
		actionableDeadline(
			instant("2026-12-26", 19),
			{ quiet_start: 20, quiet_end: 7, curfew_hour: 18 },
			instant("2026-12-27", 12),
			false,
		),
		instant("2026-12-27", 8),
	);
});

import { aggregate, crosses, type Rule } from "../packages/domain/weather.ts";

test("16–18: precise thresholds and complete single-station increments", () => {
	const a = {
		start: 0,
		end: 1,
		value: 1,
		revision: 1,
		type: "OBSERVED",
		quality: "OK",
		station: "a",
	};
	const b = { ...a, start: 1, end: 2, value: 2 };
	const rule: Rule = {
		metric: "snowfall",
		operator: "GTE",
		threshold: 3,
		hours: 2,
		cooldown: 0,
	};
	assert.equal(aggregate([a, a, a, a], "snowfall", 0, 1)?.value, 1);
	assert.equal(aggregate([a], "snowfall", 0, 2), null);
	for (const bad of [
		{ station: "b" },
		{ type: "MODELED" },
		{ quality: "suspect" },
	])
		assert.equal(aggregate([a, { ...b, ...bad }], "rainfall", 0, 2), null);
	assert.equal(
		aggregate([a, b, { ...b, revision: 2, quality: "bad" }], "snowfall", 0, 2),
		null,
	);
	assert.equal(
		aggregate([a, b, { ...b, start: 0, value: 3 }], "rainfall", 0, 2)?.value,
		3,
	);
	assert.equal(aggregate([a, b], "gust", 0, 2)?.value, 2);
	assert.equal(aggregate([a, b], "minimumTemperature", 0, 2)?.value, 1);
	assert.equal(aggregate([a, b], "snowDepth", 0, 2)?.value, 2);
	assert.equal(crosses(2.996, rule), false);
	assert.equal(crosses(3, rule), true);
	assert.equal(crosses(3, { ...rule, operator: "GT" }), false);
	assert.equal(
		aggregate(
			[
				{ ...a, value: 0.1 },
				{ ...b, value: 0.2 },
			],
			"snowfall",
			0,
			2,
		)?.value,
		0.3,
	);
});

import sharp from "sharp";
import { normalizeImage } from "../packages/providers/local.ts";

test("community image validation checks real format, byte limits and metadata removal", async () => {
	const data = await sharp({
		create: { width: 16, height: 8, channels: 3, background: "blue" },
	})
		.withExif({ IFD0: { ImageDescription: "fictional location" } })
		.jpeg()
		.toBuffer();
	const clean = await normalizeImage("image/jpeg", data.toString("base64"));
	assert.ok((await sharp(data).metadata()).exif);
	assert.equal((await sharp(clean).metadata()).exif, undefined);
	await assert.rejects(normalizeImage("image/png", data.toString("base64")));
	await assert.rejects(
		normalizeImage("image/jpeg", Buffer.alloc(524289).toString("base64")),
	);
	await assert.rejects(normalizeImage("image/png", "YWJj"));
});

import { jobCommand } from "../packages/contracts/jobs.ts";
import { safeCopy } from "../packages/domain/post.ts";

test("composer validates estimates and private grid coordinates", () => {
	const command = {
		action: "post",
		draft: {
			date: "2032-03-06",
			hour: 10,
			skill: "leaves",
			indoor: false,
			equipment: "Hand rake",
		},
		cents: 5000,
	};
	const post = {
		title: "",
		description: "Please rake the leaves",
		estimate: 30,
		pin: { x: 0, y: 1000 },
	};
	assert.ok(jobCommand.safeParse({ ...command, post }).success);
	for (const invalid of [
		{ estimate: 90 },
		{ pin: { x: 1001, y: 0 } },
		{ pin: { x: 1, y: 1, address: "private" } },
	])
		assert.ok(
			!jobCommand.safeParse({ ...command, post: { ...post, ...invalid } })
				.success,
		);
	assert.equal(safeCopy(post.description), post.description);
	assert.equal(safeCopy("123 Fictional Road"), "");
});
