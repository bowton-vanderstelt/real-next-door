const cacheName = "bowton-public-v1";
const shell = "/offline.html";
self.addEventListener("install", (event) => {
	event.waitUntil(
		(async () => {
			const cache = await caches.open(cacheName);
			await cache.addAll(
				[shell, "/icon-192.png", "/icon-512.png"].map(
					(path) =>
						new Request(new URL(path, self.location.origin), {
							credentials: "omit",
							redirect: "error",
						}),
				),
			);
			await self.skipWaiting();
		})(),
	);
});
self.addEventListener("activate", (event) => {
	event.waitUntil(
		(async () => {
			for (const name of await caches.keys())
				if (name.startsWith("bowton-public-") && name !== cacheName)
					await caches.delete(name);
			await self.clients.claim();
		})(),
	);
});
self.addEventListener("fetch", (event) => {
	const req = event.request;
	const url = new URL(req.url);
	if (
		req.mode !== "navigate" ||
		req.method !== "GET" ||
		url.origin !== self.location.origin ||
		!["/", "/community", "/weather"].includes(url.pathname)
	)
		return;
	event.respondWith(
		fetch(req).catch(async () => (await caches.open(cacheName)).match(shell)),
	);
});
