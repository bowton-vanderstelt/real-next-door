import { test } from "node:test";
import assert from "node:assert/strict";
import { config } from "../packages/contracts/index.ts";
import { fee, transitions, State } from "../packages/domain/index.ts";
import { Runner, FakeClock } from "../packages/test-support/index.ts";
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
