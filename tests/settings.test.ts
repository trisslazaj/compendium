import { describe, expect, mock, test } from "bun:test";
import { createCore, type Shell } from "../src/core/app";
import { openDatabase, type Db } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import { keyNeeds } from "../src/core/keyNeeds";
import { applyPreset, keepCustomKinds, offerPreset, PRESETS } from "../src/core/presets";
import { memoryStore } from "../src/core/secrets";
import { getAliases, getSetting, saveAliases, saveMediumGroups, savePalettePrefixes, saveTiers, SETTINGS, setSetting } from "../src/core/settings";
import { BROWSE_ORDER } from "../src/core/sources/registry";
import { BUILTIN_KINDS } from "../src/shared/kinds";
import { DEFAULT_TIER_HEADER, type CustomKind, type MediumGroup } from "../src/shared/rpc";

// The UI modules import the RPC client, which connects when it loads. Only their pure helpers are
// tested here, so the client is replaced first (as in ui-work-palette.test.ts).
mock.module("../src/ui/rpc", () => ({ api: {}, inApp: false, onMenu: () => () => {} }));
const { keyNeedSentence } = await import("../src/ui/components/KeyHint");
const { idFromName } = await import("../src/ui/routes/settings/parts");

const PODCAST: CustomKind = { id: "podcast", name: "Podcast", plural: "Podcasts", unit: "episode", verb: "Listened to", coverShape: "square" };
const BOARD_GAME: CustomKind = { id: "board_game", name: "Board Game", plural: "Board Games", unit: "none", verb: "Played", coverShape: "portrait" };

function freshDb(): Db {
	const db = openDatabase(":memory:");
	migrate(db);
	return db;
}

function makeCore(db = freshDb()) {
	const shell: Shell = { pickFolder: async () => null, pickImageFile: async () => null, pickImportFile: async () => null, reveal: () => {}, openExternal: () => {} };
	const core = createCore({ db, secrets: memoryStore(), shell, app: { name: "Compendium", version: "0.1.0", channel: "test", dataDir: "/data", dbPath: ":memory:", snapshot: null } });
	return { db, core };
}

const preset = (id: string) => PRESETS.find((p) => p.id === id)!;
const error = (r: { ok: boolean; error?: string }) => (r.ok ? null : r.error);

test("tier header customization defaults for existing libraries and survives reopening the core", async () => {
	const { db, core } = makeCore();
	expect(await core.getTierHeader({})).toEqual(DEFAULT_TIER_HEADER);
	const header = { title: "", italic: " My shelves ", showCount: false, showEngraving: false };
	expect(await core.saveTierHeader(header)).toEqual({ ok: true });
	expect((await core.saveTierHeader({ ...header, italic: "  " })).ok).toBe(false);
	expect(await makeCore(db).core.getTierHeader({})).toEqual({ ...header, italic: "My shelves" });
	expect(await core.saveTierHeader(DEFAULT_TIER_HEADER)).toEqual({ ok: true });
	expect(await core.getTierHeader({})).toEqual(DEFAULT_TIER_HEADER);
});

// --- presets ----------------------------------------------------------------------------------

describe("presets", () => {
	test("The original is exactly what migration 002 seeds", () => {
		const db = freshDb();
		const original = preset("original").values;
		expect(getSetting(db, "tiers")).toEqual(original.tiers);
		expect(getSetting(db, "medium_groups")).toEqual(original.medium_groups);
		expect(getSetting(db, "aliases")).toEqual(original.aliases);
		// Same order of abbreviations too, since the import tries them in order.
		expect(Object.keys(getSetting(db, "aliases"))).toEqual(Object.keys(original.aliases));
	});

	test("Plain has plain labels, movies and shows first, and no abbreviations", () => {
		const plain = preset("plain").values;
		expect(plain.tiers.map((t) => t.label)).toEqual(["Masterpiece", "Great", "Very good", "Good", "Fine", "Average", "Bad", "Very bad", "Horrible"]);
		expect(plain.medium_groups.slice(0, 2).map((g) => g.name)).toEqual(["Movies", "Shows"]);
		expect(plain.aliases).toEqual({});
	});

	test("every preset is valid, covers each built-in kind exactly once, and keeps Browse's group ids", () => {
		const ids = new Set(PRESETS.map((p) => p.id));
		expect(ids.size).toBe(PRESETS.length);
		for (const p of PRESETS) {
			expect(SETTINGS.tiers.safeParse(p.values.tiers).success).toBe(true);
			expect(p.values.tiers.map((t) => t.rating)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2]);
			expect(SETTINGS.medium_groups.safeParse(p.values.medium_groups).success).toBe(true);
			expect(p.values.medium_groups.flatMap((g) => g.kinds).sort()).toEqual([...BUILTIN_KINDS].sort());
			for (const g of p.values.medium_groups) expect(Object.keys(BROWSE_ORDER)).toContain(g.id);
			expect(p.name.length).toBeGreaterThan(0);
			expect(p.description.length).toBeGreaterThan(0);
			// They pass the same checks the editors use.
			const db = freshDb();
			expect(saveTiers(db, p.values.tiers)).toEqual({ ok: true });
			expect(saveMediumGroups(db, p.values.medium_groups)).toEqual({ ok: true });
			expect(saveAliases(db, Object.entries(p.values.aliases).map(([short, full]) => ({ short, full })))).toEqual({ ok: true });
		}
	});

	test("applying one overwrites tiers, groups and aliases, and nothing else", () => {
		const db = freshDb();
		setSetting(db, "theme", "light");
		const prefixes = getSetting(db, "palette_prefixes");
		expect(applyPreset(db, "plain")).toEqual({ ok: true });
		const plain = preset("plain").values;
		expect(getSetting(db, "tiers")).toEqual(plain.tiers);
		expect(getSetting(db, "medium_groups")).toEqual(plain.medium_groups);
		expect(getSetting(db, "aliases")).toEqual({});
		expect(getSetting(db, "preset")).toBe("plain");
		expect(getSetting(db, "theme")).toBe("light");
		expect(getSetting(db, "palette_prefixes")).toEqual(prefixes);

		// And back again.
		expect(applyPreset(db, "original")).toEqual({ ok: true });
		expect(getSetting(db, "aliases")).toEqual(preset("original").values.aliases);
		expect(getSetting(db, "preset")).toBe("original");
	});

	test("an unknown preset is refused and changes nothing", () => {
		const db = freshDb();
		expect(error(applyPreset(db, "nope"))).toBe("There's no preset by that name.");
		expect(getSetting(db, "preset")).toBeNull();
		expect(getSetting(db, "aliases")).toEqual(preset("original").values.aliases);
	});

	test("custom kinds keep their groups", () => {
		const db = freshDb();
		const ttrpg: CustomKind = { ...BOARD_GAME, id: "ttrpg", name: "TTRPG", plural: "TTRPGs" };
		const loose: CustomKind = { ...BOARD_GAME, id: "concert", name: "Concert", plural: "Concerts" };
		setSetting(db, "custom_kinds", [PODCAST, BOARD_GAME, ttrpg, loose]);
		setSetting(db, "medium_groups", [
			// a group the preset also has (same id): the podcast joins the preset's Music
			{ id: "music", name: "Music & Audio", kinds: ["album", "podcast"] },
			// a group of only your own kinds: it stays, at the end
			{ id: "tabletop", name: "Tabletop", kinds: ["board_game", "ttrpg"] },
			{ id: "screen", name: "Screen", kinds: ["movie", "show", "anime"] },
			{ id: "reading", name: "Reading", kinds: ["manga", "manhwa", "manhua", "light_novel", "web_novel", "book", "comic"] },
			{ id: "games", name: "Games", kinds: ["game"] },
		]);
		expect(applyPreset(db, "plain")).toEqual({ ok: true });
		const groups = getSetting(db, "medium_groups");
		expect(groups.find((g) => g.id === "music")).toEqual({ id: "music", name: "Music", kinds: ["album", "podcast"] });
		expect(groups.at(-1)).toEqual({ id: "tabletop", name: "Tabletop", kinds: ["board_game", "ttrpg"] });
		// Built-ins follow the preset; the old built-in-only groups are gone.
		expect(groups.map((g) => g.id)).toEqual([...preset("plain").values.medium_groups.map((g) => g.id), "tabletop"]);
		// The concert was never in a group, so it still shows under Other.
		expect(groups.flatMap((g) => g.kinds)).not.toContain("concert");
	});

	test("a custom kind joins the preset's group by name when the id differs, and never lands in two groups", () => {
		const current: MediumGroup[] = [
			{ id: "my_books", name: "books", kinds: ["book", "podcast"] },
			{ id: "dupes", name: "Dupes", kinds: ["podcast", "board_game"] },
		];
		const merged = keepCustomKinds(preset("plain").values.medium_groups, current, new Set(["podcast", "board_game"]));
		expect(merged.find((g) => g.id === "books")?.kinds).toEqual(["book", "comic", "podcast"]);
		expect(merged.at(-1)).toEqual({ id: "dupes", name: "Dupes", kinds: ["board_game"] });
	});

	test("Home offers presets only on a new, empty library", async () => {
		const { db, core } = makeCore();
		expect(offerPreset(db)).toBe(true);
		expect((await core.getPresets({})).offer).toBe(true);
		expect((await core.getPresets({})).chosen).toBeNull();

		expect(await core.applyPreset({ presetId: "plain" })).toEqual({ ok: true });
		const after = await core.getPresets({});
		expect(after).toMatchObject({ offer: false, chosen: "plain" });
		expect(after.presets.map((p) => p.id)).toEqual(PRESETS.map((p) => p.id));
	});

	test("an existing library with entries is never asked, and keeps its settings", async () => {
		const { db, core } = makeCore();
		const tiers = getSetting(db, "tiers");
		const added = await core.addManual({ work: { title: "Berserk", kind: "manga" }, status: "in_progress" });
		expect(added.ok).toBe(true);
		expect(offerPreset(db)).toBe(false);
		expect((await core.getPresets({})).offer).toBe(false);
		expect(getSetting(db, "tiers")).toEqual(tiers);
	});
});

// --- the editors ------------------------------------------------------------------------------

describe("tier labels", () => {
	const tiers = () => preset("plain").values.tiers.map((t) => ({ ...t }));

	test("saves nine trimmed labels, stored from ★★★★★ down", () => {
		const db = freshDb();
		const input = tiers().reverse();
		input[0]!.label = "  Awful  ";
		expect(saveTiers(db, input)).toEqual({ ok: true });
		const saved = getSetting(db, "tiers");
		expect(saved.map((t) => t.rating)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2]);
		expect(saved.at(-1)).toEqual({ rating: 2, label: "Awful" });
	});

	test("refuses an empty label, a missing tier and a rating twice", () => {
		const db = freshDb();
		const empty = tiers();
		empty[3]!.label = "   ";
		expect(error(saveTiers(db, empty))).toBe("A tier label can't be empty.");
		expect(error(saveTiers(db, tiers().slice(1)))).toBe("There are nine tiers, from ★ to ★★★★★.");
		const twice = tiers();
		twice[1]!.rating = 10;
		expect(error(saveTiers(db, twice))).toBe("Each rating needs exactly one label.");
		expect(getSetting(db, "tiers")).toEqual(preset("original").values.tiers);
	});
});

describe("medium groups", () => {
	const base = (): MediumGroup[] => preset("plain").values.medium_groups.map((g) => ({ ...g, kinds: [...g.kinds] }));

	test("saves a renamed, reordered list with trimmed names", () => {
		const db = freshDb();
		const groups = base().reverse();
		groups[0]!.name = "  Ranobe  ";
		expect(saveMediumGroups(db, groups)).toEqual({ ok: true });
		const saved = getSetting(db, "medium_groups");
		expect(saved[0]).toEqual({ id: "novels", name: "Ranobe", kinds: ["light_novel", "web_novel"] });
		expect(saved.at(-1)!.id).toBe("movies");
	});

	test("a kind belongs to one group", () => {
		const db = freshDb();
		const groups = base();
		groups[1]!.kinds.push("movie");
		expect(error(saveMediumGroups(db, groups))).toBe(`Movie is in "Movies" and "Shows". A kind belongs to one group.`);
	});

	test("refuses empty groups, duplicate names, the name Other, bad ids and no groups at all", () => {
		const db = freshDb();
		const empty = [...base(), { id: "later", name: "Later", kinds: [] }];
		expect(error(saveMediumGroups(db, empty))).toBe(`"Later" has no kinds. Move one in, or remove the group.`);
		const dupName = base();
		dupName[1]!.name = "movies";
		expect(error(saveMediumGroups(db, dupName))).toBe(`There are two groups called "movies".`);
		const other = base();
		other[0]!.name = "Other";
		expect(error(saveMediumGroups(db, other))).toContain(`"Other" is kept`);
		const synthetic = base();
		synthetic[0]!.id = "_other";
		expect(error(saveMediumGroups(db, synthetic))).toBe("A group id is lowercase letters, digits and _.");
		const dupId = base();
		dupId[1]!.id = "movies";
		expect(error(saveMediumGroups(db, dupId))).toBe(`Two groups share the id "movies".`);
		const blank = base();
		blank[0]!.name = " ";
		expect(error(saveMediumGroups(db, blank))).toBe("A group needs a name.");
		expect(error(saveMediumGroups(db, []))).toBe("Keep at least one group.");
		expect(getSetting(db, "medium_groups")).toEqual(preset("original").values.medium_groups);
	});

	test("custom kinds can be grouped; unknown kinds can't", () => {
		const db = freshDb();
		expect(error(saveMediumGroups(db, [...base(), { id: "audio", name: "Audio", kinds: ["podcast"] }]))).toContain(`"podcast" isn't a kind Compendium knows`);
		setSetting(db, "custom_kinds", [PODCAST]);
		expect(saveMediumGroups(db, [...base(), { id: "audio", name: "Audio", kinds: ["podcast"] }])).toEqual({ ok: true });
	});

	test("never saves the trailing Other group, even through the core API", async () => {
		const { db, core } = makeCore();
		setSetting(db, "custom_kinds", [PODCAST]);
		const meta = await core.getLibraryMeta({});
		expect(meta.groups.at(-1)!.id).toBe("_other");
		// Sending the groups back as getLibraryMeta returned them is refused, so the synthetic group can't leak in.
		expect((await core.saveMediumGroups({ groups: meta.groups })).ok).toBe(false);
		expect(await core.saveMediumGroups({ groups: meta.groups.filter((g) => g.id !== "_other") })).toEqual({ ok: true });
	});
});

describe("aliases", () => {
	test("round-trips in order, trimmed", () => {
		const db = freshDb();
		const rows = [
			{ short: " JJK ", full: " Jujutsu Kaisen " },
			{ short: "AoT", full: "Attack on Titan" },
			{ short: "AOT", full: "Attack on Titan" },
		];
		expect(saveAliases(db, rows)).toEqual({ ok: true });
		expect(getAliases(db)).toEqual([
			{ short: "JJK", full: "Jujutsu Kaisen" },
			{ short: "AoT", full: "Attack on Titan" },
			{ short: "AOT", full: "Attack on Titan" },
		]);
		expect(saveAliases(db, [])).toEqual({ ok: true });
		expect(getSetting(db, "aliases")).toEqual({});
	});

	test("refuses duplicates, empty abbreviations and abbreviations with nothing to expand to", () => {
		const db = freshDb();
		expect(error(saveAliases(db, [{ short: "JJK", full: "Jujutsu Kaisen" }, { short: "JJK ", full: "Something else" }]))).toBe(`"JJK" is listed twice.`);
		expect(error(saveAliases(db, [{ short: "  ", full: "Jujutsu Kaisen" }]))).toBe("An abbreviation can't be empty.");
		expect(error(saveAliases(db, [{ short: "JJK", full: " " }]))).toBe(`Say what "JJK" stands for.`);
		expect(getSetting(db, "aliases")).toEqual(preset("original").values.aliases);
	});
});

describe("palette prefixes", () => {
	const current = (db: Db) => Object.entries(getSetting(db, "palette_prefixes")).map(([prefix, kind]) => ({ prefix, kind }));

	test("1 to 3 letters, stored lowercase", () => {
		const db = freshDb();
		const rows = current(db).map((r) => (r.kind === "manga" ? { prefix: " MAN ", kind: "manga" } : r));
		expect(savePalettePrefixes(db, rows)).toEqual({ ok: true });
		expect(getSetting(db, "palette_prefixes").man).toBe("manga");
		expect(getSetting(db, "palette_prefixes").mg).toBeUndefined();
		for (const bad of ["mang", "m1", "m:", "é"]) {
			expect(error(savePalettePrefixes(db, [{ prefix: bad, kind: "manga" }]))).toBe(`"${bad}" won't work as a prefix. Use 1 to 3 letters.`);
		}
		expect(error(savePalettePrefixes(db, [{ prefix: " ", kind: "manga" }]))).toBe("A prefix can't be empty.");
	});

	test("refuses a prefix another kind already has, and unknown kinds", () => {
		const db = freshDb();
		const rows = [...current(db), { prefix: "G", kind: "album" }];
		expect(error(savePalettePrefixes(db, rows))).toBe(`"g:" is already the prefix for Game.`);
		expect(error(savePalettePrefixes(db, [{ prefix: "p", kind: "podcast" }]))).toContain(`"podcast" isn't a kind Compendium knows`);
		setSetting(db, "custom_kinds", [PODCAST]);
		expect(savePalettePrefixes(db, [...current(db), { prefix: "p", kind: "podcast" }])).toEqual({ ok: true });
		expect(getSetting(db, "palette_prefixes").p).toBe("podcast");
	});
});

// --- key needs --------------------------------------------------------------------------------

describe("kinds that need a key", () => {
	test("movies and games, from the catalog, missing until their keys are saved", async () => {
		const none = await keyNeeds(memoryStore());
		expect(none).toEqual([
			{ kind: "movie", sources: [{ id: "tmdb", name: "TMDB" }], missing: true },
			{ kind: "game", sources: [{ id: "igdb", name: "IGDB" }], missing: true },
		]);
		// IGDB needs both of its keys.
		const some = await keyNeeds(memoryStore({ tmdb_token: "abc123", igdb_client_id: "id" }));
		expect(some.map((n) => [n.kind, n.missing])).toEqual([
			["movie", false],
			["game", true],
		]);
		const all = await keyNeeds(memoryStore({ tmdb_token: "abc123", igdb_client_id: "id", igdb_client_secret: "secret" }));
		expect(all.every((n) => !n.missing)).toBe(true);
	});

	test("a Keychain that fails reads as no key", async () => {
		const broken = { get: async () => Promise.reject(new Error("locked")), set: async () => {}, delete: async () => {} };
		expect((await keyNeeds(broken)).every((n) => n.missing)).toBe(true);
	});
});

// --- the UI's pure helpers ----------------------------------------------------------------------

describe("UI helpers", () => {
	test("the key hint reads as one plain sentence", async () => {
		const needs = await keyNeeds(memoryStore());
		expect(keyNeedSentence(needs)).toBe("Movies need a TMDB key and games an IGDB key.");
		expect(keyNeedSentence(needs.slice(1))).toBe("Games need an IGDB key.");
		expect(keyNeedSentence([{ kind: "book", sources: [{ id: "a", name: "Hardcover" }, { id: "b", name: "Other" }], missing: true }])).toBe("Books need a Hardcover or Other key.");
		expect(keyNeedSentence([])).toBe("");
	});

	test("ids come from names, never clash, and never take a built-in id", () => {
		expect(idFromName("Board Games", new Set(), "kind")).toBe("board_games");
		expect(idFromName("Pokémon Cards!", new Set(), "kind")).toBe("pokemon_cards");
		expect(idFromName("Podcast", new Set(["podcast"]), "kind")).toBe("podcast_2");
		expect(idFromName("movie", new Set(), "kind")).toBe("movie_2");
		expect(idFromName("3D Films", new Set(), "group")).toBe("group_3d_films");
		expect(idFromName("映画", new Set(), "group")).toBe("group");
		expect(idFromName("映画", new Set(["group"]), "group")).toBe("group_2");
	});
});
