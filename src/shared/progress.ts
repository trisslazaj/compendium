// What +1 does to progress, as plain arithmetic. The core's bumpProgress records it; Home's banner
// names it on its button ("Log Ch. 30"), so the label always says what the click will record.
import type { Kind, Progress } from "./rpc";

export interface NextProgress {
	season: number | null;
	value: number;
	/** The step lands on (or past) the known end: the last chapter, the last episode of the last season. */
	reachedEnd: boolean;
}

/**
 * Progress after +1 (or +½ for chapters and volumes). Starting from nothing is the first unit (a
 * show's S1 E1). A show rolls over to the next season when the season's episode count is known.
 */
export function nextProgress(
	p: Pick<Progress, "season" | "value">,
	work: { kind: Kind; totalUnits: number | null; seasonEpisodes: number[] | null },
	delta: 1 | 0.5,
): NextProgress {
	const isShow = work.kind === "show";
	const seasons = work.seasonEpisodes;
	let season = p.season;
	let value: number;
	if (p.value === null) {
		value = delta;
		if (isShow && season === null) season = 1;
	} else {
		value = Math.round((p.value + delta) * 2) / 2;
		const inSeason = isShow && seasons && season !== null ? seasons[season - 1] : undefined;
		if (inSeason !== undefined && value > inSeason) {
			season = (season ?? 1) + 1;
			value = 1;
		}
	}

	let reachedEnd = false;
	if (isShow && seasons && season !== null) {
		reachedEnd = season === seasons.length && value >= seasons[seasons.length - 1]!;
	} else if (work.totalUnits) {
		reachedEnd = value >= work.totalUnits;
	}
	return { season, value, reachedEnd };
}
