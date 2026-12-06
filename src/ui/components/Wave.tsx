import { memo, useEffect, useRef } from "react";
import { inkOf } from "../lib/ink";
import { reducedMotion } from "../lib/motion";
import { heightAt, linesOf, startOf, type Share } from "../lib/wave";

// The wave across the top of Stats and Tiers: a few lines that drift slowly, one for each kind of
// thing in the set it's given (lib/wave.ts says how a set becomes lines). When the set changes (another
// year, another tier) every line eases to its new height, so the water settles into the next
// shape; nothing is swapped. It's drawn on a canvas in the element's own text colour, only while
// it's on screen, and it stands still when the system asks for reduced motion.

/** How quickly a line reaches a new height, in seconds: about two thirds of the way in this long. */
const SETTLE = 0.32;

interface Drawn {
	crests: number;
	start: number;
	height: number;
	ink: number;
	toHeight: number;
	toInk: number;
}

export const Wave = memo(function Wave({
	shares,
	energy = 1,
	className,
	label,
}: {
	shares: Share[];
	/** How big this set is beside the biggest the page shows, 0 to 1. */
	energy?: number;
	className?: string;
	/** What the wave shows, for a screen reader. Without one it's decoration. */
	label?: string;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const drawn = useRef(new Map<string, Drawn>());
	const wake = useRef<() => void>(() => {});
	const want = shares.map((s) => `${s.kind}:${s.n}`).join(",") + `|${energy.toFixed(3)}`;

	// The set changed: give every line its new height and darkness to ease toward. A kind that left
	// eases to nothing and is dropped once it's flat.
	useEffect(() => {
		const lines = linesOf(shares, energy);
		const next = new Map(lines.map((l) => [l.kind, l]));
		for (const [kind, d] of drawn.current) {
			if (!next.has(kind)) d.toHeight = d.toInk = 0;
		}
		for (const l of lines) {
			const d = drawn.current.get(l.kind);
			if (d) Object.assign(d, { toHeight: l.height, toInk: l.ink });
			else drawn.current.set(l.kind, { crests: l.crests, start: startOf(l.kind), height: 0, ink: 0, toHeight: l.height, toInk: l.ink });
		}
		wake.current();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [want]);

	useEffect(() => {
		const el = canvas.current;
		const ctx = el?.getContext("2d");
		if (!el || !ctx) return;
		const still = reducedMotion();
		let frame = 0;
		let seen = true;
		let last = 0;
		let t = 0;

		const paint = (dt: number) => {
			const ratio = window.devicePixelRatio || 1;
			const w = el.clientWidth;
			const h = el.clientHeight;
			if (el.width !== Math.round(w * ratio) || el.height !== Math.round(h * ratio)) {
				el.width = Math.round(w * ratio);
				el.height = Math.round(h * ratio);
			}
			ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
			ctx.clearRect(0, 0, w, h);
			if (!w || !h) return;
			const [r, g, b] = inkOf(el);
			const ease = still ? 1 : 1 - Math.exp(-dt / SETTLE);
			const reach = h / 2 - 2;
			ctx.lineJoin = "round";
			// The line the waves leave and come back to: still water is this alone.
			ctx.beginPath();
			ctx.moveTo(0, Math.round(h / 2) + 0.5);
			ctx.lineTo(w, Math.round(h / 2) + 0.5);
			ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.16)`;
			ctx.lineWidth = 1;
			ctx.stroke();
			for (const [kind, d] of drawn.current) {
				d.height += (d.toHeight - d.height) * ease;
				d.ink += (d.toInk - d.ink) * ease;
				if (d.toHeight === 0 && d.height < 0.004) {
					drawn.current.delete(kind);
					continue;
				}
				ctx.beginPath();
				for (let x = 0; x <= w; x += 3) {
					const y = h / 2 - reach * d.height * heightAt(d.crests, d.start, x / w, t);
					if (x === 0) ctx.moveTo(x, y);
					else ctx.lineTo(x, y);
				}
				ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${d.ink.toFixed(3)})`;
				ctx.lineWidth = d.ink > 0.8 ? 1.4 : 1.1;
				ctx.stroke();
			}
		};

		const tick = (now: number) => {
			const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
			last = now;
			t += dt;
			paint(dt);
			frame = seen && !document.hidden ? requestAnimationFrame(tick) : 0;
		};
		const run = () => {
			if (still) return paint(1);
			if (frame || !seen || document.hidden) return;
			last = 0;
			frame = requestAnimationFrame(tick);
		};
		wake.current = run;

		const onScreen = new IntersectionObserver(([entry]) => {
			seen = !!entry?.isIntersecting;
			run();
		});
		onScreen.observe(el);
		const resized = new ResizeObserver(() => (still || !frame ? paint(0) : undefined));
		resized.observe(el);
		document.addEventListener("visibilitychange", run);
		run();
		return () => {
			cancelAnimationFrame(frame);
			onScreen.disconnect();
			resized.disconnect();
			document.removeEventListener("visibilitychange", run);
			wake.current = () => {};
		};
	}, []);

	return <canvas ref={canvas} className={className} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
});
