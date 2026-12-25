// How the board's lines are drawn: a curve that leaves and arrives straight, down or to the side. A line
// down is two strands that twist round each other a little; one to the side is a single dotted thread.
import type { Point } from "./layout";

/** Steps along a line. */
export const SEG = 34;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** From p to q, its middle pushed off by (ox, oy) as it swings. `leave` and `arrive` point away from what's at each end. */
export function curve(p: Point, q: Point, ox = 0, oy = 0, leave: Point = [0, 1], arrive: Point = [0, -1]): Point[] {
	const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
	const gap = dx * leave[0] + dy * leave[1];
	const across = Math.abs(dx * leave[1] - dy * leave[0]);
	const facing = leave[0] === -arrive[0] && leave[1] === -arrive[1];
	const pull = gap > 0 && facing ? clamp(gap * 0.52, 18, 190) : clamp(Math.abs(gap) * 0.5 + across * 0.25 + 40, 40, 190);
	const a: Point = [p[0] + leave[0] * pull + ox * 1.33, p[1] + leave[1] * pull + oy * 1.33];
	const b: Point = [q[0] + arrive[0] * pull + ox * 1.33, q[1] + arrive[1] * pull + oy * 1.33];
	const points: Point[] = [];
	for (let i = 0; i <= SEG; i++) {
		const t = i / SEG;
		const u = 1 - t;
		const [A, B, C, D] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
		points.push([A * p[0] + B * a[0] + C * b[0] + D * q[0], A * p[1] + B * a[1] + C * b[1] + D * q[1]]);
	}
	return points;
}

/** One strand along a curve: `amp` wide, twisting the `sign` way, drawn between two fractions of its length. */
export function strand(ctx: CanvasRenderingContext2D, pts: Point[], amp: number, phase: number, sign: 1 | -1, from = 0, to = 1) {
	const n = pts.length - 1;
	let length = 0;
	for (let i = 1; i <= n; i++) length += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
	const turns = Math.max(1, length / 120);
	let drawing = false;
	ctx.beginPath();
	for (let i = 0; i <= n; i++) {
		const t = i / n;
		if (t < from || t > to) continue;
		const p = pts[Math.max(0, i - 1)]!;
		const q = pts[Math.min(n, i + 1)]!;
		const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
		const off = sign * amp * Math.sin(Math.PI * t) * Math.sin(t * Math.PI * turns * (sign > 0 ? 1 : 0.8) + phase);
		const x = pts[i]![0] - ((q[1] - p[1]) / len) * off;
		const y = pts[i]![1] + ((q[0] - p[0]) / len) * off;
		if (drawing) ctx.lineTo(x, y);
		else ctx.moveTo(x, y);
		drawing = true;
	}
	ctx.stroke();
}

/** A drawing's stroke, smoothed through its points. */
export function stroke(ctx: CanvasRenderingContext2D, pts: Point[], ox = 0, oy = 0) {
	if (!pts.length) return;
	ctx.beginPath();
	ctx.moveTo(ox + pts[0]![0], oy + pts[0]![1]);
	for (let i = 1; i < pts.length - 1; i++) {
		const [p, q] = [pts[i]!, pts[i + 1]!];
		ctx.quadraticCurveTo(ox + p[0], oy + p[1], ox + (p[0] + q[0]) / 2, oy + (p[1] + q[1]) / 2);
	}
	const last = pts.at(-1)!;
	ctx.lineTo(ox + last[0], oy + last[1]);
	ctx.stroke();
}
