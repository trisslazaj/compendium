import { z } from "zod";
import { createKindRegistry, isBuiltinKind } from "../shared/kinds";
import type { AliasRow, Result } from "../shared/rpc";
import type { Db } from "./db/database";
import { CustomKindsZ, KindId, UnknownKindError } from "./kinds";

// Every setting is stored as JSON in the settings table and validated here on read.
export const SETTINGS = {
	tiers: z
		.array(z.object({ rating: z.number().int().min(2).max(10), label: z.string().min(1) }))
		.length(9),
	// Kind ids here may be custom kinds; a kind that was since removed is shown as plain info, never an error.
	medium_groups: z
		.array(z.object({ id: z.string().min(1), name: z.string().min(1), kinds: z.array(KindId).min(1) }))
		.min(1),
	aliases: z.record(z.string(), z.string()),
	palette_prefixes: z.record(z.string(), KindId),
	theme: z.enum(["dark", "light"]),
	backup_dir: z.string().min(1).nullable(),
	/** Kinds you added yourself (podcasts, board games…). See src/core/customKinds.ts. */
	custom_kinds: CustomKindsZ,
	/** The preset applied last (src/core/presets.ts). Null until you pick one: Home offers the choice then. */
	preset: z.string().min(1).nullable(),
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]>;

const DEFAULTS: { [K in SettingKey]?: SettingValue<K> } = {
	backup_dir: null,
	custom_kinds: [],
	preset: null,
};

export class SettingMissingError extends Error {}

export function getSetting<K extends SettingKey>(db: Db, key: K): SettingValue<K> {
	const row = db.query("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | null;
	if (!row) {
		if (key in DEFAULTS) return DEFAULTS[key] as SettingValue<K>;
		throw new SettingMissingError(`setting "${key}" is missing`);
	}
	return SETTINGS[key].parse(JSON.parse(row.value)) as SettingValue<K>;
}

export function setSetting<K extends SettingKey>(db: Db, key: K, value: SettingValue<K>): void {
	const parsed = SETTINGS[key].parse(value);
	// Settings that point at kinds may only point at kinds that exist (built-in or custom).
	if (key === "medium_groups" || key === "palette_prefixes") {
		const kinds = key === "medium_groups" ? (parsed as SettingValue<"medium_groups">).flatMap((g) => g.kinds) : Object.values(parsed as SettingValue<"palette_prefixes">);
		const custom = new Set(getSetting(db, "custom_kinds").map((k) => k.id));
		const unknown = kinds.find((k) => !isBuiltinKind(k) && !custom.has(k));
		if (unknown) throw new UnknownKindError(unknown);
	}
	db.query(
		"INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
	).run(key, JSON.stringify(parsed));
}

// --- the Settings editors ----------------------------------------------------------------
// Each takes what the UI sent, checks it, and either saves it or says plainly what's wrong. These
// are the checks the shapes above can't express: unique names, one group per kind, prefixes the
// palette can actually type. setSetting still checks the shape and that every kind exists.

const fail = (error: string): Result => ({ ok: false, error });
const firstIssue = (e: z.ZodError) => e.issues[0]?.message ?? "That can't be saved.";

/** Runs a save, turning the expected refusals (a bad shape, an unknown kind) into a message. */
function attempt(save: () => void): Result {
	try {
		save();
		return { ok: true };
	} catch (e) {
		if (e instanceof UnknownKindError) return fail(e.message);
		if (e instanceof z.ZodError) return fail(firstIssue(e));
		throw e;
	}
}

/** A kind's name for messages: "Light Novel", or a custom kind's own name. */
const kindName = (db: Db, id: string) => createKindRegistry(getSetting(db, "custom_kinds")).info(id).label;

const TiersInput = z
	.array(
		z.object({
			rating: z.number().int().min(2).max(10),
			label: z.string().trim().min(1, "A tier label can't be empty.").max(80, "A tier label is at most 80 characters."),
		}),
	)
	.length(9, "There are nine tiers, from ★ to ★★★★★.");

/** The nine tier labels, one for each rating from 2 (★) to 10 (★★★★★). */
export function saveTiers(db: Db, input: unknown): Result {
	const parsed = TiersInput.safeParse(input);
	if (!parsed.success) return fail(firstIssue(parsed.error));
	if (new Set(parsed.data.map((t) => t.rating)).size !== 9) return fail("Each rating needs exactly one label.");
	// Stored from ★★★★★ down, the order migration 002 uses.
	return attempt(() => setSetting(db, "tiers", [...parsed.data].sort((a, b) => b.rating - a.rating)));
}

/** A medium group's id: made from its name once and never changed, because Browse and its remembered filters use it. */
export const GROUP_ID = /^[a-z][a-z0-9_]*$/;

const GroupsInput = z
	.array(
		z.object({
			id: z.string().max(40, "A group id is at most 40 characters.").regex(GROUP_ID, "A group id is lowercase letters, digits and _."),
			name: z.string().trim().min(1, "A group needs a name.").max(40, "A group name is at most 40 characters."),
			kinds: z.array(KindId),
		}),
	)
	.min(1, "Keep at least one group.")
	.max(40, "That's more groups than Compendium can show.");

/**
 * Your medium groups, in order. Names are unique, every group holds at least one kind, and a kind
 * sits in one group at most. Kinds in none show in the trailing "Other" group (src/core/library.ts),
 * which is made on the fly, so its name is kept free.
 */
export function saveMediumGroups(db: Db, input: unknown): Result {
	const parsed = GroupsInput.safeParse(input);
	if (!parsed.success) return fail(firstIssue(parsed.error));
	const ids = new Set<string>();
	const names = new Set<string>();
	const groupOf = new Map<string, string>(); // kind id → the name of the group it's in
	for (const g of parsed.data) {
		if (ids.has(g.id)) return fail(`Two groups share the id "${g.id}".`);
		ids.add(g.id);
		const name = g.name.toLowerCase();
		if (name === "other") return fail(`"Other" is kept for kinds that aren't in a group. Pick another name.`);
		if (names.has(name)) return fail(`There are two groups called "${g.name}".`);
		names.add(name);
		if (!g.kinds.length) return fail(`"${g.name}" has no kinds. Move one in, or remove the group.`);
		for (const k of g.kinds) {
			const other = groupOf.get(k);
			if (other !== undefined) return fail(`${kindName(db, k)} is in "${other}" and "${g.name}". A kind belongs to one group.`);
			groupOf.set(k, g.name);
		}
	}
	return attempt(() => setSetting(db, "medium_groups", parsed.data));
}

/** The import's abbreviations as rows, in the order they're stored. */
export function getAliases(db: Db): AliasRow[] {
	return Object.entries(getSetting(db, "aliases")).map(([short, full]) => ({ short, full }));
}

const AliasesInput = z
	.array(
		z.object({
			short: z.string().trim().min(1, "An abbreviation can't be empty.").max(40, "An abbreviation is at most 40 characters."),
			full: z.string().trim().max(200, "A title is at most 200 characters."),
		}),
	)
	.max(500, "That's more abbreviations than Compendium keeps.");

/** Abbreviations the import expands before searching ("JJK" → "Jujutsu Kaisen"). */
export function saveAliases(db: Db, input: unknown): Result {
	const parsed = AliasesInput.safeParse(input);
	if (!parsed.success) return fail(firstIssue(parsed.error));
	const seen = new Set<string>();
	for (const { short, full } of parsed.data) {
		if (!full) return fail(`Say what "${short}" stands for.`);
		// The import matches abbreviations exactly, so "AoT" and "AOT" are two different ones.
		if (seen.has(short)) return fail(`"${short}" is listed twice.`);
		seen.add(short);
	}
	return attempt(() => setSetting(db, "aliases", Object.fromEntries(parsed.data.map((a) => [a.short, a.full]))));
}

/** A palette prefix: 1 to 3 letters typed before a colon, as in "mg: berserk" (parsePaletteQuery in Palette.tsx). */
export const PREFIX = /^[a-z]{1,3}$/;

const PrefixesInput = z.array(z.object({ prefix: z.string().trim().toLowerCase(), kind: KindId })).max(200, "That's too many prefixes.");

/** The palette's kind prefixes. Each prefix means one kind, so a prefix already taken is refused. */
export function savePalettePrefixes(db: Db, input: unknown): Result {
	const parsed = PrefixesInput.safeParse(input);
	if (!parsed.success) return fail(firstIssue(parsed.error));
	const prefixes = new Map<string, string>();
	for (const { prefix, kind } of parsed.data) {
		if (!prefix) return fail("A prefix can't be empty.");
		if (!PREFIX.test(prefix)) return fail(`"${prefix}" won't work as a prefix. Use 1 to 3 letters.`);
		const taken = prefixes.get(prefix);
		if (taken !== undefined) return fail(`"${prefix}:" is already the prefix for ${kindName(db, taken)}.`);
		prefixes.set(prefix, kind);
	}
	return attempt(() => setSetting(db, "palette_prefixes", Object.fromEntries(prefixes)));
}
