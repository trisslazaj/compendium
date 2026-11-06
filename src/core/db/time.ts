// One place for every timestamp and date the app writes.
// - Timestamps are ISO 8601 UTC in exactly one format: 2026-11-06T12:00:00.000Z
// - Calendar dates (started_on, finished_on, backup file names) use your local calendar: 2026-11-06

export type Clock = () => Date;
export const systemClock: Clock = () => new Date();

export function nowIso(clock: Clock = systemClock): string {
	return clock().toISOString();
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

export function todayLocal(clock: Clock = systemClock): string {
	const d = clock();
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local date and time for file names: 2026-11-06-1430 */
export function stampLocal(clock: Clock = systemClock): string {
	const d = clock();
	return `${todayLocal(() => d)}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}
