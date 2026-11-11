// Named starting points for a library: tier labels, medium groups and import abbreviations.
// Migration 002 seeds "The original" (the author's own), so a fresh library starts with it; Home
// offers the choice on a new, empty library, and Settings can start again from any of them later.
import type { MediumGroup, Preset, Result } from "../shared/rpc";
import { transaction, type Db } from "./db/database";
import { getSetting, setSetting } from "./settings";

export const PRESETS: readonly Preset[] = [
	{
		id: "plain",
		name: "Plain",
		description: "Plain tier labels, movies and shows first, no abbreviations.",
		values: {
			tiers: [
				{ rating: 10, label: "Masterpiece" },
				{ rating: 9, label: "Great" },
				{ rating: 8, label: "Very good" },
				{ rating: 7, label: "Good" },
				{ rating: 6, label: "Fine" },
				{ rating: 5, label: "Average" },
				{ rating: 4, label: "Bad" },
				{ rating: 3, label: "Very bad" },
				{ rating: 2, label: "Horrible" },
			],
			// The same group ids as the original, so Browse and remembered filters keep working.
			medium_groups: [
				{ id: "movies", name: "Movies", kinds: ["movie"] },
				{ id: "shows", name: "Shows", kinds: ["show"] },
				{ id: "books", name: "Books", kinds: ["book", "comic"] },
				{ id: "games", name: "Games", kinds: ["game"] },
				{ id: "music", name: "Music", kinds: ["album"] },
				{ id: "manga_anime", name: "Anime & Manga", kinds: ["anime", "manga", "manhwa", "manhua"] },
				{ id: "novels", name: "Light & Web Novels", kinds: ["light_novel", "web_novel"] },
			],
			aliases: {},
		},
	},
	{
		id: "original",
		name: "The original",
		description: "The author's own labels, from “changed something in me” to “disgrace to media”, manga and anime first, and their abbreviations.",
		// Exactly what 002_defaults.sql seeds (tests/settings.test.ts checks).
		values: {
			tiers: [
				{ rating: 10, label: "changed something in me" },
				{ rating: 9, label: "great work, not just a great time" },
				{ rating: 8, label: "excellent at what it's trying to be" },
				{ rating: 7, label: "fun, not much to chew on" },
				{ rating: 6, label: "fine" },
				{ rating: 5, label: "passable" },
				{ rating: 4, label: "only some redeemable moments, otherwise bad" },
				{ rating: 3, label: "slop" },
				{ rating: 2, label: "disgrace to media" },
			],
			medium_groups: [
				{ id: "manga_anime", name: "Manga & Anime", kinds: ["anime", "manga", "manhwa", "manhua"] },
				{ id: "novels", name: "Light & Web Novels", kinds: ["light_novel", "web_novel"] },
				{ id: "books", name: "Books", kinds: ["book", "comic"] },
				{ id: "shows", name: "Shows", kinds: ["show"] },
				{ id: "movies", name: "Movies", kinds: ["movie"] },
				{ id: "games", name: "Games", kinds: ["game"] },
				{ id: "music", name: "Music", kinds: ["album"] },
			],
			aliases: {
				TBATE: "The Beginning After the End",
				JJBA: "JoJo's Bizarre Adventure",
				FMAB: "Fullmetal Alchemist: Brotherhood",
				AoT: "Attack on Titan",
				ORV: "Omniscient Reader's Viewpoint",
				LOTM: "Lord of the Mysteries",
				JJK: "Jujutsu Kaisen",
				CSM: "Chainsaw Man",
				"Slime Tensei": "That Time I Got Reincarnated as a Slime",
			},
		},
	},
];

/**
 * True for a new library: no preset picked yet and not a single entry. A library with entries is
 * never asked, so an existing library keeps the settings it has.
 */
export function offerPreset(db: Db): boolean {
	if (getSetting(db, "preset") !== null) return false;
	return db.query("SELECT 1 FROM entries LIMIT 1").get() === null;
}

/**
 * Overwrites tier labels, medium groups and aliases with a preset's, and remembers which one it
 * was. Nothing else changes: your library, custom kinds, palette prefixes, keys and theme stay.
 */
export function applyPreset(db: Db, presetId: string): Result {
	const preset = PRESETS.find((p) => p.id === presetId);
	if (!preset) return { ok: false, error: "There's no preset by that name." };
	transaction(db, () => {
		const custom = new Set(getSetting(db, "custom_kinds").map((k) => k.id));
		setSetting(db, "tiers", preset.values.tiers);
		setSetting(db, "medium_groups", keepCustomKinds(preset.values.medium_groups, currentGroups(db), custom));
		setSetting(db, "aliases", preset.values.aliases);
		setSetting(db, "preset", preset.id);
	});
	return { ok: true };
}

/** The groups as saved, or none if they can't be read (a hand-edited backup): then nothing is kept. */
function currentGroups(db: Db): MediumGroup[] {
	try {
		return getSetting(db, "medium_groups");
	} catch {
		return [];
	}
}

/**
 * The preset's groups, with your own kinds staying where you put them. Built-in kinds follow the
 * preset. A custom kind joins the preset's group with the same id (or, failing that, the same
 * name); if the preset has no such group, its old group stays at the end, holding just your kinds.
 * Custom kinds that weren't in a group stay out of one and show under "Other", as before.
 */
export function keepCustomKinds(preset: readonly MediumGroup[], current: readonly MediumGroup[], custom: ReadonlySet<string>): MediumGroup[] {
	const groups = preset.map((g) => ({ ...g, kinds: [...g.kinds] }));
	const placed = new Set<string>(); // a kind goes in one group, even if a hand-edited list had it twice
	for (const old of current) {
		const mine = old.kinds.filter((k) => custom.has(k) && !placed.has(k));
		if (!mine.length) continue;
		for (const k of mine) placed.add(k);
		const same = groups.find((g) => g.id === old.id) ?? groups.find((g) => g.name.toLowerCase() === old.name.toLowerCase());
		if (same) same.kinds.push(...mine);
		else groups.push({ id: old.id, name: old.name, kinds: mine });
	}
	return groups;
}
