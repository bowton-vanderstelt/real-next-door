"use client";
import { useEffect } from "react";

export function Shell({ children }: { children: React.ReactNode }) {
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
			<div id="workspace" tabIndex={-1}>
				{children}
			</div>
		</div>
	);
}
