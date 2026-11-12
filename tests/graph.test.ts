import { describe, expect, test } from "bun:test";
import { transaction } from "../src/core/db/database";
import { openDatabase } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import * as entries from "../src/core/entries";
import { createClip } from "../src/core/clips";
import { buildGraph, coverSize, exactTitle, getGraph, onMap, titleStems, type GraphInput, type GraphWork } from "../src/core/graph";
import { louvain, worstOverlap } from "../src/core/graphLayout";
import { insertManualWork } from "../src/core/works";
import { fitBounds, toMap, toScreen, zoomAt } from "../src/ui/components/map/camera";
import { focusLayout } from "../src/ui/components/map/focus";
import { buildModel, DEFAULT_TOGGLES, findWorks, nearestInDirection, neighbourhood, tiesOf, visibility, type Filters } from "../src/ui/components/map/model";
import type { GraphView, Status } from "../src/shared/rpc";

// The Map (docs/SPEC.md, "Map"): what ties works and why, hubs instead of cliques, rarity-weighted
// similarity, communities and their names, a layout that never overlaps and is the same every time,
// "worth a look" sentences, and the window's pure helpers (filters, neighbourhoods, focus, camera).

let seq = 0;
function work(title: string, kind: string, extra: Partial<GraphWork> = {}): GraphWork {
	seq++;
	return {
		id: `W${String(seq).padStart(6, "0")}`,
		kind,
		title,
		year: 2000,
		creators: [],
		genres: [],
		tags: [],
		thumb: null,
		coverColor: "#445566",
		status: "completed",
		rating: 8,
		provisional: false,
		loved: false,
		...extra,
	};
}

const input = (works: GraphWork[], more: Partial<GraphInput> = {}): GraphInput => ({ works, links: [], series: [], notes: [], ...more });

/** The edges between two works (direct ones), by title (the same title twice: its first two works). */
function between(g: GraphView, a: string, b: string) {
	const ia = g.nodes.findIndex((n) => n.label === a && n.type === "work");
	const ib = g.nodes.findIndex((n, i) => n.label === b && n.type === "work" && i !== ia);
	return g.edges.filter((e) => (e.a === ia && e.b === ib) || (e.a === ib && e.b === ia));
}
const hub = (g: GraphView, label: string) => g.nodes.find((n) => n.type !== "work" && n.label === label);
const spokes = (g: GraphView, label: string) => {
	const i = g.nodes.findIndex((n) => n.type !== "work" && n.label === label);
	return g.edges.filter((e) => e.a === i || e.b === i);
};

/** Distinct titles with no numbers in them (numbered titles read as one series). */
const NAMES_A = "Amber Basalt Cedar Delta Ember Fable Garnet Harbor Ivory Juniper Kestrel Linden Marrow Nectar Onyx Pewter Quill Russet Sable Tamarind".split(" ");
const NAMES_B = "Bay Crown Dune Echo Field Grove Hollow Isle Junction Keep Lantern Meadow Notch Orchard Pass Quarry Ridge Spire Thicket Vale".split(" ");
const named = (i: number) => `${NAMES_A[i % 20]} ${NAMES_B[Math.floor(i / 20) % 20]}`;

/** A seeded synthetic library: kinds, Zipf-ish creators, genres and tags, notes; with `backlog`, about a fifth waiting there. */
function synthetic(n: number, seed = 7, backlog = true): GraphInput {
	let s = seed >>> 0;
	const rnd = () => {
		s = (s + 0x6d2b79f5) | 0;
		let t = Math.imul(s ^ (s >>> 15), 1 | s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const zipf = (k: number) => Math.min(k - 1, Math.floor(Math.pow(rnd(), 2.2) * k));
	const kinds = ["movie", "movie", "movie", "game", "game", "manga", "manga", "show", "book", "anime", "light_novel"];
	const words = "ash bloom cinder dawn ember frost glass harbor iron jade kite lantern moss night onyx pale quiet river stone thorn".split(" ");
	const works: GraphWork[] = [];
	for (let i = 0; i < n; i++) {
		const kind = kinds[Math.floor(rnd() * kinds.length)]!;
		const title = `${words[Math.floor(rnd() * words.length)]} ${words[Math.floor(rnd() * words.length)]} ${i}${rnd() < 0.06 ? " 2" : ""}`;
		const creators = [{ name: `Person ${zipf(Math.ceil(n / 3))}`, role: kind === "movie" ? "Director" : kind === "game" ? "developer" : "author" }];
		if (kind === "game") creators.push({ name: `Publisher ${zipf(30)}`, role: "publisher" });
		const genres = [...new Set(Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => `Genre ${zipf(24)}`))];
		const tags = kind === "movie" || kind === "show" ? [] : [...new Set(Array.from({ length: Math.floor(rnd() * 7) }, () => `Tag ${zipf(400)}`))];
		const rated = rnd() < 0.56;
		works.push({
			id: `S${String(i).padStart(7, "0")}`,
			kind,
			title,
			year: 1990 + Math.floor(rnd() * 35),
			creators,
			genres,
			tags,
			thumb: null,
			coverColor: "#556677",
			status: (rated ? "completed" : backlog && rnd() < 0.45 ? "backlog" : "in_progress") as Status,
			rating: rated ? 4 + Math.floor(rnd() * 7) : null,
			provisional: false,
			loved: rated && rnd() < 0.06,
		});
	}
	const notes = Array.from({ length: Math.floor(n / 40) }, (_, i) => ({ id: `N${i}`, body: `note ${i}`, workIds: [works[Math.floor(rnd() * n)]!.id, works[Math.floor(rnd() * n)]!.id] }));
	return { works, links: [], series: [], notes };
}

/** Every pair of works overlapping as drawn (covers are rectangles), by how much. */
function coverOverlap(g: GraphView): number {
	const works = g.nodes.filter((n) => n.type === "work");
	let worst = 0;
	for (let i = 0; i < works.length; i++)
		for (let j = i + 1; j < works.length; j++) {
			const a = works[i]!;
			const b = works[j]!;
			const ox = (a.w + b.w) / 2 - Math.abs(a.x - b.x);
			const oy = (a.h + b.h) / 2 - Math.abs(a.y - b.y);
			if (ox > 0 && oy > 0) worst = Math.max(worst, Math.min(ox, oy));
		}
	return worst;
}

describe("titles", () => {
	test("the same story has the same exact title, articles and punctuation aside", () => {
		expect(exactTitle("The Beginning After the End")).toBe(exactTitle("Beginning After The End"));
		expect(exactTitle("Tokyo Ghoul")).toBe(exactTitle("TOKYO GHOUL"));
		expect(exactTitle("Pokémon")).toBe(exactTitle("Pokemon"));
	});

	test("series stems: before a separator, without a trailing number, never tiny", () => {
		expect(titleStems("Dune: Part Two")).toContain("dune");
		expect(titleStems("Persona 5")).toContain("persona");
		expect(titleStems("Call of Duty 4: Modern Warfare")).toContain("call of duty");
		expect(titleStems("JoJo's Bizarre Adventure Part 6: Stone Ocean")).toContain("jojos bizarre adventure");
		expect(titleStems("It")).toEqual([]);
		expect(titleStems("1917")).toEqual([]);
	});
});

describe("ties and their reasons", () => {
	test("the same title in two media is the same story", () => {
		const g = buildGraph(input([work("Tokyo Ghoul", "manga"), work("Tokyo Ghoul", "anime"), work("Unrelated", "game")]));
		const [e] = between(g, "Tokyo Ghoul", "Tokyo Ghoul");
		expect(e?.type).toBe("story");
		expect(e?.reason).toMatch(/^Same story: the (manga|anime) and the (manga|anime)$/);
	});

	test("confirmed links are story ties, both relations", () => {
		const a = work("Solo Leveling", "manhwa");
		const b = work("Solo Leveling: Ragnarok", "manhwa");
		const c = work("I Alone Level Up", "anime");
		const g = buildGraph(input([a, b, c], { links: [{ from: c.id, to: a.id, relation: "adaptation_of" }, { from: b.id, to: a.id, relation: "sequel_of" }] }));
		expect(between(g, "I Alone Level Up", "Solo Leveling")[0]?.reason).toBe("Same story: the manhwa and the anime");
		expect(between(g, "Solo Leveling", "Solo Leveling: Ragnarok").some((e) => e.reason === "One follows the other")).toBe(true);
	});

	test("titles that read as one series tie, and short words never do", () => {
		const g = buildGraph(input([work("Dune", "movie"), work("Dune: Part Two", "movie"), work("It", "movie"), work("It Follows", "movie"), work("Up", "movie"), work("Up in the Air", "movie")]));
		expect(between(g, "Dune", "Dune: Part Two")[0]?.reason).toBe("Same series, going by the titles");
		expect(between(g, "It", "It Follows")).toEqual([]);
		expect(between(g, "Up", "Up in the Air")).toEqual([]);
	});

	test("a series of three or more is a hub with a spoke each, not a tangle", () => {
		const books = [work("Red Rising", "book"), work("Golden Son", "book"), work("Morning Star", "book")];
		const g = buildGraph(input(books, { series: [{ id: "s1", name: "Red Rising Saga", workIds: books.map((b) => b.id) }] }));
		expect(hub(g, "Red Rising Saga")?.type).toBe("story");
		expect(spokes(g, "Red Rising Saga").map((e) => e.reason)).toEqual(["In Red Rising Saga", "In Red Rising Saga", "In Red Rising Saga"]);
		expect(between(g, "Red Rising", "Golden Son")).toEqual([]);
	});

	test("a source's series: tags make a series; other namespaced tags are ignored", () => {
		const tags = ["series:Stormlight", "form:novel"];
		const g = buildGraph(input([work("The Way of Kings", "book", { tags }), work("Words of Radiance", "book", { tags })]));
		expect(between(g, "The Way of Kings", "Words of Radiance").map((e) => e.reason)).toEqual(["Both in Stormlight"]);
	});

	test("shared creators: pairs say who and how, whatever the role's case; three or more become a hub", () => {
		const nolan = (t: string, role = "director") => work(t, "movie", { creators: [{ name: "Christopher Nolan", role }] });
		const scott = (t: string, role: string) => work(t, "movie", { creators: [{ name: "Ridley Scott", role }] });
		const g = buildGraph(input([nolan("Inception"), nolan("Tenet", "Director"), nolan("Memento"), scott("Alien", "Director"), scott("Gladiator", "director")]));
		expect(between(g, "Alien", "Gladiator")[0]?.reason).toBe("Both directed by Ridley Scott");
		const h = hub(g, "Christopher Nolan");
		expect(h?.type).toBe("creator");
		expect(h?.role).toBe("director");
		expect(spokes(g, "Christopher Nolan")).toHaveLength(3);
		expect(spokes(g, "Christopher Nolan")[0]?.reason).toBe("Directed by Christopher Nolan");
		expect(between(g, "Inception", "Tenet")).toEqual([]);
	});

	test("a shared publisher is a weak tie", () => {
		const pub = (t: string) => work(t, "game", { creators: [{ name: "Big Games Inc", role: "Publisher" }] });
		const g = buildGraph(input([pub("One"), pub("Two")]));
		const [e] = between(g, "One", "Two");
		expect(e?.weak).toBe(true);
		expect(e?.reason).toBe("Both published by Big Games Inc");
		expect(g.counts.ties.publisher).toBe(1);
		// Weak ties don't place works in a cluster: both sit in the tray.
		expect(g.nodes.every((n) => n.cluster === -1)).toBe(true);
	});

	test("two names on the same works become one hub", () => {
		const both = (t: string) => work(t, "movie", { creators: [{ name: "Anthony Russo", role: "director" }, { name: "Joe Russo", role: "director" }] });
		const g = buildGraph(input([both("Winter Soldier"), both("Civil War"), both("Endgame")]));
		expect(g.nodes.filter((n) => n.type === "creator").map((n) => n.label)).toEqual(["Anthony Russo & Joe Russo"]);
	});

	test("an author behind exactly a series is said on the series' hub", () => {
		const books = ["Red Rising", "Golden Son", "Morning Star"].map((t) => work(t, "book", { creators: [{ name: "Pierce Brown", role: "author" }] }));
		const g = buildGraph(input(books, { series: [{ id: "s", name: "Red Rising Saga", workIds: books.map((b) => b.id) }] }));
		expect(hub(g, "Pierce Brown")).toBeUndefined();
		expect(spokes(g, "Red Rising Saga")[0]?.reason).toBe("In Red Rising Saga, by Pierce Brown");
	});

	test("notes: two works tie by hand; a note on many works is a hub", () => {
		const ws = Array.from({ length: 6 }, (_, i) => work(`Work ${i}`, "manga"));
		const g = buildGraph(
			input(ws, {
				notes: [
					{ id: "n1", body: "Both about grief, really", workIds: [ws[0]!.id, ws[1]!.id] },
					{ id: "n2", body: "Dark fantasy, all of it", workIds: ws.slice(1).map((w) => w.id) },
				],
			}),
		);
		const [e] = between(g, "Work 0", "Work 1");
		expect(e?.type).toBe("note");
		expect(e?.noteId).toBe("n1");
		expect(e?.reason).toBe("In a note together: “Both about grief, really”");
		expect(hub(g, "Dark fantasy, all of it")?.type).toBe("note");
		expect(spokes(g, "Dark fantasy, all of it")).toHaveLength(5);
		expect(g.notes.map((n) => n.id).sort()).toEqual(["n1", "n2"]);
	});

	test("similarity weighs rarity: a rare shared tag ties, a common one barely counts", () => {
		const common = Array.from({ length: 30 }, (_, i) => work(named(i), "game", { genres: ["Action"] }));
		const a = work("Thief", "game", { genres: ["Action"], tags: ["Stealth", "Steampunk"] });
		const b = work("Dishonored", "game", { genres: ["Action"], tags: ["Stealth", "Steampunk"] });
		const g = buildGraph(input([...common, a, b]));
		const [e] = between(g, "Thief", "Dishonored");
		expect(e?.type).toBe("similar");
		expect(e?.reason).toMatch(/^Share (Stealth and Steampunk|Steampunk and Stealth)$/);
		expect(between(g, named(0), named(1))).toEqual([]);
		expect(g.counts.ties.similar).toBe(1);
	});

	test("similar ties stay sparse: a few per work at most", () => {
		const ws = Array.from({ length: 40 }, (_, i) => work(named(i), "manga", { tags: ["Rare One", "Rare Two"] }));
		const filler = Array.from({ length: 200 }, (_, i) => work(named(i + 40), "movie", { genres: [`G${i % 50}`] }));
		const g = buildGraph(input([...ws, ...filler]));
		const degree = new Map<number, number>();
		for (const e of g.edges.filter((x) => x.type === "similar")) for (const v of [e.a, e.b]) degree.set(v, (degree.get(v) ?? 0) + 1);
		expect(Math.max(...degree.values())).toBeLessThanOrEqual(6);
	});

	test("no similar tie between works already tied another way", () => {
		const c = [{ name: "Someone", role: "author" }];
		const g = buildGraph(input([work("A", "book", { creators: c, tags: ["Rare"] }), work("B", "book", { creators: c, tags: ["Rare"] }), ...Array.from({ length: 30 }, (_, i) => work(named(i), "movie"))]));
		expect(between(g, "A", "B").map((e) => e.type)).toEqual(["creator"]);
	});
});

describe("communities, names and layout", () => {
	test("louvain finds two cliques joined by one edge", () => {
		const links = [];
		for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) links.push({ a, b, w: 1 }, { a: a + 5, b: b + 5, w: 1 });
		links.push({ a: 0, b: 5, w: 1 });
		const c = louvain(10, links);
		expect(new Set([...c.slice(0, 5)]).size).toBe(1);
		expect(new Set([...c.slice(5)]).size).toBe(1);
		expect(c[0]).not.toBe(c[5]);
	});

	test("clusters are named by what they distinctively share", () => {
		// Each shared by fewer than 1 in 12 works: rare enough to tie on its own.
		const stealth = Array.from({ length: 4 }, (_, i) => work(named(i), "game", { genres: ["Action"], tags: ["Stealth"] }));
		const romance = Array.from({ length: 4 }, (_, i) => work(named(i + 20), "manga", { genres: ["Romance"] }));
		const nolan = ["Inception", "Tenet", "Memento", "Interstellar"].map((t) => work(t, "movie", { genres: ["Action"], creators: [{ name: "Christopher Nolan", role: "director" }] }));
		const g = buildGraph(input([...stealth, ...romance, ...nolan, ...Array.from({ length: 40 }, (_, i) => work(named(i + 60), "movie", { genres: ["Action"] }))]));
		const labels = g.clusters.filter((c) => c.size >= 3).map((c) => c.label);
		expect(labels).toContain("Stealth");
		expect(labels).toContain("Romance");
		expect(labels).toContain("Christopher Nolan");
		expect(g.clusters.find((c) => c.label === "Stealth")?.sub).toBe("4 games");
	});

	test("the same library always lands in the same places", () => {
		const lib = synthetic(300, 11);
		const a = buildGraph(lib);
		const b = buildGraph({ ...lib, works: [...lib.works].reverse() });
		expect({ ...a, ms: 0 }).toEqual({ ...b, ms: 0 });
	});

	test("nothing overlaps, in clusters or the tray", () => {
		const g = buildGraph(synthetic(400, 3));
		expect(coverOverlap(g)).toBe(0);
		const placed = g.nodes.filter((n) => n.cluster >= 0);
		const r = placed.map((n) => (n.type === "work" ? Math.max(n.w * 0.72, n.h / 2) + 2 : 14));
		expect(worstOverlap(placed.map((n) => n.x), placed.map((n) => n.y), r)).toBeLessThan(0.5);
	});

	test("works tied to nothing go to the tray, under the map", () => {
		const tied = ["One", "Two"].map((t) => work(t, "movie", { creators: [{ name: "Same Person", role: "director" }] }));
		const alone = work("Alone", "book");
		const g = buildGraph(input([...tied, alone]));
		const n = g.nodes.find((x) => x.label === "Alone")!;
		expect(n.cluster).toBe(-1);
		expect(g.tray).not.toBeNull();
		expect(n.y).toBeGreaterThan(Math.max(...g.nodes.filter((x) => x.cluster >= 0).map((x) => x.y)));
		expect(g.counts.alone).toBe(1);
	});

	test("covers: bigger for higher ratings, smaller when unrated", () => {
		expect(coverSize(10, false).w).toBeGreaterThan(coverSize(6, false).w);
		expect(coverSize(6, false).w).toBeGreaterThan(coverSize(null, false).w);
		expect(coverSize(8, true).w).toBe(coverSize(8, true).h);
	});

	test("an empty library and a tiny one build without trouble", () => {
		const empty = buildGraph(input([]));
		expect(empty.nodes).toEqual([]);
		expect(empty.insights).toEqual([]);
		expect(empty.tray).toBeNull();
		const one = buildGraph(input([work("Only", "game")]));
		expect(one.nodes).toHaveLength(1);
		expect(one.counts.alone).toBe(1);
	});

	test("2,000 works lay out in a couple of seconds, without overlaps", () => {
		const lib = synthetic(2000, 5, false);
		const started = performance.now();
		const g = buildGraph(lib);
		const ms = performance.now() - started;
		expect(g.counts.works).toBe(2000);
		expect(ms).toBeLessThan(5000);
		const placed = g.nodes.filter((n) => n.cluster >= 0);
		const r = placed.map((n) => (n.type === "work" ? Math.max(n.w * 0.72, n.h / 2) + 2 : 14));
		expect(worstOverlap(placed.map((n) => n.x), placed.map((n) => n.y), r)).toBeLessThan(0.5);
		expect(Math.max(...g.clusters.map((c) => c.size))).toBeLessThanOrEqual(60);
	}, 30_000);
});

describe("worth a look", () => {
	const villeneuve = (t: string, extra: Partial<GraphWork>) => work(t, "movie", { creators: [{ name: "Denis Villeneuve", role: "director" }], ...extra });
	const lib = () =>
		input([
			villeneuve("Arrival", { rating: 9, loved: true }),
			villeneuve("Blade Runner 2049", { rating: 10 }),
			villeneuve("Incendies", { rating: 9 }),
			villeneuve("Sicario", { status: "backlog", rating: null }),
			work("Tokyo Ghoul", "manga", { rating: 9 }),
			work("Tokyo Ghoul", "anime", { status: "on_hold", rating: null }),
			...Array.from({ length: 20 }, (_, i) => work(named(i), "game")),
		]);

	test("an unfinished story, a creator you rate highly", () => {
		const g = buildGraph(lib());
		const text = g.insights.map((i) => i.text);
		expect(text).toContain("You finished Tokyo Ghoul (manga) as a manga; the anime is on hold.");
		expect(text).toContain("Every Denis Villeneuve movie you've rated is ★★★★½ or better (3 of them).");
	});

	test("nothing says a word about the backlog", () => {
		const g = buildGraph(lib());
		const sicario = lib().works.find((w) => w.title === "Sicario")!;
		expect(g.insights.every((i) => !/backlog|waiting/i.test(i.text) && !i.text.includes("Sicario"))).toBe(true);
		expect(g.insights.some((i) => i.nodeIds.includes(sicario.id))).toBe(false);
	});

	test("sentences point at nodes that exist, vary, and stay few", () => {
		const g = buildGraph(synthetic(500, 9));
		const ids = new Set(g.nodes.map((n) => n.id));
		expect(g.insights.length).toBeLessThanOrEqual(6);
		expect(g.insights.length).toBeGreaterThan(2);
		for (const it of g.insights) {
			for (const id of it.nodeIds) expect(ids.has(id)).toBe(true);
			expect(it.text).toBe(it.parts.map((p) => p.text).join(""));
		}
		expect(new Set(g.insights.map((i) => i.id)).size).toBe(g.insights.length);
		expect(new Set(g.insights.map((i) => i.kind)).size).toBeGreaterThanOrEqual(3);
	});

	test("two versions of one story rated far apart", () => {
		const g = buildGraph(input([work("Tokyo Ghoul", "manga", { rating: 10 }), work("Tokyo Ghoul", "anime", { rating: 6 }), ...Array.from({ length: 10 }, (_, i) => work(named(i), "game"))]));
		expect(g.insights.map((i) => i.text)).toContain("You rated Tokyo Ghoul ★★★★★ as a manga and ★★★ as an anime.");
	});

	test("a creator's odd one out", () => {
		const dice = (t: string, rating: number) => work(t, "game", { rating, creators: [{ name: "DICE", role: "developer" }] });
		const g = buildGraph(input([dice("Battlefield 1", 8), dice("Battlefield 4", 9), dice("Mirror's Edge", 8), dice("Hardline", 5), ...Array.from({ length: 10 }, (_, i) => work(named(i), "movie"))]));
		expect(g.insights.map((i) => i.text)).toContain("You rate DICE’s games ★★★★ and up, except Hardline (★★½).");
	});
});

describe("lines are claims: genres place works, they never tie them", () => {
	// Tagged works around them, so rarity means something (each filler work has a few themes of its own).
	const filler = () => Array.from({ length: 40 }, (_, i) => work(named(i + 100), i % 2 ? "game" : "manga", { genres: ["Action", "Adventure"], tags: [`Theme ${i}`, `Theme ${i + 1}`, "Violence"] }));
	// The pairs the owner found meh, with their real genres and tags.
	const meh = () => [
		work("Vagabond", "manga", { genres: ["Historical", "Drama", "Action", "Adventure"], tags: ["Samurai", "Swordplay", "Japan", "Sengoku Period"] }),
		work("BioShock Infinite", "game", { genres: ["Shooter", "Adventure"], tags: ["Action", "Fantasy", "Science fiction", "Horror", "Historical", "Drama"] }),
		work("Chainsaw Man - The Movie: Reze Arc", "movie", { genres: ["Animation", "Action", "Romance", "Fantasy"] }),
		work("Coraline", "movie", { genres: ["Animation", "Family", "Fantasy", "Horror"] }),
		work("The Blacklist", "show", { genres: ["Drama", "Crime", "Thriller"] }),
		work("Joker", "movie", { genres: ["Crime", "Thriller", "Drama"] }),
		work("The Beginning After the End", "web_novel", { genres: ["Action", "Adventure", "Drama", "Fantasy", "Romance", "School Life", "Shounen", "Supernatural"], tags: ["Academy", "Elf/ves", "Magic", "Reincarnation"] }),
		work("The Notebook", "movie", { genres: ["Romance", "Drama"] }),
	];

	test("broad shared genres never make a line or a sentence", () => {
		const mehWorks = meh();
		const g = buildGraph(input([...mehWorks, ...filler()]));
		for (const [a, b] of [["Vagabond", "BioShock Infinite"], ["Chainsaw Man - The Movie: Reze Arc", "Coraline"], ["The Blacklist", "Joker"], ["The Beginning After the End", "The Notebook"]] as const) {
			expect(between(g, a, b)).toEqual([]);
			for (const it of g.insights) expect(it.text.includes(a) && it.text.includes(b)).toBe(false);
		}
		expect(g.insights.some((i) => mehWorks.some((w) => i.nodeIds.includes(w.id)))).toBe(false);
		// The same pairs with a hundred works of genres around them still don't tie.
		const more = Array.from({ length: 100 }, (_, i) => work(named(i + 200), "movie", { genres: [["Crime", "Drama"], ["Animation", "Fantasy"], ["Romance"]][i % 3]! }));
		const g2 = buildGraph(input([...meh(), ...more]));
		expect(g2.edges.filter((e) => e.type === "similar")).toEqual([]);
	});

	test("but they still place works: alike works share a region, with no line between them", () => {
		const a = work("Crime One", "movie", { genres: ["Crime", "Heist"] });
		const b = work("Crime Two", "movie", { genres: ["Crime", "Heist"] });
		const g = buildGraph(input([a, b, ...Array.from({ length: 30 }, (_, i) => work(named(i), "movie", { genres: [`Genre ${i}`] }))]));
		const [na, nb] = [g.nodes.find((n) => n.id === a.id)!, g.nodes.find((n) => n.id === b.id)!];
		expect(between(g, "Crime One", "Crime Two")).toEqual([]);
		expect(na.cluster).toBeGreaterThanOrEqual(0);
		expect(na.cluster).toBe(nb.cluster);
	});

	test("two rare shared themes tie, and the reason names just them", () => {
		const g = buildGraph(
			input([
				work("Berserk", "manga", { genres: ["Fantasy"], tags: ["Revenge", "Past", "Violence", "Swordplay"] }),
				work("Vinland Saga", "manga", { genres: ["Historical"], tags: ["Revenge", "Past", "War"] }),
				...filler(),
			]),
		);
		const [e] = between(g, "Berserk", "Vinland Saga");
		expect(e?.type).toBe("similar");
		expect(e?.reason).toBe("Share Past and Revenge");
	});

	test("one very rare theme ties when there's more overlap besides; one merely rare theme doesn't", () => {
		const g = buildGraph(
			input([
				work("Mato Seihei no Slave", "manga", { tags: ["Special Squads", "Violence", "Demon"] }),
				work("Hellsing Ultimate", "anime", { tags: ["Special Squads", "Violence", "Vampire"] }),
				...[0, 1, 2].map((i) => work(`Sword ${NAMES_A[i]}`, "manga", { tags: ["Swordplay", `Only ${i}`] })),
				...filler(),
			]),
		);
		expect(between(g, "Mato Seihei no Slave", "Hellsing Ultimate")[0]?.reason).toBe("Share Special Squads");
		// Swordplay is on 3 of 45 tagged works (rare, not very rare), and those three share nothing else.
		expect(between(g, "Sword Amber", "Sword Basalt")).toEqual([]);
	});

	test("a tag that is a genre word (or contains one) counts as a genre", () => {
		const g = buildGraph(
			input([
				work("Game One", "game", { tags: ["Fantasy", "Science fiction", "Fantasy World"] }),
				work("Game Two", "game", { tags: ["Fantasy", "Science fiction", "Fantasy World"] }),
				work("A Novel", "book", { genres: ["Fantasy", "Science fiction"] }),
				...filler(),
			]),
		);
		expect(between(g, "Game One", "Game Two")).toEqual([]);
	});
});

describe("the backlog stays off the map", () => {
	test("backlog works are never nodes, hub members, tray works, notes' ends or counted", () => {
		const nolan = (t: string, status: Status) => work(t, "movie", { status, rating: status === "backlog" ? null : 8, creators: [{ name: "Christopher Nolan", role: "director" }], tags: ["Heist Rare"] });
		const shown = [nolan("Inception", "completed"), nolan("Tenet", "in_progress")];
		const waiting = [nolan("Interstellar", "backlog"), nolan("Oppenheimer", "backlog"), work("Tokyo Ghoul", "anime", { status: "backlog", rating: null })];
		const manga = work("Tokyo Ghoul", "manga", { rating: 10, loved: true });
		const alone = work("Alone", "book", { status: "backlog", rating: null });
		const lib = input([...shown, ...waiting, manga, alone, ...Array.from({ length: 20 }, (_, i) => work(named(i), "game"))], {
			links: [{ from: waiting[2]!.id, to: manga.id, relation: "adaptation_of" }],
			series: [{ id: "s", name: "Nolan Box", workIds: [...shown, ...waiting.slice(0, 2)].map((w) => w.id) }],
			notes: [{ id: "n", body: "Time, again", workIds: [shown[0]!.id, waiting[0]!.id] }],
		});
		const g = buildGraph(lib);
		const out = new Set([...waiting, alone].map((w) => w.id));
		expect(g.nodes.some((n) => out.has(n.id))).toBe(false);
		expect(g.counts.works).toBe(23);
		expect(g.counts.ties.note).toBe(0);
		expect(g.notes).toEqual([]);
		// Two Nolan films are left: a pair, not a hub; the series of four is a pair too (with its director said on it).
		expect(g.nodes.some((n) => n.type !== "work")).toBe(false);
		expect(between(g, "Inception", "Tenet").map((e) => e.reason)).toEqual(["Both in Nolan Box, by Christopher Nolan"]);
		// The manga's anime is in the backlog: no same-story tie, so the loved manga stands alone.
		expect(g.nodes.find((n) => n.id === manga.id)?.cluster).toBe(-1);
		for (const it of g.insights) {
			expect(it.nodeIds.some((id) => out.has(id))).toBe(false);
			expect(it.parts.some((p) => p.nodeId && out.has(p.nodeId))).toBe(false);
		}
		expect(onMap({ status: "backlog" })).toBe(false);
		expect(onMap({ status: "on_hold" })).toBe(true);
	});

	test("a library that's all backlog draws nothing", () => {
		const g = buildGraph(input([work("A", "book", { status: "backlog" }), work("B", "book", { status: "backlog" })]));
		expect(g.nodes).toEqual([]);
		expect(g.counts.works).toBe(0);
		expect(g.tray).toBeNull();
	});
});

describe("getGraph reads the library", () => {
	test("works with entries, links, series and notes", () => {
		const db = openDatabase(":memory:");
		migrate(db);
		const add = (title: string, kind: string, status: Status | null, creators: string[] = []) =>
			transaction(db, () => {
				const id = insertManualWork(db, { title, kind, creators: creators.map((name) => ({ name, role: "director" })) });
				if (status) entries.insertEntry({ db, origin: "app" }, id, { status });
				return id;
			});
		const a = add("Arrival", "movie", "completed", ["Denis Villeneuve"]);
		const b = add("Sicario", "movie", "in_progress", ["Denis Villeneuve"]);
		const c = add("Story of Your Life", "book", "completed");
		const stored = add("Not in the library", "movie", null, ["Denis Villeneuve"]);
		const waiting = add("Dune Messiah", "book", "backlog", ["Denis Villeneuve"]);
		db.query("INSERT INTO work_links (from_work, to_work, relation) VALUES (?, ?, 'adaptation_of')").run(a, c);
		createClip({ db, dataDir: "/nonexistent" }, { body: "Language changes how you see time.", workIds: [a, c] });
		const g = getGraph(db);
		expect(g.nodes.map((n) => n.label).sort()).toEqual(["Arrival", "Sicario", "Story of Your Life"]);
		expect(g.nodes.some((n) => n.id === stored || n.id === waiting)).toBe(false);
		const ia = g.nodes.findIndex((n) => n.id === a);
		const ic = g.nodes.findIndex((n) => n.id === c);
		const ib = g.nodes.findIndex((n) => n.id === b);
		const types = g.edges.filter((e) => (e.a === ia && e.b === ic) || (e.a === ic && e.b === ia)).map((e) => e.type).sort();
		expect(types).toEqual(["note", "story"]);
		expect(g.edges.some((e) => e.type === "creator" && [e.a, e.b].includes(ia) && [e.a, e.b].includes(ib))).toBe(true);
		expect(g.notes[0]?.text).toBe("Language changes how you see time.");
	});
});

describe("the window's map helpers", () => {
	const view = () => {
		const nolan = ["Inception", "Tenet", "Memento"].map((t) => work(t, "movie", { creators: [{ name: "Christopher Nolan", role: "director" }] }));
		const pub = ["Game A", "Game B"].map((t) => work(t, "game", { rating: null, status: "in_progress", creators: [{ name: "Pub Co", role: "publisher" }] }));
		return buildGraph(input([...nolan, ...pub, work("Lonely", "book")]));
	};
	const filters = (over: Partial<Filters> = {}): Filters => ({ groups: null, types: { ...DEFAULT_TOGGLES }, only: null, ...over });

	test("filters hide works without moving anything; publisher ties start off", () => {
		const model = buildModel(view());
		const all = visibility(model, filters(), (k) => k);
		const pubEdge = model.edges.findIndex((e) => e.weak);
		expect(all.edge[pubEdge]).toBe(0);
		expect(all.works).toBe(6);
		const movies = visibility(model, filters({ groups: new Set(["movie"]) }), (k) => k);
		expect(movies.works).toBe(3);
		const withPub = visibility(model, filters({ types: { ...DEFAULT_TOGGLES, publisher: true } }), (k) => k);
		expect(withPub.edge[pubEdge]).toBe(1);
	});

	test("a hub hides when fewer than two of its works show", () => {
		const model = buildModel(view());
		const h = model.nodes.findIndex((n) => n.label === "Christopher Nolan");
		const tenet = model.nodes.findIndex((n) => n.label === "Tenet");
		expect(visibility(model, filters(), (k) => k).node[h]).toBe(1);
		expect(visibility(model, filters({ only: new Set([tenet, h]) }), (k) => k).node[h]).toBe(0);
	});

	test("a neighbourhood sees through hubs; ties are grouped by why", () => {
		const model = buildModel(view());
		const vis = visibility(model, filters(), (k) => k);
		const tenet = model.nodes.findIndex((n) => n.label === "Tenet");
		const lit = neighbourhood(model, vis, tenet);
		const names = model.nodes.filter((_, i) => lit.nodes[i]).map((n) => n.label).sort();
		expect(names).toEqual(["Christopher Nolan", "Inception", "Memento", "Tenet"]);
		const sections = tiesOf(model, vis, tenet);
		expect(sections.map((s) => s.title)).toEqual(["Same People"]);
		expect(sections[0]!.groups[0]!.heading).toBe("Directed by Christopher Nolan");
		expect(sections[0]!.groups[0]!.rows.map((r) => model.nodes[r.node]!.label).sort()).toEqual(["Inception", "Memento"]);
	});

	test("arrows hop the right way; find matches titles from their start first", () => {
		const xs = [0, 100, -100, 0, 0];
		const ys = [0, 0, 0, -100, 100];
		const shown = new Uint8Array([1, 1, 1, 1, 1]);
		expect(nearestInDirection(xs, ys, shown, 0, "right")).toBe(1);
		expect(nearestInDirection(xs, ys, shown, 0, "left")).toBe(2);
		expect(nearestInDirection(xs, ys, shown, 0, "up")).toBe(3);
		expect(nearestInDirection(xs, ys, shown, 0, "down")).toBe(4);
		expect(nearestInDirection(xs, ys, shown, 1, "right")).toBe(-1);
		const model = buildModel(view());
		const vis = visibility(model, filters(), (k) => k);
		expect(findWorks(model, vis, "me").map((i) => model.nodes[i]!.label)).toEqual(["Memento", "Game A", "Game B"]);
	});

	test("focus lays a neighbourhood around its centre without overlaps", () => {
		const model = buildModel(buildGraph(synthetic(300, 4)));
		const vis = visibility(model, filters(), (k) => k);
		const centre = model.nodes.reduce((best, n, i) => (n.type === "work" && model.adj[i]!.length > model.adj[best]!.length ? i : best), 0);
		const f = focusLayout(model, vis, centre);
		expect(f.nodes[0]).toBe(centre);
		expect(f.x.get(centre)).toBe(model.nodes[centre]!.x);
		expect(f.nodes.length).toBeGreaterThan(2);
		expect(f.nodes.length).toBeLessThanOrEqual(48);
		const size = (i: number) => (model.nodes[i]!.type === "work" ? Math.max(model.nodes[i]!.w, model.nodes[i]!.h) : 40) / 2;
		for (const i of f.nodes)
			for (const j of f.nodes) if (i < j) expect(Math.hypot(f.x.get(i)! - f.x.get(j)!, f.y.get(i)! - f.y.get(j)!)).toBeGreaterThan(size(i) + size(j));
	});

	test("the camera: fitting, and zooming about a point that stays put", () => {
		const cam = fitBounds({ minX: -100, minY: -50, maxX: 100, maxY: 50 }, 400, 300, 0, 10);
		expect(cam.k).toBe(2);
		const [mx, my] = toMap(cam, 400, 300, 50, 60);
		const zoomed = zoomAt(cam, 400, 300, 50, 60, 1.5, 0.1);
		const [sx, sy] = toScreen(zoomed, 400, 300, mx, my);
		expect(sx).toBeCloseTo(50);
		expect(sy).toBeCloseTo(60);
		expect(zoomAt(cam, 400, 300, 0, 0, 100, 0.1).k).toBe(4);
	});
});
