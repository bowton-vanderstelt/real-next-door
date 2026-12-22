"use client";
import { useEffect, useRef, useState } from "react";
export type Pin = { x: number; y: number };
const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
const spots = [
	{ name: "Willow Park", street: "12 Maple Lane & Willow Way", x: 195, y: 240 },
	{ name: "Creek bridge", street: "48 Brook Road & Pine Walk", x: 380, y: 620 },
	{
		name: "Garden green",
		street: "85 Meadow Trail & Elm Court",
		x: 846,
		y: 820,
	},
];
let loading: Promise<void> | undefined;
function maps() {
	if (!loading)
		loading = new Promise((resolve, reject) => {
			const s = document.createElement("script");
			s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key ?? "")}&libraries=places,marker&v=weekly`;
			s.onload = () => resolve();
			s.onerror = reject;
			document.head.append(s);
		});
	return loading;
}
const clamp = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
function GooglePicker({
	select,
	fallback,
}: {
	select: (p: Pin) => void;
	fallback: () => void;
}) {
	const canvas = useRef<HTMLDivElement>(null),
		search = useRef<HTMLDivElement>(null);
	useEffect(() => {
		let disposed = false;
		const events: google.maps.MapsEventListener[] = [];
		async function init() {
			await maps();
			if (!canvas.current || !search.current || disposed) return;
			const map = new google.maps.Map(canvas.current, {
				mapId: "DEMO_MAP_ID",
				zoom: 15,
				center: { lat: 39.75, lng: -104.95 },
				streetViewControl: false,
				mapTypeControl: false,
			});
			const marker = new google.maps.marker.AdvancedMarkerElement({ map });
			const input = new google.maps.places.PlaceAutocompleteElement({
				includedPrimaryTypes: ["park"],
			});
			search.current.replaceChildren(input);
			function drop(pos: google.maps.LatLng) {
				const bounds = map.getBounds();
				if (!bounds || disposed) return;
				const sw = bounds.getSouthWest(),
					ne = bounds.getNorthEast();
				marker.position = pos;
				// Map only the relative position in the selected viewport onto the fictional neighborhood.
				select({
					x: clamp((1000 * (pos.lng() - sw.lng())) / (ne.lng() - sw.lng())),
					y: clamp((1000 * (ne.lat() - pos.lat())) / (ne.lat() - sw.lat())),
				});
			}
			events.push(
				map.addListener("click", (e: google.maps.MapMouseEvent) => {
					if (e.latLng) drop(e.latLng);
				}),
			);
			input.addEventListener("gmp-select", async (event) => {
				try {
					const place = (
						event as google.maps.places.PlacePredictionSelectEvent
					).placePrediction.toPlace();
					await place.fetchFields({ fields: ["location"] });
					if (!disposed && place.location) {
						const location = place.location;
						map.setCenter(location);
						drop(location);
					}
				} catch {
					if (!disposed) fallback();
				}
			});
		}
		init().catch(() => {
			if (!disposed) fallback();
		});
		return () => {
			disposed = true;
			for (const e of events) e.remove();
		};
	}, [select, fallback]);
	return (
		<>
			<div ref={search} />
			<div className="googleCanvas" ref={canvas} />
			<p>
				Choose a park or drop a pin. Only its relative position on the demo grid
				is attached.
			</p>
		</>
	);
}
export function LocationPicker({
	initial,
	apply,
}: {
	initial?: Pin;
	apply: (p?: Pin) => void;
}) {
	const [pin, select] = useState<Pin | undefined>(initial);
	const [zoom, scale] = useState(1),
		[query, search] = useState("");
	const [live, switchMap] = useState(!!key);
	const [fallback] = useState(() => () => switchMap(false));
	const center = pin ?? { x: 500, y: 500 };
	const offset = (value: number) =>
		Math.min(0, Math.max(100 - zoom * 100, 50 - (value * zoom) / 10));
	const left = offset(center.x),
		top = offset(center.y);
	const results = spots.filter((s) =>
		`${s.name} ${s.street}`.toLowerCase().includes(query.trim().toLowerCase()),
	);
	return (
		<>
			{live ? (
				<>
					<GooglePicker select={select} fallback={fallback} />
					<button type="button" onClick={fallback}>
						Use demo map
					</button>
				</>
			) : (
				<>
					<label>
						Address or cross-street
						<input
							type="search"
							placeholder="Try Maple Lane or Creek bridge"
							value={query}
							onChange={(e) => search(e.target.value)}
						/>
					</label>
					<div className="mapStage">
						<button
							type="button"
							aria-label="Drop a pin on the demo map · Willow Park Creek bridge Garden green"
							className="dropMap"
							onClick={(e) => {
								const b = e.currentTarget.getBoundingClientRect();
								select({
									x: clamp(
										(((e.detail ? (e.clientX - b.left) / b.width : 0.5) * 100 -
											left) *
											10) /
											zoom,
									),
									y: clamp(
										(((e.detail ? (e.clientY - b.top) / b.height : 0.5) * 100 -
											top) *
											10) /
											zoom,
									),
								});
							}}
						>
							<div
								className="mapPaper"
								style={{
									width: `${zoom * 100}%`,
									height: `${zoom * 100}%`,
									left: `${left}%`,
									top: `${top}%`,
								}}
							>
								{spots.map((s) => (
									<small
										key={s.name}
										style={{ left: `${s.x / 10}%`, top: `${s.y / 10}%` }}
									>
										{s.name}
									</small>
								))}
								{pin && (
									<b
										className="mapDot"
										style={{ left: `${pin.x / 10}%`, top: `${pin.y / 10}%` }}
									/>
								)}
							</div>
						</button>
						<div className="mapZoom">
							{[1, -1].map((n) => (
								<button
									key={n}
									type="button"
									aria-label={n > 0 ? "Zoom in" : "Zoom out"}
									onClick={() => scale(Math.min(4, Math.max(1, zoom + n)))}
								>
									{n > 0 ? "+" : "−"}
								</button>
							))}
						</div>
					</div>
					{results.map(({ name, street, x, y }) => (
						<button
							className="spot"
							type="button"
							key={name}
							onClick={() => select({ x, y })}
						>
							<b>{name}</b>
							<small>{street}</small>
						</button>
					))}
					{!results.length && (
						<p>No demo address matches. Drop a pin instead.</p>
					)}
					{process.env.NODE_ENV === "development" && !key && (
						<small>
							Demo map · Set NEXT_PUBLIC_GOOGLE_MAPS_API_KEY to use Google Maps.
						</small>
					)}
				</>
			)}
			<p aria-live="polite">
				{pin
					? `Private demo pin · ${pin.x}, ${pin.y}`
					: "Select a fictional location"}
			</p>
			<button
				type="button"
				className="attach"
				disabled={!pin}
				onClick={() => apply(pin)}
			>
				Attach location
			</button>
			{initial && (
				<button type="button" onClick={() => apply()}>
					Remove location
				</button>
			)}
		</>
	);
}
export function Wheel({
	format,
	label,
	values,
	value,
	change,
}: {
	format?: (value: number) => string;
	label: string;
	values: number[];
	value: number;
	change: (v: number) => void;
}) {
	const el = useRef<HTMLDivElement>(null);
	const index = values.indexOf(value);
	useEffect(() => {
		const node = el.current;
		if (node) node.scrollTop = index * 48;
	}, [index]);
	function choose(i: number) {
		const next = Math.max(0, Math.min(values.length - 1, i));
		change(values[next]);
	}
	return (
		<div>
			<b>{label}</b>
			<div
				ref={el}
				className="drum"
				role="spinbutton"
				aria-label={label}
				aria-valuemin={values[0]}
				aria-valuemax={values.at(-1)}
				aria-valuetext={format?.(value)}
				aria-valuenow={value}
				tabIndex={0}
				onKeyDown={(e) => {
					const keys: Record<string, number> = {
						ArrowUp: index + 1,
						ArrowDown: index - 1,
						Home: 0,
						End: values.length - 1,
					};
					if (Object.hasOwn(keys, e.key)) {
						e.preventDefault();
						choose(keys[e.key]);
					}
				}}
				onScroll={(e) => {
					const pos = e.currentTarget.scrollTop / 48;
					if (Math.abs(pos - Math.round(pos)) < 0.01) choose(Math.round(pos));
				}}
				onClick={(e) => {
					const node = e.currentTarget;
					choose(
						Math.floor(
							(e.clientY - node.getBoundingClientRect().top + node.scrollTop) /
								48,
						) - 2,
					);
				}}
			>
				{values.map((n) => (
					<div aria-hidden="true" key={n} data-selected={n === value}>
						{format ? format(n) : n}
					</div>
				))}
			</div>
		</div>
	);
}
