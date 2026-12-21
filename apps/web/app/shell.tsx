"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { Tracker } from "./tracker";
export function Shell({ children }: { children: React.ReactNode }) {
	const path = usePathname();
	useEffect(() => {
		if ("serviceWorker" in navigator)
			navigator.serviceWorker
				.register("/sw.js", { updateViaCache: "none" })
				.catch(() => console.warn("Offline shell unavailable"));
	}, []);
	return (
		<div className="shell">
			<a className="skip" href="#workspace">
				Skip to content
			</a>
			<nav aria-label="Main">
				{[
					["/", "Home"],
					["/community", "Neighborhood"],
					["/weather", "Weather"],
				].map(([href, label]) => (
					<Link
						key={href}
						href={href}
						aria-current={path === href ? "page" : undefined}
					>
						{label}
					</Link>
				))}
			</nav>
			<div id="workspace" tabIndex={-1}>
				{children}
			</div>
			<aside aria-label="Neighborhood outlook">
				{path === "/weather" ? (
					<section>
						<h2>Reading alerts</h2>
						<p>
							Times are Mountain Time. Incomplete coverage requires homeowner
							confirmation.
						</p>
						<p>Simulated conditions only.</p>
					</section>
				) : (
					<Tracker />
				)}
			</aside>
		</div>
	);
}
