// The Map's graph (docs/SPEC.md, "Map"): every work in your library, what ties them and why, the
// communities they fall into, a layout (graphLayout.ts), and a few connections worth a look.
// buildGraph is pure (plain data in, plain data out) so it can be tested without a database;
// getGraph reads the library and calls it.
//
// Ties, strongest first:
//   - note: a note (clip) attached to both works. The one tie you draw by hand.
//   - story: the same story. A confirmed adaptation or sequel (work_links), a named series
//     (series, or a source's "series:" tag), the same title in another medium, or titles that read
//     as one series ("Dune" and "Dune: Part Two", "Persona 4" and "Persona 5").
//   - creator: the same people. Strong for the people who make a work (director, author, artist,
//     developer, studio…), weak for a publisher.
//   - similar: tags and genres in common, each weighted by how rare it is in your library (an
//     IDF weight), so "both Stealth" counts and "both Action" barely does. Only each work's few
//     best matches are kept, and never between works already tied another way.
// A group of three or more (a creator, a series, a note on many works) becomes a small labelled
// hub with a spoke to each work: a star of 8 lines instead of a tangle of 28.
import type { KindRegistry } from "../shared/kinds";
import { createKindRegistry } from "../shared/kinds";
import type {
	GraphCluster,
	GraphEdge,
	GraphEdgeType,
	GraphInsight,
	GraphInsightPart,
	GraphNode,
	GraphView,
	Relation,
	Status,
} from "../shared/rpc";
import { getKinds } from "./customKinds";
import type { Db } from "./db/database";
import { louvain, placeCommunities, separateBoxes, type Spring, type WeightedLink } from "./graphLayout";
import { mediumGroups } from "./library";
import { coverUrls } from "./works";

// --- input ---------------------------------------------------------------------------------------

export interface GraphWork {
	id: string;
	kind: string;
	title: string;
	year: number | null;
	creators: { name: string; role: string }[];
	genres: string[];
	tags: string[];
	thumb: string | null;
	coverColor: string | null;
	status: Status;
	rating: number | null;
	provisional: boolean;
	loved: boolean;
}

export interface GraphInput {
	works: GraphWork[];
	links: { from: string; to: string; relation: Relation }[];
	series: { id: string; name: string; workIds: string[] }[];
	/** Notes (clips) attached to two or more works, newest first. */
	notes: { id: string; body: string; workIds: string[] }[];
}

export interface GraphOptions {
	kinds?: KindRegistry;
	/** Which medium group a kind is in (Settings → Medium Groups), so "unlikely" means across groups. */
	groupOf?: (kind: string) => string;
	now?: () => number;
}

// --- tuning --------------------------------------------------------------------------------------

/** Roles that don't make a work: a shared one is a weak tie, off by default. Anything else is strong. */
const WEAK_ROLES = new Set(["publisher", "publishing", "distributor", "distribution", "network", "label", "producer", "production"]);
/** Names that mean nobody in particular. */
const NO_NAME = new Set(["unknown", "various", "various artists", "anonymous", "n a", "na", "none", "tba", "tbd", "other", "others"]);
/** A group this big or bigger becomes a hub. */
const HUB_MIN = 3;
/** A note on more works than this becomes a hub; up to it, its works are tied pair by pair. */
const NOTE_PAIRS_MAX = 4;
/** Each work keeps at most this many "similar" ties of its own (a tie kept by either end stays). */
const SIMILAR_PER_WORK = 2;
/** And never has more than this many in all. */
const SIMILAR_MAX_DEGREE = 6;
/** A similar tie needs at least this much shared rarity: about one tag shared by fewer than 1 in 12 works. */
const SIMILAR_MIN_EVIDENCE = Math.log(12);
const SIMILAR_MIN_SCORE = 0.16;
/** Communities bigger than this are split again (big round blobs hide their own structure). */
const COMMUNITY_MAX = 60;

// --- names and titles ----------------------------------------------------------------------------

/** Letters and digits only, lowercase, accents dropped: for comparing names and tags. */
export function normKey(s: string): string {
	return s
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/&/g, " and ")
		.replace(/['’`]/g, "")
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

const ARTICLE = /^(the|a|an) /;
const SEPARATOR = /\s*[:：]\s*|\s+[-–—]\s+/g;
const NUMERAL = /^(\d+|[ivx]+)$/;
const SEQUEL_WORD = new Set(["part", "vol", "volume", "season", "chapter", "book", "episode", "ep"]);

/** A title as tokens, with "|" where a separator was ("Dune: Part Two" → dune | part two). */
function titleTokens(title: string): string[] {
	return title
		.replace(SEPARATOR, " \u0001 ")
		.split("\u0001")
		.map((piece) => normKey(piece))
		.filter(Boolean)
		.join(" | ")
		.split(" ")
		.filter(Boolean);
}

/** The title for exact matching: the same story told twice has the same one. */
export function exactTitle(title: string): string {
	return normKey(title).replace(ARTICLE, "");
}

/**
 * Stems a title can share with others in its series: the part before a separator ("Resident Evil:
 * Village" → resident evil), the title without a trailing number ("Persona 5" → persona), and the
 * whole title. Each stem has at least 4 characters, so "It" and "Up" never gather anything.
 */
export function titleStems(title: string): string[] {
	const tokens = titleTokens(title);
	const words = tokens.filter((t) => t !== "|");
	const stems = new Set<string>();
	const add = (ws: string[]) => {
		const s = ws.join(" ").replace(ARTICLE, "");
		if (s.length >= 4 && !NUMERAL.test(s)) stems.add(s);
	};
	// A trailing number, or "Part 6", says which one of a series it is.
	const unnumbered = (ws: string[]) => {
		let end = ws.length;
		while (end > 1 && (NUMERAL.test(ws[end - 1]!) || SEQUEL_WORD.has(ws[end - 1]!))) end--;
		return ws.slice(0, end);
	};
	add(words);
	add(unnumbered(words));
	const sep = tokens.indexOf("|");
	if (sep > 0) {
		add(tokens.slice(0, sep));
		add(unnumbered(tokens.slice(0, sep)));
	}
	return [...stems];
}

/** Word prefixes of a title of two words or more (articles aside): "The Dark Knight Rises" → dark knight. */
function longPrefixes(title: string): string[] {
	const words = titleTokens(title)
		.filter((t) => t !== "|")
		.join(" ")
		.replace(ARTICLE, "")
		.split(" ");
	const out: string[] = [];
	for (let n = 2; n < words.length; n++) out.push(words.slice(0, n).join(" "));
	return out;
}

/** The words two or more titles start with, in the shortest title's own spelling: "Persona 4", "Persona 5" → "Persona". */
function sharedTitle(titles: string[]): string {
	const sorted = [...titles].sort((a, b) => a.length - b.length || a.localeCompare(b));
	const shortest = sorted[0]!;
	const tokenLists = titles.map((t) => titleTokens(t).filter((x) => x !== "|"));
	let common = tokenLists[0]!.length;
	for (const list of tokenLists) {
		let i = 0;
		while (i < common && i < list.length && list[i] === tokenLists[0]![i]) i++;
		common = i;
	}
	// Walk the shortest title's own words until they cover the common tokens.
	const words = shortest.replace(SEPARATOR, " ").split(/\s+/).filter(Boolean);
	const out: string[] = [];
	let covered = 0;
	for (const w of words) {
		if (covered >= common) break;
		out.push(w);
		covered += normKey(w).split(" ").filter(Boolean).length;
	}
	const name = out.join(" ").replace(/[\s:：\-–—,]+$/, "");
	return name || shortest;
}

/** ★★★★½ for a rating stored as half-stars × 2. */
export function starText(rating: number): string {
	return "★".repeat(Math.floor(rating / 2)) + (rating % 2 ? "½" : "");
}

const capitalise = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** "a", "a and b", "a, b and c". */
function listText(items: string[]): string {
	if (items.length <= 1) return items[0] ?? "";
	return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** How a role reads after "Both": "directed by", "written by". */
function roleVerb(role: string): string {
	switch (role) {
		case "director":
			return "directed by";
		case "author":
		case "writer":
		case "novelist":
		case "story":
			return "written by";
		case "artist":
		case "illustrator":
		case "art":
			return "drawn by";
		case "developer":
			return "made by";
		case "studio":
			return "made by";
		case "creator":
			return "created by";
		case "composer":
			return "scored by";
		case "publisher":
		case "publishing":
			return "published by";
		default:
			return "by";
	}
}

// --- ties ----------------------------------------------------------------------------------------

/** A group of works tied by one thing: a creator, a series, a note. Hubs come from these. */
interface Group {
	type: "creator" | "story" | "note";
	key: string;
	name: string;
	members: number[];
	/** Members whose tie is weak (credited only as publisher). */
	weak: Set<number>;
	role: string | null;
	/** Per member, the role it credits this creator with (creators only). */
	roles: Map<number, string>;
	noteId: string | null;
	/** For story groups, how sure: 4 a series you or a source made, 3 a source's series tag, 2 the same title, 1 titles that read as one series. */
	priority: number;
	/** A series whose works all come from one creator says so ("by Pierce Brown") instead of a second hub. */
	by?: string;
}

interface Pair {
	a: number;
	b: number;
	type: GraphEdgeType;
	weak: boolean;
	strength: number;
	reason: string;
	noteId: string | null;
	/** The group behind it, when it came from one. */
	group: Group | null;
	/** Similar ties: the shared features, rarest first, and how rare the rarest is (its IDF weight). */
	features?: string[];
	rarest?: number;
}

const pairKey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);

/** Story groups: series, series tags, the same title, titles that read as one series. */
function storyGroups(works: GraphWork[], input: GraphInput, index: Map<string, number>): Group[] {
	const groups: Group[] = [];
	const group = (key: string, name: string, members: number[], priority: number) => {
		const unique = [...new Set(members)].sort((a, b) => a - b);
		if (unique.length >= 2) groups.push({ type: "story", key, name, members: unique, weak: new Set(), role: null, roles: new Map(), noteId: null, priority });
	};

	for (const s of input.series) {
		group(`series:${s.id}`, s.name, s.workIds.map((id) => index.get(id)).filter((i): i is number => i !== undefined), 4);
	}

	// Sources like Open Library file series as tags: "series:Red Rising Saga", "franchise:Red Rising".
	const tagSeries = new Map<string, { name: string; members: number[]; priority: number }>();
	works.forEach((w, i) => {
		for (const tag of w.tags) {
			const m = /^(series|franchise)\s*:\s*(.+)$/i.exec(tag.trim());
			if (!m) continue;
			const name = m[2]!.trim();
			const key = `${m[1]!.toLowerCase()}:${normKey(name)}`;
			const g = tagSeries.get(key) ?? { name, members: [], priority: m[1]!.toLowerCase() === "series" ? 3 : 2.5 };
			g.members.push(i);
			tagSeries.set(key, g);
		}
	});
	for (const [key, g] of [...tagSeries].sort(([a], [b]) => a.localeCompare(b))) group(`tag:${key}`, g.name, g.members, g.priority);

	// The same title, in any medium.
	const byTitle = new Map<string, number[]>();
	works.forEach((w, i) => {
		const t = exactTitle(w.title);
		if (t) byTitle.set(t, [...(byTitle.get(t) ?? []), i]);
	});
	for (const [t, members] of byTitle) if (members.length >= 2) group(`title:${t}`, works[members[0]!]!.title, members, 2);

	// Titles that read as one series: shared stems, and a whole title that starts a longer one.
	const parent = works.map((_, i) => i);
	const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
	const union = (a: number, b: number) => {
		const ra = find(a);
		const rb = find(b);
		if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
	};
	const byStem = new Map<string, number>();
	const whole = new Map<string, number>();
	works.forEach((w, i) => {
		for (const s of titleStems(w.title)) {
			const had = byStem.get(s);
			if (had === undefined) byStem.set(s, i);
			else union(had, i);
		}
		const full = titleTokens(w.title).filter((t) => t !== "|").join(" ").replace(ARTICLE, "");
		if (!whole.has(full)) whole.set(full, i);
	});
	works.forEach((w, i) => {
		for (const p of longPrefixes(w.title)) {
			const j = whole.get(p);
			if (j !== undefined && j !== i) union(i, j);
		}
	});
	const families = new Map<number, number[]>();
	works.forEach((_, i) => families.set(find(i), [...(families.get(find(i)) ?? []), i]));
	for (const members of families.values()) {
		if (members.length < 2) continue;
		group(`family:${members[0]}`, sharedTitle(members.map((i) => works[i]!.title)), members, 1);
	}

	// Keep the surest description of each set: a group inside a surer (or bigger, equally sure) one goes.
	// The same title is always kept: "the manga and the anime" says more than a series hub does.
	groups.sort((a, b) => b.priority - a.priority || b.members.length - a.members.length || a.key.localeCompare(b.key));
	const kept: Group[] = [];
	for (const g of groups) {
		const inside = kept.some((k) => g.members.every((m) => k.members.includes(m)));
		if (inside && g.priority !== 2) continue;
		if (g.priority === 2 && kept.some((k) => k.priority === 2 && g.members.every((m) => k.members.includes(m)))) continue;
		kept.push(g);
	}
	return kept;
}

/** Creator groups: one per person or company credited on two or more works. */
function creatorGroups(works: GraphWork[]): Group[] {
	const byName = new Map<string, { spellings: Map<string, number>; members: Map<number, Set<string>> }>();
	works.forEach((w, i) => {
		for (const c of w.creators) {
			const name = String(c.name ?? "").trim();
			const key = normKey(name);
			if (!key || NO_NAME.has(key)) continue;
			const role = String(c.role ?? "").trim().toLowerCase() || "creator";
			const g = byName.get(key) ?? { spellings: new Map(), members: new Map() };
			g.spellings.set(name, (g.spellings.get(name) ?? 0) + 1);
			const roles = g.members.get(i) ?? new Set();
			roles.add(role);
			g.members.set(i, roles);
			byName.set(key, g);
		}
	});
	const out: Group[] = [];
	for (const [key, g] of [...byName].sort(([a], [b]) => a.localeCompare(b))) {
		if (g.members.size < 2) continue;
		const name = [...g.spellings].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
		const members = [...g.members.keys()].sort((a, b) => a - b);
		const weak = new Set<number>();
		const roles = new Map<number, string>();
		const roleCount = new Map<string, number>();
		for (const m of members) {
			const rs = [...g.members.get(m)!].sort();
			const strong = rs.filter((r) => !WEAK_ROLES.has(r));
			if (!strong.length) weak.add(m);
			const role = strong[0] ?? rs[0]!;
			roles.set(m, role);
			roleCount.set(role, (roleCount.get(role) ?? 0) + 1);
		}
		const role = [...roleCount].sort((a, b) => Number(WEAK_ROLES.has(a[0])) - Number(WEAK_ROLES.has(b[0])) || b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
		out.push({ type: "creator", key: `creator:${key}`, name, members, weak, role, roles, noteId: null, priority: 0 });
	}
	return mergeSameCredits(out);
}

/**
 * Two names on (nearly) the same works say one thing: "Anthony Russo" and "Joe Russo" on the same
 * three films become one hub, "Anthony Russo & Joe Russo"; "Capcom Development Division 1" inside
 * "Capcom" goes, and "Capcom" stays.
 */
function mergeSameCredits(groups: Group[]): Group[] {
	const strong = (g: Group) => g.members.filter((m) => !g.weak.has(m));
	const bySize = [...groups].sort((a, b) => b.members.length - a.members.length || strong(b).length - strong(a).length || a.key.localeCompare(b.key));
	const kept: Group[] = [];
	for (const g of bySize) {
		const mine = strong(g);
		const host = mine.length >= 2 ? kept.find((k) => mine.every((m) => k.members.includes(m)) && mine.length >= 0.75 * k.members.length) : undefined;
		if (!host) {
			kept.push(g);
			continue;
		}
		if (mine.length === strong(host).length && mine.every((m) => !host.weak.has(m)) && !host.name.includes(" & ") && host.role === g.role) host.name = `${host.name} & ${g.name}`;
		// Where the host was only the publisher, the merged name made the work: that tie is strong now.
		for (const m of mine) {
			if (!host.weak.has(m)) continue;
			host.weak.delete(m);
			host.roles.set(m, g.roles.get(m)!);
		}
		if (WEAK_ROLES.has(host.role ?? "")) host.role = g.role;
	}
	return kept.sort((a, b) => a.key.localeCompare(b.key));
}

/** The first words of a note, for a reason or a hub's label. */
function noteSnippet(body: string, max: number): string {
	const flat = body.replace(/\s+/g, " ").trim();
	if (flat.length <= max) return flat;
	const cut = flat.slice(0, max);
	const space = cut.lastIndexOf(" ");
	return `${(space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, "")}…`;
}

/** Tags and genres as features: lowercase keys, namespaced tags ("form:novel") left out, each feature's usual spelling. */
function featuresOf(works: GraphWork[]): { sets: string[][]; spelling: Map<string, string>; df: Map<string, number> } {
	const counts = new Map<string, Map<string, number>>();
	const sets = works.map((w) => {
		const keys = new Set<string>();
		for (const raw of [...w.genres, ...w.tags]) {
			const s = String(raw ?? "").trim();
			if (!s || s.includes(":")) continue;
			const key = normKey(s);
			if (!key) continue;
			keys.add(key);
			const sp = counts.get(key) ?? new Map<string, number>();
			sp.set(s, (sp.get(s) ?? 0) + 1);
			counts.set(key, sp);
		}
		return [...keys].sort();
	});
	const spelling = new Map<string, string>();
	for (const [key, sp] of counts) spelling.set(key, [...sp].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0]);
	const df = new Map<string, number>();
	for (const set of sets) for (const f of set) df.set(f, (df.get(f) ?? 0) + 1);
	return { sets, spelling, df };
}

/**
 * Similar ties from shared features, weighted by rarity. score = (shared rarity) / √(rarity of A ×
 * rarity of B), damped while the shared rarity is under twice the minimum. Each work keeps its
 * best few; pairs already tied another way are skipped.
 */
function similarPairs(works: GraphWork[], tied: Set<string>): Pair[] {
	const n = works.length;
	if (n < 2) return [];
	const { sets, spelling, df } = featuresOf(works);
	const idf = new Map<string, number>();
	for (const [f, d] of df) if (d >= 2) idf.set(f, Math.log(n / d));
	const minEvidence = Math.min(SIMILAR_MIN_EVIDENCE, Math.log(n / 2) * 0.99);
	const norm = sets.map((set) => set.reduce((s, f) => s + (idf.get(f) ?? 0), 0));
	// Inverted index over features that can tie (in two works or more, and not in more than half).
	const holders = new Map<string, number[]>();
	sets.forEach((set, i) => {
		for (const f of set) if (idf.has(f) && df.get(f)! <= n * 0.5) holders.set(f, [...(holders.get(f) ?? []), i]);
	});
	const candidates: { j: number; score: number; shared: string[] }[][] = Array.from({ length: n }, () => []);
	const sharedWith = new Map<number, number>();
	for (let i = 0; i < n; i++) {
		sharedWith.clear();
		for (const f of sets[i]!) for (const j of holders.get(f) ?? []) if (j > i) sharedWith.set(j, 1);
		for (const j of sharedWith.keys()) {
			if (tied.has(pairKey(i, j))) continue;
			const shared = sets[i]!.filter((f) => idf.has(f) && sets[j]!.includes(f));
			const evidence = shared.reduce((s, f) => s + idf.get(f)!, 0);
			if (evidence < minEvidence) continue;
			const score = (evidence / Math.sqrt(norm[i]! * norm[j]!)) * Math.min(1, evidence / (2 * minEvidence));
			if (score < SIMILAR_MIN_SCORE) continue;
			shared.sort((a, b) => idf.get(b)! - idf.get(a)! || a.localeCompare(b));
			candidates[i]!.push({ j, score, shared });
			candidates[j]!.push({ j: i, score, shared });
		}
	}
	const chosen = new Map<string, { a: number; b: number; score: number; shared: string[] }>();
	for (let i = 0; i < n; i++) {
		const best = candidates[i]!.sort((a, b) => b.score - a.score || a.j - b.j).slice(0, SIMILAR_PER_WORK);
		for (const c of best) chosen.set(pairKey(i, c.j), { a: Math.min(i, c.j), b: Math.max(i, c.j), score: c.score, shared: c.shared });
	}
	// No work collects more than a handful: strongest kept first.
	const degree = new Int32Array(n);
	const pairs: Pair[] = [];
	for (const c of [...chosen.values()].sort((x, y) => y.score - x.score || x.a - y.a || x.b - y.b)) {
		if (degree[c.a]! >= SIMILAR_MAX_DEGREE || degree[c.b]! >= SIMILAR_MAX_DEGREE) continue;
		degree[c.a]!++;
		degree[c.b]!++;
		const names = c.shared.slice(0, c.shared.length > 2 && idf.get(c.shared[2]!)! > SIMILAR_MIN_EVIDENCE ? 3 : 2).map((f) => spelling.get(f) ?? f);
		pairs.push({
			a: c.a,
			b: c.b,
			type: "similar",
			weak: false,
			strength: Math.min(1, c.score),
			reason: `Share ${listText(names)}`,
			noteId: null,
			group: null,
			features: names,
			rarest: idf.get(c.shared[0]!) ?? 0,
		});
	}
	return pairs;
}

// --- sizes ---------------------------------------------------------------------------------------

/** A work's cover size at zoom 1: bigger for higher ratings; unrated works small. */
export function coverSize(rating: number | null, square: boolean): { w: number; h: number } {
	const w = rating ? Math.round(18 + ((rating - 2) / 8) * 14) : 15;
	return { w, h: square ? w : Math.round(w * 1.5) };
}

const HUB_SIZE = 7;
const HUB_RADIUS = 14;
const collisionRadius = (n: { type: GraphNode["type"]; w: number; h: number }) => (n.type === "work" ? Math.max(n.w * 0.72, n.h / 2) + 2 : HUB_RADIUS);

// --- the graph -----------------------------------------------------------------------------------

/** Builds the whole map from plain data. Deterministic: the same library always gives the same map. */
export function buildGraph(input: GraphInput, opts: GraphOptions = {}): GraphView {
	const now = opts.now ?? (() => performance.now());
	const started = now();
	const kinds = opts.kinds ?? createKindRegistry([]);
	const groupOf = opts.groupOf ?? ((k: string) => k);
	const works = [...input.works].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
	const index = new Map(works.map((w, i) => [w.id, i]));
	const W = works.length;

	const nodes: GraphNode[] = works.map((w) => {
		const size = coverSize(w.rating, kinds.info(w.kind).coverShape === "square");
		return {
			id: w.id,
			type: "work",
			label: w.title,
			kind: w.kind,
			year: w.year,
			thumb: w.thumb,
			coverColor: w.coverColor,
			status: w.status,
			rating: w.rating,
			provisional: w.provisional,
			loved: w.loved,
			count: 0,
			role: null,
			noteId: null,
			cluster: -1,
			x: 0,
			y: 0,
			w: size.w,
			h: size.h,
		};
	});

	// 1. Groups and pairs.
	const pairs: Pair[] = [];
	const groups: Group[] = [];
	const nounOf = (i: number) => kinds.info(works[i]!.kind).noun;

	for (const l of input.links) {
		const a = index.get(l.from);
		const b = index.get(l.to);
		if (a === undefined || b === undefined || a === b) continue;
		const reason =
			l.relation === "sequel_of"
				? "One follows the other"
				: works[a]!.kind === works[b]!.kind
					? "Same story, another version"
					: `Same story: the ${nounOf(Math.min(a, b))} and the ${nounOf(Math.max(a, b))}`;
		pairs.push({ a: Math.min(a, b), b: Math.max(a, b), type: "story", weak: false, strength: 1, reason, noteId: null, group: null });
	}
	const stories = storyGroups(works, input, index);
	// A creator behind exactly the works of a series (an author's saga) is said on the series' hub.
	const creators = creatorGroups(works).filter((c) => {
		const strong = c.members.filter((m) => !c.weak.has(m));
		if (strong.length !== c.members.length) return true;
		const series = stories.find((g) => g.priority !== 2 && g.members.length === strong.length && strong.every((m) => g.members.includes(m)));
		if (!series || series.by) return true;
		series.by = c.name;
		return false;
	});
	groups.push(...stories, ...creators);
	for (const note of input.notes) {
		const members = [...new Set(note.workIds.map((id) => index.get(id)).filter((i): i is number => i !== undefined))].sort((a, b) => a - b);
		if (members.length < 2) continue;
		groups.push({ type: "note", key: `note:${note.id}`, name: noteSnippet(note.body || "A picture", 28), members, weak: new Set(), role: null, roles: new Map(), noteId: note.id, priority: 0 });
	}

	const hubs: { group: Group; node: number }[] = [];
	for (const g of groups) {
		const pairwise = g.type === "note" ? g.members.length <= NOTE_PAIRS_MAX : g.members.length < HUB_MIN;
		if (pairwise) {
			for (let x = 0; x < g.members.length; x++) {
				for (let y = x + 1; y < g.members.length; y++) {
					const a = g.members[x]!;
					const b = g.members[y]!;
					pairs.push(groupPair(g, a, b, works, kinds));
				}
			}
			continue;
		}
		const node = nodes.length;
		nodes.push({
			id: `hub:${g.key}`,
			type: g.type,
			label: g.name,
			kind: null,
			year: null,
			thumb: null,
			coverColor: null,
			status: null,
			rating: null,
			provisional: false,
			loved: false,
			count: g.members.length,
			role: g.role,
			noteId: g.noteId,
			cluster: -1,
			x: 0,
			y: 0,
			w: HUB_SIZE,
			h: HUB_SIZE,
		});
		hubs.push({ group: g, node });
	}

	// One edge per pair and type (a series of two and the same title can both say so).
	const seen = new Set<string>();
	const edges: GraphEdge[] = [];
	const edgePair: (Pair | null)[] = [];
	const tied = new Set<string>();
	for (const p of pairs) {
		const key = `${pairKey(p.a, p.b)}:${p.type}`;
		if (seen.has(key)) continue;
		seen.add(key);
		tied.add(pairKey(p.a, p.b));
		edges.push({ a: p.a, b: p.b, type: p.type, weak: p.weak, strength: p.strength, reason: p.reason, noteId: p.noteId });
		edgePair.push(p);
	}
	for (const { group: g, node } of hubs) {
		for (const m of g.members) {
			edges.push({ a: m, b: node, type: g.type, weak: g.weak.has(m), strength: g.weak.has(m) ? 0.3 : g.type === "creator" ? 0.8 : 1, reason: hubReason(g, m, works, kinds), noteId: g.noteId });
			edgePair.push(null);
		}
		// Works around one hub are tied already: no "similar" between them.
		if (g.members.length <= 200) for (const a of g.members) for (const b of g.members) if (a < b && !(g.weak.has(a) || g.weak.has(b))) tied.add(pairKey(a, b));
	}
	for (const p of similarPairs(works, tied)) {
		edges.push({ a: p.a, b: p.b, type: "similar", weak: false, strength: p.strength, reason: p.reason, noteId: null });
		edgePair.push(p);
	}
	for (const e of edges) {
		nodes[e.a]!.count++;
		if (nodes[e.b]!.type === "work") nodes[e.b]!.count++;
	}

	// 2. Communities, over works only, from the ties shown by default (publisher ties are off).
	const clusterLinks: WeightedLink[] = [];
	const hasTie = new Uint8Array(W);
	for (const e of edges) {
		if (e.weak || nodes[e.b]!.type !== "work") continue;
		const w = e.type === "similar" ? 1.2 * e.strength : e.type === "creator" ? 2 : 3;
		clusterLinks.push({ a: e.a, b: e.b, w });
		hasTie[e.a] = 1;
		hasTie[e.b] = 1;
	}
	for (const { group: g } of hubs) {
		const strong = g.members.filter((m) => !g.weak.has(m));
		if (strong.length < 2) continue;
		for (const m of strong) hasTie[m] = 1;
		const total = g.type === "creator" ? 2 : 3;
		if (strong.length <= 60) {
			for (let x = 0; x < strong.length; x++) for (let y = x + 1; y < strong.length; y++) clusterLinks.push({ a: strong[x]!, b: strong[y]!, w: total / (strong.length - 1) });
		} else {
			// A very big group: a ring of near neighbours carries it without thousands of links.
			for (let x = 0; x < strong.length; x++) for (let d = 1; d <= 3; d++) clusterLinks.push({ a: strong[x]!, b: strong[(x + d) % strong.length]!, w: total / 6 });
		}
	}
	const community = splitBig(louvain(W, clusterLinks, 1), clusterLinks, W);
	// Renumber: biggest first, and works with no tie aren't in any.
	const sizes = new Map<number, number>();
	for (let i = 0; i < W; i++) if (hasTie[i]) sizes.set(community[i]!, (sizes.get(community[i]!) ?? 0) + 1);
	const order = [...sizes].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([c]) => c);
	const renumber = new Map(order.map((c, i) => [c, i]));
	for (let i = 0; i < W; i++) nodes[i]!.cluster = hasTie[i] ? renumber.get(community[i]!)! : -1;
	// A hub joins the community most of its works are in; a publisher-only hub joins none (placed later).
	for (const { group: g, node } of hubs) {
		const strong = g.members.filter((m) => !g.weak.has(m) && nodes[m]!.cluster >= 0);
		if (!strong.length) continue;
		const votes = new Map<number, number>();
		for (const m of strong) votes.set(nodes[m]!.cluster, (votes.get(nodes[m]!.cluster) ?? 0) + 1);
		nodes[node]!.cluster = [...votes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0];
	}

	// 3. Layout.
	const tray = layout(nodes, edges, works, kinds);
	const discs = tray.discs;

	// 4. Clusters, named.
	const clusterCount = order.length;
	const clusterMembers: number[][] = Array.from({ length: clusterCount }, () => []);
	for (let i = 0; i < W; i++) if (nodes[i]!.cluster >= 0) clusterMembers[nodes[i]!.cluster]!.push(i);
	const { spelling, df, sets } = featuresOf(works);
	// Biggest first (clusters are numbered that way), and no two share a name.
	const usedNames = new Set<string>();
	const clusters: GraphCluster[] = clusterMembers.map((members, c) => ({
		...clusterName(members, groups, works, sets, df, spelling, kinds, usedNames),
		x: discs[c]?.x ?? 0,
		y: discs[c]?.y ?? 0,
		r: discs[c]?.r ?? 0,
		size: members.length,
	}));

	// 5. Worth a look.
	const insights = findInsights({ works, nodes, edges, edgePair, hubs, clusters, kinds, groupOf, input });

	const counts: GraphView["counts"] = {
		works: W,
		ties: { story: 0, creator: 0, note: 0, similar: 0, publisher: 0 },
		clusters: clusters.filter((c) => c.size >= 2).length,
		alone: nodes.filter((n) => n.type === "work" && n.cluster < 0).length,
	};
	for (const e of edges) counts.ties[e.weak ? "publisher" : e.type]++;
	for (const n of nodes) {
		n.x = Math.round(n.x * 10) / 10;
		n.y = Math.round(n.y * 10) / 10;
	}
	const usedNotes = new Set(edges.map((e) => e.noteId).filter(Boolean));
	return {
		nodes,
		edges,
		clusters,
		insights,
		notes: input.notes.filter((n) => usedNotes.has(n.id)).map((n) => ({ id: n.id, text: noteSnippet(n.body || "A picture", 280) })),
		tray: tray.tray,
		counts,
		ms: Math.round(now() - started),
	};
}

/** The edge for two members of a small group (a pair, or a note on a few works). */
function groupPair(g: Group, a: number, b: number, works: GraphWork[], kinds: KindRegistry): Pair {
	const lo = Math.min(a, b);
	const hi = Math.max(a, b);
	if (g.type === "note") {
		return { a: lo, b: hi, type: "note", weak: false, strength: 1, reason: `In a note together: “${noteSnippet(g.name, 60)}”`, noteId: g.noteId, group: g };
	}
	if (g.type === "creator") {
		const ra = g.roles.get(a)!;
		const rb = g.roles.get(b)!;
		const weak = g.weak.has(a) || g.weak.has(b);
		const verb = ra === rb ? roleVerb(ra) : "by";
		return { a: lo, b: hi, type: "creator", weak, strength: weak ? 0.3 : 0.8, reason: `Both ${verb} ${g.name}`, noteId: null, group: g };
	}
	let reason: string;
	if (g.priority === 2) {
		const [ka, kb] = [works[lo]!.kind, works[hi]!.kind];
		reason = ka === kb ? "Same title" : `Same story: the ${kinds.info(ka).noun} and the ${kinds.info(kb).noun}`;
	} else if (g.priority === 1) reason = g.by ? `Same series, going by the titles, both by ${g.by}` : `Same series, going by the titles`;
	else reason = g.by ? `Both in ${g.name}, by ${g.by}` : `Both in ${g.name}`;
	return { a: lo, b: hi, type: "story", weak: false, strength: 1, reason, noteId: null, group: g };
}

/** A spoke's reason: "Directed by Christopher Nolan", "In Red Rising Saga". */
function hubReason(g: Group, m: number, works: GraphWork[], kinds: KindRegistry): string {
	if (g.type === "creator") return capitalise(`${roleVerb(g.roles.get(m) ?? "creator")} ${g.name}`);
	if (g.type === "note") return `In a note: “${g.name}”`;
	const by = g.by ? `, by ${g.by}` : "";
	if (g.priority === 2) return `${g.name}, as a ${kinds.info(works[m]!.kind).noun}`;
	if (g.priority === 1) return `Part of ${g.name}${by}, going by the title`;
	return `In ${g.name}${by}`;
}

/** Splits communities over COMMUNITY_MAX by running Louvain again inside them, finer each time. */
function splitBig(community: Int32Array, links: WeightedLink[], n: number): Int32Array {
	let out = community;
	for (let round = 0; round < 4; round++) {
		const sizes = new Map<number, number>();
		for (let i = 0; i < n; i++) sizes.set(out[i]!, (sizes.get(out[i]!) ?? 0) + 1);
		const big = [...sizes].filter(([, s]) => s > COMMUNITY_MAX).map(([c]) => c);
		if (!big.length) return out;
		let next = Math.max(...out) + 1;
		const copy = Int32Array.from(out);
		for (const c of big) {
			const members: number[] = [];
			for (let i = 0; i < n; i++) if (out[i] === c) members.push(i);
			const local = new Map(members.map((v, i) => [v, i]));
			const sub = links.filter((l) => local.has(l.a) && local.has(l.b)).map((l) => ({ a: local.get(l.a)!, b: local.get(l.b)!, w: l.w }));
			const parts = louvain(members.length, sub, 1.6 + round);
			const partCount = Math.max(...parts) + 1;
			if (partCount < 2) continue;
			members.forEach((v, i) => (copy[v] = parts[i] === 0 ? c : next + parts[i]! - 1));
			next += partCount - 1;
		}
		out = copy;
	}
	return out;
}

// --- layout --------------------------------------------------------------------------------------

/** Lays the map out in place: communities (graphLayout.ts), publisher hubs among their works, and the tray. */
function layout(nodes: GraphNode[], edges: GraphEdge[], works: GraphWork[], kinds: KindRegistry): { discs: { x: number; y: number; r: number }[]; tray: GraphView["tray"] } {
	const radius = nodes.map(collisionRadius);
	const group = nodes.map((n) => n.cluster);
	const degree = new Int32Array(nodes.length);
	const springs: Spring[] = [];
	for (const e of edges) {
		if (e.weak) continue;
		degree[e.a]!++;
		degree[e.b]!++;
		const gap = e.type === "similar" ? 12 : e.type === "creator" ? 7 : 4;
		const k = e.type === "similar" ? 0.15 + 0.35 * e.strength : e.type === "creator" ? 0.6 : 0.8;
		springs.push({ a: e.a, b: e.b, len: radius[e.a]! + radius[e.b]! + gap, k });
	}
	// Hubs and the most tied works start in the middle of their community.
	const rank = nodes.map((n, i) => -(degree[i]! + (n.type === "work" ? 0 : 1000)));
	const placed = placeCommunities({ radius, group, springs, rank });
	nodes.forEach((n, i) => {
		if (group[i]! >= 0) {
			n.x = placed.x[i]!;
			n.y = placed.y[i]!;
		}
	});

	// Publisher-only hubs (shown only when publisher ties are on) sit among their works.
	const loose: number[] = [];
	nodes.forEach((n, i) => {
		if (n.type === "work" || n.cluster >= 0) return;
		const ends = edges.filter((e) => e.b === i).map((e) => nodes[e.a]!).filter((m) => m.cluster >= 0);
		if (!ends.length) return;
		n.x = ends.reduce((s, m) => s + m.x, 0) / ends.length;
		n.y = ends.reduce((s, m) => s + m.y, 0) / ends.length;
		loose.push(i);
	});
	// Nothing overlaps as drawn: covers are rectangles, hubs small squares with room for a name.
	const looseSet = new Set(loose);
	const all = nodes.map((n, i) => ({ n, i })).filter(({ n, i }) => n.cluster >= 0 || looseSet.has(i));
	const bx = all.map(({ n }) => n.x);
	const by = all.map(({ n }) => n.y);
	separateBoxes(
		bx,
		by,
		all.map(({ n }) => (n.type === "work" ? n.w / 2 : HUB_RADIUS / 2)),
		all.map(({ n }) => (n.type === "work" ? n.h / 2 : HUB_RADIUS / 2)),
		4,
	);
	all.forEach(({ n }, k) => {
		n.x = bx[k]!;
		n.y = by[k]!;
	});

	// The tray: works tied to nothing, on a shelf under the map, by kind, then rating, then title.
	const alone = nodes.map((n, i) => ({ n, i })).filter(({ n }) => n.type === "work" && n.cluster < 0);
	const placedNodes = nodes.filter((n, i) => n.cluster >= 0 || looseSet.has(i));
	let tray: GraphView["tray"] = null;
	if (alone.length) {
		const kindOrder = new Map(kinds.all.map((k, i) => [k.id, i]));
		alone.sort(
			(x, y) =>
				(kindOrder.get(x.n.kind!) ?? 99) - (kindOrder.get(y.n.kind!) ?? 99) ||
				(y.n.rating ?? 0) - (x.n.rating ?? 0) ||
				works[x.i]!.title.localeCompare(works[y.i]!.title) ||
				x.i - y.i,
		);
		const cellW = Math.max(...alone.map(({ n }) => n.w)) + 12;
		const cellH = Math.max(...alone.map(({ n }) => n.h)) + 12;
		let minX = 0;
		let maxX = 0;
		let maxY = 0;
		if (placedNodes.length) {
			minX = Math.min(...placedNodes.map((n) => n.x - n.w / 2));
			maxX = Math.max(...placedNodes.map((n) => n.x + n.w / 2));
			maxY = Math.max(...placedNodes.map((n) => n.y + n.h / 2));
		}
		const mapWidth = maxX - minX;
		const columns = Math.max(4, placedNodes.length ? Math.floor(Math.max(mapWidth, 8 * cellW) / cellW) : Math.ceil(Math.sqrt(alone.length * 2.2)));
		const rows = Math.ceil(alone.length / columns);
		const width = Math.min(columns, alone.length) * cellW;
		const left = placedNodes.length ? (minX + maxX) / 2 - width / 2 : -width / 2;
		const top = placedNodes.length ? maxY + 110 : -(rows * cellH) / 2;
		alone.forEach(({ n }, k) => {
			n.x = left + (k % columns) * cellW + cellW / 2;
			n.y = top + Math.floor(k / columns) * cellH + cellH / 2;
		});
		tray = { x: left, y: top, w: width, h: rows * cellH, label: placedNodes.length ? "Not tied to anything yet" : "Nothing here ties together yet" };
	}
	return { discs: placed.discs, tray };
}

// --- naming clusters -----------------------------------------------------------------------------

/**
 * Names a cluster by what it most distinctively shares: a series that covers most of it, a creator
 * behind much of it, or tags and genres far more common inside it than in the whole library. The
 * sub line says what's in it ("8 movies", "9 games, 3 manga").
 */
function clusterName(
	members: number[],
	groups: Group[],
	works: GraphWork[],
	sets: string[][],
	df: Map<string, number>,
	spelling: Map<string, string>,
	kinds: KindRegistry,
	used: Set<string>,
): { label: string; sub: string } {
	const size = members.length;
	const kindCount = new Map<string, number>();
	for (const m of members) kindCount.set(works[m]!.kind, (kindCount.get(works[m]!.kind) ?? 0) + 1);
	const byKind = [...kindCount].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
	const kindText = ([k, c]: [string, number]) => `${c} ${c === 1 ? kinds.info(k).noun : kinds.info(k).nounPlural}`;
	const sub = byKind.length > 2 ? `${byKind.slice(0, 2).map(kindText).join(", ")} and more` : byKind.map(kindText).join(", ");
	if (size < 3) return { label: "", sub };

	const inCluster = new Set(members);
	const n = works.length;
	type Candidate = { label: string; score: number; feature?: boolean };
	const candidates: Candidate[] = [];
	for (const g of groups) {
		if (g.type === "note") continue;
		const inside = g.members.filter((m) => inCluster.has(m) && !g.weak.has(m)).length;
		if (inside < 2) continue;
		const coverage = inside / size;
		if (g.type === "story" && coverage >= 0.5) candidates.push({ label: g.name, score: coverage * 1.3 });
		if (g.type === "creator" && coverage >= 0.34) candidates.push({ label: g.name, score: coverage * (0.5 + 0.5 * (inside / g.members.length)) * 1.15 });
	}
	const featureCount = new Map<string, number>();
	for (const m of members) for (const f of sets[m]!) featureCount.set(f, (featureCount.get(f) ?? 0) + 1);
	for (const [f, c] of featureCount) {
		const coverage = c / size;
		if (coverage < 0.4 || c < 2) continue;
		const lift = coverage / (df.get(f)! / n);
		if (lift <= 1.2) continue;
		candidates.push({ label: spelling.get(f) ?? f, score: coverage * Math.min(1, Math.log(lift) / 2), feature: true });
	}
	candidates.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
	const take = (label: string) => {
		used.add(label);
		return { label, sub };
	};
	for (const best of candidates) {
		if (best.score < 0.25) break;
		const second = candidates.find((c) => c !== best && c.feature);
		const pair = best.feature && second ? `${best.label}, ${second.label}` : null;
		if (pair && second!.score >= best.score * 0.75 && !used.has(pair)) return take(pair);
		if (!used.has(best.label)) return take(best.label);
		// Taken by a bigger cluster: the pair tells them apart, if there is one.
		if (pair && !used.has(pair)) return take(pair);
	}
	const [topKind, topCount] = byKind[0]!;
	const kindName = kinds.info(topKind).pluralLabel;
	if (topCount / size >= 0.6 && !used.has(kindName)) return take(kindName);
	return { label: "", sub };
}

// --- worth a look --------------------------------------------------------------------------------

interface InsightCtx {
	works: GraphWork[];
	nodes: GraphNode[];
	edges: GraphEdge[];
	edgePair: (Pair | null)[];
	hubs: { group: Group; node: number }[];
	clusters: GraphCluster[];
	kinds: KindRegistry;
	groupOf: (kind: string) => string;
	input: GraphInput;
}

/** A tie between two works, direct or through a hub, for the sentences below. */
interface Tie {
	j: number;
	type: GraphEdgeType;
	strength: number;
	group: Group | null;
	hub: number;
	features?: string[];
}

const appeal = (w: GraphWork) => (w.status === "backlog" ? 0 : w.loved ? 1 : (w.rating ?? 0) >= 10 ? 0.9 : (w.rating ?? 0) >= 9 ? 0.75 : (w.rating ?? 0) >= 8 ? 0.35 : 0);

const STATUS_PHRASE: Partial<Record<Status, string>> = {
	backlog: "is still in your backlog",
	in_progress: "is still in progress",
	on_hold: "is on hold",
	revisit: "is waiting for a revisit",
	caught_up: "is waiting for more",
	hiatus: "is on hiatus",
};

/**
 * A handful of connections worth noticing, as plain sentences (6 to 8 when the library has them),
 * a variety of kinds, always the same for the same library. Nothing named here is written in the
 * code: every name comes from your data.
 */
function findInsights(ctx: InsightCtx): GraphInsight[] {
	const { works, nodes, edges, edgePair, hubs, clusters, kinds, groupOf } = ctx;
	const W = works.length;
	const ties: Tie[][] = Array.from({ length: W }, () => []);
	edges.forEach((e, i) => {
		if (e.weak || nodes[e.b]!.type !== "work") return;
		const p = edgePair[i];
		ties[e.a]!.push({ j: e.b, type: e.type, strength: e.strength, group: p?.group ?? null, hub: -1, features: p?.features });
		ties[e.b]!.push({ j: e.a, type: e.type, strength: e.strength, group: p?.group ?? null, hub: -1, features: p?.features });
	});
	for (const { group: g, node } of hubs) {
		const strong = g.members.filter((m) => !g.weak.has(m));
		if (strong.length > 200) continue;
		for (const a of strong) for (const b of strong) if (a !== b) ties[a]!.push({ j: b, type: g.type, strength: g.type === "creator" ? 0.8 : 1, group: g, hub: node });
	}
	// A title two works share says which one it means: "Resident Evil (movie)".
	const titleCount = new Map<string, number>();
	for (const w of works) titleCount.set(exactTitle(w.title), (titleCount.get(exactTitle(w.title)) ?? 0) + 1);
	const title = (i: number): GraphInsightPart => {
		const w = works[i]!;
		return { text: titleCount.get(exactTitle(w.title))! > 1 ? `${w.title} (${kinds.info(w.kind).noun})` : w.title, nodeId: w.id };
	};
	const noun = (i: number) => kinds.info(works[i]!.kind).noun;
	/** What each sentence is about, so two sentences are never about the same thing. */
	const subjectsOf = new Map<GraphInsight, string[]>();
	const make = (kind: GraphInsight["kind"], key: string, parts: GraphInsightPart[], extra: string[] = [], subjects?: string[]): GraphInsight => {
		const it: GraphInsight = {
			id: `${kind}:${key}`,
			kind,
			parts,
			text: parts.map((p) => p.text).join(""),
			nodeIds: [...new Set([...parts.filter((p) => p.nodeId).map((p) => p.nodeId!), ...extra])],
		};
		subjectsOf.set(it, subjects ?? parts.filter((p) => p.nodeId).map((p) => p.nodeId!));
		return it;
	};
	const found: Record<GraphInsight["kind"], GraphInsight[]> = { backlog: [], story: [], creator: [], bridge: [], unlikely: [], alone: [], note: [], across: [] };

	// Closest in the backlog to your favourites: a good next thing to start.
	const backlog = works
		.map((w, i) => {
			if (w.status !== "backlog") return null;
			let score = 0;
			const parts = new Map<string, { tie: Tie; score: number; js: number[] }>();
			for (const t of ties[i]!) {
				const a = appeal(works[t.j]!);
				if (a <= 0) continue;
				const weight = t.type === "similar" ? 0.6 * t.strength : t.type === "creator" ? 0.8 : 1;
				score += weight * a;
				const key = t.group ? t.group.key : `${t.type}:${t.j}`;
				const had = parts.get(key) ?? { tie: t, score: 0, js: [] };
				had.score += weight * a;
				had.js.push(t.j);
				parts.set(key, had);
			}
			if (score < 0.6) return null;
			const top = [...parts.values()].sort((x, y) => y.score - x.score || x.js[0]! - y.js[0]!)[0]!;
			return { i, score, top };
		})
		.filter((x): x is NonNullable<typeof x> => x !== null)
		.sort((a, b) => b.score - a.score || a.i - b.i);
	backlog.slice(0, 2).forEach(({ i, top }, k) => {
		const favs = [...new Set(top.js)].sort((a, b) => appeal(works[b]!) - appeal(works[a]!) || a - b).slice(0, 2);
		const favParts = favs.flatMap((j, x) => (x === 0 ? [title(j)] : [{ text: " and " }, title(j)]));
		const head: GraphInsightPart[] = [{ text: k === 0 ? "Closest in your backlog to your favourites: " : "Also close to what you love: " }, title(i)];
		let because: GraphInsightPart[];
		const g = top.tie.group;
		if (top.tie.type === "creator" && g) because = [{ text: `, ${roleVerb(g.roles.get(i) ?? g.role ?? "creator")} ${g.name}, like ` }, ...favParts, { text: "." }];
		else if (top.tie.type === "similar") because = [{ text: `, which shares ${listText(top.tie.features ?? []) || "a lot"} with ` }, ...favParts, { text: "." }];
		else if (top.tie.type === "note") because = [{ text: ", in a note with " }, ...favParts, { text: "." }];
		else because = [{ text: ", the same story as " }, ...favParts, { text: "." }];
		found.backlog.push(make("backlog", works[i]!.id, [...head, ...because], top.tie.hub >= 0 ? [nodes[top.tie.hub]!.id] : [], [works[i]!.id]));
	});

	// The same story, finished on one side and not the other.
	const storyPairs: { a: number; b: number; series: boolean; score: number }[] = [];
	for (let a = 0; a < W; a++) {
		if (works[a]!.status !== "completed") continue;
		for (const t of ties[a]!) {
			if (t.type !== "story") continue;
			const other = works[t.j]!;
			if (!STATUS_PHRASE[other.status]) continue;
			storyPairs.push({ a, b: t.j, series: t.group !== null && t.group.priority !== 2, score: (works[a]!.rating ?? 7) + (other.status === "backlog" ? 1 : 0.5) + (works[a]!.loved ? 1 : 0) });
		}
	}
	const usedStory = new Set<number>();
	for (const p of storyPairs.sort((x, y) => y.score - x.score || x.a - y.a || x.b - y.b)) {
		if (usedStory.has(p.b) || usedStory.has(p.a) || found.story.length >= 2) continue;
		usedStory.add(p.b);
		usedStory.add(p.a);
		const [A, B] = [works[p.a]!, works[p.b]!];
		const phrase = STATUS_PHRASE[B.status]!;
		const parts: GraphInsightPart[] =
			exactTitle(A.title) === exactTitle(B.title) && A.kind !== B.kind
				? [{ text: "You finished " }, title(p.a), { text: ` as a ${noun(p.a)}; ` }, { text: `the ${noun(p.b)}`, nodeId: B.id }, { text: ` ${phrase}.` }]
				: [{ text: "You finished " }, title(p.a), { text: "; " }, title(p.b), { text: `, from the same ${p.series ? "series" : "story"}, ${phrase}.` }];
		found.story.push(make("story", `${A.id}:${B.id}`, parts));
	}

	// People you rate highly every time.
	const creatorStats = hubs
		.map((h) => h.group)
		.concat(edgePair.filter((p): p is Pair => !!p && p.type === "creator" && !!p.group).map((p) => p.group!))
		.filter((g, i, all) => g.type === "creator" && all.indexOf(g) === i)
		.map((g) => {
			const strong = g.members.filter((m) => !g.weak.has(m));
			const rated = strong.filter((m) => works[m]!.rating !== null && works[m]!.status !== "backlog");
			const ratings = rated.map((m) => works[m]!.rating!);
			const mean = ratings.reduce((s, r) => s + r, 0) / Math.max(1, ratings.length);
			return { g, strong, rated, min: Math.min(...ratings), mean };
		})
		.filter((c) => c.rated.length >= 3 && c.mean >= 8)
		.sort((a, b) => Number(b.min >= 8) - Number(a.min >= 8) || b.mean - a.mean || b.rated.length - a.rated.length || a.g.key.localeCompare(b.g.key));
	for (const c of creatorStats.slice(0, 2)) {
		const hub = hubs.find((h) => h.group === c.g);
		const nameP: GraphInsightPart = { text: c.g.name, nodeId: hub ? nodes[hub.node]!.id : undefined };
		const sameKind = c.rated.every((m) => works[m]!.kind === works[c.rated[0]!]!.kind);
		const waiting = c.strong.filter((m) => works[m]!.status === "backlog").sort((a, b) => a - b);
		const parts: GraphInsightPart[] =
			c.min >= 8
				? sameKind
					? c.min >= 10
						? [{ text: "You've rated every " }, nameP, { text: ` ${noun(c.rated[0]!)} ${starText(10)} (all ${c.rated.length})` }]
						: [{ text: "Every " }, nameP, { text: ` ${noun(c.rated[0]!)} you've rated is ${starText(c.min)} or better (${c.rated.length} of them)` }]
					: c.min >= 10
						? [{ text: "You've rated everything by " }, nameP, { text: ` ${starText(10)} (all ${c.rated.length})` }]
						: [{ text: "Everything by " }, nameP, { text: ` you've rated is ${starText(c.min)} or better (${c.rated.length} of them)` }]
				: [{ text: "You rate " }, nameP, { text: ` highly: ${starText(Math.round(c.mean))} on average across ${c.rated.length}` }];
		if (waiting.length) parts.push({ text: "; " }, title(waiting[0]!), { text: waiting.length > 1 ? ` and ${waiting.length - 1} more are waiting.` : " is still waiting." });
		else parts.push({ text: "." });
		found.creator.push(make("creator", c.g.key, parts, c.rated.map((m) => works[m]!.id), [c.g.key]));
	}

	// A bridge: a work tied into two named parts of the map.
	const named = (c: number) => c >= 0 && clusters[c]!.size >= 4 && clusters[c]!.label !== "";
	const bridges = works
		.map((_, i) => {
			const weight = new Map<number, number>();
			let total = 0;
			for (const t of ties[i]!) {
				const c = nodes[t.j]!.cluster;
				if (c < 0) continue;
				weight.set(c, (weight.get(c) ?? 0) + t.strength);
				total += t.strength;
			}
			const top = [...weight].filter(([c]) => named(c)).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
			if (top.length < 2 || total < 2) return null;
			const p = 1 - [...weight.values()].reduce((s, w) => s + (w / total) ** 2, 0);
			return { i, p: p * Math.min(1, total / 3) * Math.min(1, top[1]![1] / 1), a: top[0]![0], b: top[1]![0] };
		})
		.filter((x): x is NonNullable<typeof x> => x !== null && x.p > 0.3)
		.sort((x, y) => y.p - x.p || x.i - y.i);
	for (const b of bridges.slice(0, 1)) {
		const [la, lb] = [clusters[b.a]!.label, clusters[b.b]!.label];
		const tiedIn = ties[b.i]!.filter((t) => nodes[t.j]!.cluster === b.a || nodes[t.j]!.cluster === b.b).map((t) => works[t.j]!.id);
		found.bridge.push(make("bridge", works[b.i]!.id, [title(b.i), { text: ` sits between two groups on your map, “${la}” and “${lb}”.` }], tiedIn, [works[b.i]!.id]));
	}

	// An unlikely pair: strong similarity across medium groups.
	// Unlikely: across medium groups, and the rarer that pairing of media is in this library, the better.
	const across = (e: GraphEdge) => {
		const [ga, gb] = [groupOf(works[e.a]!.kind), groupOf(works[e.b]!.kind)].sort();
		return `${ga}|${gb}`;
	};
	const pairing = new Map<string, number>();
	for (const e of edges) if (e.type === "similar" && groupOf(works[e.a]!.kind) !== groupOf(works[e.b]!.kind)) pairing.set(across(e), (pairing.get(across(e)) ?? 0) + 1);
	const unlikelyScore = (e: GraphEdge) => e.strength / Math.sqrt(pairing.get(across(e)) ?? 1);
	const unlikely = edges
		.map((e, i) => ({ e, p: edgePair[i] }))
		.filter(({ e, p }) => e.type === "similar" && groupOf(works[e.a]!.kind) !== groupOf(works[e.b]!.kind) && (p?.rarest ?? 0) >= SIMILAR_MIN_EVIDENCE)
		.sort((x, y) => unlikelyScore(y.e) - unlikelyScore(x.e) || x.e.a - y.e.a || x.e.b - y.e.b);
	const usedUnlikely = new Set<number>();
	for (const { e, p } of unlikely) {
		if (found.unlikely.length >= 2 || usedUnlikely.has(e.a) || usedUnlikely.has(e.b)) continue;
		usedUnlikely.add(e.a);
		usedUnlikely.add(e.b);
		found.unlikely.push(
			make("unlikely", `${works[e.a]!.id}:${works[e.b]!.id}`, [
				{ text: "An unlikely pair: " },
				title(e.a),
				{ text: ` (${noun(e.a)}) and ` },
				title(e.b),
				{ text: ` (${noun(e.b)}) share ${listText(p?.features ?? [])}.` },
			]),
		);
	}

	// Favourites that tie to nothing.
	const lonely = works.map((w, i) => ({ w, i })).filter(({ w, i }) => w.loved && nodes[i]!.cluster < 0);
	if (lonely.length) {
		const shown = lonely.slice(0, 3);
		const parts: GraphInsightPart[] = [{ text: "Nothing else on your map ties to " }];
		shown.forEach(({ i }, k) => {
			if (k > 0) parts.push({ text: k === shown.length - 1 ? " or " : ", " });
			parts.push(title(i));
		});
		parts.push({ text: shown.length === 1 ? ", one you love." : `, ${shown.length === 2 ? "two" : "three"} you love.` });
		found.alone.push(make("alone", shown.map(({ w }) => w.id).join(":"), parts));
	}

	// Ties you drew by hand.
	for (const note of ctx.input.notes) {
		const members = note.workIds.map((id) => works.findIndex((w) => w.id === id)).filter((i) => i >= 0);
		if (members.length < 2 || found.note.length >= 1) continue;
		const parts: GraphInsightPart[] = [{ text: "You tied " }, title(members[0]!), { text: " and " }, title(members[1]!)];
		parts.push({ text: members.length > 2 ? ` (and ${members.length - 2} more) together in a note.` : " together in a note." });
		found.note.push(make("note", note.id, parts, members.map((m) => works[m]!.id), [note.id]));
	}

	// The same people in different media.
	const acrossMedia = hubs
		.map((h) => h.group)
		.concat(edgePair.filter((p): p is Pair => !!p && p.type === "creator" && !!p.group).map((p) => p.group!))
		.filter((g, i, all) => g.type === "creator" && all.indexOf(g) === i)
		.map((g) => {
			const strong = g.members.filter((m) => !g.weak.has(m));
			const byGroup = new Map<string, number>();
			for (const m of strong) {
				const k = groupOf(works[m]!.kind);
				const had = byGroup.get(k);
				if (had === undefined || appeal(works[m]!) > appeal(works[had]!)) byGroup.set(k, m);
			}
			return { g, picks: [...byGroup.values()].sort((a, b) => appeal(works[b]!) - appeal(works[a]!) || a - b) };
		})
		.filter((x) => x.picks.length >= 2)
		.sort((a, b) => b.picks.length - a.picks.length || b.g.members.length - a.g.members.length || a.g.key.localeCompare(b.g.key));
	for (const x of acrossMedia.slice(0, 1)) {
		const [a, b] = x.picks as [number, number];
		const hub = hubs.find((h) => h.group === x.g);
		found.across.push(
			make(
				"across",
				x.g.key,
				[
				{ text: x.g.name, nodeId: hub ? nodes[hub.node]!.id : undefined },
				{ text: " is behind both " },
				title(a),
				{ text: ` (${noun(a)}) and ` },
				title(b),
				{ text: ` (${noun(b)}).` },
				],
				[],
				[x.g.key],
			),
		);
	}

	// A varied list: one of each kind first, then seconds, at most eight, and no work the subject of two.
	const firstRound: GraphInsight["kind"][] = ["backlog", "note", "story", "creator", "unlikely", "bridge", "across", "alone"];
	const out: GraphInsight[] = [];
	const subjects = new Set<string>();
	for (let round = 0; round < 3 && out.length < 8; round++) {
		for (const k of firstRound) {
			const item = found[k][round];
			if (!item || out.length >= 8) continue;
			const mine = subjectsOf.get(item) ?? [];
			if (mine.some((id) => subjects.has(id))) continue;
			for (const id of mine) subjects.add(id);
			out.push(item);
		}
	}
	return out;
}

// --- reading the library -------------------------------------------------------------------------

interface WorkRow {
	id: string;
	kind: string;
	title: string;
	year: number | null;
	creators: string;
	genres: string;
	tags: string;
	cover_file: string | null;
	cover_color: string | null;
	updated_at: string;
	status: Status;
	rating: number | null;
	rating_provisional: number;
	loved: number;
}

function jsonList<T>(raw: string, pick: (x: unknown) => T | null): T[] {
	try {
		const v = JSON.parse(raw) as unknown;
		return Array.isArray(v) ? v.map(pick).filter((x): x is T => x !== null) : [];
	} catch {
		return [];
	}
}

const asString = (x: unknown) => (typeof x === "string" && x.trim() ? x : null);
const asCreator = (x: unknown) => {
	const c = x as { name?: unknown; role?: unknown } | null;
	return c && typeof c.name === "string" && c.name.trim() ? { name: c.name, role: typeof c.role === "string" ? c.role : "" } : null;
};

/** Everything buildGraph needs, read from the library: works with entries, links, series and notes. */
export function readGraphInput(db: Db): GraphInput {
	const rows = db
		.query(
			`SELECT w.id, w.kind, w.title, w.year, w.creators, w.genres, w.tags, w.cover_file, w.cover_color, w.updated_at,
			        e.status, e.rating, e.rating_provisional, e.loved
			 FROM works w JOIN entries e ON e.work_id = w.id ORDER BY w.id`,
		)
		.all() as WorkRow[];
	const works: GraphWork[] = rows.map((r) => ({
		id: r.id,
		kind: r.kind,
		title: r.title,
		year: r.year,
		creators: jsonList(r.creators, asCreator),
		genres: jsonList(r.genres, asString),
		tags: jsonList(r.tags, asString),
		thumb: coverUrls(r).thumb,
		coverColor: r.cover_color,
		status: r.status,
		rating: r.rating,
		provisional: r.rating_provisional === 1,
		loved: r.loved === 1,
	}));
	const links = (db.query("SELECT from_work, to_work, relation FROM work_links ORDER BY from_work, to_work, relation").all() as {
		from_work: string;
		to_work: string;
		relation: Relation;
	}[]).map((l) => ({ from: l.from_work, to: l.to_work, relation: l.relation }));

	const seriesRows = db
		.query("SELECT s.id, s.name, m.work_id FROM series s JOIN series_members m ON m.series_id = s.id ORDER BY s.id, m.position IS NULL, m.position, m.work_id")
		.all() as { id: string; name: string; work_id: string }[];
	const series = new Map<string, { id: string; name: string; workIds: string[] }>();
	for (const r of seriesRows) {
		const s = series.get(r.id) ?? { id: r.id, name: r.name, workIds: [] };
		s.workIds.push(r.work_id);
		series.set(r.id, s);
	}

	const noteRows = db
		.query(
			`SELECT c.id, c.body, cw.work_id FROM clips c JOIN clip_works cw ON cw.clip_id = c.id
			 WHERE c.id IN (SELECT clip_id FROM clip_works GROUP BY clip_id HAVING COUNT(*) >= 2)
			 ORDER BY c.created_at DESC, c.id, cw.rowid`,
		)
		.all() as { id: string; body: string; work_id: string }[];
	const notes = new Map<string, { id: string; body: string; workIds: string[] }>();
	for (const r of noteRows) {
		const n = notes.get(r.id) ?? { id: r.id, body: r.body, workIds: [] };
		n.workIds.push(r.work_id);
		notes.set(r.id, n);
	}
	return { works, links, series: [...series.values()], notes: [...notes.values()] };
}

/** The Map for this library. */
export function getGraph(db: Db): GraphView {
	const started = performance.now();
	const kinds = getKinds(db);
	const groups = mediumGroups(db, kinds);
	const groupOf = (kind: string) => groups.find((g) => g.kinds.includes(kind))?.id ?? `kind:${kind}`;
	const view = buildGraph(readGraphInput(db), { kinds, groupOf });
	return { ...view, ms: Math.round(performance.now() - started) };
}
