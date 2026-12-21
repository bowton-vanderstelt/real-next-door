import { execFileSync } from "node:child_process";
import { existsSync, copyFileSync, readFileSync } from "node:fs";
if (
	process.version !== "v24.22.3" ||
	!process.env.npm_config_user_agent?.startsWith("pnpm/11.25.0 ")
)
	throw Error("Use Node 24.22.3 and pnpm 11.25.0");
if (!existsSync(".env")) copyFileSync(".env.example", ".env");
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: "inherit" });
run("pnpm", "install", "--frozen-lockfile");
run("node", "--env-file=.env", "--import", "tsx", "infra/demo.ts", "preflight");
if (process.env.BOWTON_SERVICE !== "external") {
	const compose = ["compose", "-f", "infra/docker-compose.yml"];
	run("docker", ...compose, "up", "-d", "--wait");
	run(
		"docker",
		...compose,
		"exec",
		"-T",
		"db",
		"psql",
		"-U",
		"postgres",
		"-d",
		"bowton_demo",
		"-v",
		"ON_ERROR_STOP=1",
		"-c",
		readFileSync("infra/local.sql", "utf8"),
	);
}
run("node", "--env-file=.env", "--import", "tsx", "infra/demo.ts", "setup");
