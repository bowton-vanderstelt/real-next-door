"use client";
export type FinancialView = {
	attempts: {
		id: string;
		kind: string;
		cents: number;
		status: string;
		receipts: number | null;
		charged: boolean;
		reversed: boolean;
		completed: boolean;
	}[];
	accounts: { child: string; eligible: boolean; held: number }[];
	queue: {
		id: string;
		reason: string;
		expected: number;
		observed: number;
		job: string | null;
		operation: string | null;
	}[];
};
const money = (cents: number) =>
	new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
		cents / 100,
	);
export function Finance({
	data,
	admin,
	demo,
	send,
}: {
	data: FinancialView;
	admin: boolean;
	demo: boolean;
	send: (body: object) => void;
}) {
	return (
		<details className="oversight">
			<summary>
				{admin ? "Financial review" : "Payment activity"} · Demo
			</summary>
			<p>
				All amounts are fictional. A transfer credits a connected account. A
				payout moves those funds to a bank.
			</p>
			{data.accounts.map((a) => (
				<p key={a.child}>
					{a.child} ·{" "}
					{a.eligible
						? "Eligible for simulated withdrawals"
						: "Withdrawals unavailable"}{" "}
					· {money(a.held)} reserved
				</p>
			))}
			{admin && (
				<>
					<h2>Reconciliation queue</h2>
					{!data.queue.length && <p>No outstanding differences</p>}
					{data.queue.map((r) => (
						<article key={r.id}>
							<h3>{r.reason}</h3>
							<p>Reference {(r.operation ?? r.job)?.slice(0, 8)}</p>
							{!r.reason.includes("SLA") && (
								<p>
									Expected {money(r.expected)} · Observed {money(r.observed)}
								</p>
							)}
							<button
								type="button"
								onClick={() => send({ action: "review", id: r.id })}
							>
								Acknowledge review
							</button>
						</article>
					))}
				</>
			)}
			<h2>Recent operations</h2>
			{!data.attempts.length && <p>No payment attempts yet.</p>}
			{data.attempts.map((p) => (
				<article key={p.id}>
					<p>
						<b>
							{p.kind} · {money(p.cents)} · {p.status}
						</b>
					</p>
					<p>
						Reference {p.id.slice(0, 8)}{" "}
						{admin && `· Webhook receipts ${p.receipts}`}
					</p>
					{p.charged && (
						<p>
							{p.reversed
								? "Chargeback reversed"
								: "Chargeback covered by platform"}
						</p>
					)}
					{admin && demo && p.completed && !p.reversed && (
						<button
							type="button"
							onClick={() =>
								send({ action: p.charged ? "reverse" : "chargeback", id: p.id })
							}
						>
							{p.charged ? "Reverse chargeback" : "Simulate chargeback"}
						</button>
					)}
				</article>
			))}
		</details>
	);
}
