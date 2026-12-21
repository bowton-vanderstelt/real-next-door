import "./style.css";
export const metadata = { title: "BowTon Jobs | Neighborhood access" };
export default function Layout({ children }: { children: React.ReactNode }) {
	return (
		<html lang="en">
			<body>{children}</body>
		</html>
	);
}
