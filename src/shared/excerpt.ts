// A note's first words on one line (docs/SPEC.md, "Commonplace"): what a related note's chip or row
// shows. The core writes it into ClipRelated (src/core/clips.ts) and the window makes the same one
// for a note just picked, so a chip reads the same before and after it's saved.

/** At most `max` characters, cut at a word where there's one near, with "…" when cut. */
export function excerptOf(body: string, max = 90): string {
	const line = body.replace(/\s+/g, " ").trim();
	if (line.length <= max) return line;
	const cut = line.slice(0, max);
	const space = cut.lastIndexOf(" ");
	return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?–—-]+$/, "")}…`;
}
