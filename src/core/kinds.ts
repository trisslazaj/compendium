import { z } from "zod";
import { BUILTIN_KINDS, builtinRegistry, isBuiltinKind, KIND_ID } from "../shared/kinds";
import type { Kind as KindT, Status as StatusT, Unit as UnitT } from "../shared/rpc";

// Validation for the app's vocabulary. What a kind is called, its default unit and so on live in
// the registry (src/shared/kinds.ts); whether an id is one of *your* kinds is checked against the
// library's registry (src/core/customKinds.ts), because custom kinds are data, not code.

/** A well-formed kind id. Doesn't say the kind exists: check that with assertKnownKind. */
export const KindId = z.string().max(40, "A kind id is at most 40 characters").regex(KIND_ID, "A kind id is lowercase letters, digits and _");
export type Kind = KindT;

/** One of the 12 built-in kinds: what source hits carry. */
export const BuiltinKind = z.enum(BUILTIN_KINDS);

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

const Words = (what: string) => z.string().trim().min(1, `${what} is needed`).max(40, `${what} is at most 40 characters`);

/** One custom kind, as stored in the custom_kinds setting. */
export const CustomKindZ = z.object({
	id: KindId.refine((id) => !isBuiltinKind(id), { message: "That id belongs to a built-in kind" }),
	name: Words("A name"),
	plural: Words("A plural"),
	unit: Unit,
	verb: Words("A verb"),
	finishVerb: Words("A finish verb").optional(),
	coverShape: z.enum(["portrait", "square"]),
});

/** The whole custom_kinds setting: ids and names unique, so menus and the COMPENDIUM file can tell kinds apart. */
export const CustomKindsZ = z
	.array(CustomKindZ)
	.max(100)
	.superRefine((list, ctx) => {
		const ids = new Set<string>();
		const names = new Set(builtinRegistry.all.map((b) => b.label.toLowerCase()));
		for (const k of list) {
			if (ids.has(k.id)) ctx.addIssue({ code: "custom", message: `Two custom kinds share the id "${k.id}"` });
			if (names.has(k.name.toLowerCase())) ctx.addIssue({ code: "custom", message: `There's already a kind called "${k.name}"` });
			ids.add(k.id);
			names.add(k.name.toLowerCase());
		}
	});

/** A kind id that is neither built-in nor one of your custom kinds, about to be written somewhere. */
export class UnknownKindError extends Error {
	constructor(id: string) {
		super(`"${id}" isn't a kind Compendium knows. Add it as a custom kind first.`);
		this.name = "UnknownKindError";
	}
}

/** Statuses where a new rating defaults to provisional. */
export const UNFINISHED: ReadonlySet<Status> = new Set(["backlog", "in_progress", "caught_up", "on_hold", "revisit", "hiatus"]);

/** Units where +0.5 makes sense (Vol. 8.5, Ch. 102.5). */
export const HALF_STEP_UNITS: ReadonlySet<Unit> = new Set(["chapter", "volume"]);
