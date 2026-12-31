import { memo, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { horizon } from "../lib/horizon";
import { contentEl } from "../lib/motion";
import { previewSrc } from "./Cover";

export interface Size {
	width: number;
	height: number;
}

/** The size of the scrolling content area, as it changes (the window, or the sidebar sliding away). */
export function useContentSize(): Size {
	// Nothing until the page is in place: the page before may have left the area another height.
	const [size, setSize] = useState<Size>({ width: 0, height: 0 });
	useLayoutEffect(() => {
		const el = contentEl();
		if (!el) return;
		const update = () => setSize((was) => (was.width === el.clientWidth && was.height === el.clientHeight ? was : { width: el.clientWidth, height: el.clientHeight }));
		update();
		const watch = new ResizeObserver(update);
		watch.observe(el);
		return () => watch.disconnect();
	}, []);
	return size;
}

/** While the size is changing, the picture stretches; it's drawn again once the size settles. */
function useSettled(size: Size): Size {
	const [settled, setSettled] = useState(size);
	if (!settled.width && size.width) setSettled(size);
	useEffect(() => {
		if (settled === size) return;
		const t = setTimeout(() => setSettled(size), 120);
		return () => clearTimeout(t);
	}, [size, settled]);
	return settled;
}

/**
 * What's behind Now: the horizon, or a picture (`src`). It stays put while the page scrolls over it,
 * and it's only ever a background: nothing in it can be pointed at, clicked or read out. `finished` is
 * null until it's known what to draw.
 */
export const Backdrop = memo(function Backdrop({ finished, src, size }: { finished: (number | null)[] | null; src: string | null; size: Size }) {
	return (
		<div className="backdrop-hold" aria-hidden="true">
			{finished && (
				<div className={src ? "backdrop picture" : "backdrop"} style={{ height: Math.max(0, size.height - 1) }}>
					{src ? (
						<img key={src} src={previewSrc(src)} alt="" draggable={false} onLoad={(e) => e.currentTarget.classList.add("in")} />
					) : (
						<Horizon finished={finished} size={size} />
					)}
				</div>
			)}
		</div>
	);
});

function Horizon({ finished, size }: { finished: (number | null)[]; size: Size }) {
	const { width, height } = useSettled(size);
	const view = useMemo(() => (width && height ? horizon(finished, width, height) : null), [finished, width, height]);
	if (!view) return null;
	const { sun, rings, hills, echo } = view;
	return (
		<svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid slice">
			<defs>
				<radialGradient id="sun-glow">
					<stop offset="0" stopColor="var(--color-accent)" stopOpacity=".3" />
					<stop offset="1" stopColor="var(--color-accent)" stopOpacity="0" />
				</radialGradient>
			</defs>
			<circle cx={sun.x} cy={sun.y} r={sun.r * 3.2} fill="url(#sun-glow)" />
			{rings.map((r) => (
				<circle key={r} className="ring" cx={sun.x} cy={sun.y} r={r} />
			))}
			<circle cx={sun.x} cy={sun.y} r={sun.r} fill="var(--color-accent)" />
			{hills.map(({ points, ink }, n) => (
				<g key={n}>
					<path d={`M${points}V${height + 200}H-60Z`} />
					{Array.from({ length: echo.count }, (_, i) => (
						<polyline key={i} points={points} transform={`translate(${i * echo.x},${i * echo.y})`} strokeWidth={i ? 1 : 1.8} opacity={(1 - i / echo.count) * ink} />
					))}
				</g>
			))}
		</svg>
	);
}
