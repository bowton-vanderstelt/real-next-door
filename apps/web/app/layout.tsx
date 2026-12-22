import "./shell.css";
import { Shell } from "./shell";
import "./style.css";
import "./workspaces.css";
export const metadata = {
	title: "BowTon Jobs | Small jobs. Big opportunities.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
	return (
		<html lang="en">
			<body>
				<Shell>{children}</Shell>
			</body>
		</html>
	);
}
