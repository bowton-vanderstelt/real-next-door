import { spawn } from "node:child_process";
const children = ["api", "worker", "web"].map((name) =>
	name === "web"
		? spawn("pnpm", ["--filter", "@bowton/web", "dev"], { stdio: "inherit" })
		: spawn("node", ["--import", "tsx", `apps/${name}/index.ts`], {
				stdio: "inherit",
			}),
);
function stop() {
	for (const child of children) child.kill();
}
for (const child of children)
	child.on("exit", (code) => {
		if (code) process.exitCode = code;
		stop();
	});
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
