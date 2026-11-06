// STUB: Stats as a year in covers with a written summary (docs/design/README.md, "Stats").
import type { StatsView } from "../shared/rpc";
import type { Db } from "./db/database";

export function getStats(_db: Db, p: { year: number | null; includeProvisional: boolean }): StatsView {
	const year = p.year ?? new Date().getFullYear();
	return { year, years: [], lede: "Stats aren't implemented yet.", months: [], allTime: "", notes: [], undated: 0 };
}
