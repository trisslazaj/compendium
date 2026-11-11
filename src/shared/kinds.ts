// The kind registry: the one place that knows what a kind is called, how sentences talk about it,
// what counts as progress and what shape its cover has. The 12 built-in kinds are defined here;
// custom kinds come from the custom_kinds setting (the core reads it, the UI gets it through
// getLibraryMeta). Shared by both sides, so it's plain data and functions: no database, no React.
//
// An id the registry doesn't know (a custom kind that was removed, a kind from an old backup) never
// throws: it gets plain info made from the id, so "board_game" still reads as "Board Game".
import type { BuiltinKind, CustomKind, Kind, KindInfo, Unit } from "./rpc";

/** Progress units counted in a sentence: "3 episodes", "12 chapters". */
export const UNIT_PLURAL: Record<Unit, string> = {
	episode: "episodes",
	chapter: "chapters",
	volume: "volumes",
	page: "pages",
	track: "tracks",
	none: "",
};

/** The built-in kinds, in the order menus list them. */
export const BUILTIN_KINDS = [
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
] as const satisfies readonly BuiltinKind[];

/** A custom kind's id: lowercase a-z, digits and _, starting with a letter ("podcast", "board_game"). */
export const KIND_ID = /^[a-z][a-z0-9_]*$/;

export const isBuiltinKind = (id: string): id is BuiltinKind => (BUILTIN_KINDS as readonly string[]).includes(id);

/** What a kind is described by: a custom kind's fields, plus a creator role for the built-ins. */
type KindSpec = CustomKind & { role?: string };

// The built-ins, written the same way as a custom kind would be.
const BUILTIN_SPECS: Record<BuiltinKind, Omit<KindSpec, "id">> = {
	movie: { name: "Movie", plural: "Movies", verb: "Watched", finishVerb: "Watched", unit: "none", coverShape: "portrait", role: "director" },
	show: { name: "Show", plural: "Shows", verb: "Watched", unit: "episode", coverShape: "portrait", role: "creator" },
	anime: { name: "Anime", plural: "Anime", verb: "Watched", unit: "episode", coverShape: "portrait", role: "studio" },
	manga: { name: "Manga", plural: "Manga", verb: "Read", unit: "chapter", coverShape: "portrait", role: "author" },
	manhwa: { name: "Manhwa", plural: "Manhwa", verb: "Read", unit: "chapter", coverShape: "portrait", role: "author" },
	manhua: { name: "Manhua", plural: "Manhua", verb: "Read", unit: "chapter", coverShape: "portrait", role: "author" },
	light_novel: { name: "Light Novel", plural: "Light Novels", verb: "Read", unit: "volume", coverShape: "portrait", role: "author" },
	web_novel: { name: "Web Novel", plural: "Web Novels", verb: "Read", unit: "chapter", coverShape: "portrait", role: "author" },
	book: { name: "Book", plural: "Books", verb: "Read", unit: "none", coverShape: "portrait", role: "author" },
	comic: { name: "Comic", plural: "Comics", verb: "Read", unit: "volume", coverShape: "portrait", role: "writer" },
	game: { name: "Game", plural: "Games", verb: "Played", unit: "none", coverShape: "portrait", role: "developer" },
	album: { name: "Album", plural: "Albums", verb: "Listened to", finishVerb: "Listened", unit: "none", coverShape: "square", role: "musician" },
};

// A second pass follows the verb: you reread what you read, rewatch what you watched. Any other
// verb (a custom kind's "Attended") gets the plain "Start Again" / "Started again".
const AGAIN: Record<string, { again: string; phrase: string }> = {
	Read: { again: "Reread", phrase: "Started a reread" },
	Watched: { again: "Rewatch", phrase: "Started a rewatch" },
	Played: { again: "Replay", phrase: "Started a replay" },
	"Listened to": { again: "Relisten", phrase: "Listening again" },
};

/** "Board Game" → "board game", for sentences. Words in capitals stay as they are: "TTRPG Campaign" → "TTRPG campaign". */
function sentenceCase(s: string): string {
	return s
		.split(" ")
		.map((w) => (w.length > 1 && /[A-Z]/.test(w) && w === w.toUpperCase() ? w : w.toLowerCase()))
		.join(" ");
}

/** Everything else follows from a spec: nouns, the second-pass words, the default role. */
function describe(spec: KindSpec, builtin: boolean): KindInfo {
	const again = AGAIN[spec.verb] ?? { again: "Again", phrase: "Started again" };
	return {
		id: spec.id,
		label: spec.name,
		pluralLabel: spec.plural,
		noun: sentenceCase(spec.name),
		nounPlural: sentenceCase(spec.plural),
		verb: spec.verb,
		finishVerb: spec.finishVerb ?? "Finished",
		again: again.again,
		rereadPhrase: again.phrase,
		unit: spec.unit,
		coverShape: spec.coverShape,
		role: spec.role ?? "creator",
		builtin,
	};
}

const BUILTIN_INFO: KindInfo[] = BUILTIN_KINDS.map((id) => describe({ id, ...BUILTIN_SPECS[id] }, true));

/** Plain info for an id the registry doesn't know: "board_game" reads as "Board Game", progress as "Logged …". */
export function unknownKindInfo(id: string): KindInfo {
	const name =
		id
			.split(/[_\s]+/)
			.filter(Boolean)
			.map((w) => w[0]!.toUpperCase() + w.slice(1))
			.join(" ") || "Unknown";
	return describe({ id, name, plural: /s$/i.test(name) ? name : `${name}s`, verb: "Logged", unit: "none", coverShape: "portrait" }, false);
}

/** A custom kind's info, as the registry would give it. */
export const customKindInfo = (c: CustomKind): KindInfo => describe(c, false);

export interface KindRegistry {
	/** Every known kind: the built-ins first, then custom kinds in the order you added them. */
	readonly all: readonly KindInfo[];
	/** Info for any id. Never throws: an unknown id gets plain info made from the id. */
	info(id: Kind): KindInfo;
	/** True for a built-in or one of your custom kinds. */
	has(id: string): boolean;
}

function registryOf(list: readonly KindInfo[]): KindRegistry {
	const byId = new Map(list.map((k) => [k.id, k]));
	return {
		all: list,
		info: (id) => byId.get(id) ?? unknownKindInfo(id),
		has: (id) => byId.has(id),
	};
}

/** The core's registry: the built-ins plus the custom_kinds setting. */
export function createKindRegistry(custom: readonly CustomKind[]): KindRegistry {
	return registryOf([...BUILTIN_INFO, ...custom.filter((c) => !isBuiltinKind(c.id)).map(customKindInfo)]);
}

/** The UI's registry, from the list getLibraryMeta sent. The built-ins are always there, even before it arrives. */
export function registryFromList(list: readonly KindInfo[]): KindRegistry {
	const sent = new Set(list.map((k) => k.id));
	return registryOf([...BUILTIN_INFO.filter((b) => !sent.has(b.id)), ...list]);
}

/** Just the built-ins, for code that only ever sees them (the source adapters). */
export const builtinRegistry: KindRegistry = createKindRegistry([]);
