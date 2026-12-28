// Series as piles (docs/SPEC.md, "Stacks"): which one each work is drawn with, what a source says is in one,
// and making, naming and taking apart piles in Saved. On the board a pile is a spot of its own (board.ts).
import { z } from "zod";
import type { CardSeries, StackChange } from "../shared/rpc";
import { transaction, type Db } from "./db/database";
import { ulid } from "./db/ulid";

/** The series each work is drawn with, by work id. One you made wins over a source's, and the newest wins of several. */
export function cardSeries(db: Db): Map<string, CardSeries> {
	const rows = db
		.query(
			`SELECT m.work_id, m.position, m.set_name, s.id, s.name, s.stacked FROM series_members m JOIN series s ON s.id = m.series_id
			 ORDER BY s.stacked, m.by_hand, m.rowid`,
		)
		.all() as { work_id: string; position: number | null; set_name: string | null; id: string; name: string; stacked: number }[];
	return new Map(rows.map((r) => [r.work_id, { id: r.id, name: r.name, position: r.position, set: r.set_name, stacked: r.stacked === 1 }]));
}

/**
 * Keeps what a source says: these works are in this series. A name you changed stays, and a work you took
 * out stays out, because each is only looked up once (works.series_at).
 */
export function storeSeries(db: Db, source: string, series: { id: string; name: string }, members: { workId: string; position: number; set: string | null }[]) {
	if (!members.length) return;
	db.query("INSERT OR IGNORE INTO series (id, name, source, source_id) VALUES (?, ?, ?, ?)").run(ulid(), series.name || "Series", source, series.id);
	const { id } = db.query("SELECT id FROM series WHERE source = ? AND source_id = ?").get(source, series.id) as { id: string };
	for (const m of members) db.query("INSERT OR IGNORE INTO series_members (series_id, work_id, position, set_name) VALUES (?, ?, ?, ?)").run(id, m.workId, m.position, m.set);
}

const id = z.string().min(1).max(64);
const name = z.string().trim().min(1, "Give the stack a name.").max(200, "A name is at most 200 characters.");
const ChangeZ = z.discriminatedUnion("action", [
	z.object({ action: z.literal("stack"), workIds: z.array(id).min(1).max(1000), into: id.nullable() }),
	z.object({ action: z.literal("rename"), seriesId: id, name }),
	z.object({ action: z.literal("apart"), seriesId: id }),
	z.object({ action: z.literal("sets"), seriesId: id }),
	z.object({ action: z.literal("leave"), seriesId: id, workId: id }),
	z.object({ action: z.literal("undo"), undo: id }),
]);

/** What a new stack is called until you name it. */
export const NEW_STACK = "New stack";

export function createStacks(db: Db) {
	/** How each recent change is taken back, by the id handed to the window. */
	const undos = new Map<string, () => void>();

	const row = (seriesId: string) => db.query("SELECT * FROM series WHERE id = ?").get(seriesId) as { name: string; stacked: number; source: string | null; source_id: string | null } | null;
	const members = (seriesId: string) => db.query("SELECT * FROM series_members WHERE series_id = ? ORDER BY rowid").all(seriesId) as { work_id: string; position: number | null; by_hand: number; set_name: string | null }[];

	/** Runs a change to one series, and remembers how it was. `made`: other series it makes. */
	function change(seriesId: string, fn: () => void, made: string[] = []) {
		const [was, had] = [row(seriesId), members(seriesId)];
		transaction(db, fn);
		const undo = ulid();
		undos.set(undo, () => {
			for (const other of made) db.query("DELETE FROM series WHERE id = ?").run(other);
			db.query("DELETE FROM series WHERE id = ?").run(seriesId);
			if (!was) return;
			db.query("INSERT INTO series (id, name, source, source_id, stacked) VALUES (?, ?, ?, ?, ?)").run(seriesId, was.name, was.source, was.source_id, was.stacked);
			for (const m of had)
				db.query("INSERT INTO series_members (series_id, work_id, position, by_hand, set_name) SELECT ?, id, ?, ?, ? FROM works WHERE id = ?").run(seriesId, m.position, m.by_hand, m.set_name, m.work_id);
		});
		if (undos.size > 50) undos.delete(undos.keys().next().value!);
		return { ok: true as const, seriesId, undo };
	}

	return function changeStack(raw: StackChange): { ok: true; seriesId: string; undo?: string } | { ok: false; error: string } {
		const parsed = ChangeZ.safeParse(raw);
		if (!parsed.success) return { ok: false, error: parsed.error.issues.map((i) => i.message).join("; ") };
		const p = parsed.data;
		if (p.action === "undo") {
			const undo = undos.get(p.undo);
			if (!undo) return { ok: false, error: "That can't be undone any more." };
			undos.delete(p.undo);
			transaction(db, undo);
			return { ok: true, seriesId: "" };
		}
		if (p.action === "stack") {
			const seriesId = p.into ?? ulid();
			if (p.into && !row(p.into)) return { ok: false, error: "That stack is gone." };
			return change(seriesId, () => {
				if (!p.into) db.query("INSERT INTO series (id, name) VALUES (?, ?)").run(seriesId, NEW_STACK);
				db.query("UPDATE series SET stacked = 1 WHERE id = ?").run(seriesId);
				const has = new Set(members(seriesId).map((m) => m.work_id));
				let last = Math.max(0, ...members(seriesId).map((m) => m.position ?? 0));
				for (const workId of p.workIds)
					if (!has.has(workId))
						db.query("INSERT INTO series_members (series_id, work_id, position, by_hand) SELECT ?, id, ?, 1 FROM works WHERE id = ?").run(seriesId, ++last, workId);
			});
		}
		if (!row(p.seriesId)) return { ok: false, error: "That stack is gone." };
		if (p.action === "sets") {
			const sets = new Map<string, string[]>();
			for (const m of members(p.seriesId).sort((a, b) => (a.position ?? 0) - (b.position ?? 0))) if (m.set_name) sets.set(m.set_name, [...(sets.get(m.set_name) ?? []), m.work_id]);
			const made = [...sets].map(([name, works]) => ({ id: ulid(), name, works }));
			return change(
				p.seriesId,
				() => {
					db.query("UPDATE series SET stacked = 0 WHERE id = ?").run(p.seriesId);
					for (const s of made) {
						db.query("INSERT INTO series (id, name) VALUES (?, ?)").run(s.id, s.name);
						s.works.forEach((w, i) => db.query("INSERT INTO series_members (series_id, work_id, position, by_hand) VALUES (?, ?, ?, 1)").run(s.id, w, i + 1));
					}
				},
				made.map((s) => s.id),
			);
		}
		return change(p.seriesId, () => {
			if (p.action === "rename") db.query("UPDATE series SET name = ? WHERE id = ?").run(p.name, p.seriesId);
			if (p.action === "apart") db.query("UPDATE series SET stacked = 0 WHERE id = ?").run(p.seriesId);
			if (p.action === "leave") {
				db.query("DELETE FROM series_members WHERE series_id = ? AND work_id = ?").run(p.seriesId, p.workId);
				db.query("DELETE FROM series WHERE id = ? AND source IS NULL AND NOT EXISTS (SELECT 1 FROM series_members WHERE series_id = series.id)").run(p.seriesId);
			}
		});
	};
}
