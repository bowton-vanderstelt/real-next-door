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
			<Identity
				healthy={ok}
				apiPort={Number(process.env.API_PORT || 4000)}
				demo={["development", "test", "demo"].includes(
					process.env.APP_ENV ?? "",
				)}
			/>
		</main>
	);
}
