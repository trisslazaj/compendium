import { memo, useEffect, useRef } from "react";
import { reducedMotion } from "../../lib/motion";

/** A copperplate rosette. Nine sectors deform the plate in proportion to their tier's population. */
export const Engraving = memo(function Engraving({ counts }: { counts: number[] }) {
	const ref = useRef<HTMLCanvasElement>(null);
	useEffect(() => {
		const canvas = ref.current;
		const pen = canvas?.getContext("2d");
		if (!canvas || !pen || !counts.length) return;
		const peak = Math.max(1, ...counts);
		const weights = counts.map((n) => Math.sqrt(n / peak));
		const tau = 2 * Math.PI;
		let frame = 0;
		let firstDraw = true;
		const draw = () => {
			cancelAnimationFrame(frame);
			const width = canvas.clientWidth;
			const height = canvas.clientHeight;
			if (!width || !height) return;
			const dpr = Math.min(window.devicePixelRatio || 1, 2);
			canvas.width = Math.round(width * dpr);
			canvas.height = Math.round(height * dpr);
			pen.scale(dpr, dpr);
			pen.translate(width * 0.5, height * 0.5);
			const scale = Math.min(width / 330, height / 202);
			pen.scale(scale, scale);
			pen.rotate(-0.21);
			// Project a folded, annular sheet. Each closed line is one pass of the engraving tool.
			const engrave = (line: number) => {
				const t = line / 89;
				pen.beginPath();
				for (let step = 0; step <= 240; step++) {
					const a = tau * step / 240;
					const sector = step / 240 * weights.length;
					const i = Math.floor(sector);
					const blend = (1 - Math.cos(Math.PI * (sector - i))) / 2;
					const weight = (weights[i % weights.length] ?? 0) * (1 - blend) + (weights[(i + 1) % weights.length] ?? 0) * blend;
					const fold = Math.cos(3 * a + 3.8 * t + 0.6 * Math.sin(2 * a));
					const radius = 35 + 78 * t + (5 + 18 * t) * fold + 7 * weight;
					const x = radius * Math.cos(a) * 1.12 + 13 * Math.sin(t * Math.PI);
					const y = radius * Math.sin(a) * 0.63 + 16 * Math.sin(2 * a - t * 3) + 9 * Math.cos(a + t * 6);
					if (step === 0) pen.moveTo(x, y);
					else pen.lineTo(x, y);
				}
				pen.closePath();
				pen.strokeStyle = `rgba(255, ${Math.round(165 + 45 * t)}, ${Math.round(105 + 53 * t)}, ${0.49 + 0.39 * t})`;
				pen.lineWidth = 0.76;
				pen.stroke();
			};
			const animate = firstDraw && !reducedMotion();
			firstDraw = false;
			const started = performance.now();
			let drawn = 0;
			const print = (now: number) => {
				const elapsed = Math.min(1, Math.max(0, (now - started) / 620));
				const end = animate ? Math.ceil(90 * (1 - (1 - elapsed) ** 2)) : 90;
				while (drawn < end) engrave(drawn++);
				if (drawn < 90) frame = requestAnimationFrame(print);
			};
			print(started);
		};
		const observer = new ResizeObserver(draw);
		observer.observe(canvas);
		return () => { observer.disconnect(); cancelAnimationFrame(frame); };
	}, [counts]);
	return <canvas ref={ref} className="tier-engraving" aria-hidden="true" />;
}, (previous, next) => previous.counts.length === next.counts.length && previous.counts.every((n, i) => n === next.counts[i]));
