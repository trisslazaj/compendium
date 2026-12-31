// The Backlog's board, stored: reading it, changing it, and where each work on it stands. The rules of a
// plan (what comes before what, what's up next) are in src/shared/board.ts, shared with the window.
import { z } from "zod";
import { defaultPath, diffBoard, holding, Plan, stageOf, stageOfAll, titlesOf, type BoardBit, type BoardChange, type BoardLine, type BoardNode, type BoardView, type PlanPlace } from "../shared/board";
import type { Status } from "../shared/rpc";
import { transaction, type Db } from "./db/database";
import { ulid } from "./db/ulid";

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const at = z.number().finite();
const NodeZ = z.object({ id, entryId: id.nullable(), rest: z.array(id).max(1000).optional(), name: z.string().max(200).optional(), idea: z.string().max(300), done: z.boolean(), area: id.nullable(), x: at, y: at });
const LineZ = z.object({ a: id, b: id, words: z.string().max(200), side: z.boolean() });
const BitZ = z.object({
	id,
	kind: z.enum(["text", "pen", "area"]),
	x: at,
	y: at,
	w: at.nonnegative().nullable(),
	h: at.nonnegative().nullable(),
	text: z.string().max(5000),
	size: z.number().finite().positive().nullable(),
	nameX: at.nullable(),
	nameY: at.nullable(),
	nameW: at.positive().nullable(),
	points: z.array(z.tuple([at, at])).max(20_000).nullable(),
});
const key = z.string().max(140);
const ChangeZ = z.object({
	put: z.object({ nodes: z.array(NodeZ), lines: z.array(LineZ), bits: z.array(BitZ) }),
	drop: z.object({ nodes: z.array(key), lines: z.array(key), bits: z.array(key) }),
});

/** A stroke that can't be read (a hand-edited backup) is a drawing with nothing in it, not a board that won't open. */
function strokeOf(json: string | null): [number, number][] | null {
	if (json === null) return null;
	try {
		return z.array(z.tuple([at, at])).parse(JSON.parse(json));
	} catch {
		return [];
	}
}

export function readBoard(db: Db): BoardView {
	const nodes = db.query("SELECT id, entry_id, name, idea, done, area_id, x, y FROM board_nodes ORDER BY rowid").all() as {
		id: string;
		entry_id: string | null;
		name: string;
		idea: string;
		done: number;
		area_id: string | null;
		x: number;
		y: number;
	}[];
	const stacks = new Map<string, string[]>();
	for (const s of db.query("SELECT node_id, entry_id FROM board_stacks ORDER BY position").all() as { node_id: string; entry_id: string }[])
		stacks.set(s.node_id, [...(stacks.get(s.node_id) ?? []), s.entry_id]);
	const bits = db.query("SELECT id, kind, x, y, w, h, text, size, name_x AS nameX, name_y AS nameY, name_w AS nameW, points FROM board_bits ORDER BY rowid").all() as (Omit<BoardBit, "points"> & {
		points: string | null;
	})[];
	const lines = db.query("SELECT a, b, words, side FROM board_lines ORDER BY rowid").all() as (Omit<BoardLine, "side"> & { side: number })[];
	return {
		nodes: nodes.map((n) => ({ id: n.id, entryId: n.entry_id, ...(stacks.has(n.id) && { rest: stacks.get(n.id) }), ...(n.name && { name: n.name }), idea: n.idea, done: n.done === 1, area: n.area_id, x: n.x, y: n.y })),
		lines: lines.map((l) => ({ ...l, side: l.side === 1 })),
		bits: bits.map((b) => ({ ...b, points: strokeOf(b.points) })),
	};
}

/**
 * Applies a change and returns the one that undoes it. A work taken out of the library since, or already
 * somewhere else on the board, is left out rather than failing the rest.
 */
export function changeBoard(db: Db, raw: BoardChange): BoardChange {
	const { put, drop } = ChangeZ.parse(raw);
	return transaction(db, () => {
		const before = readBoard(db);
		const cut = db.query("DELETE FROM board_lines WHERE a || '>' || b = ?");
		for (const l of drop.lines) cut.run(l);
		for (const n of drop.nodes) db.query("DELETE FROM board_nodes WHERE id = ?").run(n);
		for (const b of drop.bits) db.query("DELETE FROM board_bits WHERE id = ?").run(b);
		for (const b of put.bits)
			db.query(
				`INSERT INTO board_bits (id, kind, x, y, w, h, text, size, name_x, name_y, name_w, points) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
				 ON CONFLICT(id) DO UPDATE SET x = excluded.x, y = excluded.y, w = excluded.w, h = excluded.h, text = excluded.text,
				   size = excluded.size, name_x = excluded.name_x, name_y = excluded.name_y, name_w = excluded.name_w, points = excluded.points`,
			).run(b.id, b.kind, b.x, b.y, b.w, b.h, b.text, b.size, b.nameX, b.nameY, b.nameW, b.points && JSON.stringify(b.points));
		// Two spots can trade works in one change, so both let go before either takes hold.
		for (const n of put.nodes) {
			db.query("UPDATE board_nodes SET entry_id = NULL WHERE id = ?").run(n.id);
			db.query("DELETE FROM board_stacks WHERE node_id = ?").run(n.id);
		}
		const exists = db.query("SELECT 1 FROM entries WHERE id = ?");
		for (const n of put.nodes) {
			const wanted = [...new Set(titlesOf(n))];
			const { entryId, rest = [] } = holding(wanted.filter((t) => exists.get(t) && !onBoard(db, t)));
			if (wanted.length && !entryId) continue;
			const area = n.area && db.query("SELECT 1 FROM board_bits WHERE id = ? AND kind = 'area'").get(n.area) ? n.area : null;
			db.query(
				`INSERT INTO board_nodes (id, entry_id, name, idea, done, area_id, x, y) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
				 ON CONFLICT(id) DO UPDATE SET entry_id = excluded.entry_id, name = excluded.name, idea = excluded.idea, done = excluded.done,
				   area_id = excluded.area_id, x = excluded.x, y = excluded.y`,
			).run(n.id, entryId, n.name ?? "", n.idea, Number(n.done), area, n.x, n.y);
			rest.forEach((t, i) => db.query("INSERT INTO board_stacks (entry_id, node_id, position) VALUES (?, ?, ?)").run(t, n.id, i));
		}
		for (const l of put.lines)
			db.query(
				`INSERT INTO board_lines (a, b, words, side) SELECT $a, $b, $words, $side
				 WHERE $a <> $b AND 2 = (SELECT COUNT(*) FROM board_nodes WHERE id IN ($a, $b))
				 ON CONFLICT(a, b) DO UPDATE SET words = excluded.words, side = excluded.side`,
			).run({ a: l.a, b: l.b, words: l.words, side: Number(l.side) });
		return diffBoard(readBoard(db), before);
	});
}

/** Edits the stored board through a Plan, and returns the change that undoes it. */
function edit(db: Db, change: (plan: Plan) => void): BoardChange {
	const before = readBoard(db);
	const plan = new Plan(before);
	change(plan);
	return changeBoard(db, diffBoard(before, plan.view()));
}

/** Room between two trees set side by side. */
const APART = 210;

/** Puts a work on the board from elsewhere in the app: on its own, to the right of everything. */
export function addToBoard(db: Db, entryId: string): BoardChange {
	return edit(db, (plan) => {
		const all = [...plan.nodes.values()];
		if (all.some((n) => titlesOf(n).includes(entryId))) return;
		const edges = [...all.map((n) => n.x), ...[...plan.bits.values()].map((b) => b.x + (b.w ?? 160) - 90)];
		const x = edges.length ? Math.max(...edges) + APART : 0;
		const y = all.length ? Math.min(...all.map((n) => n.y)) : 0;
		const n: BoardNode = { id: ulid(), entryId, idea: "", done: false, area: null, x, y };
		plan.nodes.set(n.id, n);
	});
}

export function takeOffBoard(db: Db, entryId: string): BoardChange {
	return edit(db, (plan) => plan.drop(entryId));
}

export const onBoard = (db: Db, entryId: string) =>
	db.query("SELECT 1 FROM board_nodes WHERE entry_id = $id UNION ALL SELECT 1 FROM board_stacks WHERE entry_id = $id").get({ id: entryId }) !== null;

/**
 * Where every work on the board stands, by entry id. The order is Now's: what something you finished has
 * just opened, then what could start any time, then the rest, each from left to right. In a stack, each title
 * waits for the one before it.
 */
export function planPlaces(db: Db): Map<string, PlanPlace> {
	const places = new Map<string, PlanPlace>();
	const works = db
		.query(
			`SELECT e.id, e.status, w.title FROM entries e JOIN works w ON w.id = e.work_id
			 WHERE e.id IN (SELECT entry_id FROM board_nodes UNION ALL SELECT entry_id FROM board_stacks)`,
		)
		.all() as {
		id: string;
		status: Status;
		title: string;
	}[];
	if (!works.length) return places;
	const work = new Map(works.map((w) => [w.id, w]));
	const plan = new Plan(readBoard(db));
	const stage = (n: BoardNode) => stageOfAll(titlesOf(n).map((t) => work.get(t)!.status)) ?? (n.done ? "done" : "plan");
	const turn = (n: BoardNode) => (plan.parents(n.id).length ? (plan.parents(n.id).every((p) => stage(plan.nodes.get(p)!) === "done") ? 0 : 2) : 1);
	const waitsFor = (n: BoardNode) => plan.parents(n.id).map((p) => plan.nodes.get(p)!).filter((p) => stage(p) !== "done");
	/** A pile counts once for each title in it you haven't finished. The lines never go in a circle, so this ends. */
	const known = new Map<string, number>();
	const stepsTo = (n: BoardNode): number => {
		let steps = known.get(n.id);
		if (steps === undefined) {
			steps = Math.max(0, ...waitsFor(n).map((p) => stepsTo(p) + Math.max(1, titlesOf(p).filter((t) => stageOf(work.get(t)!.status) !== "done").length)));
			known.set(n.id, steps);
		}
		return steps;
	};
	for (const n of [...plan.nodes.values()].sort((a, b) => turn(a) - turn(b) || a.x - b.x || a.y - b.y)) {
		const waiting = waitsFor(n);
		const first = waiting[0];
		const spot: PlanPlace = {
			ready: !first,
			soon: waiting.length > 0 && waiting.every((p) => stage(p) === "now"),
			after: first ? (first.rest && first.name) || (first.entryId ? work.get(first.entryId)!.title : first.idea || null) : null,
			steps: stepsTo(n),
			area: (n.area && plan.bits.get(n.area)?.text) || null,
		};
		let held = 0;
		let before: { title: string; status: Status } | null = null;
		for (const t of titlesOf(n)) {
			const w = work.get(t)!;
			places.set(t, before ? { ...spot, ready: false, soon: spot.ready && before.status === "in_progress", after: before.title, steps: spot.steps + held } : spot);
			if (stageOf(w.status) !== "done") {
				before = w;
				held++;
			}
		}
	}
	return places;
}

// --- Up next, from before the board (schema 8 and 9) --------------------------------------

export interface QueuedEntry {
	id: string;
	kind: string;
	rank: number;
	path: string | null;
}

const ACROSS = 150;
const DOWN = 230;

/**
 * An old Up next as trees: each path runs down, titles that shared a rank sit side by side, and a path
 * you named becomes an area. The window tidies the spacing once it knows how tall the words are.
 */
export function boardFromQueue(queued: QueuedEntry[]): BoardView {
	const paths = new Map<string, QueuedEntry[]>();
	for (const e of [...queued].sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id))) {
		const name = e.path ?? defaultPath(e.kind);
		paths.set(name, [...(paths.get(name) ?? []), e]);
	}
	const plan = new Plan();
	let left = 0;
	for (const [name, list] of paths) {
		const steps = [...new Set(list.map((e) => e.rank))].map((rank) => list.filter((e) => e.rank === rank));
		const width = (Math.max(...steps.map((s) => s.length)) - 1) * ACROSS;
		let area: string | null = null;
		if (list.some((e) => e.path !== null)) {
			area = ulid();
			plan.bits.set(area, { id: area, kind: "area", x: left - 90, y: -100, w: width + 180, h: steps.length * DOWN, text: name, size: null, nameX: null, nameY: null, nameW: null, points: null });
		}
		let above: string[] = [];
		steps.forEach((step, row) => {
			const ids = step.map((e, i) => {
				const node: BoardNode = { id: ulid(), entryId: e.id, idea: "", done: false, area, x: left + width / 2 + (i - (step.length - 1) / 2) * ACROSS, y: row * DOWN };
				plan.nodes.set(node.id, node);
				return node.id;
			});
			for (const a of above) for (const b of ids) plan.link(a, b);
			above = ids;
		});
		left += width + APART;
	}
	return plan.view();
}

/** Puts an old Up next on the board. Runs once, between migrations 010 and 011, and after restoring an older backup. */
export function carryQueue(db: Db, queued?: QueuedEntry[]) {
	const list =
		queued ??
		(db
			.query("SELECT e.id, w.kind, e.queue_rank AS rank, e.queue_path AS path FROM entries e JOIN works w ON w.id = e.work_id WHERE e.status = 'backlog' AND e.queue_rank IS NOT NULL")
			.all() as QueuedEntry[]);
	// In plain SQL, with only 010's columns: the ones later migrations add aren't there yet.
	const { nodes, lines, bits } = boardFromQueue(list);
	for (const b of bits) db.query("INSERT INTO board_bits (id, kind, x, y, w, h, text) VALUES (?, ?, ?, ?, ?, ?, ?)").run(b.id, b.kind, b.x, b.y, b.w, b.h, b.text);
	for (const n of nodes) db.query("INSERT INTO board_nodes (id, entry_id, area_id, x, y) VALUES (?, ?, ?, ?, ?)").run(n.id, n.entryId, n.area, n.x, n.y);
	for (const l of lines) db.query("INSERT INTO board_lines (a, b) VALUES (?, ?)").run(l.a, l.b);
}
