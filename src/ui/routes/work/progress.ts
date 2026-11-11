import type { EntryView, Progress, Unit, WorkView } from "../../../shared/rpc";

// Progress arithmetic and wording for the work page. Pure functions, so they're unit-tested
// (tests/ui-work-palette.test.ts).

/** −1 on the stepper: steps back a season boundary on shows; undefined when there's nothing sensible to do. */
export function stepBack(p: Progress, isShow: boolean, seasons: number[] | null): Partial<Progress> | undefined {
	if (p.value === null || p.text) return undefined;
	const v = Math.round((p.value - 1) * 2) / 2;
	if (v > 0) return { value: v };
	if (isShow && p.season !== null && p.season > 1) {
		const last = seasons?.[p.season - 2];
		return last ? { season: p.season - 1, value: last } : undefined;
	}
	return isShow ? { value: null, season: null } : { value: null };
}

/** How far along, 0–1, or null when the total isn't known. Shows count episodes across seasons. */
export function progressFraction(p: Progress, work: Pick<WorkView, "kind" | "totalUnits" | "seasonEpisodes">): number | null {
	if (p.text) return null;
	const seasons = work.kind === "show" ? work.seasonEpisodes : null;
	if (seasons?.length) {
		const total = seasons.reduce((a, b) => a + b, 0);
		if (!total) return null;
		if (p.value === null) return 0;
		const season = Math.min(Math.max(1, p.season ?? 1), seasons.length);
		const before = seasons.slice(0, season - 1).reduce((a, b) => a + b, 0);
		return Math.min(1, (before + p.value) / total);
	}
	if (!work.totalUnits) return null;
	return p.value === null ? 0 : Math.min(1, p.value / work.totalUnits);
}

/** "Ch. 42 of 120", "S2 E4 of 10", the free-text note, or "Not started". */
export function progressText(entry: Pick<EntryView, "progress" | "progressLabel">, work: Pick<WorkView, "kind" | "totalUnits" | "seasonEpisodes">): string {
	const p = entry.progress;
	if (p.text) return p.text;
	if (p.value === null || !entry.progressLabel) return "Not started";
	if (work.kind === "show" && work.seasonEpisodes?.length && p.season !== null) {
		const inSeason = work.seasonEpisodes[p.season - 1];
		return inSeason ? `${entry.progressLabel} of ${inSeason}` : entry.progressLabel;
	}
	return work.totalUnits && work.kind !== "show" ? `${entry.progressLabel} of ${work.totalUnits}` : entry.progressLabel;
}

/** "Ch. 42", "S2 E4", "Vol. 8.5": the same shapes the core uses for progress labels. */
export function progressShort(p: Progress, unit: Unit): string | null {
	if (p.value === null) return null;
	switch (p.unit ?? unit) {
		case "chapter":
			return `Ch. ${p.value}`;
		case "episode":
			return p.season !== null ? `S${p.season} E${p.value}` : `Ep. ${p.value}`;
		case "volume":
			return `Vol. ${p.value}`;
		case "page":
			return `p. ${p.value}`;
		case "track":
			return `Track ${p.value}`;
		default:
			return null;
	}
}
