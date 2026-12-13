import { z } from "zod";
import type { IntentChange } from "../shared/rpc";
import { createClip, relateClips, updateClip, type ClipsCtx } from "./clips";
import { transaction } from "./db/database";

const id = z.string().min(1).max(64);
const body = z.string().trim().min(1, "Write a few words first.").max(50000);
const input = z.discriminatedUnion("action", [
	z.object({
		action: z.literal("queue"),
		workId: id,
		rank: z.union([z.enum(["first", "last"]), z.number().finite()]).nullable(),
		path: z.string().trim().min(1).max(48).nullable().optional(),
	}),
	z.object({ action: z.literal("reason"), workId: id, body }),
	z.object({ action: z.literal("lead"), workId: id, from: id, body }),
	z.object({ action: z.literal("reply"), workId: id.optional(), from: id, body }),
]);

/** All changes are local. Linking a missing source must roll back the destination too. */
export function changeIntent(ctx: ClipsCtx, raw: IntentChange) {
	const { db } = ctx;
	try {
		const p = input.parse(raw);
		return transaction(db, () => {
			if (p.action === "queue") {
				const rank =
					typeof p.rank === "string"
						? (
								db
									.query(
										p.rank === "first"
											? "SELECT coalesce(min(queue_rank),0)-1 AS rank FROM entries"
											: "SELECT coalesce(max(queue_rank),0)+1 AS rank FROM entries",
									)
									.get() as { rank: number }
							).rank
						: p.rank;
				const result = db
					.query(
						`UPDATE entries SET queue_rank = ?,
					queue_path = CASE WHEN ? THEN queue_path ELSE ? END
					WHERE work_id = ? AND status = 'backlog'`,
					)
					.run(rank, Number(rank !== null && p.path === undefined), rank === null ? null : (p.path ?? null), p.workId);
				if (!result.changes) throw new Error("Only works in Backlog can be queued.");
				return { ok: true as const };
			}
			let noteId: string;
			if (p.action === "reply") {
				noteId = createClip(ctx, { body: p.body, workIds: p.workId ? [p.workId] : [] });
			} else {
				if (!db.query("SELECT 1 FROM entries WHERE work_id = ?").get(p.workId)) throw new Error("Save the work first.");
				const existing = db.query("SELECT clip_id FROM clip_works WHERE work_id = ? AND is_reason = 1").get(p.workId) as { clip_id: string } | null;
				if (existing) {
					noteId = existing.clip_id;
					// A second trail never overwrites the first reason.
					if (p.action === "reason") updateClip(ctx, { id: noteId, body: p.body });
				} else {
					noteId = createClip(ctx, { body: p.body, workIds: [p.workId] });
					db.query("UPDATE clip_works SET is_reason = 1 WHERE clip_id = ? AND work_id = ?").run(noteId, p.workId);
				}
			}
			if (p.action !== "reason") {
				relateClips(ctx, p.from, noteId);
				const [a, b] = [p.from, noteId].sort();
				const changed = db
					.query("UPDATE clip_relations SET origin = ? WHERE a = ? AND b = ? AND (origin IS NULL OR origin = ?)")
					.run(p.from, a!, b!, p.from);
				if (!changed.changes) throw new Error("These notes already lead the other way.");
			}
			return { ok: true as const, noteId };
		});
	} catch (e) {
		return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
	}
}
