import Link from "next/link";
import { Identity } from "./identity";
export const dynamic = "force-dynamic";
export default async function Page() {
	const data = await fetch(
		`http://127.0.0.1:${process.env.API_PORT || 4000}/health`,
		{ cache: "no-store", signal: AbortSignal.timeout(3000) },
	)
		.then((r) => (r.ok ? r.json() : null))
		.catch(() => null);
	const ok = data?.status === "ok" && data.simulation === true;
	return (
		<main>
			<header>
				<strong>BowTon Jobs</strong>
				<span>Simulation</span>
			</header>
			<nav>
				<Link href="/community">Neighborhood</Link> ·{" "}
				<Link href="/weather">Weather alerts</Link>
			</nav>
			<Identity
				apiPort={Number(process.env.API_PORT || 4000)}
				demo={["development", "test", "demo"].includes(
					process.env.APP_ENV ?? "",
				)}
			/>
			<section>
				<p>Service health</p>
				<h2>
					<i data-ok={ok} />
					API {ok ? "healthy" : "unavailable"}
				</h2>
				<p>
					{ok
						? "The web app can reach the local API."
						: "Check the API process and reload this page."}
				</p>
			</section>
			<footer>Small jobs. Big opportunities.</footer>
		</main>
	);
}
