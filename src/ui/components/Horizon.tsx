import { useMemo } from "react";

/** An engraving for the title at the front of Now. A deterministic skyline, even without cover art. */
export function Horizon({ seed }: { seed: string }) {
	const lines = useMemo(() => {
		let state = 101;
		for (const ch of seed) state = Math.imul(state ^ ch.charCodeAt(0), 16777619);
		const random = () => ((state = Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
		return Array.from({ length: 5 }, (_, index) => {
			const phase = random() * 6;
			const points = Array.from({ length: 181 }, (_, i) => {
				const x = i * 4;
				const height = 27 * Math.cos(i / 16 + phase) + 13 * Math.sin(i / 7 + phase) + 6 * Math.sin(i / 3) + random() * 5;
				const y = 112 + index * 35 + height + 80 * Math.pow(1 - i / 180, 3);
				return [x, y];
			});
			const line = points.map(([x, y]) => x + "," + Math.round(y!)).join(" ");
			return (
				<g key={index}>
					<path d={`M${line}V340H0Z`} fill="var(--color-win)" />
					{Array.from({ length: 16 }, (_, i) => (
						<polyline
							key={i}
							points={line}
							fill="none"
							transform={`translate(${-i * 1.5},${i * 3.5})`}
							stroke="currentColor"
							strokeWidth={i ? 0.65 : 1.25}
							opacity={(1 - i / 16) * (0.45 + index * 0.09)}
						/>
					))}
				</g>
			);
		});
	}, [seed]);
	return (
		<svg className="horizon" viewBox="0 0 720 320" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
			<g className="daylight">
				{[76, 94, 114, 136, 160, 186, 214].map((r) => (
					<circle key={r} cx="524" cy="115" r={r} fill="none" stroke="currentColor" strokeOpacity=".26" strokeWidth=".75" />
				))}
				<circle cx="524" cy="115" r="60" fill="var(--color-accent)" />
			</g>
			{lines}
		</svg>
	);
}
