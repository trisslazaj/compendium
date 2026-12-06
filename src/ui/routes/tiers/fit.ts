// How wide the covers in an open tier are drawn (Tiers.tsx). They're small, so a tier shows a lot of
// works in a few rows, and they're sized to the column: as many as fit at the narrowest size, each
// widened a little so a full row runs from one edge of the column to the other.

/** The narrowest a cover is drawn, in pixels. */
export const COVER_MIN = 64;
/** The space between two covers in a row, in pixels (theme.css reads it as --gap). */
export const COVER_GAP = 12;

/** The cover width for a row `room` pixels wide. */
export function coverWidth(room: number, min = COVER_MIN, gap = COVER_GAP): number {
	if (!(room > min)) return min;
	const perRow = Math.floor((room + gap) / (min + gap));
	return Math.floor((room - (perRow - 1) * gap) / perRow);
}
