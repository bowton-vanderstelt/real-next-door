import Link from "next/link";
import { Tracker } from "../tracker";
export default function Weather() {
	return (
		<main>
			<Link href="/community">Neighborhood</Link> · <Link href="/">Home</Link>
			<h1>Weather alerts</h1>
			<Tracker full />
		</main>
	);
}
