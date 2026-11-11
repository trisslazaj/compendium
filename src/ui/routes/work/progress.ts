import { nextProgress } from "../../../shared/progress";
import type { EntryView, Progress, Unit, WorkView } from "../../../shared/rpc";

// Progress arithmetic and wording for the work page, and for the banner on Home, which shows the
// same line and bar. Pure functions, so they're unit-tested (tests/ui-work-palette.test.ts,
// tests/home.test.ts).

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

/** The banner's main button: log the next unit, or finish. */
export type NextStep = { log: true; label: string } | { log: false; label: "Mark Finished" };

const FINISH: NextStep = { log: false, label: "Mark Finished" };

/**
 * What the banner on Home offers for an in-progress work, worded as exactly what a click records:
 * "Log Ch. 30", "Log S4 E1" (the same +1 as the round + on a card, season rollover included), or
 * "Mark Finished" when there's no next unit to log: the work doesn't count any (books, movies and
 * games by default), its progress is a note (+1 would throw the note away; the work page won't
 * either), or it's already at the known end.
 */
export function nextStep(
	p: Progress,
	work: Pick<WorkView, "kind" | "unit" | "totalUnits" | "seasonEpisodes">,
): NextStep {
	const unit = p.unit ?? work.unit;
	if (unit === "none" || p.text) return FINISH;
	if (p.value !== null && progressFraction(p, work) === 1) return FINISH;
	const next = nextProgress(p, work, 1);
	const label = progressShort({ ...p, season: next.season, value: next.value }, unit);
	return label ? { log: true, label: `Log ${label}` } : FINISH;
}
