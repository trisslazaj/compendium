import { z } from "zod";
import { createKindRegistry, isBuiltinKind } from "../shared/kinds";
import { DEFAULT_TIER_HEADER, type AliasRow, type GlobalBarSetting, type Result, type TierHeaderSettings } from "../shared/rpc";
import { DEFAULT_SHORTCUT, MODIFIERS, normalizeShortcut, shortcutProblem } from "../shared/shortcut";
import { DEFAULT_FIND_PLACES, hasTitleSlot, isWebUrl, type FindPlace } from "../shared/find";
import type { Db } from "./db/database";
import { CustomKindsZ, KindId, UnknownKindError } from "./kinds";

/** A system-wide shortcut, stored in one spelling (src/shared/shortcut.ts), and only one Compendium can use. */
const ShortcutZ = z
	.object({ modifiers: z.array(z.enum(MODIFIERS as [string, ...string[]])).max(4), key: z.string().max(10) })
	.transform((s) => normalizeShortcut(s as GlobalBarSetting["shortcut"]))
	.superRefine((s, ctx) => {
		const problem = shortcutProblem(s);
		if (problem) ctx.addIssue({ code: "custom", message: problem });
	});

/** The system-wide command bar (src/bun/globalBar.ts). */
const GlobalBarZ = z.object({ enabled: z.boolean(), shortcut: ShortcutZ });

// Every setting is stored as JSON in the settings table and validated here on read.
export const SETTINGS = {
	tier_header: z.object({
		title: z.string().trim().max(60),
		italic: z.string().trim().max(60),
		showCount: z.boolean(),
		showEngraving: z.boolean(),
	}).refine((h) => h.title.length + h.italic.length > 0, "Give the header a title."),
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
	/** What's behind Home: the horizon, or the cover of what you're on. */
	backdrop: z.enum(["horizon", "cover"]),
	backup_dir: z.string().min(1).nullable(),
	/** Kinds you added yourself (podcasts, board games…). See src/core/customKinds.ts. */
	custom_kinds: CustomKindsZ,
	/** The preset applied last (src/core/presets.ts). Null until you pick one: Home offers the choice then. */
	preset: z.string().min(1).nullable(),
	/** The command bar you can open from any app. Off until you turn it on: it listens for a key in every app. */
	global_bar: GlobalBarZ,
	/** "Where to Find": search links by kind (src/shared/find.ts). Until you edit them, the built-in list. */
	find_places: z.array(z.object({ name: z.string().min(1), url: z.string().min(1), kinds: z.array(KindId) })),
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]>;

const DEFAULTS: { [K in SettingKey]?: SettingValue<K> } = {
	tier_header: DEFAULT_TIER_HEADER,
	backdrop: "horizon",
	backup_dir: null,
	custom_kinds: [],
	preset: null,
	global_bar: { enabled: false, shortcut: DEFAULT_SHORTCUT },
	find_places: DEFAULT_FIND_PLACES,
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

/** One this version can't read is the horizon, never an error: it's only decoration. */
export function getBackdrop(db: Db): SettingValue<"backdrop"> {
	try {
		return getSetting(db, "backdrop");
	} catch {
		return "horizon";
	}
}

export function setBackdrop(db: Db, show: SettingValue<"backdrop">): Result {
	return attempt(() => setSetting(db, "backdrop", show));
}

export function saveTierHeader(db: Db, header: TierHeaderSettings): Result {
	return attempt(() => setSetting(db, "tier_header", header));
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

// --- "Where to Find" (src/shared/find.ts) ---------------------------------------------------

const FindPlacesInput = z
	.array(
		z.object({
			name: z.string().trim().min(1, "A place needs a name.").max(40, "A place's name is at most 40 characters."),
			url: z.string().trim().max(500, "A link is at most 500 characters."),
			kinds: z.array(KindId).max(100),
		}),
	)
	.max(100, "That's more places than Compendium keeps.");

/**
 * The places "Where to Find" offers, in order. Each is a web link with {title} (or %s) where the
 * work's title goes; names are unique. Kinds that no longer exist are dropped quietly.
 */
export function saveFindPlaces(db: Db, input: unknown): Result {
	const parsed = FindPlacesInput.safeParse(input);
	if (!parsed.success) return fail(firstIssue(parsed.error));
	const known = createKindRegistry(getSetting(db, "custom_kinds"));
	const names = new Set<string>();
	const places: FindPlace[] = [];
	for (const p of parsed.data) {
		const name = p.name.toLowerCase();
		if (names.has(name)) return fail(`There are two places called "${p.name}".`);
		names.add(name);
		if (!p.url) return fail(`Give "${p.name}" a search link.`);
		if (!isWebUrl(p.url)) return fail(`The link for "${p.name}" has to start with https:// or http://.`);
		if (!hasTitleSlot(p.url)) return fail(`Put {title} in the link for "${p.name}", where the title goes.`);
		places.push({ ...p, kinds: [...new Set(p.kinds)].filter((k) => known.has(k)) });
	}
	return attempt(() => setSetting(db, "find_places", places));
}

/** Back to the built-in list (the row is removed, so later additions to that list show up too). */
export function resetFindPlaces(db: Db): Result {
	db.query("DELETE FROM settings WHERE key = 'find_places'").run();
	return { ok: true };
}

// --- the system-wide command bar (src/bun/globalBar.ts) ---------------------------------------

/** The command bar's setting, or the default (off) when what's stored can't be read: a bad row must never stop the app starting. */
export function readGlobalBar(db: Db): GlobalBarSetting {
	try {
		return getSetting(db, "global_bar");
	} catch {
		return DEFAULTS.global_bar!;
	}
}

const GlobalBarInput = z.object({ enabled: z.boolean().optional(), shortcut: ShortcutZ.optional() });

/**
 * Turns the command bar on or off, or changes its shortcut. `apply` makes it so (registers the
 * shortcut) and answers why it couldn't; then the previous setting is stored and applied again, so
 * Settings always shows what actually works.
 */
export function saveGlobalBar(db: Db, input: unknown, apply: (s: GlobalBarSetting) => string | null = () => null): Result {
	const parsed = GlobalBarInput.safeParse(input);
	if (!parsed.success) return fail(firstIssue(parsed.error));
	const before = readGlobalBar(db);
	const next: GlobalBarSetting = { enabled: parsed.data.enabled ?? before.enabled, shortcut: parsed.data.shortcut ?? before.shortcut };
	setSetting(db, "global_bar", next);
	const refused = apply(next);
	if (!refused) return { ok: true };
	setSetting(db, "global_bar", before);
	apply(before);
	return fail(refused);
}
