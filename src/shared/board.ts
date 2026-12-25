// The Backlog's board (docs/SPEC.md, "Backlog"): what's on it, and the rules of a plan. A line down runs
// from one thing to what comes after it, never in a circle. Things split and join as you like, and something
// is up next once everything before it is finished. A line from the side joins two things that go together,
// and neither waits for the other. Pure, so the core and the window share one copy.
import type { Status } from "./rpc";

/** A spot on the board: a work you've saved, an idea in your own words, or still empty. */
export interface BoardNode {
	id: string;
	entryId: string | null;
	idea: string;
	/** An idea you've ticked off. A work's own status says whether it's finished. */
	done: boolean;
	/** The named area it's in. */
	area: string | null;
	/** The middle of its cover. */
	x: number;
	y: number;
}

/** `a` comes before `b`, or with `side`, the two just go together. */
export interface BoardLine {
	a: string;
	b: string;
	words: string;
	side: boolean;
}

/** The rest of the whiteboard: words, a drawing, or a named area. */
export interface BoardBit {
	id: string;
	kind: "text" | "pen" | "area";
	/** Top left. */
	x: number;
	y: number;
	/** For words, how wide they run before they wrap. Null: as wide as they need. */
	w: number | null;
	/** Null for words, which are as tall as what they say. */
	h: number | null;
	/** What it says, or an area's name. */
	text: string;
	/** How big the words are. Null: the usual (textSize). */
	size: number | null;
	/** Where you put an area's name, from the area's top left. Null: along its top. */
	nameX: number | null;
	nameY: number | null;
	/** How wide the name runs before it wraps. Null: as wide as the area. */
	nameW: number | null;
	/** A drawing's stroke, from its own top left. */
	points: [number, number][] | null;
}

export interface BoardView {
	nodes: BoardNode[];
	lines: BoardLine[];
	bits: BoardBit[];
}

/** What to write and what to take away, so two edits never overwrite each other's. Lines are named by lineKey. */
export interface BoardChange {
	put: BoardView;
	drop: { nodes: string[]; lines: string[]; bits: string[] };
}

/** Where a work on the board stands, for the views that aren't the board. */
export interface PlanPlace {
	/** Everything before it is finished. */
	ready: boolean;
	/** All it's waiting on is something you're in the middle of. */
	soon: boolean;
	/** The first unfinished thing before it. */
	after: string | null;
	/** The name of the area it's in. */
	area: string | null;
}

/** How big words are drawn, in board units. */
export const textSize = (b: { kind: BoardBit["kind"]; size: number | null }) => b.size ?? (b.kind === "area" ? 24 : 17);

export const lineKey = (l: { a: string; b: string }) => `${l.a}>${l.b}`;

/** Statuses that let a plan move on: finished, up to date with it, or given up on. */
const PASSED: ReadonlySet<Status> = new Set<Status>(["completed", "caught_up", "hiatus", "dropped"]);
export type Stage = "plan" | "now" | "done";
export const stageOf = (status: Status): Stage => (PASSED.has(status) ? "done" : status === "in_progress" ? "now" : "plan");

/** Where a kind's works sit when nothing else names their place: "Reading", "Playing". */
export function defaultPath(kind: string) {
	switch (kind) {
		case "game":
			return "Playing";
		case "album":
			return "Listening";
		case "anime":
		case "show":
		case "movie":
			return "Watching";
		case "book":
		case "manga":
		case "manhua":
		case "manhwa":
		case "comic":
		case "light_novel":
		case "web_novel":
			return "Reading";
		default:
			return kind.charAt(0).toUpperCase() + kind.slice(1).replaceAll("_", " ");
	}
}

/** The name a work goes by among what you've saved: its area on the board, or what you'd be doing with it. */
export const placeName = (card: { kind: string; plan?: PlanPlace | null }) => card.plan?.area ?? defaultPath(card.kind);

export class Plan {
	readonly nodes = new Map<string, BoardNode>();
	readonly lines = new Map<string, BoardLine>();
	readonly bits = new Map<string, BoardBit>();
	// Each node's neighbours, kept beside the lines so following a long plan stays quick.
	private readonly before = new Map<string, Set<string>>();
	private readonly after = new Map<string, Set<string>>();
	private readonly beside = new Map<string, Set<string>>();

	/** Lines that lead nowhere, or round in a circle, are left out. */
	constructor(view: BoardView = { nodes: [], lines: [], bits: [] }) {
		for (const b of view.bits) this.bits.set(b.id, { ...b });
		for (const n of view.nodes) this.nodes.set(n.id, { ...n });
		for (const l of view.lines) this.link(l.a, l.b, l.words, l.side);
	}

	view(): BoardView {
		return { nodes: [...this.nodes.values()], lines: [...this.lines.values()], bits: [...this.bits.values()] };
	}

	parents = (id: string): string[] => [...(this.before.get(id) ?? [])];
	kids = (id: string): string[] => [...(this.after.get(id) ?? [])];
	/** What goes with it, whichever end the line was drawn from. */
	sides = (id: string): string[] => [...(this.beside.get(id) ?? [])];
	/** `b` comes right after `a`. */
	linked = (a: string, b: string) => this.after.get(a)?.has(b) ?? false;
	/** The line between two, of either sort and either way round. */
	between = (a: string, b: string): BoardLine | undefined => this.lines.get(lineKey({ a, b })) ?? this.lines.get(lineKey({ a: b, b: a }));

	/** Everything after a node, however far down. With `parents`, everything before it. */
	reach(id: string, step: (id: string) => string[] = this.kids): Set<string> {
		const seen = new Set<string>();
		const todo = step(id);
		for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
			if (seen.has(next)) continue;
			seen.add(next);
			todo.push(...step(next));
		}
		return seen;
	}

	loops = (a: string, b: string) => a === b || this.reach(b).has(a);

	/** A line down takes the place of one from the side: what has an order also goes together. */
	link(a: string, b: string, words = "", side = false): boolean {
		if (!this.nodes.has(a) || !this.nodes.has(b) || a === b) return false;
		const there = this.between(a, b);
		if (there && (side || !there.side)) return false;
		if (!side && this.loops(a, b)) return false;
		if (there) this.cut(lineKey(there));
		this.lines.set(lineKey({ a, b }), { a, b, words: words || (there?.words ?? ""), side });
		const add = (to: Map<string, Set<string>>, from: string, id: string) => void (to.get(from) ?? to.set(from, new Set()).get(from)!).add(id);
		add(side ? this.beside : this.after, a, b);
		add(side ? this.beside : this.before, b, a);
		return true;
	}

	cut(key: string) {
		const l = this.lines.get(key);
		if (!l) return;
		this.lines.delete(key);
		(l.side ? this.beside : this.after).get(l.a)?.delete(l.b);
		(l.side ? this.beside : this.before).get(l.b)?.delete(l.a);
	}

	/** Takes nodes away. The lines close up over each gap, so what's left keeps its order and its threads. */
	remove(ids: Iterable<string>) {
		for (const id of ids) {
			const [from, to, sides] = [this.parents(id), this.kids(id), this.sides(id)];
			for (const other of [...from, ...to, ...sides]) this.cut(lineKey(this.between(id, other)!));
			this.nodes.delete(id);
			for (const p of from) for (const k of to) if (!this.reach(p).has(k)) this.link(p, k);
			// The start of something off to the side: what followed it hangs there instead.
			if (!from.length) for (const s of sides) for (const k of to) this.link(s, k, "", true);
			if (!from.length && !to.length && sides.length === 2) this.link(sides[0]!, sides[1]!, "", true);
		}
	}

	/** The ones in a set that nothing else in it comes after: what a join brings together. */
	tips(ids: string[]): string[] {
		return ids.filter((id) => {
			const later = this.reach(id);
			return !ids.some((other) => later.has(other));
		});
	}

	areas = (): BoardBit[] => [...this.bits.values()].filter((b) => b.kind === "area");
}

/** What turns one board into another. */
export function diffBoard(from: BoardView, to: BoardView): BoardChange {
	const compare = <T>(a: T[], b: T[], key: (item: T) => string) => {
		const old = new Map(a.map((item) => [key(item), JSON.stringify(item)]));
		const put = b.filter((item) => old.get(key(item)) !== JSON.stringify(item));
		for (const item of b) old.delete(key(item));
		return { put, drop: [...old.keys()] };
	};
	const id = (item: { id: string }) => item.id;
	const nodes = compare(from.nodes, to.nodes, id);
	const lines = compare(from.lines, to.lines, lineKey);
	const bits = compare(from.bits, to.bits, id);
	return {
		put: { nodes: nodes.put, lines: lines.put, bits: bits.put },
		drop: { nodes: nodes.drop, lines: lines.drop, bits: bits.drop },
	};
}

export const changesNothing = ({ put, drop }: BoardChange) =>
	![put.nodes, put.lines, put.bits, drop.nodes, drop.lines, drop.bits].some((list) => list.length);
