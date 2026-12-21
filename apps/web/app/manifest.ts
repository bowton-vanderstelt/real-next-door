import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
	return {
		name: "BowTon Jobs",
		short_name: "BowTon",
		start_url: "/",
		scope: "/",
		display: "standalone",
		background_color: "#f7f7ee",
		theme_color: "#123932",
		icons: [192, 512].map((n) => ({
			src: `/icon-${n}.png`,
			sizes: `${n}x${n}`,
			type: "image/png",
		})),
	};
}
