import { z } from "zod";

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
] as const;
export const Kind = z.enum(KINDS);
export type Kind = z.infer<typeof Kind>;

export const STATUSES = [
	"in_progress",
	"caught_up",
	"on_hold",
	"revisit",
	"hiatus",
	"dropped",
	"backlog",
	"completed",
] as const;
export const Status = z.enum(STATUSES);
export type Status = z.infer<typeof Status>;
