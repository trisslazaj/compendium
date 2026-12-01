// The map's camera: which point of the map is in the middle of the view, and how far in you are.
// Map units are CSS pixels at zoom 1. Pure functions, so tests can check them.

/** A box in map units. */
export interface Bounds {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

export interface Camera {
	/** The map point at the centre of the view. */
	x: number;
	y: number;
	/** Zoom: screen pixels per map unit. */
	k: number;
}

export const MAX_ZOOM = 4;

export const toScreen = (c: Camera, w: number, h: number, mx: number, my: number): [number, number] => [(mx - c.x) * c.k + w / 2, (my - c.y) * c.k + h / 2];
export const toMap = (c: Camera, w: number, h: number, sx: number, sy: number): [number, number] => [(sx - w / 2) / c.k + c.x, (sy - h / 2) / c.k + c.y];

/** Zooms by `factor`, keeping the map point under (sx, sy) where it is on screen. */
export function zoomAt(c: Camera, w: number, h: number, sx: number, sy: number, factor: number, minK: number): Camera {
	const k = Math.min(MAX_ZOOM, Math.max(minK, c.k * factor));
	const [mx, my] = toMap(c, w, h, sx, sy);
	return { k, x: mx - (sx - w / 2) / k, y: my - (sy - h / 2) / k };
}

/**
 * The camera that shows a box whole, with `pad` screen pixels around it (and `bottom` more under
 * it, and `right` more beside it, where an open card floats), never closer than maxK.
 */
export function fitBounds(b: Bounds, w: number, h: number, pad: number, maxK = 1.6, bottom = 0, right = 0): Camera {
	const bw = Math.max(1, b.maxX - b.minX);
	const bh = Math.max(1, b.maxY - b.minY);
	const k = Math.min(maxK, Math.max(0.02, Math.min((w - 2 * pad - right) / bw, (h - 2 * pad - bottom) / bh)));
	return { x: (b.minX + b.maxX) / 2 + right / (2 * k), y: (b.minY + b.maxY) / 2 + bottom / (2 * k), k };
}

/** The most you can zoom out: a little past seeing the whole map. */
export const minZoom = (fitK: number) => Math.min(0.5, fitK * 0.6);

/** Between two cameras: position straight, zoom in log space, so a fly feels even. */
export function lerpCamera(a: Camera, b: Camera, t: number): Camera {
	return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, k: Math.exp(Math.log(a.k) + (Math.log(b.k) - Math.log(a.k)) * t) };
}

/**
 * The app's one easing, cubic-bezier(.2,.8,.2,1), for animations driven from script: solves the
 * curve's x for t by Newton steps, then returns its y.
 */
export function ease(t: number): number {
	if (t <= 0) return 0;
	if (t >= 1) return 1;
	const [x1, y1, x2, y2] = [0.2, 0.8, 0.2, 1];
	const bx = (u: number) => 3 * x1 * u * (1 - u) ** 2 + 3 * x2 * u * u * (1 - u) + u ** 3;
	const by = (u: number) => 3 * y1 * u * (1 - u) ** 2 + 3 * y2 * u * u * (1 - u) + u ** 3;
	const dx = (u: number) => 3 * x1 * (1 - u) ** 2 + 6 * (x2 - x1) * u * (1 - u) + 3 * (1 - x2) * u * u;
	let u = t;
	for (let i = 0; i < 6; i++) {
		const d = dx(u);
		if (Math.abs(d) < 1e-6) break;
		u -= (bx(u) - t) / d;
		u = Math.min(1, Math.max(0, u));
	}
	return by(u);
}
