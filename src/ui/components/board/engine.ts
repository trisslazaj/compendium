// The live board: covers, lines, words, drawings and areas on a canvas you move around, and what your
// hands do to them. React draws the page around it (Board.tsx); in here it's plain elements, because
// every cover moves on a spring, every frame. Layout.ts decides where things go, ink.ts draws the
// lines, and src/shared/board.ts holds the rules of the plan.
//
// An edit goes: commit() keeps a snapshot for Undo, the plan changes, sync() brings the screen up to
// date and saves what's different.
import { changesNothing, diffBoard, holding, lineKey, Plan, stageOf, stageOfAll, textSize, titlesOf, type BoardBit, type BoardChange, type BoardNode, type BoardView } from "../../../shared/board";
import type { EntryCard } from "../../../shared/rpc";
import { kindYear } from "../../lib/format";
import { dialogOpen, isTyping } from "../../lib/keys";
import { countTitles, isSquare } from "../../lib/kinds";
import { reducedMotion, setMorphTarget } from "../../lib/motion";
import { placeholderColor, previewSrc } from "../Cover";
import { curve, SEG, strand, stroke } from "./ink";
import { around, AWAY, isSide, Layout, WORDS, type NodeState, type Point, type Port, type Rect, type Side } from "./layout";

export type Tool = "select" | "title" | "words" | "pen" | "erase" | "area";

/** What the page around the board shows. */
export interface BoardStatus {
	tool: Tool;
	canUndo: boolean;
	canRedo: boolean;
	finished: number;
	hideDone: boolean;
	empty: boolean;
	/** Entries that have a place on the board, so Saved leaves them out. */
	placed: ReadonlySet<string>;
}

export interface MenuItem {
	label: string;
	keys?: string;
	run: () => void;
}
/** What's open beside something: its menu, the title picker, or a box to write in. */
export type Pop =
	| { kind: "menu"; note?: string; items: (MenuItem | null)[] }
	| { kind: "pick"; id: string; text: string }
	| { kind: "line"; key: string; text: string }
	| { kind: "why"; card: EntryCard }
	/** A stack, opened. `fresh`: it was just made, so its name is ready to type over. */
	| { kind: "stack"; id: string; fresh: boolean };

/** Covers on their way up from Saved: one, or a whole pile. */
export interface Load {
	cards: EntryCard[];
	name: string;
}
/** What dropping them back in Saved would do, if anything. */
export interface Landing {
	over(x: number, y: number): string | null;
	drop(): void;
}

/** One row of the title picker. */
export type Choice = { type: "placed"; node: BoardNode; title: string } | { type: "work"; card: EntryCard } | { type: "idea"; text: string };

export interface Hooks {
	status(s: BoardStatus): void;
	pop(p: Pop | null): void;
	save(change: BoardChange): void;
	say(text: string, undo?: () => void): void;
	/** That notice's Undo is out of date. */
	unsay(): void;
	open(workId: string): void;
	/** Resolves with what undoes it, or null if that can't be done from here. */
	setStatus(card: EntryCard, status: "in_progress" | "completed"): Promise<(() => void) | null>;
	thread(noteId: string): void;
}

export interface Parts {
	/** Around the board and the Saved shelf: the whole page. */
	root: HTMLElement;
	stage: HTMLElement;
	canvas: HTMLCanvasElement;
	layer: HTMLElement;
	marquee: HTMLElement;
	label: HTMLElement;
	pop: HTMLElement;
}

/** A cover's springs and elements. */
interface Body {
	el: HTMLElement;
	cover: HTMLElement;
	words: HTMLElement | null;
	dots: Record<Port, HTMLElement>;
	x: number;
	y: number;
	vx: number;
	vy: number;
	w: number;
	vw: number;
	scale: number;
	vs: number;
	tilt: number;
	wordsHeight: number;
	/** How much bigger the cover is far out, when it takes the words' room. */
	grow: number;
	key: string;
	/** The width its elements were last sized for. */
	sized: number;
	/** 1: in your hand. 2: carried along with it. */
	held: 0 | 1 | 2;
	/** Kept waiting until the pulse reaches it, and kept in sight a moment after finishing. */
	holdUntil: number;
	lingerUntil: number;
	born: number;
}
interface Wire {
	ox: number;
	oy: number;
	vx: number;
	vy: number;
	mid: Point | null;
	grow: number;
	alpha: number;
	amp: number;
	phase: number;
	pts: Point[];
	label: HTMLElement | null;
	hidden: boolean;
	/** Something being dragged would land on it. */
	target: boolean;
	near: boolean;
	/** It's being replaced, so it goes without falling apart. */
	quiet: boolean;
	/** The sides it joins, for a line between two that go together. */
	ends: string;
}
interface BitBody {
	/** An area's box. */
	box: HTMLElement | null;
	/** Its words or its name, and the part of it you type in. */
	el: HTMLElement | null;
	says: HTMLElement | null;
	key: string;
	w: number;
	h: number;
}

interface Press {
	/** name: an area's name on its own. wide, big: a handle on some words. */
	kind: "pan" | "node" | "bit" | "resize" | "name" | "wide" | "big" | "marquee" | "port" | "wire" | "tool";
	x: number;
	y: number;
	at: Point;
	moved: boolean;
	/** Something was open when it began. */
	had: boolean;
	extend: boolean;
	branch: boolean;
	id: string;
	side: Port;
	wire: { key: string; t: number };
	cam: Camera;
	nodes: Map<string, Point>;
	bits: Map<string, Point>;
	/** One cover on its own, which can still be hooked onto something. */
	loose: boolean;
	home: boolean;
	over: string | null;
	/** What it measured when you took hold of it. For a name, where it was. */
	size: Point;
	pts: Point[];
	erased: boolean;
}
/** A line in your hand: where it's fixed, and where its loose end is. */
interface Pull {
	from: string[];
	side: Port;
	line: string | null;
	x: number;
	y: number;
	tx: number;
	ty: number;
	vx: number;
	vy: number;
	to: string | null;
	ghost: HTMLElement | null;
	spot: Point;
}
/** What letting go of a cover here would do. */
type Offer = { type: "slot" | "after" | "wire" | "stack"; id: string } | { type: "beside"; id: string; side: Side };
interface Camera {
	x: number;
	y: number;
	k: number;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const round = (v: number) => Math.round(v * 10) / 10;
const tidied = (v: number | null) => (v === null ? null : round(v));
const newId = () => crypto.randomUUID();
const DOING: Record<string, string> = { movie: "Watching now", show: "Watching now", anime: "Watching now", game: "Playing now", album: "Listening now" };
const PORTS: Port[] = ["in", "out", "left", "right"];
const OTHER = { left: "right", right: "left" } as const;
/** How small and how big words can be made. */
const SMALLEST = 9;
const BIGGEST = 240;
/** However small its area, a name gets this much room before it wraps. */
const NAME_LEAST = 220;
const PLUS = '<svg viewBox="0 0 10 10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M5 1.2v7.6M1.2 5h7.6"/></svg>';
/** With nothing happening, the lines from what you're in the middle of stop swaying after this long (seconds). */
const SWAY_FOR = 12;
/** The grid behind the board: its squares up close, the least they measure on screen, and how faint they are. */
const GRID = 160;
const GRID_LEAST = 104;
const GRID_INK = 0.05;
const MAX_UNDO = 120;

const HIDE_KEY = "compendium-board-hide-finished";
const KNOWS_KEY = "compendium-board-knows";
/** What a stack is called until you name it (the core's NEW_STACK). */
export const NEW_STACK = "New stack";
/** How far each cover behind a stack's first one sticks out, and how many do. */
const PEEK = 0.12;
const BEHIND = 2;
/** Where you were looking, kept while the app is open. */
const remembered = { cam: null as Camera | null, opened: null as string | null };

const div = (className: string, text = "") => {
	const el = document.createElement("div");
	el.className = className;
	if (text) el.textContent = text;
	return el;
};
/** A plain copy with its keys in the core's order and tidy numbers, so two boards can be compared. */
const copyOf = (v: BoardView): BoardView => ({
	nodes: v.nodes.map((n) => ({ id: n.id, entryId: n.entryId, ...(n.rest?.length && { rest: n.rest }), ...(n.name && { name: n.name }), idea: n.idea, done: n.done, area: n.area, x: round(n.x), y: round(n.y) })),
	lines: v.lines.map((l) => ({ a: l.a, b: l.b, words: l.words, side: l.side })),
	bits: v.bits.map((b) => ({ id: b.id, kind: b.kind, x: round(b.x), y: round(b.y), w: tidied(b.w), h: tidied(b.h), text: b.text, size: tidied(b.size), nameX: tidied(b.nameX), nameY: tidied(b.nameY), nameW: tidied(b.nameW), points: b.points })),
});

export class BoardEngine {
	private plan = new Plan();
	private readonly layout: Layout;
	private cards = new Map<string, EntryCard>();
	private saved: BoardView = { nodes: [], lines: [], bits: [] };
	private saving = false;

	private readonly bodies = new Map<string, Body>();
	private readonly wires = new Map<string, Wire>();
	private readonly bitBodies = new Map<string, BitBody>();
	private readonly ctx: CanvasRenderingContext2D;
	private readonly still = reducedMotion();

	/** The board before each change, and how to undo a change of status, which isn't the board's to keep. */
	private readonly past: (BoardView | (() => void))[] = [];
	private readonly future: BoardView[] = [];

	private W = 0;
	private H = 0;
	private cam: Camera = { x: 0, y: 0, k: 1 };
	private flight: { from: Camera; to: Camera; t: number } | null = null;
	private raf = 0;
	private last = 0;
	private clock = 0;
	private awakeUntil = 0;
	private touched = 0;
	private seenZoom = 0;
	/** 0: close enough to read. 1: far out, covers only. */
	private far = 0;
	private ink = [210, 105, 62];
	private paper = "#1c1e1f";
	private chalk = "#eceae5";

	private sel = new Set<string>();
	private bitSel = new Set<string>();
	private lineSel: string | null = null;
	private hot: { key: string; end: "a" | "b" } | null = null;
	/** The way to the selected cover. */
	private route = new Set<string>();
	private press: Press | null = null;
	private pull: Pull | null = null;
	private offer: Offer | null = null;
	private offerAt: Point | null = null;
	private joiner: { x: number; y: number; ids: string[]; el: HTMLElement } | null = null;
	private guides: [number, number, number, number][] = [];
	private pulses: { key: string; t: number }[] = [];
	private scraps: { pts: Point[]; t: number; alpha: number }[] = [];
	private editing: string | null = null;
	private tool: Tool = "select";
	private ghost: HTMLElement | null = null;
	private hand = false;
	private tap = { t: 0, x: 0, y: 0 };
	private pointer: Point | null = null;
	/** Where on the board you last pressed. */
	private downAt: Point = [0, 0];
	private readonly fingers = new Map<number, Point>();
	private pinch: { d: number; k: number } | null = null;
	private pinchZoom = 1;
	private rolling = false;

	private popKind: Pop["kind"] | null = null;
	/** What the open menu sits beside. */
	private popAt: (() => Rect | null) | null = null;
	private hideDone = localStorage.getItem(HIDE_KEY) === "1";
	private hidWhileTidy = false;
	/** How often each control has been used: its hint goes after a few. */
	private knows: Record<string, number> = {};
	private readonly stop: (() => void)[] = [];

	constructor(
		private readonly parts: Parts,
		private readonly hooks: Hooks,
	) {
		this.ctx = parts.canvas.getContext("2d")!;
		this.layout = new Layout(this.plan, {
			state: this.state,
			shown: this.shown,
			wordsHeight: (id) => this.bodies.get(id)?.wordsHeight ?? 34,
			square: (n) => Boolean(n.entryId && isSquare(this.card(n)!.kind)),
			peek: (n) => this.behind(n).length * PEEK,
			textSize: (id) => this.bitBodies.get(id) ?? { w: 120, h: 26 },
		});
		try {
			this.knows = JSON.parse(localStorage.getItem(KNOWS_KEY) ?? "{}") ?? {};
		} catch {}
	}

	// --- starting and stopping -----------------------------------------------------------------

	/** Puts a board on screen, looking at where you last were, or at all of it. */
	start(view: BoardView, cards: EntryCard[]) {
		this.cards = new Map(cards.map((c) => [c.entryId, c]));
		this.load(view);
		this.saved = this.snapshot();
		this.readInk();
		this.resize();
		this.listen();
		this.sync();
		this.room();
		if (remembered.cam) this.cam = { ...remembered.cam };
		else this.fit(true);
		for (const [id, b] of this.bodies) {
			const n = this.plan.nodes.get(id)!;
			Object.assign(b, { x: n.x, y: n.y, w: this.layout.width(n), born: -1 });
		}
		for (const w of this.wires.values()) w.grow = 1;
		this.frame(performance.now());
		// Back from a work's page: its cover lands where it is on the board.
		const was = remembered.opened;
		const from = was && this.findWork(was);
		remembered.opened = null;
		if (from && this.card(from)!.workId === was) setMorphTarget(this.bodies.get(from.id)!.cover);
	}

	/** Looks at one title ("Show on the board" on its page), even if it's finished and out of sight. */
	show(workId: string) {
		const n = this.findWork(workId);
		if (!n) return;
		if (!this.shown(n)) this.toggleDone();
		this.select([n.id]);
		this.flight = null;
		this.cam = { x: n.x, y: n.y, k: Math.max(0.9, this.cam.k) };
	}

	destroy() {
		(document.activeElement as HTMLElement | null)?.closest?.(".bd-edit") && (document.activeElement as HTMLElement).blur();
		this.keep(true);
		remembered.cam = { ...this.cam };
		cancelAnimationFrame(this.raf);
		for (const off of this.stop) off();
		this.parts.layer.replaceChildren();
	}

	/** The library changed: a title finished anywhere moves the plan along. */
	setCards(cards: EntryCard[]) {
		const before = new Map([...this.plan.nodes.values()].map((n) => [n.id, this.state(n)]));
		const tall = () => [...this.bodies.values()].map((b) => b.wordsHeight).join();
		const was = tall();
		this.cards = new Map(cards.map((c) => [c.entryId, c]));
		const gone = [...this.placed()].filter((t) => !this.cards.has(t));
		for (const t of gone) this.plan.drop(t);
		const fixed = new Set<string>();
		for (const n of this.plan.nodes.values()) {
			if (before.get(n.id) === this.state(n)) continue;
			fixed.add(n.id);
			if (this.state(n) === "done") this.finish(n, before);
		}
		this.sync();
		if (fixed.size || gone.length || tall() !== was) this.room(fixed);
	}

	/** The stored board changed from elsewhere (⌘K, a work's page). It becomes one step you can undo. */
	receive(view: BoardView) {
		const stored = this.known(view).view();
		if (changesNothing(diffBoard(this.saved, stored))) return;
		this.commit();
		this.load(stored);
		this.saved = this.snapshot();
		this.room();
	}
	/** Mid-drag or mid-word, news has to wait. */
	get busy() {
		return this.press !== null || this.editing !== null;
	}

	// --- the plan ------------------------------------------------------------------------------

	/** Everything at a spot: a stack's titles in order, or just the one. */
	private titles = (n: BoardNode): EntryCard[] => titlesOf(n).flatMap((t) => this.cards.get(t) ?? []);
	private stacked = (n: BoardNode) => Boolean(n.rest?.length);
	/** What a spot shows. For a stack, that's whichever of its titles is next. */
	private card = (n: BoardNode): EntryCard | null => {
		const all = this.titles(n);
		return all.find((c) => stageOf(c.status) !== "done") ?? all[0] ?? null;
	};
	/** The ones that peek out from behind it. */
	private behind = (n: BoardNode): EntryCard[] => {
		if (!this.stacked(n)) return [];
		const all = this.titles(n);
		const at = all.indexOf(this.card(n)!);
		return all.slice(at + 1, at + 1 + BEHIND);
	};
	private node = (id: string) => this.plan.nodes.get(id)!;
	private findWork = (workId: string) => [...this.plan.nodes.values()].find((n) => this.titles(n).some((c) => c.workId === workId)) ?? null;
	private title = (n: BoardNode) => (this.stacked(n) && n.name) || this.card(n)?.title || (n.idea || "Empty spot");
	private short = (n: BoardNode) => {
		const t = this.title(n);
		return t.length > 26 ? t.slice(0, 24).trimEnd() + "…" : t;
	};
	private stage = (n: BoardNode) => stageOfAll(this.titles(n).map((c) => c.status)) ?? (n.done ? "done" : "plan");
	private state = (n: BoardNode): NodeState => {
		const stage = this.stage(n);
		if (stage !== "plan") return stage;
		if ((this.bodies.get(n.id)?.holdUntil ?? 0) > this.clock) return "later";
		return this.plan.parents(n.id).every((p) => this.stage(this.node(p)) === "done") ? "next" : "later";
	};
	private shown = (n: BoardNode) => !this.hideDone || this.stage(n) !== "done" || (this.bodies.get(n.id)?.lingerUntil ?? 0) > this.clock;

	/** Without titles the library doesn't have (yet): they stay stored, and turn up when it does. */
	private known = (view: BoardView) => {
		const copy = copyOf(view);
		const nodes = copy.nodes.flatMap((n) => {
			const all = titlesOf(n);
			const here = all.filter((t) => this.cards.has(t));
			return here.length === all.length ? [n] : here.length ? [{ ...n, ...holding(here) }] : [];
		});
		return new Plan(copyOf({ ...copy, nodes }));
	};
	private load(view: BoardView) {
		this.plan = this.known(view);
		this.layout.plan = this.plan;
		this.sel = new Set([...this.sel].filter((id) => this.plan.nodes.has(id)));
		this.bitSel = new Set([...this.bitSel].filter((id) => this.plan.bits.has(id)));
	}
	private snapshot = () => copyOf(this.plan.view());
	private commit() {
		this.unsay();
		this.past.push(this.snapshot());
		if (this.past.length > MAX_UNDO) this.past.shift();
		this.future.length = 0;
	}
	/** Forgets the step commit() just kept, putting the board back. */
	private uncommit() {
		const was = this.past.pop();
		if (was && typeof was !== "function") this.load(was);
	}
	undo = () => {
		const was = this.past.pop();
		if (!was) return;
		this.unsay();
		this.closePop();
		if (typeof was === "function") {
			was();
			return this.report();
		}
		this.future.push(this.snapshot());
		this.restore(was);
	};
	redo = () => {
		const next = this.future.pop();
		if (!next) return;
		this.unsay();
		this.past.push(this.snapshot());
		this.restore(next);
	};
	private restore(view: BoardView) {
		this.load(view);
		this.closePop();
		this.sync();
		const inSight = [...this.plan.nodes.values()].some((n) => {
			const [x, y] = this.screen(n.x, n.y);
			return x > 40 && x < this.W - 40 && y > 30 && y < this.H - 30;
		});
		if (this.plan.nodes.size && !inSight) this.fit();
	}

	private async setStatus(card: EntryCard, status: "in_progress" | "completed") {
		const undo = await this.hooks.setStatus(card, status);
		if (!undo) return;
		this.past.push(undo);
		this.future.length = 0;
		this.report();
		this.say(status === "completed" ? `Finished ${card.title}` : `Started ${card.title}`);
	}

	private offersUndo = false;
	private say(text: string) {
		this.offersUndo = true;
		this.hooks.say(text, this.undo);
	}
	/** The notice's Undo is for the last thing you did, so it goes when you do another. */
	private unsay() {
		if (this.offersUndo) this.hooks.unsay();
		this.offersUndo = false;
	}

	/** Saves what's different. Many syncs in one go make one save, and nothing is saved mid-drag. */
	private keep(now = false) {
		const save = () => {
			this.saving = false;
			if (!now && this.busy) return;
			const view = this.snapshot();
			const change = diffBoard(this.saved, view);
			if (changesNothing(change)) return;
			this.saved = view;
			this.hooks.save(change);
		};
		if (now) return save();
		if (this.saving) return;
		this.saving = true;
		queueMicrotask(save);
	}

	/** An idea in your own words can be ticked off here. A title's status is the library's to change. */
	private tick(n: BoardNode, done: boolean) {
		this.commit();
		const before = new Map([...this.plan.nodes.values()].map((m) => [m.id, this.state(m)]));
		n.done = done;
		if (done) this.finish(n, before);
		this.room(new Set([n.id]));
	}

	/** It runs down the lines from what you finished, and wakes what comes next. */
	private finish(n: BoardNode, before: Map<string, NodeState>) {
		if (this.still) return;
		if (this.hideDone) {
			this.bodies.get(n.id)!.lingerUntil = this.clock + 1.15;
			setTimeout(() => this.sync(), 1250);
		}
		for (const id of this.plan.kids(n.id)) {
			this.pulses.push({ key: lineKey({ a: n.id, b: id }), t: 0 });
			const body = this.bodies.get(id);
			if (!body || before.get(id) !== "later" || this.state(this.node(id)) !== "next") continue;
			body.holdUntil = this.clock + 0.62;
			setTimeout(() => {
				if (!this.plan.nodes.has(id)) return;
				body.holdUntil = 0;
				body.vs += 2.6;
				this.room(new Set([id]));
			}, 640);
		}
	}

	private addNode(at: { x: number; y: number }, more: Partial<BoardNode> = {}, from?: { x: number; y: number; w: number }): BoardNode {
		const n: BoardNode = { id: newId(), entryId: null, idea: "", done: false, area: null, ...at, ...more };
		this.plan.nodes.set(n.id, n);
		if (from) this.arrivals.set(n.id, from);
		return n;
	}
	/** Where new covers appear from. */
	private readonly arrivals = new Map<string, { x: number; y: number; w: number }>();

	/** A new spot gets its place, the camera and the title picker. */
	private settle(n: BoardNode, withFamily = true) {
		this.layout.seat(n, withFamily);
		this.sel = new Set([n.id]);
		this.bitSel.clear();
		this.room(new Set([n.id]));
		this.reveal(n);
		this.openPicker(n);
	}

	private addAfter(ids: string[]) {
		const ends = this.plan.tips(ids);
		const at = ends.length > 1 ? this.layout.meet(ends) : null;
		this.commit();
		const n = this.addNode(at ?? this.layout.spotAfter(this.node(ends[0]!)));
		for (const id of ends) this.plan.link(id, n.id);
		this.settle(n);
	}
	private addBefore(id: string) {
		this.commit();
		const [x, y] = this.layout.port(this.node(id), "in");
		const n = this.addNode({ x, y: y - 150 });
		this.plan.link(n.id, id);
		this.settle(n);
	}
	/** Something that goes with it, off to one side. Neither waits for the other. */
	private addToSide(id: string, side: Side) {
		this.commit();
		const n = this.addNode(this.layout.spotBeside(this.node(id), side));
		this.plan.link(id, n.id, "", true);
		this.settle(n, false);
	}
	/** The side with nothing on it yet, the right one first. */
	private freeSide(id: string): Side {
		const used = this.plan.sides(id).map((o) => this.layout.facing(this.node(id), this.node(o))[0]);
		return used.includes("right") && !used.includes("left") ? "left" : "right";
	}
	/** Another like it: after the same thing, or off the same side. */
	private addAnother(id: string) {
		const parent = this.plan.parents(id)[0];
		if (parent) return this.addAfter([parent]);
		const by = this.plan.sides(id)[0];
		if (by) return this.addToSide(by, this.layout.facing(this.node(by), this.node(id))[0]);
		this.commit();
		const { x, y } = this.node(id);
		this.settle(this.addNode({ x: x + 170, y }));
	}

	/** Gives a spot a title or an idea. `more` adds another spot beside it. */
	choose(id: string, choice: Choice, more: boolean) {
		const n = this.plan.nodes.get(id);
		this.closePop();
		if (!n) return;
		if (choice.type === "placed") {
			// It's already on the board, so the line goes there instead of making a second one.
			const from = this.plan.parents(id);
			const sides = this.plan.sides(id);
			this.plan.remove([id]);
			for (const f of from) this.plan.link(f, choice.node.id);
			for (const f of sides) this.plan.link(f, choice.node.id, "", true);
			this.bodies.get(choice.node.id)!.vs += 2;
			this.select([choice.node.id]);
			this.room(new Set(from));
			this.reveal(choice.node);
			return this.focus();
		}
		if (choice.type === "work") Object.assign(n, { entryId: choice.card.entryId, idea: "", done: false });
		else n.idea = choice.text;
		this.bodies.get(id)!.vs += 2.4;
		this.room(new Set([id]));
		if (more) this.addAnother(id);
		else this.focus();
	}

	/** What the title picker offers for some letters: what's on the board, then what you've saved, then the words as an idea. */
	choices(id: string, text: string): Choice[] {
		const n = this.plan.nodes.get(id);
		if (!n) return [];
		const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f’']/g, "");
		const q = fold(text.trim());
		const parents = this.plan.parents(id);
		const sides = this.plan.sides(id);
		const canJoin = (m: BoardNode) =>
			m.id !== id &&
			(parents.length
				? this.stage(m) !== "done" && parents.every((p) => !this.plan.loops(p, m.id)) && parents.some((p) => !this.plan.linked(p, m.id))
				: sides.every((s) => s !== m.id && !this.plan.between(s, m.id)));
		const placed: Choice[] =
			q && (parents.length || sides.length) && !n.entryId && !this.plan.kids(id).length
				? this.layout.visible().filter((m) => (m.entryId || m.idea) && fold(this.title(m)).includes(q) && canJoin(m)).slice(0, 3).map((m) => ({ type: "placed", node: m, title: this.title(m) }))
				: [];
		const taken = this.placed();
		const starts = (c: EntryCard) => Number(q !== "" && fold(c.title).startsWith(q));
		const works: Choice[] = [...this.cards.values()]
			.filter((c) => !taken.has(c.entryId) && stageOf(c.status) !== "done" && (!q || fold(c.title).includes(q) || fold(c.creator ?? "").includes(q)))
			.sort((a, b) => starts(b) - starts(a))
			.slice(0, 6 - placed.length)
			.map((card) => ({ type: "work", card }));
		return [...placed, ...works, ...(q ? [{ type: "idea", text: text.trim() } as const] : [])];
	}

	cancelPick() {
		this.closePop();
		this.focus();
	}
	setLineWords(key: string, words: string) {
		const l = this.plan.lines.get(key);
		this.closePop();
		if (!l) return;
		this.commit();
		l.words = words.trim();
		this.lineSel = null;
		this.room(new Set([l.a]));
	}

	private placed = () => new Set([...this.plan.nodes.values()].flatMap(titlesOf));

	private cutLine(key: string) {
		this.commit();
		this.plan.cut(key);
		this.lineSel = null;
		this.sync();
		this.say("Line cut");
	}

	/** Takes covers off the plan (they go back to Saved) and removes whatever else is selected. */
	private remove(ids: string[]) {
		this.commit();
		const bits = [...this.bitSel];
		this.plan.remove(ids);
		for (const id of bits) this.plan.bits.delete(id);
		if (bits.length) this.layout.belong();
		this.bitSel.clear();
		this.sel.clear();
		this.sync();
		const n = ids.length + bits.length;
		this.say(bits.length ? (n > 1 ? `${n} removed` : "Removed") : n > 1 ? `${n} taken off the plan` : "Taken off the plan");
	}

	// --- stacks -----------------------------------------------------------------------------------

	/** The series all of these are in, if they're all in the same one. */
	private seriesOf(cards: EntryCard[]) {
		const s = cards[0]?.series;
		return s && cards.every((c) => c.series?.id === s.id) ? s : null;
	}
	/**
	 * Several spots become one, at `keep`. A series goes in its own order under its own name; anything else in the
	 * order it's given, under a name you choose.
	 */
	private stackUp(nodes: BoardNode[], keep: string) {
		const cards = nodes.flatMap(this.titles);
		const series = this.seriesOf(cards);
		if (series) cards.sort((a, b) => (a.series!.position ?? Infinity) - (b.series!.position ?? Infinity));
		const name = series?.name ?? nodes.find((n) => this.stacked(n) && n.name)?.name;
		const ids = nodes.map((n) => n.id);
		this.plan.stack(ids, keep, cards.map((c) => c.entryId), name ?? NEW_STACK);
		this.bitSel.clear();
		this.sel = new Set([keep]);
		this.layout.column([keep]); // what follows any of them stays below
		this.room(new Set([keep]));
		this.bodies.get(keep)!.vs += 2.6;
		this.say(`${countTitles(cards.map((c) => c.kind))} in one stack`);
		if (!name) this.openStack(keep, true);
	}
	/** This one and the others from its series that stand with it: in the same area, or outside any. */
	private relatives(n: BoardNode): BoardNode[] {
		const series = this.seriesOf(this.titles(n));
		return series ? this.plan.inOrder([...this.plan.nodes.values()].filter((m) => m.area === n.area && this.seriesOf(this.titles(m))?.id === series.id).map((m) => m.id)) : [];
	}
	/** What a stack's card shows. Null once it isn't one any more. */
	stack(id: string): { name: string; cards: EntryCard[] } | null {
		const n = this.plan.nodes.get(id);
		return n && this.stacked(n) ? { name: n.name ?? "", cards: this.titles(n) } : null;
	}
	renameStack(id: string, name: string) {
		const n = this.plan.nodes.get(id);
		if (!n || !name.trim() || name.trim() === n.name) return;
		this.commit();
		n.name = name.trim();
		this.room(new Set([id]));
	}
	/** Ticks one of a stack's titles off, or back on. */
	tickTitle(card: EntryCard) {
		void this.setStatus(card, stageOf(card.status) === "done" ? "in_progress" : "completed");
	}
	openTitle(card: EntryCard) {
		const n = this.findWork(card.workId);
		if (n) this.open(n, card);
	}
	takeApart(id: string) {
		this.closePop();
		this.commit();
		const was = this.node(id);
		const from = { x: was.x, y: was.y, w: this.layout.width(was) };
		const made = this.plan.unstack(id, newId);
		for (const n of made) this.arrivals.set(n.id, from);
		this.sync(); // so each one's words are measured
		this.layout.column([id, ...made.map((n) => n.id)]);
		this.select([id, ...made.map((n) => n.id)]);
		this.room(new Set([id]));
		this.say("Stack taken apart");
	}
	/** Parts a stack before its title number `at`, with a spot in the middle for something else. */
	splitStack(id: string, at: number) {
		this.closePop();
		this.commit();
		const was = this.node(id);
		const from = { x: was.x, y: was.y, w: this.layout.width(was) };
		const made = this.plan.split(id, at, newId);
		for (const n of made) this.arrivals.set(n.id, from);
		this.sync();
		this.layout.column([id, ...made.map((n) => n.id)]);
		this.select([made[0].id]);
		this.room(new Set([id]));
		this.openPicker(made[0]);
	}
	takeOff(id: string) {
		this.closePop();
		this.remove([id]);
	}
	/** Whether an empty spot is what keeps two halves of a stack apart. */
	keepsApart = (id: string) => this.plan.halves(id) !== null;
	rejoin(id: string) {
		const parts = this.plan.halves(id);
		this.closePop();
		if (!parts) return;
		this.commit();
		const [a, b] = parts;
		const closeUp = this.layout.closing([a.id, id, b.id]);
		this.plan.remove([id]);
		this.plan.stack([a.id, b.id], a.id, [...titlesOf(a), ...titlesOf(b)], a.name!);
		this.select([a.id]);
		this.sync();
		closeUp();
		this.layout.hug(a.area ?? false);
		this.room(new Set([a.id]));
		this.focus();
	}
	private openStack = (id: string, fresh = false) => this.showPop({ kind: "stack", id, fresh }, this.beside([id]));
	/** Something done outside the board, like stacking in Saved: ⌘Z takes it back in turn. */
	did(text: string, undo: () => void) {
		this.unsay();
		this.past.push(undo);
		this.future.length = 0;
		this.report();
		this.say(text);
	}

	/** An area around what's selected. */
	private wrap = () => {
		const l = this.layout;
		const q = around([...[...this.sel].map((id) => l.box(this.node(id))), ...[...this.bitSel].map((id) => l.bitBox(this.plan.bits.get(id)!))]);
		this.commit();
		const b = this.addArea({ l: q.l - 20, t: q.t - 14, r: q.r + 20, b: q.b + 10 });
		this.select([]);
		this.sync();
		this.write(b.id, true);
	};
	private addBit(b: Pick<BoardBit, "kind" | "x" | "y" | "w" | "h"> & Partial<BoardBit>): BoardBit {
		const bit: BoardBit = { id: newId(), text: "", size: null, nameX: null, nameY: null, nameW: null, points: null, ...b };
		this.plan.bits.set(bit.id, bit);
		return bit;
	}
	/** New words come out readable however far out you are. After that they're part of the board, like everything else. */
	private sizeHere = (kind: BoardBit["kind"]) => (this.cam.k < 0.95 ? Math.round(Math.min(72, textSize({ kind, size: null }) / this.cam.k)) : null);
	private addArea(q: Rect): BoardBit {
		const b = this.addBit({ kind: "area", x: q.l, y: q.t, w: q.r - q.l, h: q.b - q.t, size: this.sizeHere("area") });
		this.layout.belong();
		this.layout.hug();
		return b;
	}

	tidy = () => {
		if (!this.plan.nodes.size) return;
		this.closePop();
		this.select([]);
		this.commit();
		if (this.hideDone) this.hidWhileTidy = true;
		this.layout.tidy();
		this.sync();
		this.fit();
	};

	/** Finished titles stay in the plan; this only puts them out of sight. */
	toggleDone = () => {
		this.hideDone = !this.hideDone;
		localStorage.setItem(HIDE_KEY, this.hideDone ? "1" : "");
		this.select([...this.sel].filter((id) => this.shown(this.node(id))));
		this.closePop();
		if (!this.hideDone && this.hidWhileTidy) {
			this.hidWhileTidy = false;
			this.layout.tidy(); // they come back to a board that was lined up without them
		}
		this.room();
		this.fit();
	};

	/** The dice: lands on something you could start. */
	roll = async () => {
		const next = this.layout.visible().filter((n) => n.entryId && this.state(n) === "next");
		if (!next.length) return this.hooks.say("Nothing on your plan is ready to start.");
		if (this.rolling) return;
		this.rolling = true;
		this.select([]);
		this.closePop();
		this.fit();
		const pick = next[Math.floor(Math.random() * next.length)]!;
		if (next.length > 1 && !this.still) {
			let last: BoardNode | null = null;
			for (let i = 0, wait = 70; i < 11; i++, wait *= 1.2) {
				const others = next.filter((n) => n !== last);
				const n: BoardNode = i === 10 ? pick : others[Math.floor(Math.random() * others.length)]!;
				if (last) this.bodies.get(last.id)?.el.classList.remove("roll");
				const body = this.bodies.get(n.id);
				if (!body) break;
				body.el.classList.add("roll");
				body.vs += 0.9;
				this.wake();
				last = n;
				await new Promise((r) => setTimeout(r, wait));
			}
			if (last) this.bodies.get(last.id)?.el.classList.remove("roll");
		}
		this.rolling = false;
		const body = this.bodies.get(pick.id);
		if (!body) return;
		body.vs += 3;
		this.select([pick.id]);
		this.openMenu();
	};

	// --- the screen ----------------------------------------------------------------------------

	/** Brings the elements up to date with the plan, and saves. */
	private sync() {
		for (const [id, b] of this.bodies) {
			if (this.plan.nodes.has(id)) continue;
			b.el.classList.add("out");
			setTimeout(() => b.el.remove(), 200);
			this.bodies.delete(id);
		}
		for (const n of this.plan.nodes.values()) this.syncNode(n);
		for (const [key, w] of this.wires) {
			if (this.plan.lines.has(key)) continue;
			if (!w.quiet) this.scraps.push({ pts: w.pts, t: 0, alpha: w.alpha });
			w.label?.remove();
			this.wires.delete(key);
		}
		for (const [key, l] of this.plan.lines) {
			let w = this.wires.get(key);
			if (!w) {
				w = { ox: 0, oy: 0, vx: 0, vy: 0, mid: null, grow: 0, alpha: 0, amp: 0, phase: Math.random() * 6, pts: [], label: null, hidden: false, target: false, near: false, quiet: false, ends: "" };
				this.wires.set(key, w);
			}
			if (!l.words) {
				w.label?.remove();
				w.label = null;
			} else {
				if (!w.label) {
					w.label = div("bd-line-words");
					w.label.dataset.line = key;
					this.parts.layer.append(w.label);
				}
				w.label.textContent = l.words;
			}
		}
		if (this.hot && !this.plan.lines.has(this.hot.key)) this.cool();
		if (this.lineSel && !this.plan.lines.has(this.lineSel)) this.lineSel = null;
		this.markSides();
		this.syncBits();
		this.placeJoiner();
		this.report();
		this.keep();
		this.wake();
	}
	/** sync, then make room for what changed, then sync what moved. The first one measures the words. */
	private room(fixed?: ReadonlySet<string>) {
		this.sync();
		this.layout.makeRoom(fixed);
		this.layout.hug();
		this.sync();
	}
	private report() {
		const nodes = [...this.plan.nodes.values()];
		this.hooks.status({
			tool: this.tool,
			canUndo: this.past.length > 0,
			canRedo: this.future.length > 0,
			finished: nodes.filter((n) => this.stage(n) === "done").length,
			hideDone: this.hideDone,
			empty: !this.layout.visible().length && !this.plan.bits.size,
			placed: this.placed(),
		});
	}

	private syncNode(n: BoardNode) {
		let b = this.bodies.get(n.id);
		if (!b) {
			const el = div("bd-node");
			el.dataset.id = n.id;
			const from = this.arrivals.get(n.id);
			this.arrivals.delete(n.id);
			const [x, y] = from ? [from.x, from.y] : [n.x, n.y];
			b = { el, cover: el, words: null, dots: { in: el, out: el, left: el, right: el }, x, y, vx: 0, vy: 0, w: from?.w ?? this.layout.width(n) * 0.55, vw: 0, scale: 1, vs: 0, tilt: 0, wordsHeight: 0, grow: 0, key: "", sized: 0, held: 0, holdUntil: 0, lingerUntil: 0, born: this.clock };
			this.bodies.set(n.id, b);
			this.parts.layer.append(el);
		}
		const card = this.card(n);
		const state = this.state(n);
		b.el.className = ["bd-node", state, card ? "" : "slot", this.sel.has(n.id) ? "sel" : "", b.held ? "held" : "", this.shown(n) ? "" : "gone"].filter(Boolean).join(" ");
		const wired = this.layout.parents(n.id).length > 0;
		const behind = this.behind(n);
		const left = this.titles(n).filter((c) => stageOf(c.status) !== "done");
		const key = JSON.stringify([state, n.idea, wired, card && [card.entryId, card.title, card.thumb, card.reason], this.stacked(n) && [n.name, left.length, behind.map((c) => c.thumb ?? c.title)]]);
		if (key === b.key) return;
		b.key = key;
		b.sized = 0;
		b.cover = div("bd-cover");
		b.cover.setAttribute("role", "button");
		b.cover.tabIndex = 0;
		b.cover.setAttribute("aria-label", this.title(n));
		b.words = null;
		if (card) {
			b.cover.append(coverFace(card));
			if (this.stacked(n)) pileUp(b.cover, behind, left.length);
			b.cover.dataset.vt = "cv-" + card.workId;
			b.words = div("bd-words");
			b.words.style.width = WORDS[state] + "px";
			const strong = document.createElement("strong");
			strong.textContent = this.title(n);
			b.words.append(strong);
			const several = this.stacked(n) && countTitles((left.length ? left : this.titles(n)).map((c) => c.kind));
			const reason = several ? null : card.reason;
			const under = several && state !== "now" ? several : reason || (state === "now" ? (DOING[card.kind] ?? "Reading now") : state === "next" ? kindYear(card.kind, card.year) : "");
			if (under) {
				const span = document.createElement("span");
				span.textContent = under;
				if (reason) span.className = "why";
				b.words.append(span);
			}
		} else {
			const text = document.createElement(n.idea ? "em" : "i");
			text.textContent = n.idea || "+";
			b.cover.append(text);
		}
		for (const p of PORTS) {
			b.dots[p] = div("bd-dot " + p);
			b.dots[p].innerHTML = PLUS;
			b.dots[p].dataset.port = p;
		}
		b.dots.in.classList.toggle("wired", wired);
		b.el.replaceChildren(b.cover, ...(b.words ? [b.words] : []), ...PORTS.map((p) => b.dots[p]));
		b.wordsHeight = b.words?.offsetHeight ?? 0;
	}
	/** A side's dot stays in sight while a line uses it. Lines swap sides as covers pass each other. */
	private markSides() {
		const used = new Set<string>();
		for (const l of this.plan.lines.values()) {
			const [a, b] = [this.node(l.a), this.node(l.b)];
			if (!l.side || !this.shown(a) || !this.shown(b)) continue;
			const [from, to] = this.layout.facing(a, b);
			used.add(l.a + from).add(l.b + to);
		}
		for (const [id, b] of this.bodies) for (const side of ["left", "right"] as const) b.dots[side].classList.toggle("wired", used.has(id + side));
	}

	private syncBits() {
		for (const [id, q] of this.bitBodies) {
			if (this.plan.bits.has(id)) continue;
			q.el?.remove();
			q.box?.remove();
			this.bitBodies.delete(id);
		}
		for (const b of this.plan.bits.values()) {
			let q = this.bitBodies.get(b.id);
			if (!q) this.bitBodies.set(b.id, (q = this.makeBit(b)));
			if (!q.el || !q.says) continue;
			const on = this.bitSel.has(b.id);
			const live = this.press?.moved && (this.press.id === b.id || this.press.bits.has(b.id));
			if (q.box) {
				q.box.className = "bd-area" + (on ? " sel" : "") + (live ? " live" : "") + (this.press?.over === b.id ? " over" : "");
				Object.assign(q.box.style, { left: b.x + "px", top: b.y + "px", width: b.w + "px", height: b.h + "px" });
			}
			const size = textSize(b);
			const wide = q.box ? (b.nameW ?? Math.max(b.w!, NAME_LEAST)) : b.w;
			const writing = this.editing === b.id;
			q.el.className = "bd-text" + (q.box ? " name" : "") + (size >= 24 ? " big" : "") + (on ? " sel" : "") + (live ? " live" : "") + (writing ? " writing" : "") + (q.box && !b.text && !writing ? " none" : "");
			const key = `${size}|${wide}|${b.nameW === null}|${b.text}`;
			if (!writing && key !== q.key) {
				q.key = key;
				q.says.textContent = b.text || (q.box ? "No name" : "");
				// An area's name fits its words until you give it a width of its own.
				const fits = q.box && b.nameW === null;
				Object.assign(q.el.style, { fontSize: size + "px", width: wide === null || fits ? "" : wide + "px", maxWidth: fits ? wide + "px" : wide === null ? "" : "none" });
				q.w = q.el.offsetWidth;
				q.h = q.el.offsetHeight;
			}
			const at = q.box ? this.layout.nameBox(b) : { l: b.x, t: b.y };
			q.el.style.transform = `translate(${at.l}px,${at.t}px)`;
		}
	}
	private makeBit(b: BoardBit): BitBody {
		const q: BitBody = { box: null, el: null, says: null, key: "", w: 0, h: 0 };
		if (b.kind === "pen") return q;
		if (b.kind === "area") {
			q.box = div("bd-area");
			q.box.append(div("bd-move"), div("bd-grip"));
			q.box.dataset.bit = b.id;
		}
		q.el = div("bd-text");
		q.el.dataset.bit = b.id;
		q.says = div("bd-says");
		q.el.append(q.says, div("bd-wide"), div("bd-size"));
		this.parts.layer.append(...(q.box ? [q.box] : []), q.el);
		return q;
	}

	/** Type straight onto the board. ↩ or a click elsewhere finishes. */
	private write(id: string, fresh = false) {
		const b = this.plan.bits.get(id)!;
		const q = this.bitBodies.get(id)!;
		const el = q.says!;
		this.closePop();
		this.select([], [id]);
		this.editing = id;
		this.syncBits();
		el.classList.add("bd-edit");
		el.dataset.hint = b.kind === "area" ? "Name this area" : "Write something";
		el.textContent = b.text;
		el.contentEditable = "plaintext-only";
		el.focus({ preventScroll: true });
		getSelection()?.selectAllChildren(el);
		const top = b.kind === "area" ? this.layout.nameBox(b).t : b.y;
		const hidden = 12 - this.screen(b.x, top)[1];
		if (hidden > 0) this.flyTo({ ...this.cam, y: this.cam.y - hidden / this.cam.k });
		// A name sitting on its area grows upwards as you type.
		el.oninput = () => {
			q.h = q.el!.offsetHeight;
			this.syncBits();
		};
		el.onkeydown = (e) => {
			e.stopPropagation();
			if (e.key !== "Escape" && (e.key !== "Enter" || e.shiftKey || e.isComposing)) return;
			e.preventDefault();
			this.focus();
		};
		el.onblur = () => {
			el.onblur = el.onkeydown = el.oninput = null;
			el.contentEditable = "false";
			el.classList.remove("bd-edit");
			this.editing = null;
			q.key = "";
			const text = el.innerText.trim();
			const now = this.plan.bits.get(id);
			if (now && !text && now.kind === "text") {
				if (fresh) this.uncommit();
				else {
					this.commit();
					this.plan.bits.delete(id);
				}
			} else if (now && text !== now.text) {
				if (!fresh) this.commit();
				now.text = text;
			}
			this.bitSel.clear();
			this.sync();
		};
	}

	/** Several selected: an open spot shows where they'd come together. One selected: the way to it lights up. */
	private placeJoiner() {
		this.joiner?.el.remove();
		this.joiner = null;
		const ids = [...this.sel].filter((id) => this.plan.nodes.has(id));
		this.route = new Set(ids);
		if (ids.length === 1) for (const id of this.plan.reach(ids[0]!, (i) => this.layout.parents(i).filter((p) => this.stage(this.node(p)) !== "done"))) this.route.add(id);
		const ends = this.plan.tips(ids);
		if (ends.length < 2 || this.press) return;
		const at = this.layout.meet(ends);
		const el = this.spotElement("joiner");
		el.style.transform = `translate(${at.x}px,${at.y}px)`;
		const button = el.firstElementChild as HTMLElement;
		button.innerHTML = "<em>Join here</em>";
		button.setAttribute("role", "button");
		button.tabIndex = 0;
		button.onclick = () => this.addAfter(ends);
		button.onkeydown = (e) => {
			if (e.key !== "Enter") return;
			e.preventDefault();
			e.stopPropagation();
			this.addAfter(ends);
		};
		this.joiner = { ...at, ids: ends, el };
	}
	/** An empty spot that isn't in the plan: where a line or a title would land. */
	private spotElement(kind: "ghost" | "joiner") {
		const el = div("bd-node slot " + kind);
		el.innerHTML = '<div class="bd-cover" style="left:-32px;top:-48px;width:64px;height:96px"><i>+</i></div>';
		this.parts.layer.append(el);
		return el;
	}

	private select(ids: Iterable<string>, bits: Iterable<string> = []) {
		this.sel = new Set(ids);
		this.bitSel = new Set(bits);
		if (this.sel.size || this.bitSel.size) this.lineSel = null;
		this.marks();
	}
	private marks() {
		for (const [id, b] of this.bodies) {
			b.el.classList.toggle("sel", this.sel.has(id));
			b.el.classList.toggle("held", b.held > 0);
		}
		this.syncBits();
		this.placeJoiner();
		this.wake();
	}
	private focus = () => this.parts.stage.focus({ preventScroll: true });

	// --- every frame: springs, then lines ----------------------------------------------------------

	private wake(seconds = 1.6) {
		this.awakeUntil = Math.max(this.awakeUntil, this.clock + seconds);
		if (this.raf) return;
		this.last = 0;
		this.raf = requestAnimationFrame(this.frame);
	}

	private frame = (now: number) => {
		const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0.016;
		this.last = now;
		this.clock += dt;
		this.fly(dt);
		if (this.press?.moved && (this.press.kind === "node" || this.press.kind === "bit")) this.panAtEdge(dt);
		// Springs are stepped finely, so a slow frame doesn't throw anything across the board.
		const steps = Math.max(1, Math.ceil(dt * 120));
		const h = dt / steps;
		for (const n of this.plan.nodes.values()) this.moveBody(n, this.bodies.get(n.id)!, dt, steps, h);
		const p = this.pull;
		if (p && this.still) [p.x, p.y] = [p.tx, p.ty];
		else if (p)
			for (let i = 0; i < steps; i++) {
				[p.x, p.vx] = spring(p.x, p.vx, p.tx, 900, 46, h);
				[p.y, p.vy] = spring(p.y, p.vy, p.ty, 900, 46, h);
			}
		const { layer } = this.parts;
		if (this.cam.k !== this.seenZoom) {
			this.seenZoom = this.cam.k;
			const f = clamp((0.74 - this.cam.k) / 0.18, 0, 1);
			this.far = f * f * (3 - 2 * f);
			layer.style.setProperty("--far", this.far.toFixed(3));
			layer.style.setProperty("--inv", clamp(1 / this.cam.k, 1, 4.5).toFixed(3));
			layer.style.setProperty("--words", this.wordScale().toFixed(3));
		}
		layer.style.transform = `translate(${this.W / 2 - this.cam.x * this.cam.k}px,${this.H / 2 - this.cam.y * this.cam.k}px) scale(${this.cam.k})`;
		this.draw(dt, steps, h);
		this.placePop();
		const swaying = !this.still && this.clock - this.touched < SWAY_FOR && document.hasFocus() && [...this.plan.lines.values()].some((l) => this.flows(l));
		const busy = this.awakeUntil > this.clock || this.flight || this.press || this.pull || swaying;
		this.raf = busy && !document.hidden ? requestAnimationFrame(this.frame) : 0;
	};

	private moveBody(n: BoardNode, b: Body, dt: number, steps: number, h: number) {
		const width = this.layout.width(n);
		if (this.still) Object.assign(b, { x: n.x, y: n.y, w: width, scale: 1, tilt: 0 });
		else {
			const [k, c] = b.held === 1 ? [1100, 58] : b.held ? [420, 34] : [190, 23];
			for (let i = 0; i < steps; i++) {
				[b.x, b.vx] = spring(b.x, b.vx, n.x, k, c, h);
				[b.y, b.vy] = spring(b.y, b.vy, n.y, k, c, h);
				[b.w, b.vw] = spring(b.w, b.vw, width, 210, 21, h);
				[b.scale, b.vs] = spring(b.scale, b.vs, b.held === 1 ? 1.07 : 1, 380, 24, h);
			}
			b.tilt += ((b.held ? clamp(b.vx * 0.009, -9, 9) : 0) - b.tilt) * Math.min(1, dt * 14);
		}
		const age = this.still ? 1 : clamp((this.clock - b.born) / 0.22, 0, 1);
		b.el.style.transform = `translate(${b.x.toFixed(2)}px,${b.y.toFixed(2)}px) rotate(${b.tilt.toFixed(2)}deg) scale(${b.scale.toFixed(3)})`;
		b.el.style.opacity = age < 1 ? String(age) : "";
		const w = round(b.w);
		if (w === b.sized) return;
		b.sized = w;
		const tall = w * this.layout.shape(n);
		Object.assign(b.cover.style, { width: w + "px", height: tall + "px", left: -w / 2 + "px", top: -tall / 2 + "px", borderRadius: Math.max(3, w * 0.04) + "px" });
		// Far out the words go, and the cover takes their room.
		b.grow = b.words ? round(Math.min(0.26, (b.wordsHeight + 8) / tall) * 100) / 100 : 0;
		b.cover.style.setProperty("--grow", String(b.grow));
		if (b.words) b.words.style.top = tall / 2 + 8 + "px";
		for (const side of PORTS) {
			const [x, y] = this.layout.port(n, side, { x: 0, y: 0, w });
			Object.assign(b.dots[side].style, { left: x + "px", top: y + "px" });
			if (!isSide(side)) continue;
			b.dots[side].style.setProperty("--dx", (AWAY[side][0] * w * b.grow) / 2 + "px");
			b.dots[side].style.setProperty("--dy", (tall * b.grow) / 2 + "px");
		}
	}

	/** Where a line meets a cover just now. A side follows the cover out as it grows. */
	private live = (id: string, side: Port): Point => {
		const [n, b] = [this.node(id), this.bodies.get(id)!];
		const [x, y] = this.layout.port(n, side, b);
		const grown = isSide(side) ? Math.max(0, this.far * 2 - 1) * b.grow * (b.w / 2) : 0;
		return [x + AWAY[side][0] * grown, y + grown * this.layout.shape(n)];
	};
	/** Out of something you've started or finished, into something you haven't. */
	private flows = (l: { a: string; b: string; side: boolean }) => !l.side && this.stage(this.node(l.a)) !== "plan" && this.stage(this.node(l.b)) === "plan";
	private rgba = (alpha: number) => `rgba(${this.ink.join()},${clamp(alpha, 0, 1).toFixed(3)})`;
	private readInk = () => {
		const style = getComputedStyle(document.documentElement);
		const token = (name: string) => style.getPropertyValue(name).trim();
		this.ink = [1, 3, 5].map((i) => parseInt(token("--color-accent").slice(i, i + 2), 16));
		this.paper = token("--color-win");
		this.chalk = token("--color-text");
	};

	/**
	 * A faint grid under everything, so an empty board still reads as a place and moving around it shows. Its squares
	 * keep to a large size on screen: zooming out, every other line fades and the rest carry on. Nothing snaps to it.
	 */
	private drawGrid(dpr: number, w: number, tall: number) {
		const { ctx, cam } = this;
		let step = GRID;
		while (step * cam.k < GRID_LEAST) step *= 2;
		while (step * cam.k >= GRID_LEAST * 2) step /= 2;
		const size = step * cam.k * dpr;
		const between = clamp((step * cam.k - GRID_LEAST) / (GRID_LEAST * 0.4), 0, 1);
		const thick = Math.max(1, Math.round(dpr));
		ctx.fillStyle = this.chalk;
		for (const [at, long, across] of [[w / 2 - cam.x * cam.k * dpr, w, true], [tall / 2 - cam.y * cam.k * dpr, tall, false]] as const)
			for (let i = Math.ceil(-at / size); at + i * size < long; i++) {
				ctx.globalAlpha = GRID_INK * (i % 2 ? between : 1);
				const p = Math.round(at + i * size);
				if (across) ctx.fillRect(p, 0, thick, tall);
				else ctx.fillRect(0, p, w, thick);
			}
		ctx.globalAlpha = 1;
	}

	private draw(dt: number, steps: number, h: number) {
		const { ctx, cam, W, H } = this;
		const { canvas } = this.parts;
		const dpr = devicePixelRatio || 1;
		const [w, tall] = [Math.round(W * dpr), Math.round(H * dpr)];
		if (canvas.width !== w || canvas.height !== tall) Object.assign(canvas, { width: w, height: tall });
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, w, tall);
		this.drawGrid(dpr, w, tall);
		ctx.setTransform(dpr * cam.k, 0, 0, dpr * cam.k, dpr * (W / 2 - cam.x * cam.k), dpr * (H / 2 - cam.y * cam.k));
		ctx.lineCap = ctx.lineJoin = "round";
		const thin = 1.4 / Math.min(1, cam.k);
		this.drawStrokes();
		for (const key of this.plan.lines.keys()) this.drawWire(key, thin, dt, steps, h);
		this.drawPulses(dt, thin);
		// A cut line falls apart from the middle.
		this.scraps = this.scraps.filter((s) => {
			s.t += dt / 0.3;
			if (s.t >= 1 || this.still || s.pts.length < 2) return false;
			const gap = 0.5 * s.t ** 0.6;
			ctx.lineWidth = thin;
			ctx.strokeStyle = this.rgba(s.alpha * (1 - s.t));
			strand(ctx, s.pts, 4 + s.t * 12, s.t * 5, 1, 0, 0.5 - gap);
			strand(ctx, s.pts, 4 + s.t * 12, s.t * 5, 1, 0.5 + gap, 1);
			return true;
		});
		ctx.lineWidth = thin * 0.7;
		ctx.strokeStyle = this.rgba(0.55);
		for (const [x1, y1, x2, y2] of this.guides) {
			ctx.beginPath();
			ctx.moveTo(x1, y1);
			ctx.lineTo(x2, y2);
			ctx.stroke();
		}
		// Lines that aren't there yet: in your hand, on offer, or to where several would join.
		const loose: [id: string, side: Port, end: Point, alpha: number][] = [];
		const { pull, offer, offerAt, joiner } = this;
		if (pull) for (const id of pull.from) loose.push([id, pull.side, [pull.x, pull.y], 0.95]);
		if (offer?.type === "after" && offerAt) loose.push([offer.id, "out", offerAt, 0.8]);
		if (offer?.type === "beside" && offerAt) loose.push([offer.id, offer.side, offerAt, 0.8]);
		if (joiner && !pull && !this.press) for (const id of joiner.ids) if (this.plan.nodes.has(id)) loose.push([id, "out", [joiner.x, joiner.y - 59], 0.6]);
		for (const [id, side, end, alpha] of loose) {
			const start = this.live(id, side);
			const [dx, dy] = AWAY[side];
			const pts = curve(start, end, 0, 0, [dx, dy], [-dx, -dy]);
			if (isSide(side)) {
				this.thread(pts, thin * 1.2, alpha);
				continue;
			}
			ctx.lineWidth = thin * 1.15;
			ctx.strokeStyle = this.rgba(alpha);
			strand(ctx, pts, 3.5, this.clock * 2.4, 1);
			ctx.lineWidth = thin * 0.85;
			ctx.strokeStyle = this.rgba(alpha * 0.5);
			strand(ctx, pts, 4, this.clock * 1.7 + 1, -1);
		}
	}

	/** The line between two that go together: one dotted thread. */
	private thread(pts: Point[], width: number, alpha: number, to = 1) {
		const { ctx } = this;
		ctx.lineWidth = width * 1.35;
		ctx.strokeStyle = this.rgba(alpha);
		ctx.setLineDash([0.1, width * 3.6]);
		strand(ctx, pts, 0, 0, 1, 0, to);
		ctx.setLineDash([]);
	}

	private drawStrokes() {
		const { ctx } = this;
		const width = Math.max(2.4, 1.9 / this.cam.k);
		for (const b of this.plan.bits.values()) {
			if (b.kind !== "pen") continue;
			const on = this.bitSel.has(b.id);
			ctx.globalAlpha = on ? 1 : 0.78;
			ctx.strokeStyle = on ? this.rgba(1) : this.chalk;
			ctx.lineWidth = on ? width * 1.25 : width;
			stroke(ctx, b.points ?? [], b.x, b.y);
		}
		if (this.press?.kind === "tool" && this.tool === "pen" && this.press.pts.length > 1) {
			ctx.globalAlpha = 0.9;
			ctx.strokeStyle = this.chalk;
			ctx.lineWidth = width;
			stroke(ctx, this.press.pts);
		}
		ctx.globalAlpha = 1;
	}

	/** The dots a line runs between. */
	private ends(key: string): [Port, Port] {
		const l = this.plan.lines.get(key)!;
		return l.side ? this.layout.facing(this.node(l.a), this.node(l.b)) : ["out", "in"];
	}
	private drawWire(key: string, thin: number, dt: number, steps: number, h: number) {
		const { ctx } = this;
		const l = this.plan.lines.get(key)!;
		const w = this.wires.get(key);
		if (!w) return;
		const [a, b] = [this.node(l.a), this.node(l.b)];
		w.hidden = !this.shown(a) || !this.shown(b);
		if (this.pull?.line === key) {
			w.pts = [];
			if (w.label) w.label.style.opacity = "0";
			return;
		}
		const [from, to] = this.ends(key);
		const [p, q] = [this.live(l.a, from), this.live(l.b, to)];
		if (l.side && w.ends !== from + to) {
			w.ends = from + to;
			this.markSides();
		}
		const mid: Point = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
		const hot = this.hot?.key === key;
		if (!this.still && w.mid) {
			// The middle lags behind the ends, then swings back.
			w.ox = clamp(w.ox - (mid[0] - w.mid[0]) * 0.55, -70, 70);
			w.oy = clamp(w.oy - (mid[1] - w.mid[1]) * 0.55, -70, 70);
			for (let i = 0; i < steps; i++) {
				[w.ox, w.vx] = spring(w.ox, w.vx, 0, 230, hot ? 30 : 10, h);
				[w.oy, w.vy] = spring(w.oy, w.vy, 0, 230, hot ? 30 : 10, h);
			}
		}
		w.mid = mid;
		w.pts = curve(p, q, w.ox, w.oy, AWAY[from], AWAY[to]);
		const flows = this.flows(l);
		const picked = this.lineSel === key || hot;
		const lit = picked || this.sel.has(l.a) || this.sel.has(l.b) || (this.route.has(l.a) && this.route.has(l.b)) || w.target;
		const ease = Math.min(1, dt * 7);
		w.alpha += ((w.hidden ? 0 : lit || flows ? 0.95 : 0.48) - w.alpha) * ease;
		w.amp += ((flows ? 5 : lit ? 4 : 2.6) - w.amp) * ease;
		w.grow = this.still ? 1 : Math.min(1, w.grow + dt / 0.34);
		const amp = w.amp + Math.min(7, Math.hypot(w.vx, w.vy) * 0.02);
		const phase = w.phase + (this.still || !flows ? 0 : this.clock * 0.95);
		const grown = 1 - (1 - w.grow) ** 3;
		if (l.side) this.thread(w.pts, thin * (w.target ? 1.9 : 1.1), w.alpha * 1.25, grown);
		else {
			ctx.lineWidth = thin * (w.target ? 1.9 : 1);
			ctx.strokeStyle = this.rgba(w.alpha);
			strand(ctx, w.pts, amp, phase, 1, 0, grown);
			ctx.lineWidth = thin * 0.85;
			ctx.strokeStyle = this.rgba(w.alpha * 0.5);
			strand(ctx, w.pts, amp * 1.15, phase * 0.7 + 1.1, -1, 0, grown);
		}
		if (w.label) {
			const [x, y] = w.pts[Math.round(SEG * 0.55)]!;
			w.label.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
			w.label.style.opacity = w.hidden ? "0" : "1";
			w.label.style.pointerEvents = w.hidden ? "none" : "";
		}
		if (!picked || this.pull || w.hidden) return;
		// The two ends you can take hold of. The nearer one is the one that would come away.
		const end = hot ? this.hot!.end : null;
		if (end) {
			ctx.lineWidth = thin * 2.3;
			ctx.strokeStyle = this.rgba(1);
			strand(ctx, w.pts, l.side ? 0 : amp, phase, 1, end === "b" ? 0.5 : 0, end === "b" ? 1 : 0.5);
		}
		const scale = Math.min(1, this.cam.k);
		for (const [side, at] of [["a", 0.17], ["b", 0.83]] as const) {
			const [x, y] = w.pts[Math.round(SEG * at)]!;
			ctx.beginPath();
			ctx.arc(x, y, (side === end ? 6.5 : 4.5) / scale, 0, 7);
			ctx.fillStyle = this.rgba(1);
			ctx.fill();
			ctx.lineWidth = 2 / scale;
			ctx.strokeStyle = this.paper;
			ctx.stroke();
		}
	}

	/** Finishing something runs down its lines. */
	private drawPulses(dt: number, thin: number) {
		const { ctx } = this;
		this.pulses = this.pulses.filter((p) => {
			p.t += dt / 0.62;
			const pts = this.wires.get(p.key)?.pts;
			if (p.t >= 1 || !pts?.length || this.still) return false;
			const t = p.t * p.t * (3 - 2 * p.t);
			const i = Math.floor(t * SEG);
			const f = t * SEG - i;
			const [u, v] = [pts[i]!, pts[Math.min(SEG, i + 1)]!];
			const [x, y] = [u[0] + (v[0] - u[0]) * f, u[1] + (v[1] - u[1]) * f];
			ctx.lineWidth = thin * 2.1;
			ctx.strokeStyle = this.rgba(1);
			strand(ctx, pts, 1, 0, 1, Math.max(0, t - 0.24), t);
			const glow = ctx.createRadialGradient(x, y, 0, x, y, 15);
			glow.addColorStop(0, this.rgba(0.9));
			glow.addColorStop(0.25, this.rgba(0.45));
			glow.addColorStop(1, this.rgba(0));
			ctx.fillStyle = glow;
			ctx.beginPath();
			ctx.arc(x, y, 15, 0, 7);
			ctx.fill();
			return true;
		});
	}

	// --- the camera ------------------------------------------------------------------------------

	private world = (x: number, y: number): Point => [(x - this.W / 2) / this.cam.k + this.cam.x, (y - this.H / 2) / this.cam.k + this.cam.y];
	private screen = (x: number, y: number): Point => [(x - this.cam.x) * this.cam.k + this.W / 2, (y - this.cam.y) * this.cam.k + this.H / 2];
	private local = (e: { clientX: number; clientY: number }): Point => {
		const r = this.parts.stage.getBoundingClientRect();
		return [e.clientX - r.left, e.clientY - r.top];
	};
	/** Dots and the words on lines grow a little as you go further out. */
	private wordScale = () => clamp(0.86 / this.cam.k, 1, 1.7);

	private flyTo(to: Camera) {
		this.flight = { from: { ...this.cam }, to, t: 0 };
		this.wake();
	}
	private fly(dt: number) {
		const f = this.flight;
		if (!f) return;
		f.t = this.still ? 1 : Math.min(1, f.t + dt / 0.46);
		const t = 1 - (1 - f.t) ** 3.2;
		this.cam = { x: f.from.x + (f.to.x - f.from.x) * t, y: f.from.y + (f.to.y - f.from.y) * t, k: Math.exp(Math.log(f.from.k) + (Math.log(f.to.k) - Math.log(f.from.k)) * t) };
		if (f.t >= 1) this.flight = null;
	}
	zoom(factor: number, x = this.W / 2, y = this.H / 2, smooth = true) {
		const k = clamp(this.cam.k * factor, 0.15, 2.2);
		const [wx, wy] = this.world(x, y);
		const to = { k, x: wx - (x - this.W / 2) / k, y: wy - (y - this.H / 2) / k };
		if (smooth) return this.flyTo(to);
		this.flight = null;
		this.cam = to;
		this.wake(0.2);
	}
	/** The camera that shows a box whole, above the bar of tools. */
	private frameOn(q: Rect): Camera {
		const k = clamp(Math.min((this.W - 60) / (q.r - q.l), (this.H - 92) / (q.b - q.t)), 0.15, 1.12);
		return { x: (q.l + q.r) / 2, y: (q.t + q.b) / 2 + 20 / k, k };
	}
	/** Everything at once. */
	fit = (now = false) => {
		const boxes = [
			...this.layout.visible().map(this.layout.box, this.layout),
			...[...this.plan.bits.values()].map((b) => this.layout.bitBox(b)),
			...this.plan.areas().map((a) => this.layout.nameBox(a)),
		];
		const to = boxes.length ? this.frameOn(around(boxes)) : { x: 0, y: 0, k: 1 };
		if (now) this.cam = to;
		else this.flyTo(to);
	};
	private reveal(n: { x: number; y: number }, right = 350) {
		const [x, y] = this.screen(n.x, n.y);
		const dx = x < 170 ? x - 170 : x > this.W - right ? x - this.W + right : 0;
		const dy = y < 130 ? y - 130 : y > this.H - 160 ? y - this.H + 160 : 0;
		if (dx || dy) this.flyTo({ x: this.cam.x + dx / this.cam.k, y: this.cam.y + dy / this.cam.k, k: this.cam.k });
	}
	private panAtEdge(dt: number) {
		const [x, y] = this.press!.at;
		const edge = 46;
		if (y > this.H) return; // over Saved
		const dx = x < edge ? -1 : x > this.W - edge ? 1 : 0;
		const dy = y < edge ? -1 : 0;
		if (!dx && !dy) return;
		this.cam.x += (dx * 620 * dt) / this.cam.k;
		this.cam.y += (dy * 620 * dt) / this.cam.k;
		this.carry();
	}

	// --- what's under a point ------------------------------------------------------------------------

	private nodeAt(x: number, y: number, ok: (n: BoardNode) => boolean, within: number): string | null {
		let best: { id: string; d: number } | null = null;
		for (const n of this.layout.visible()) {
			if (!ok(n)) continue;
			const b = this.layout.box(n);
			const d = Math.hypot(Math.max(b.l + 14 - x, 0, x - b.r + 14), Math.max(b.t - y, 0, y - b.b));
			if (d < within && (!best || d < best.d)) best = { id: n.id, d };
		}
		return best?.id ?? null;
	}
	private wireAt(x: number, y: number, within: number): { key: string; t: number } | null {
		let best: { key: string; t: number; d: number } | null = null;
		for (const [key, w] of this.wires) {
			if (w.hidden) continue;
			w.pts.forEach((p, i) => {
				const d = Math.hypot(p[0] - x, p[1] - y);
				if (d < within && (!best || d < best.d)) best = { key, t: i / SEG, d };
			});
		}
		return best;
	}
	/** The line whose end sits in this cover's top dot: the nearest of them to the pointer. */
	private arriving(id: string, x: number, y: number): { key: string; t: number } | null {
		let best: { key: string; d: number } | null = null;
		for (const from of this.layout.parents(id)) {
			const key = lineKey({ a: from, b: id });
			for (const p of this.wires.get(key)?.pts.slice(20) ?? []) {
				const d = Math.hypot(p[0] - x, p[1] - y);
				if (!best || d < best.d) best = { key, d };
			}
		}
		return best && { key: best.key, t: 1 };
	}
	private drawingAt(x: number, y: number, within: number): string | null {
		let best: { id: string; d: number } | null = null;
		for (const b of this.plan.bits.values()) {
			if (b.kind !== "pen" || !b.points || x < b.x - within || y < b.y - within || x > b.x + b.w! + within || y > b.y + b.h! + within) continue;
			for (let i = 1; i < b.points.length; i++) {
				const [ax, ay] = [b.x + b.points[i - 1]![0], b.y + b.points[i - 1]![1]];
				const [dx, dy] = [b.x + b.points[i]![0] - ax, b.y + b.points[i]![1] - ay];
				const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
				const d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
				if (d < within && (!best || d < best.d)) best = { id: b.id, d };
			}
		}
		return best?.id ?? null;
	}

	/** The area whose edge is under a point: that's what you move it by. */
	private edgeAt(x: number, y: number, within: number): string | null {
		const on = (b: BoardBit) => {
			const [l, t, r, d] = [x - b.x, y - b.y, b.x + b.w! - x, b.y + b.h! - y];
			return Math.min(l, t, r, d) > -within && Math.min(Math.abs(l), Math.abs(t), Math.abs(r), Math.abs(d)) < within;
		};
		return this.plan.areas().filter(on).sort((a, b) => a.w! * a.h! - b.w! * b.h!)[0]?.id ?? null;
	}

	/** The cover something is held right on top of: letting go there stacks the two. */
	private stackAt(x: number, y: number, mine: ReadonlySet<string> = new Set()): Offer | null {
		const under = this.layout.visible().find((n) => {
			const w = this.layout.width(n);
			return !mine.has(n.id) && n.entryId && Math.abs(n.x - x) < w * 0.36 && Math.abs(n.y - y) < w * this.layout.shape(n) * 0.34;
		});
		return under ? { type: "stack", id: under.id } : null;
	}
	/** What a cover carried to (x, y) would do if you let go: fill a spot, slot into a line, follow something, or go with it. */
	private suggest(x: number, y: number, tall: number, mine: ReadonlySet<string> = new Set()): Offer | null {
		const free = this.layout.visible().filter((n) => !mine.has(n.id));
		const slot = free.find((n) => !n.entryId && Math.abs(n.x - x) < 46 && Math.abs(n.y - y) < 62);
		if (slot) return { type: "slot", id: slot.id };
		const wire = this.wireAt(x, y, 34);
		const l = wire && this.plan.lines.get(wire.key);
		if (l && !mine.has(l.a) && !mine.has(l.b)) return { type: "wire", id: wire.key };
		// Right up against a cover's side, it goes with it.
		let beside: { offer: Offer; d: number } | null = null;
		for (const n of free)
			for (const side of ["left", "right"] as const) {
				const [px, py] = this.layout.port(n, side);
				const gap = (x - px) * AWAY[side][0] - 43 - 11;
				const d = Math.hypot(gap, y - py);
				if (gap > -30 && d < 44 && (!beside || d < beside.d)) beside = { offer: { type: "beside", id: n.id, side }, d };
			}
		if (beside) return beside.offer;
		let best: { id: string; d: number } | null = null;
		for (const n of free) {
			const out = this.layout.port(n, "out");
			const down = y - tall / 2 - 11 - out[1];
			if (down < -26) continue;
			const d = Math.hypot(down, (x - out[0]) * 0.72);
			if (d < 150 && (!best || d < best.d)) best = { id: n.id, d };
		}
		return best && { type: "after", id: best.id };
	}
	/** Offers for something still on its way in, with the line it'd get. */
	private offerSpot(at: Point | null, holding = false) {
		const o = at && ((holding && this.stackAt(...at)) || this.suggest(...at, 96));
		const [dx, dy] = AWAY[o?.type === "beside" ? OTHER[o.side] : "in"];
		this.showOffer(o, at && [at[0] + dx * 43, at[1] + dy * 58]);
	}
	private showOffer(o: Offer | null, at: Point | null = null) {
		if (this.offer?.id !== o?.id || this.offer?.type !== o?.type) {
			const mark = (offer: Offer | null, on: boolean) => {
				if (offer?.type === "wire" && this.wires.has(offer.id)) this.wires.get(offer.id)!.target = on;
				if (offer?.type === "slot" || offer?.type === "stack") this.bodies.get(offer.id)?.el.classList.toggle("catch", on);
			};
			mark(this.offer, false);
			mark(o, true);
		}
		this.offer = o;
		this.offerAt = at;
	}
	/** Does what was on offer. Returns the node it ended up as. */
	private takeOffer(n: BoardNode): BoardNode {
		const o = this.offer;
		this.showOffer(null);
		if (o?.type === "wire" && this.plan.lines.has(o.id)) {
			this.wires.get(o.id)!.quiet = true;
			this.layout.putOnLine(n, o.id);
		}
		if (o?.type === "after") {
			this.plan.link(o.id, n.id);
			this.layout.dropBelow(n, this.node(o.id));
		}
		if (o?.type === "beside") {
			this.plan.link(o.id, n.id, "", true);
			this.layout.stepAside(n, this.node(o.id), o.side);
		}
		if (o?.type !== "slot") return n;
		const slot = this.node(o.id);
		Object.assign(slot, { entryId: n.entryId, rest: n.rest, name: n.name, idea: n.idea, done: n.done });
		this.plan.nodes.delete(n.id);
		this.bodies.get(slot.id)!.vs += 3;
		return slot;
	}
	private lands(o: Offer | null, x: number, y: number): string {
		if (o?.type === "slot") return "Fill this spot";
		if (o?.type === "stack") return (this.stacked(this.node(o.id)) ? "Add to " : "Stack with ") + this.short(this.node(o.id));
		if (o?.type === "after") return "After " + this.short(this.node(o.id));
		if (o?.type === "beside") return "Goes with " + this.short(this.node(o.id));
		if (o?.type === "wire") {
			const l = this.plan.lines.get(o.id)!;
			return `Between ${this.short(this.node(l.a))} and ${this.short(this.node(l.b))}`;
		}
		const area = this.layout.areaAt(x, y)?.text;
		return area ? "In " + area : "On its own";
	}

	// --- hands ---------------------------------------------------------------------------------------

	private listen() {
		const { stage } = this.parts;
		const on = <K extends keyof GlobalEventHandlersEventMap>(target: Window | Document | HTMLElement, type: K | "gesturestart" | "gesturechange" | "visibilitychange", run: (e: GlobalEventHandlersEventMap[K]) => void, options?: AddEventListenerOptions) => {
			target.addEventListener(type, run as EventListener, options);
			this.stop.push(() => target.removeEventListener(type, run as EventListener, options));
		};
		on(stage, "pointerdown", this.onDown);
		on(stage, "pointermove", this.onMove);
		on(stage, "pointerup", this.onUp);
		on(stage, "pointercancel", this.onUp);
		on(stage, "pointerleave", () => {
			if (!this.press) {
				this.dropGhost();
				this.cool();
				this.hush();
			}
			this.pointer = null;
		});
		on(stage, "contextmenu", (e) => e.preventDefault());
		on(stage, "wheel", this.onWheel, { passive: false });
		// Focus can scroll a clipped element to what's focused; the camera is what moves here.
		on(stage, "scroll", () => stage.scrollTo(0, 0));
		// A trackpad pinch, as WebKit reports it.
		on(stage, "gesturestart", (e) => {
			e.preventDefault();
			this.pinchZoom = this.cam.k;
		});
		on(stage, "gesturechange", (e) => {
			e.preventDefault();
			const g = e as unknown as { scale: number; clientX: number; clientY: number };
			this.zoom((this.pinchZoom * g.scale) / this.cam.k, ...this.local(g), false);
		});
		on(window, "keydown", this.onKey);
		on(window, "keyup", (e) => {
			if (e.code === "Space") this.setHand(false);
		});
		on(window, "blur", () => this.setHand(false));
		on(document, "visibilitychange", () => this.wake());
		const resized = new ResizeObserver(() => this.resize());
		resized.observe(stage);
		const themed = new MutationObserver(() => {
			this.readInk();
			this.wake();
		});
		themed.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
		this.stop.push(() => resized.disconnect(), () => themed.disconnect());
	}
	private resize() {
		const { stage } = this.parts;
		[this.W, this.H] = [stage.clientWidth, stage.clientHeight];
		this.wake();
	}
	private setHand(on: boolean) {
		this.hand = on;
		this.parts.stage.classList.toggle("hand", on);
	}

	private onDown = (e: PointerEvent) => {
		const target = e.target as HTMLElement;
		if (target.closest(".bd-bar, .joiner, .bd-pop, .writing")) return;
		const [x, y] = this.local(e);
		const { stage } = this.parts;
		this.touched = this.clock;
		this.hush();
		this.fingers.set(e.pointerId, [x, y]);
		if (this.fingers.size === 2) {
			const [p, q] = [...this.fingers.values()] as [Point, Point];
			this.letGo(true);
			this.pinch = { d: Math.hypot(p[0] - q[0], p[1] - q[1]), k: this.cam.k };
			return;
		}
		const had = this.popKind !== null;
		this.closePop();
		this.lineSel = null;
		this.flight = null;
		this.focus();
		const [wx, wy] = this.world(x, y);
		const press: Press = {
			kind: "marquee", x, y, at: [x, y], moved: false, had, extend: e.shiftKey || e.metaKey, branch: e.altKey, id: "", side: "out", wire: { key: "", t: 0 },
			cam: { ...this.cam }, nodes: new Map(), bits: new Map(), loose: false, home: false, over: null, size: [0, 0], pts: [[wx, wy]], erased: false,
		};
		e.preventDefault();
		if (this.tool !== "select" && !this.hand && !e.button) {
			this.press = { ...press, kind: "tool" };
			stage.setPointerCapture(e.pointerId);
			return this.useToolMove(x, y, e);
		}
		const dot = target.closest<HTMLElement>(".bd-dot");
		const id = target.closest<HTMLElement>(".bd-node")?.dataset.id ?? "";
		const words = target.closest<HTMLElement>(".bd-line-words")?.dataset.line;
		const part = target.closest<HTMLElement>(".bd-wide, .bd-size, .bd-text, .bd-grip, .bd-move");
		const bit = part?.closest<HTMLElement>("[data-bit]")?.dataset.bit;
		const holds = (name: string) => part!.classList.contains(name);
		this.downAt = [wx, wy];
		if (e.button === 2) {
			const what = bit ?? (id ? null : (this.drawingAt(wx, wy, 8 / this.cam.k) ?? this.edgeAt(wx, wy, 7 / this.cam.k)));
			if (what) this.select([], [what]);
			else if (!id) return;
			else if (!this.sel.has(id)) this.select([id]);
			return this.openMenu();
		}
		const plugged = dot?.dataset.port === "in" && dot.classList.contains("wired") ? this.arriving(id, wx, wy) : null;
		if (this.hand || e.button === 1) press.kind = "pan";
		else if (plugged || words) Object.assign(press, { kind: "wire", wire: plugged ?? { key: words, t: 0.55 } });
		else if (dot) Object.assign(press, { kind: "port", id, side: dot.dataset.port });
		else if (id) Object.assign(press, { kind: "node", id });
		else if (bit) {
			// A name moves by itself, unless it's part of a bigger selection.
			const named = holds("name") && !(this.bitSel.has(bit) && this.bitSel.size + this.sel.size > 1);
			Object.assign(press, { kind: holds("bd-grip") ? "resize" : holds("bd-wide") ? "wide" : holds("bd-size") ? "big" : named ? "name" : "bit", id: bit });
		}
		else {
			const wire = this.wireAt(wx, wy, 15 / this.cam.k);
			const drawing = !wire && this.drawingAt(wx, wy, 8 / this.cam.k);
			const edge = !drawing && this.edgeAt(wx, wy, 7 / this.cam.k);
			if (wire) Object.assign(press, { kind: "wire", wire });
			else if (drawing) Object.assign(press, { kind: "bit", id: drawing });
			else if (edge) Object.assign(press, { kind: "bit", id: edge });
			else if (e.pointerType === "touch") press.kind = "pan";
		}
		this.press = press;
		stage.setPointerCapture(e.pointerId);
		this.wake();
	};

	private onMove = (e: PointerEvent) => {
		const [x, y] = this.local(e);
		this.touched = this.clock;
		if (this.fingers.has(e.pointerId)) this.fingers.set(e.pointerId, [x, y]);
		if (this.pinch && this.fingers.size === 2) {
			const [p, q] = [...this.fingers.values()] as [Point, Point];
			return this.zoom((this.pinch.k * Math.hypot(p[0] - q[0], p[1] - q[1])) / this.pinch.d / this.cam.k, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, false);
		}
		const press = this.press;
		if (!press) return this.tool === "select" ? this.hover(e, x, y) : this.hoverTool(e, x, y);
		if (press.kind === "tool") return this.useToolMove(x, y, e);
		press.at = [x, y];
		if (!press.moved) {
			if (Math.hypot(x - press.x, y - press.y) < 4) return;
			press.moved = true;
			this.beginDrag(press);
		}
		if (press.kind === "pan") {
			this.cam.x = press.cam.x - (x - press.x) / this.cam.k;
			this.cam.y = press.cam.y - (y - press.y) / this.cam.k;
		} else if (press.kind === "node" || press.kind === "bit") this.carry();
		else if (press.kind === "resize") {
			const b = this.plan.bits.get(press.id)!;
			b.w = Math.max(120, press.size[0] + (x - press.x) / this.cam.k);
			b.h = Math.max(90, press.size[1] + (y - press.y) / this.cam.k);
			this.syncBits();
		} else if (press.kind === "name" || press.kind === "wide" || press.kind === "big") this.reshape(press, ...this.world(x, y));
		else if (this.pull) this.movePull(...this.world(x, y));
		else if (press.kind === "marquee") this.lasso(press, x, y);
		this.wake();
	};

	/** Moves an area's name, or makes some words wider or bigger. */
	private reshape(press: Press, x: number, y: number) {
		const b = this.plan.bits.get(press.id)!;
		const area = b.kind === "area";
		const [startX, startY] = press.pts[0]!;
		const [w, size] = press.size;
		if (press.kind === "name") Object.assign(b, { nameX: w + x - startX, nameY: size + y - startY });
		if (press.kind === "wide") {
			const wide = Math.max(textSize(b) * 2, w + x - startX);
			if (area) b.nameW = wide;
			else b.w = wide;
		}
		if (press.kind === "big") {
			// How far along the box's own diagonal the corner has gone.
			const [l, t] = area ? [b.x + b.nameX!, b.y + b.nameY!] : [b.x, b.y];
			const [bw, bh] = [startX - l, startY - t];
			const by = clamp(((x - l) * bw + (y - t) * bh) / (bw * bw + bh * bh), SMALLEST / size, BIGGEST / size);
			b.size = size * by;
			if (area) b.nameW = w * by;
			else if (b.w !== null) b.w = w * by;
		}
		this.syncBits();
	}

	private lasso(press: Press, x: number, y: number) {
		const [l, t, r, b] = this.showBox(press, x, y);
		const holds = (px: number, py: number, dx = 0, dy = 0) => px > l - dx && px < r + dx && py > t - dy && py < b + dy;
		this.sel = new Set(this.layout.visible().filter((n) => holds(n.x, n.y, 20, 30)).map((n) => n.id));
		this.bitSel = new Set(
			[...this.plan.bits.values()]
				.filter((bit) => {
					const q = this.layout.bitBox(bit);
					return bit.kind === "area" ? holds(q.l, q.t) && holds(q.r, q.b) : holds((q.l + q.r) / 2, (q.t + q.b) / 2);
				})
				.map((bit) => bit.id),
		);
		this.marks();
	}
	/** The box you're dragging, on screen. Returns it in board units. */
	private showBox(press: Press, x: number, y: number): [number, number, number, number] {
		const [l, t] = [Math.min(x, press.x), Math.min(y, press.y)];
		const [w, h] = [Math.abs(x - press.x), Math.abs(y - press.y)];
		const { marquee } = this.parts;
		marquee.hidden = false;
		Object.assign(marquee.style, { left: l + "px", top: t + "px", width: w + "px", height: h + "px" });
		return [...this.world(l, t), ...this.world(l + w, t + h)];
	}

	private onUp = (e: PointerEvent) => {
		this.fingers.delete(e.pointerId);
		if (this.pinch) {
			if (!this.fingers.size) this.pinch = null;
			return;
		}
		if (this.press) this.letGo(e.type === "pointercancel");
	};

	private beginDrag(press: Press) {
		this.cool();
		this.hush();
		this.parts.stage.classList.toggle("panning", press.kind === "pan");
		const [wx, wy] = this.world(press.x, press.y);
		const hold = (ids: Iterable<string>, bits: Iterable<string>, first: string | null) => {
			for (const id of ids) {
				const n = this.node(id);
				this.bodies.get(id)!.held = first === null || id === first ? 1 : 2;
				press.nodes.set(id, [n.x - wx, n.y - wy]);
			}
			for (const id of bits) {
				const b = this.plan.bits.get(id)!;
				press.bits.set(id, [b.x - wx, b.y - wy]);
			}
		};
		if (press.kind === "node") {
			this.commit();
			if (!this.sel.has(press.id)) this.select([press.id]);
			const ids = new Set(this.sel);
			if (press.branch) for (const id of this.sel) for (const k of this.plan.reach(id)) ids.add(k);
			hold(ids, this.bitSel, press.id);
			press.loose = ids.size === 1 && !this.bitSel.size && ![this.plan.parents, this.plan.kids, this.plan.sides].some((near) => near(press.id).length);
			this.marks();
		}
		if (press.kind === "name" || press.kind === "wide" || press.kind === "big") {
			this.commit();
			this.learn(press.kind);
			const b = this.plan.bits.get(press.id)!;
			const q = this.bitBodies.get(press.id)!;
			if (b.kind === "area" && press.kind !== "wide") {
				// From here on it's where you put it, not along the top.
				const at = this.layout.nameBox(b);
				Object.assign(b, { nameX: at.l - b.x, nameY: at.t - b.y });
			}
			press.size = press.kind === "name" ? [b.nameX!, b.nameY!] : [q.w, textSize(b)];
			this.select([], [press.id]);
		}
		if (press.kind === "bit") {
			this.commit();
			if (this.plan.bits.get(press.id)!.kind === "area") this.learn("area");
			if (!this.bitSel.has(press.id)) this.select([], [press.id]);
			// An area takes everything in it along.
			this.layout.belong();
			const bits = new Set(this.bitSel);
			for (const id of this.bitSel) if (this.plan.bits.get(id)!.kind === "area") for (const b of this.layout.within(this.plan.bits.get(id)!)) bits.add(b.id);
			const nodes = new Set(this.sel);
			for (const n of this.plan.nodes.values()) if (n.area && bits.has(n.area)) nodes.add(n.id);
			hold(nodes, bits, null);
			this.marks();
		}
		if (press.kind === "resize") {
			this.commit();
			const b = this.plan.bits.get(press.id)!;
			press.size = [b.w!, b.h!];
		}
		if (press.kind === "port") {
			this.learn(isSide(press.side) ? "side" : press.side);
			const several = press.side === "out" && this.sel.has(press.id) && this.sel.size > 1;
			this.startPull(several ? this.plan.tips([...this.sel]) : [press.id], press.side, null, this.live(press.id, press.side));
		}
		if (press.kind === "wire") {
			this.learn("wire");
			this.commit();
			const l = this.plan.lines.get(press.wire.key)!;
			const end = press.wire.t >= 0.5;
			this.startPull([end ? l.a : l.b], this.ends(press.wire.key)[end ? 0 : 1], press.wire.key, this.wires.get(press.wire.key)!.pts[Math.round(press.wire.t * SEG)]!);
		}
	}

	private startPull(from: string[], side: Port, line: string | null, [x, y]: Point) {
		this.pull = { from, side, line, x, y, tx: x, ty: y, vx: 0, vy: 0, to: null, ghost: line ? null : this.spotElement("ghost"), spot: [x, y] };
		this.parts.stage.classList.add("busy");
		for (const n of this.plan.nodes.values()) this.bodies.get(n.id)!.el.classList.toggle("no", !this.canTake(n) && !from.includes(n.id));
	}
	/** Could the loose end go here? Not into a circle, and not where there's a line already. */
	private canTake = (n: BoardNode): boolean => {
		const p = this.pull!;
		if (p.from.includes(n.id)) return false;
		return p.from.every((f) => {
			if (isSide(p.side)) {
				const l = this.plan.between(f, n.id);
				return !l || lineKey(l) === p.line;
			}
			const [a, b] = p.side === "out" ? [f, n.id] : [n.id, f];
			return !this.plan.loops(a, b) && !(p.line && p.line !== lineKey({ a, b }) && this.plan.linked(a, b));
		});
	};
	private movePull(x: number, y: number) {
		const p = this.pull!;
		const to = this.nodeAt(x, y, this.canTake, 52 / this.cam.k);
		if (to !== p.to) {
			if (p.to) this.bodies.get(p.to)?.el.classList.remove("catch");
			if (to) {
				this.bodies.get(to)!.el.classList.add("catch");
				this.bodies.get(to)!.vs += 1.1;
			}
			p.to = to;
		}
		const start = this.node(p.from[0]!);
		let end: Port = p.side === "out" ? "in" : "out";
		// A line from the side leaves from whichever side it's heading.
		if (isSide(p.side)) {
			p.side = to ? this.layout.facing(start, this.node(to))[0] : Math.abs(x - start.x) < this.layout.width(start) / 2 + 11 ? p.side : x < start.x ? "left" : "right";
			end = to ? this.layout.facing(start, this.node(to))[1] : OTHER[p.side];
		}
		[p.tx, p.ty] = to ? this.live(to, end) : [x, y];
		const l = p.line ? this.plan.lines.get(p.line)! : null;
		const says = to
			? l && (l.a === p.from[0] ? l.b : l.a) === to
				? "Put it back"
				: (isSide(p.side) ? "Goes with " : p.side === "out" ? "Connect to " : "Start from ") + this.short(this.node(to))
			: l
				? "Let go to cut it"
				: isSide(p.side)
					? "New spot beside it"
				: p.side === "in"
					? "New spot before it"
					: p.from.length > 1
						? "New spot after all of them"
						: "New spot here";
		this.tell(says, this.press!.at, true);
		if (!p.ghost) return;
		p.ghost.hidden = to !== null;
		const [dx, dy] = AWAY[p.side];
		p.spot = [x + dx * 43, y + dy * 59];
		p.ghost.style.transform = `translate(${p.spot[0]}px,${p.spot[1]}px)`;
	}

	/** Moves what's in your hand to where the pointer is. */
	private carry() {
		const press = this.press!;
		const [x, y] = press.at;
		const [wx, wy] = this.world(x, y);
		for (const [id, o] of press.nodes) Object.assign(this.node(id), { x: wx + o[0], y: wy + o[1] });
		for (const [id, o] of press.bits) Object.assign(this.plan.bits.get(id)!, { x: wx + o[0], y: wy + o[1] });
		this.guides = [];
		if (press.kind === "bit") return this.syncBits();
		const me = this.node(press.id);
		const home = y > this.H; // over Saved
		if (home !== press.home) {
			press.home = home;
			this.parts.root.classList.toggle("bd-taking", home);
			for (const id of press.nodes.keys()) this.bodies.get(id)!.el.classList.toggle("away", home);
			if (home) this.showCarry(this.card(me), this.stacked(me) ? [this.card(me)!, ...this.behind(me)] : []);
			else this.hideCarry();
		}
		if (home) {
			const r = this.parts.stage.getBoundingClientRect();
			this.moveCarry(x + r.left, y + r.top);
			this.showOffer(null);
			this.tell(press.nodes.size > 1 ? "Take these off the plan" : "Take it off the plan", [x, y], true);
		} else if (press.loose || (press.nodes.size === 1 && this.stackAt(me.x, me.y, new Set([me.id])))) {
			const mine = new Set([me.id]);
			const offer = (me.entryId && this.stackAt(me.x, me.y, mine)) || (press.loose ? this.suggest(me.x, me.y, this.layout.width(me) * this.layout.shape(me), mine) : null);
			this.showOffer(offer, this.live(me.id, offer?.type === "beside" ? OTHER[offer.side] : "in"));
			this.tell(this.lands(offer, me.x, me.y), [x, y], true);
		} else {
			this.showOffer(null);
			this.hush();
		}
		if (!home && !this.offer) this.lineUp(press, me);
		const over = home ? null : (this.layout.areaAt(me.x, me.y)?.id ?? null);
		if (over === press.over && !press.bits.size) return;
		press.over = over;
		this.syncBits();
	}
	/** Nearly level with another cover, it lines up with it. */
	private lineUp(press: Press, me: BoardNode) {
		const near = 7 / this.cam.k;
		let across: { d: number; n: BoardNode } | null = null;
		let down: { d: number; n: BoardNode } | null = null;
		for (const n of this.layout.visible()) {
			if (press.nodes.has(n.id) || Math.hypot(n.x - me.x, n.y - me.y) > 900) continue;
			const [dx, dy] = [n.x - me.x, n.y - me.y];
			if (Math.abs(dx) < Math.min(near, Math.abs(across?.d ?? near))) across = { d: dx, n };
			if (Math.abs(dy) < Math.min(near, Math.abs(down?.d ?? near))) down = { d: dy, n };
		}
		for (const it of [...[...press.nodes.keys()].map(this.node), ...[...press.bits.keys()].map((id) => this.plan.bits.get(id)!)]) {
			it.x += across?.d ?? 0;
			it.y += down?.d ?? 0;
		}
		if (across) this.guides.push([me.x, Math.min(me.y, across.n.y), me.x, Math.max(me.y, across.n.y)]);
		if (down) this.guides.push([Math.min(me.x, down.n.x), me.y, Math.max(me.x, down.n.x), me.y]);
	}

	private letGo(cancel: boolean) {
		const press = this.press;
		if (!press) return;
		this.press = null;
		this.guides = [];
		this.hush();
		this.parts.marquee.hidden = true;
		if (press.kind === "tool") {
			if (!cancel) return this.useTool(press);
			if (press.erased) this.uncommit();
			return this.sync();
		}
		this.parts.stage.classList.remove("panning", "busy");
		this.parts.root.classList.remove("bd-taking");
		for (const b of this.bodies.values()) {
			b.el.classList.remove("no", "catch", "away");
			b.held = 0;
		}
		this.hideCarry();
		const pull = this.pull;
		this.pull = null;
		pull?.ghost?.remove();
		if (cancel) {
			if (press.moved && press.kind !== "port" && press.kind !== "marquee" && press.kind !== "pan") this.uncommit();
			this.showOffer(null);
			return this.sync();
		}
		if (!press.moved) return this.click(press);
		if (press.kind === "bit") this.room(new Set(press.nodes.keys()));
		if (press.kind === "resize") {
			this.layout.belong();
			this.room();
		}
		if (press.kind === "name" || press.kind === "wide" || press.kind === "big") this.sync();
		if (press.kind === "node") this.putDown(press);
		if (press.kind === "port") this.endPull(pull!);
		if (press.kind === "wire") this.endRewire(pull!);
		if (press.kind === "marquee") {
			this.placeJoiner();
			if (this.joiner) this.reveal(this.joiner, 110);
			if (this.sel.size || this.bitSel.size) this.openMenu();
		}
		this.wake();
	}
	private putDown(press: Press) {
		const ids = [...press.nodes.keys()];
		if (press.home) {
			this.plan.remove(ids);
			this.sync();
			return this.say(ids.length > 1 ? `${ids.length} taken off the plan` : "Taken off the plan");
		}
		if (this.offer?.type === "stack") {
			const [me, under] = [this.node(press.id), this.node(this.offer.id)];
			this.showOffer(null);
			return this.stackUp([under, me], under.id);
		}
		const hooked = press.loose && this.offer !== null;
		const n = press.loose ? this.takeOffer(this.node(press.id)) : this.node(press.id);
		this.layout.belong(ids);
		if (hooked) this.layout.seat(n, true);
		if (ids.length === 1) this.sel = new Set([n.id]);
		this.room(new Set([n.id, ...ids]));
	}
	private endPull(p: Pull) {
		this.commit();
		if (p.to) {
			const to = p.to;
			const made = p.from.filter((f) => (p.side === "in" ? this.plan.link(to, f) : this.plan.link(f, to, "", isSide(p.side)))).length;
			if (!made) this.past.pop();
			else this.bodies.get(to)!.vs += 2;
			this.sel = new Set([to]);
			return this.sync();
		}
		const [x, y] = p.spot;
		const n = this.addNode({ x, y }, {}, { x, y, w: 64 });
		for (const f of p.from) p.side === "in" ? this.plan.link(n.id, f) : this.plan.link(f, n.id, "", isSide(p.side));
		this.settle(n, false);
	}
	private endRewire(p: Pull) {
		const l = this.plan.lines.get(p.line!)!;
		const fixed = p.from[0]!;
		if (p.to && p.to === (l.a === fixed ? l.b : l.a)) {
			this.past.pop();
			return this.sync();
		}
		const w = this.wires.get(p.line!)!;
		w.quiet = p.to !== null;
		const [from, to] = this.ends(p.line!);
		w.pts = curve(this.live(l.a, from), this.live(l.b, to), 0, 0, AWAY[from], AWAY[to]);
		this.plan.cut(p.line!);
		if (!p.to) {
			this.sync();
			return this.say("Line cut");
		}
		if (l.a === fixed) this.plan.link(fixed, p.to, l.words, l.side);
		else this.plan.link(p.to, fixed, l.words, l.side);
		this.bodies.get(p.to)!.vs += 2;
		this.room(new Set([fixed]));
	}

	private click(press: Press) {
		const now = performance.now();
		const twice = now - this.tap.t < 340 && Math.hypot(press.x - this.tap.x, press.y - this.tap.y) < 8;
		this.tap = { t: twice ? 0 : now, x: press.x, y: press.y };
		switch (press.kind) {
			case "wire":
				this.learn("wire");
				this.select([]);
				this.lineSel = press.wire.key;
				this.wake();
				return this.openLine(press.wire.key);
			case "name":
			case "wide":
			case "big":
			case "bit": {
				const b = this.plan.bits.get(press.id)!;
				if (press.extend) {
					if (!this.bitSel.delete(b.id)) this.bitSel.add(b.id);
					this.marks();
					return this.openMenu();
				}
				const again = this.bitSel.has(b.id) && this.bitSel.size === 1;
				if (b.kind !== "pen" && (twice || (again && b.kind === "text"))) return this.write(b.id);
				this.select([], [b.id]);
				return this.openMenu();
			}
			case "port":
				this.learn(isSide(press.side) ? "side" : press.side);
				if (isSide(press.side)) return this.addToSide(press.id, press.side);
				if (press.side === "in") return this.addBefore(press.id);
				return this.addAfter(this.sel.has(press.id) && this.sel.size > 1 ? [...this.sel] : [press.id]);
			case "node": {
				const n = this.node(press.id);
				if (press.extend) {
					if (!this.sel.delete(n.id)) this.sel.add(n.id);
					this.marks();
					return this.sel.size > 1 ? this.openMenu() : undefined;
				}
				if (twice && n.entryId && !this.stacked(n)) return this.open(n);
				const again = this.sel.has(n.id) && this.sel.size === 1 && press.had;
				this.select([n.id]);
				if (!n.entryId && !n.idea) return this.openPicker(n);
				return again ? undefined : this.openMenu();
			}
			case "marquee": {
				if (!twice) return this.select([]);
				const [x, y] = this.world(press.x, press.y);
				this.commit();
				return this.settle(this.addNode({ x, y }, {}, { x, y, w: 20 }), false);
			}
		}
	}
	private open(n: BoardNode, card = this.card(n)) {
		if (!card) return;
		this.closePop();
		remembered.opened = card.workId;
		if (card === this.card(n)) setMorphTarget(this.bodies.get(n.id)!.cover);
		this.hooks.open(card.workId);
	}

	private onWheel = (e: WheelEvent) => {
		if ((e.target as HTMLElement).closest(".bd-pop")) return;
		e.preventDefault();
		this.touched = this.clock;
		this.flight = null;
		const unit = e.deltaMode === 1 ? 16 : 1;
		if (e.ctrlKey || e.metaKey) return this.zoom(Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0025)), ...this.local(e), false);
		this.cam.x += (e.deltaX * unit) / this.cam.k;
		this.cam.y += (e.deltaY * unit) / this.cam.k;
		if (this.press?.moved && (this.press.kind === "node" || this.press.kind === "bit")) this.carry();
		this.wake(0.2);
	};

	private onKey = (e: KeyboardEvent) => {
		if (e.defaultPrevented || isTyping(e.target) || dialogOpen()) return;
		const go = (run: () => void) => {
			e.preventDefault();
			this.touched = this.clock;
			this.closePop();
			run();
		};
		const one = this.sel.size === 1 ? this.node([...this.sel][0]!) : null;
		const erase = e.key === "Backspace" || e.key === "Delete";
		if (e.metaKey || e.ctrlKey) {
			if (e.key.toLowerCase() === "z") return go(e.shiftKey ? this.redo : this.undo);
			if (e.key.toLowerCase() === "a")
				return go(() => {
					this.select(this.layout.visible().map((n) => n.id), this.plan.bits.keys());
					this.openMenu();
				});
			return;
		}
		if (e.altKey) return;
		if (e.code === "Space") {
			// On a cover or a button, Space is a press.
			if ((e.target as HTMLElement).closest?.("button, [role=button]")) return;
			e.preventDefault();
			return this.setHand(true);
		}
		if (e.key === "Escape")
			return go(() => {
				if (this.press) return this.letGo(true);
				if (this.tool !== "select") return this.setTool("select");
				this.lineSel = null;
				this.select([]);
			});
		if (erase && this.lineSel) return go(() => this.cutLine(this.lineSel!));
		if (erase && (this.sel.size || this.bitSel.size)) return go(() => this.remove([...this.sel]));
		if (e.key === "0") return go(() => this.fit());
		if (e.key === "Tab" && this.sel.size && !e.shiftKey) return go(() => this.addAfter([...this.sel]));
		if (e.key === "Enter") {
			const focused = (e.target as HTMLElement).closest?.<HTMLElement>(".bd-node")?.dataset.id;
			if (focused && focused !== one?.id) return go(() => this.pickUp(focused));
			if (one && !(e.target as HTMLElement).closest?.("button")) return go(() => (one.entryId && !this.stacked(one) ? this.open(one) : one.entryId || one.idea ? this.openMenu() : this.openPicker(one)));
			return;
		}
		const dir = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, Point>)[e.key];
		if (dir && this.plan.nodes.size) go(() => this.step(dir));
	};
	private pickUp(id: string) {
		const n = this.node(id);
		this.select([id]);
		if (n.entryId || n.idea) this.openMenu();
		else this.openPicker(n);
	}
	/** The arrows go to the nearest cover that way. */
	private step([dx, dy]: Point) {
		const from = this.plan.nodes.get([...this.sel][0] ?? "");
		if (!from) return this.select(this.layout.visible().slice(0, 1).map((n) => n.id));
		let best: { n: BoardNode; d: number } | null = null;
		for (const n of this.layout.visible()) {
			const [x, y] = [n.x - from.x, n.y - from.y];
			const along = x * dx + y * dy;
			const d = along + 2 * (Math.abs(x * dy) + Math.abs(y * dx));
			if (n !== from && along >= 12 && (!best || d < best.d)) best = { n, d };
		}
		if (!best) return;
		this.select([best.n.id]);
		this.reveal(best.n);
	}

	// --- hints: what a thing does while you point at it, what letting go does while you drag ------------

	private hover(e: PointerEvent, x: number, y: number) {
		const target = e.target as HTMLElement;
		const [wx, wy] = this.world(x, y);
		const over = target.closest(".bd-node, .bd-bar, .bd-pop, .bd-text, .bd-grip, .bd-move");
		const dot = target.closest<HTMLElement>(".bd-dot");
		const id = target.closest<HTMLElement>(".bd-node")?.dataset.id;
		const near = 15 / this.cam.k;
		// The pointer plucks any line it crosses.
		if (!this.still && this.pointer && !over && e.pointerType === "mouse")
			for (const w of this.wires.values()) {
				const crossing = w.pts.some((p) => Math.hypot(p[0] - wx, p[1] - wy) < 7 / this.cam.k);
				if (crossing && !w.near) {
					w.vx += clamp((x - this.pointer[0]) * 9, -80, 80);
					w.vy += clamp((y - this.pointer[1]) * 9, -80, 80);
				}
				w.near = crossing;
			}
		this.pointer = [x, y];
		const wire = dot?.dataset.port === "in" && dot.classList.contains("wired") && id ? this.arriving(id, wx, wy) : over ? null : this.wireAt(wx, wy, near);
		this.hot = wire && { key: wire.key, end: wire.t >= 0.5 ? "b" : "a" };
		const edge = !wire && !over && this.edgeAt(wx, wy, 7 / this.cam.k) !== null;
		const grab = wire !== null || edge || (!over && this.drawingAt(wx, wy, 8 / this.cam.k) !== null);
		this.parts.stage.classList.toggle("on-line", grab);
		this.wake(0.8);
		if (this.popKind) return this.hush();
		if (wire) return this.teach("wire", "Drag to move · click for more", [x, y]);
		if (dot && id) {
			const side = dot.dataset.port as Port;
			if (isSide(side)) return this.teach("side", "Click or pull for something that goes with it, in any order", this.screen(...this.live(id, side)));
			return this.teach(side, side === "in" ? "Add something before" : "Click to add what's next, or pull a line", this.screen(...this.live(id, side)));
		}
		if (edge || target.closest(".bd-move")) return this.teach("area", "Drag to move the area and everything in it", [x, y]);
		if (target.closest(".bd-wide")) return this.teach("wide", "Drag to make it wider or narrower", [x, y]);
		if (target.closest(".bd-size")) return this.teach("big", "Drag to make the words bigger or smaller", [x, y]);
		if (target.closest(".bd-text.name")) return this.teach("name", "Drag it anywhere. Double-click to change it", [x, y]);
		const n = this.far > 0.4 && id ? this.node(id) : null; // too far out to read
		if (n && (n.entryId || n.idea)) {
			// Over the cover, clear of the dots around it.
			const [cx, cy] = this.screen(...this.live(n.id, "in"));
			this.tell(this.title(n), [cx, cy]);
			const { label } = this.parts;
			const w = label.offsetWidth;
			label.style.transform = `translate(${Math.round(clamp(cx - w / 2, 6, this.W - w - 6))}px,${Math.round(Math.max(6, cy - label.offsetHeight - 6))}px)`;
			return;
		}
		this.hush();
	}
	private cool() {
		this.hot = null;
		this.parts.stage.classList.remove("on-line");
	}
	private tell(text: string, [x, y]: Point, acting = false) {
		const { label } = this.parts;
		if (label.textContent !== text) label.textContent = text;
		label.hidden = false;
		label.classList.toggle("act", acting);
		const [w, h] = [label.offsetWidth, label.offsetHeight];
		const dx = acting ? 18 : 12;
		const left = x + dx + w > this.W - 6 ? x - w - 14 : x + dx;
		label.style.transform = `translate(${Math.round(left)}px,${Math.round(clamp(y + (acting ? 18 : -h - 12), 6, this.H - h - 6))}px)`;
	}
	private hush = () => void (this.parts.label.hidden = true);
	private learn(what: string) {
		this.knows[what] = (this.knows[what] ?? 0) + 1;
		localStorage.setItem(KNOWS_KEY, JSON.stringify(this.knows));
	}
	private teach(what: string, text: string, at: Point) {
		if ((this.knows[what] ?? 0) < 3) this.tell(text, at);
		else this.hush();
	}

	// --- the tools -------------------------------------------------------------------------------------

	setTool = (t: Tool) => {
		this.tool = t;
		this.dropGhost();
		this.hush();
		this.closePop();
		if (t !== "select") {
			this.cool();
			this.lineSel = null;
			this.select([]);
		}
		this.parts.stage.dataset.tool = t;
		this.report();
		this.focus();
	};
	private dropGhost() {
		if (!this.ghost) return;
		this.ghost.remove();
		this.ghost = null;
		this.showOffer(null);
	}
	/** The Title tool carries an empty spot, and says where it'll land. */
	private showGhost(wx: number, wy: number, at: Point) {
		this.ghost ??= this.spotElement("ghost");
		this.ghost.style.transform = `translate(${wx}px,${wy}px)`;
		this.offerSpot([wx, wy]);
		this.ghost.hidden = this.offer?.type === "slot";
		this.tell(this.lands(this.offer, wx, wy), at, true);
		this.wake();
	}
	private hoverTool(e: PointerEvent, x: number, y: number) {
		if ((e.target as HTMLElement).closest(".bd-bar, .bd-pop")) {
			this.dropGhost();
			return this.hush();
		}
		if (this.tool === "title") return this.showGhost(...this.world(x, y), [x, y]);
		if (this.tool === "pen") return this.teach("pen", "Draw anything", [x, y]);
		this.tell(this.tool === "words" ? "Click where you want to write" : this.tool === "area" ? "Drag a box for the area" : "Drag over a drawing", [x, y]);
	}
	private useToolMove(x: number, y: number, e: PointerEvent) {
		const press = this.press!;
		const [wx, wy] = this.world(x, y);
		press.at = [x, y];
		if (Math.hypot(x - press.x, y - press.y) > 5) press.moved = true;
		if (this.tool === "title") this.showGhost(wx, wy, [x, y]);
		if (this.tool === "pen") {
			this.hush();
			const between = e.getCoalescedEvents?.() ?? [];
			for (const c of between.length ? between : [e]) {
				const p = this.world(...this.local(c));
				const last = press.pts.at(-1)!;
				if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 2.2 / this.cam.k) press.pts.push(p);
			}
			this.wake();
		}
		if (this.tool === "erase") {
			const id = this.drawingAt(wx, wy, 12 / this.cam.k);
			if (!id) return;
			if (!press.erased) this.commit(); // one sweep is one step to undo
			press.erased = true;
			this.plan.bits.delete(id);
			this.sync();
		}
		if (this.tool === "area" && press.moved) {
			this.hush();
			this.showBox(press, x, y);
		}
	}
	private useTool(press: Press) {
		const { tool, offer } = this;
		const [x, y] = this.world(...press.at);
		if (tool === "erase") return this.sync();
		if (tool === "pen") {
			if (press.pts.length < 2) return this.wake();
			this.learn("pen");
			this.commit();
			const q = around(press.pts.map(([px, py]) => ({ l: px, r: px, t: py, b: py })));
			this.addBit({ kind: "pen", x: round(q.l), y: round(q.t), w: q.r - q.l, h: q.b - q.t, points: press.pts.map((p) => [round(p[0] - q.l), round(p[1] - q.t)]) });
			return this.sync();
		}
		this.setTool("select");
		if (tool === "words") {
			this.commit();
			const b = this.addBit({ kind: "text", x, y: y - 13 / Math.min(1, this.cam.k), w: null, h: null, size: this.sizeHere("text") });
			this.sync();
			return this.write(b.id, true);
		}
		if (tool === "area") {
			const [ax, ay] = this.world(press.x, press.y);
			const [l, t] = [Math.min(x, ax), Math.min(y, ay)];
			this.commit();
			const b = this.addArea(press.moved ? { l, t, r: Math.max(x, ax, l + 120), b: Math.max(y, ay, t + 90) } : { l: x - 170, t: y - 120, r: x + 170, b: y + 120 });
			this.sync();
			return this.write(b.id, true);
		}
		if (offer?.type === "slot") {
			this.select([offer.id]);
			return this.openPicker(this.node(offer.id));
		}
		this.commit();
		const n = this.addNode({ x, y }, {}, { x, y, w: 64 });
		this.offer = offer;
		this.settle(this.takeOffer(n), offer !== null);
	}

	// --- menus ------------------------------------------------------------------------------------------

	private showPop(p: Pop, at: () => Rect | null) {
		this.popKind = p.kind;
		this.popAt = at;
		this.hush();
		this.hooks.pop(p);
	}
	closePop = () => {
		if (!this.popKind) return;
		this.popKind = null;
		this.popAt = null;
		this.hooks.pop(null);
	};
	/** Beside what it's about, on whichever side has room. Board.tsx calls it once the menu is drawn. */
	placePop = () => {
		const el = this.parts.pop.firstElementChild as HTMLElement | null;
		const q = el && this.popAt?.();
		if (!el || !q) return;
		const [l, t] = this.screen(q.l, q.t);
		const [r, b] = this.screen(q.r, q.b);
		const [w, h] = [el.offsetWidth, el.offsetHeight];
		let x = r + 16;
		if (x + w > this.W - 8) x = l - w - 16;
		if (x < 8) x = clamp((l + r) / 2 - w / 2, 8, Math.max(8, this.W - w - 8));
		Object.assign(el.style, { left: x + "px", top: clamp((t + b) / 2 - h / 2, 8, Math.max(8, this.H - h - 8)) + "px" });
	};
	/** Around the covers themselves, as they move. */
	private beside = (ids: string[]) => () => {
		const rects = ids.flatMap((id) => {
			const [n, b] = [this.plan.nodes.get(id), this.bodies.get(id)];
			if (!n || !b) return [];
			const tall = b.w * this.layout.shape(n);
			return [{ l: b.x - b.w / 2, r: b.x + b.w / 2, t: b.y - tall / 2, b: b.y + tall / 2 }];
		});
		return rects.length ? around(rects) : null;
	};
	private besideLine = (key: string) => () => {
		const m = this.wires.get(key)?.pts[SEG / 2];
		return m ? { l: m[0], r: m[0], t: m[1], b: m[1] } : null;
	};

	private openPicker(n: BoardNode) {
		this.showPop({ kind: "pick", id: n.id, text: n.idea }, this.beside([n.id]));
	}

	private openMenu = () => {
		const ids = [...this.sel];
		const bits = [...this.bitSel].map((id) => this.plan.bits.get(id)!);
		if (bits.length) return this.openBitMenu(ids, bits);
		if (!ids.length) return this.closePop();
		if (ids.length === 1 && this.stacked(this.node(ids[0]!))) return this.openStack(ids[0]!);
		const off: MenuItem = { label: "Take off the plan", keys: "⌫", run: () => this.remove(ids) };
		if (ids.length > 1) {
			const ends = this.plan.tips(ids);
			const items = [{ label: ends.length > 1 ? "Join into one" : "Add next", run: () => this.addAfter(ends) }, ...this.stackThem(ids), { label: "Put in an area", run: this.wrap }, null, off];
			return this.showPop({ kind: "menu", note: `${ids.length} selected`, items }, this.beside(ids));
		}
		const n = this.node(ids[0]!);
		const card = this.card(n);
		const stage = this.stage(n);
		const items: (MenuItem | null)[] = [];
		if (card) {
			items.push({ label: "Open", run: () => this.open(n) }, null);
			if (stage === "plan") items.push({ label: "Start", run: () => void this.setStatus(card, "in_progress") });
			items.push(stage === "done" ? { label: "Not finished yet", run: () => void this.setStatus(card, "in_progress") } : { label: "Mark finished", run: () => void this.setStatus(card, "completed") });
		} else {
			if (this.keepsApart(n.id)) items.push({ label: "Put the stack back together", run: () => this.rejoin(n.id) }, null);
			items.push({ label: "Choose a title", run: () => this.openPicker(n) });
			if (n.idea) items.push({ label: n.done ? "Not finished yet" : "Mark finished", run: () => this.tick(n, !n.done) });
		}
		items.push(null, { label: "Add next", keys: "Tab", run: () => this.addAfter([n.id]) }, { label: "Add beside it", run: () => this.addToSide(n.id, this.freeSide(n.id)) });
		const family = this.relatives(n);
		if (family.length > 1) {
			const cards = family.flatMap(this.titles);
			const all = cards.length > 2 ? `all ${cards.length}` : "both";
			items.push({ label: `Stack ${all} ${card!.series!.name} ${countTitles(cards.map((c) => c.kind)).replace(/^\d+ /, "")}`, run: () => this.gather(family) });
		}
		if (this.plan.kids(n.id).length)
			items.push({
				label: "Select what follows",
				run: () => {
					this.select([n.id, ...this.plan.reach(n.id)].filter((id) => this.shown(this.node(id))));
					this.openMenu();
				},
			});
		items.push(null);
		if (card) items.push({ label: "Why I saved it", run: () => this.showPop({ kind: "why", card }, this.beside([n.id])) });
		if (card?.reasonId) items.push({ label: "Follow its thread", run: () => this.hooks.thread(card.reasonId!) });
		items.push(off);
		const waiting = this.route.size - 1;
		const note = stage === "plan" && waiting > 0 ? `${waiting} ${waiting === 1 ? "thing comes" : "things come"} before this` : undefined;
		this.showPop({ kind: "menu", note, items }, this.beside(ids));
	};

	/** Stacks several where the first of them stands. What followed them moves up after it, and their area shrinks to fit. */
	private gather(nodes: BoardNode[]) {
		this.commit();
		const keep = nodes[0]!;
		const closeUp = this.layout.closing(nodes.map((n) => n.id));
		const area = nodes.every((n) => n.area === keep.area) ? keep.area : null;
		this.stackUp(nodes, keep.id);
		closeUp();
		this.layout.hug(area ?? false);
		this.room(new Set([keep.id]));
	}
	/** "Stack them", when everything selected is a title. */
	private stackThem = (ids: string[]): MenuItem[] =>
		ids.length > 1 && ids.every((id) => this.node(id).entryId)
			? [
					{
						label: "Stack them",
						run: () => this.gather(this.plan.inOrder(ids)),
					},
				]
			: [];

	private openBitMenu(ids: string[], bits: BoardBit[]) {
		const b = bits[0]!;
		const alone = bits.length === 1 && !ids.length;
		const at = () => {
			if (alone && b.kind === "area") {
				// Beside the name, or where you took hold of the area.
				const name = this.layout.nameBox(b);
				const [x, y] = this.downAt;
				const onName = x > name.l - 12 && x < name.r + 12 && y > name.t - 12 && y < name.b + 12;
				return onName ? name : { l: x, r: x, t: y, b: y };
			}
			const live = bits.filter((bit) => this.plan.bits.has(bit.id)).map((bit) => this.layout.bitBox(bit));
			const rects = [...live, ...ids.filter((id) => this.plan.nodes.has(id)).map((id) => this.layout.box(this.node(id)))];
			return rects.length ? around(rects) : null;
		};
		const remove: MenuItem = { label: alone && b.kind === "area" ? "Remove, keep what's in it" : "Remove", keys: "⌫", run: () => this.remove(ids) };
		const items: (MenuItem | null)[] = [];
		if (!alone) items.push(...this.stackThem(ids), { label: "Put in an area", run: this.wrap }, null);
		else if (b.kind === "text") items.push({ label: "Edit", run: () => this.write(b.id) }, null);
		else if (b.kind === "area")
			items.push(
				{ label: "Rename", run: () => this.write(b.id) },
				{
					label: "Zoom in on it",
					run: () => {
						this.select([]);
						this.flyTo(this.frameOn(around([this.layout.bitBox(b), this.layout.nameBox(b)])));
					},
				},
				null,
			);
		items.push(remove);
		this.showPop({ kind: "menu", note: alone ? undefined : `${ids.length + bits.length} selected`, items }, at);
	}

	private openLine(key: string) {
		const l = this.plan.lines.get(key)!;
		const between = () => {
			const [x, y] = this.wires.get(key)!.pts[SEG / 2]!;
			this.commit();
			this.wires.get(key)!.quiet = true;
			const n = this.addNode({ x, y }, {}, { x, y, w: 20 });
			this.layout.putOnLine(n, key);
			this.settle(n);
		};
		/** From "goes with" to "comes first", or back. */
		const turn = () => {
			this.commit();
			this.wires.get(key)!.quiet = true;
			this.plan.cut(key);
			this.plan.link(l.a, l.b, l.words, !l.side);
			this.lineSel = null;
			if (l.side) this.layout.dropBelow(this.node(l.b), this.node(l.a));
			this.room(new Set([l.a]));
		};
		const first = this.short(this.node(l.a));
		const note = l.side ? "These go together, in any order" : `${first} comes first`;
		const items = [
			{ label: "Put something in between", run: between },
			{ label: l.words ? "Change the words" : "Write on it", run: () => this.showPop({ kind: "line", key, text: l.words }, this.besideLine(key)) },
			...(l.side && this.plan.loops(l.a, l.b) ? [] : [{ label: l.side ? `Put ${first} first` : "Any order is fine", run: turn }]),
			null,
			{ label: "Cut it", keys: "⌫", run: () => this.cutLine(key) },
		];
		this.showPop({ kind: "menu", note, items }, this.besideLine(key));
	}

	// --- from Saved ----------------------------------------------------------------------------------------

	/** Covers picked up from Saved: they follow the pointer, and the board or the shelf says where they'll land. */
	dragIn(load: Load, start: PointerEvent, el: HTMLElement, shelf: Landing) {
		if (start.button) return;
		this.closePop();
		let on = false;
		let spot: Point | null = null;
		let back = false;
		const move = (e: PointerEvent) => {
			if (!on) {
				if (Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < 5) return;
				on = true;
				el.setPointerCapture?.(e.pointerId);
				el.classList.add("lifted");
				this.parts.stage.classList.add("busy");
				this.showCarry(load.cards[0]!, load.cards);
			}
			this.moveCarry(e.clientX, e.clientY);
			const says = shelf.over(e.clientX, e.clientY);
			back = says !== null;
			this.sayCarry(says);
			const [x, y] = this.local(e);
			spot = y > 0 && y < this.H && x > 0 && x < this.W ? this.world(x, y) : null;
			this.offerSpot(spot, true);
			if (spot) this.tell(this.lands(this.offer, ...spot), [x + 22, y + 22], true);
			else this.hush();
			this.wake();
		};
		const end = (e: PointerEvent) => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", end);
			window.removeEventListener("pointercancel", end);
			this.hush();
			this.hideCarry();
			el.classList.remove("lifted");
			this.parts.stage.classList.remove("busy");
			if (!on) return; // a plain click: the button's own (addSaved)
			this.dragged = performance.now();
			const drops = back && e.type !== "pointercancel";
			if (drops) shelf.drop();
			shelf.over(-1, -1); // nothing's over it any more
			if (drops) return;
			if (e.type === "pointercancel" || !spot) return this.showOffer(null);
			this.commit();
			const [x, y] = spot;
			const hooked = this.offer !== null;
			const made = this.addNode({ x, y }, loaded(load), { x, y, w: 64 / this.cam.k });
			if (this.offer?.type === "stack") {
				const under = this.node(this.offer.id);
				this.showOffer(null);
				return this.stackUp([under, made], under.id);
			}
			const n = this.takeOffer(made);
			this.layout.seat(n, hooked);
			this.bitSel.clear();
			this.sel = new Set([n.id]);
			this.room(new Set([n.id]));
			this.bodies.get(n.id)!.vs += 1.6;
		};
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", end);
		window.addEventListener("pointercancel", end);
	}
	private dragged = -1000;
	/** Is this click only the end of a drag? */
	justDragged = () => performance.now() - this.dragged < 80;
	/** A click in Saved: it fills the selected empty spot, follows the selected cover, or lands in the middle. */
	addSaved(load: Load) {
		if (this.justDragged()) return;
		this.closePop();
		this.commit();
		const one = this.sel.size === 1 ? this.node([...this.sel][0]!) : null;
		this.lineSel = null;
		let n: BoardNode;
		if (one && !one.entryId) {
			n = one;
			Object.assign(one, loaded(load), { idea: "", done: false });
		} else {
			const [x, y] = this.world(this.W / 2, this.H / 2);
			n = this.addNode(one ? this.layout.spotAfter(one) : { x, y }, loaded(load));
			if (one) this.plan.link(one.id, n.id);
		}
		this.layout.seat(n, true);
		this.bitSel.clear();
		this.sel = new Set([n.id]);
		this.room(new Set([n.id]));
		this.reveal(n);
	}

	private carried: { el: HTMLElement; x: number | null; tilt: number } | null = null;
	private showCarry(card: EntryCard | null, all: EntryCard[] = []) {
		this.hideCarry();
		const el = div("bd-carry");
		const cover = div("bd-cover");
		if (card) cover.append(coverFace(card));
		if (all.length > 1) pileUp(cover, all.slice(1, 1 + BEHIND), all.length);
		el.append(cover);
		document.body.append(el);
		this.carried = { el, x: null, tilt: 0 };
	}
	private moveCarry(x: number, y: number) {
		const c = this.carried;
		if (!c) return;
		c.tilt += (clamp((x - (c.x ?? x)) * 0.9, -12, 12) - c.tilt) * 0.3;
		c.x = x;
		c.el.style.transform = `translate(${x}px,${y}px) rotate(${this.still ? 0 : c.tilt.toFixed(1)}deg) scale(1.07)`;
	}
	/** What letting go in Saved would do. */
	private sayCarry(text: string | null) {
		const el = this.carried?.el;
		if (!el) return;
		const says = el.querySelector("b.says") ?? el.appendChild(Object.assign(document.createElement("b"), { className: "says" }));
		says.textContent = text ?? "";
	}
	private hideCarry() {
		this.carried?.el.remove();
		this.carried = null;
	}
}

/** One step of a damped spring: the new value and its speed. */
function spring(value: number, speed: number, target: number, stiffness: number, damping: number, dt: number): [number, number] {
	const v = speed + ((target - value) * stiffness - speed * damping) * dt;
	return [value + v * dt, v];
}

/** Covers from Saved, as what a spot on the board holds. */
const loaded = (load: Load): Partial<BoardNode> => ({ ...holding(load.cards.map((c) => c.entryId)), name: load.cards.length > 1 ? load.name : undefined });

/** Makes a cover the first of a pile: what follows peeks out behind it, and a number says how many are left. */
export function pileUp(cover: HTMLElement, behind: EntryCard[], left: number) {
	cover.classList.add("bd-pile");
	const under = behind.map((c, i) => {
		const el = div("bd-behind b" + (i + 1));
		el.append(coverFace(c));
		return el;
	});
	cover.prepend(...under.reverse());
	if (left) cover.append(div("bd-count", String(left)));
}

/** A work's cover, or its title on its placeholder's colour when it has none. */
export function coverFace(card: EntryCard): HTMLElement {
	const art = () => {
		const el = div("bd-art", card.title);
		el.style.background = placeholderColor(card.title, card.kind);
		return el;
	};
	if (!card.thumb) return art();
	const img = document.createElement("img");
	img.src = previewSrc(card.thumb);
	img.alt = "";
	img.draggable = false;
	img.onerror = () => img.replaceWith(art());
	return img;
}

