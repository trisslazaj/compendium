/**
 * The colour an engraving is cut in: the element's own CSS `color`, as red, green and blue, so a
 * canvas drawing follows the theme (routes/tiers/Engraving.tsx, routes/stats/Plate.tsx). Browsers
 * report it as "rgb(210, 105, 63)" or, for a mixed colour, "color(srgb 0.82 0.41 0.25)".
 */
export function inkOf(el: Element): [number, number, number] {
	const css = getComputedStyle(el).color;
	const n = (css.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).slice(0, 3).map(Number);
	if (n.length < 3 || n.some(Number.isNaN)) return [226, 150, 110];
	const scale = css.startsWith("color(") ? 255 : 1;
	return [Math.round(n[0]! * scale), Math.round(n[1]! * scale), Math.round(n[2]! * scale)];
}
