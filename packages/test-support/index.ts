export class FakeClock {
	private time = Date.UTC(2026, 0, 1);
	now = () => new Date(this.time);
	advance(ms: number) {
		if (ms < 0 || !Number.isSafeInteger(ms)) throw RangeError();
		this.time += ms;
	}
}
export function ids() {
	let next = 0;
	return () => ++next;
}
export class Runner {
	private jobs: { at: number; id: number; run: () => Promise<void> }[] = [];
	private next = ids();
	schedule(at: Date, run: () => Promise<void>) {
		this.jobs.push({ at: +at, id: this.next(), run });
	}
	async drain(now: () => Date) {
		while (this.jobs.length) {
			this.jobs.sort((a, b) => a.at - b.at || a.id - b.id);
			const first = this.jobs[0];
			if (first.at > +now()) break;
			await first.run();
			this.jobs.shift();
		}
	}
}
export const fixtures = ["WORKER", "GUARDIAN", "HOMEOWNER", "ADMIN"] as const;
