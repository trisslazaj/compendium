import { z } from "zod";
import type { Kind as KindT, Status as StatusT, Unit as UnitT } from "../shared/rpc";

export const KINDS = [
	"movie",
	"show",
	"anime",
	"manga",
	"manhwa",
	"manhua",
	"light_novel",
	"web_novel",
	"book",
	"comic",
	"game",
	"album",
] as const satisfies readonly KindT[];
export const Kind = z.enum(KINDS);
export type Kind = KindT;

/** COMPENDIUM order: the order of status tabs and of sections in the "All" view. */
export const STATUSES = [
	"in_progress",
	"caught_up",
	"on_hold",
	"revisit",
	"hiatus",
	"dropped",
	"backlog",
	"completed",
] as const satisfies readonly StatusT[];
export const Status = z.enum(STATUSES);
export type Status = StatusT;

export const UNITS = ["episode", "chapter", "volume", "page", "track", "none"] as const satisfies readonly UnitT[];
export const Unit = z.enum(UNITS);
export type Unit = UnitT;

/** Statuses where a new rating defaults to provisional. */
export const UNFINISHED: ReadonlySet<Status> = new Set(["backlog", "in_progress", "caught_up", "on_hold", "revisit", "hiatus"]);

export const DEFAULT_UNIT: Record<Kind, Unit> = {
	movie: "none",
	show: "episode",
	anime: "episode",
	manga: "chapter",
	manhwa: "chapter",
	manhua: "chapter",
	web_novel: "chapter",
	light_novel: "volume",
	comic: "volume",
	book: "none",
	game: "none",
	album: "none",
};

/** Units where +0.5 makes sense (Vol. 8.5, Ch. 102.5). */
export const HALF_STEP_UNITS: ReadonlySet<Unit> = new Set(["chapter", "volume"]);
