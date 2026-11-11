// The import service: COMPENDIUM note, Letterboxd export and Backloggd paste feed one review queue.
// startImport parses and stores the lines, then matches them against the sources in the background;
// the UI polls getImportSession. Nothing touches the library until commitImport.
// See docs/SPEC.md, "Import" and "Matching and the review queue".
import { readFileSync, statSync } from "node:fs";
import { z } from "zod";
import { BUILTIN_KINDS, isBuiltinKind, type KindRegistry } from "../../shared/kinds";
import type { BuiltinKind, CatalogHit, CoreApi, EntryPatch, HitRef, ImportItemView, ImportOrigin, ImportSessionView, Kind, SourceId } from "../../shared/rpc";
import { ensureCustomKind, getKinds, readCustomKinds } from "../customKinds";
import { transaction, type Db } from "../db/database";
import { nowIso, type Clock } from "../db/time";
import { ulid } from "../db/ulid";
import { formatProgress, getEntryForWork, insertEntry, setTierRank, updateEntry, type EntryRow } from "../entries";
import { BuiltinKind as BuiltinKindZ } from "../kinds";
import { mediumGroups } from "../library";
import { getSetting } from "../settings";
import { searchOrder } from "../sources/registry";
import type { SourceService } from "../sources/service";
import { getWorkRow, insertManualWork, updateWorkFields } from "../works";
import { backloggdDrafts } from "./backloggd";
import { compendiumDrafts } from "./compendium";
import { filesFromText, letterboxdDrafts, readLetterboxdPath } from "./letterboxd";
import {
	buildLibraryIndex,
	existingWorkId,
	findBySource,
	findByTitle,
	libraryWorkForHit,
	matchKey,
	pickAutoMatch,
	type Choice,
	type ImportDraft,
	type LibraryIndex,
} from "./match";

export interface ImportServiceDeps {
	db: Db;
	sources: SourceService;
	clock?: Clock;
	/** Called after a commit that changed the library (the main process writes a backup). */
	afterCommit?: () => void | Promise<void>;
	/** Lookups in flight at once. Each source's own rate limiter still applies. */
	concurrency?: number;
}

export interface ImportService
	extends Pick<CoreApi, "startImport" | "getImportSession" | "listImportSessions" | "resolveImportItem" | "commitImport" | "listReview" | "decideReviewItem" | "rematchReview"> {
	/** Resolves when background matching for a session (or every session) is done. Used by tests. */
	idle(sessionId?: string): Promise<void>;
}

interface SessionRow {
	id: string;
	origin: ImportOrigin;
	created_at: string;
	committed_at: string | null;
}

interface ItemRow {
	id: string;
	session_id: string;
	line_no: number;
	raw_line: string;
	parsed: string;
	candidates: string | null; // NULL until matched
	state: ImportItemView["state"];
	resolution: string | null;
	entry_id: string | null;
}

/** import_items.resolution: what matching found and what you chose. */
interface Resolution {
	/** Set by matching: a unique hit, or the work an exported line names. */
	auto: Choice | null;
	/** Set by matching: the library work this line already is (re-imports). */
	library: string | null;
	/** Set by you in the review queue; wins over auto. */
	choice: Choice | null;
	/** Set by commit. */
	committed?: { workId: string; updated: boolean };
}

const MAX_TEXT = 5 * 1024 * 1024;

const ChoiceZ = z.union([
	z.object({ hit: z.object({ source: z.string().min(1), sourceId: z.string().min(1), kind: BuiltinKindZ }) }).strict(),
	z.object({ manual: z.literal(true) }).strict(),
	z.object({ skip: z.literal(true) }).strict(),
]);
const StartZ = z.object({
	origin: z.enum(["compendium", "letterboxd", "backloggd"]),
	text: z.string().max(MAX_TEXT, "That's too much text for one import.").optional(),
	path: z.string().min(1).optional(),
});

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const refOf = (h: CatalogHit | HitRef): HitRef => ({ source: h.source, sourceId: h.sourceId, kind: h.kind });
const sameRef = (a: HitRef, b: HitRef) => a.source === b.source && a.sourceId === b.sourceId;

/**
 * A hit's kind is always a built-in one. An exported line you'd filed under a custom kind still names
 * its source's work, so it's asked for as a kind that source serves (the commit puts your kind back).
 */
const hitKind = (source: SourceId, kind: Kind): BuiltinKind =>
	isBuiltinKind(kind) ? kind : (BUILTIN_KINDS.find((k) => searchOrder(k).includes(source)) ?? "book");

function readTextFile(path: string): string {
	const st = statSync(path);
	if (st.isDirectory()) throw new Error("Choose a text or Markdown file, not a folder.");
	if (st.size > MAX_TEXT) throw new Error("That file is too big to import.");
	return readFileSync(path, "utf8");
}

export function createImportService(deps: ImportServiceDeps): ImportService {
	const { db } = deps;
	const concurrency = deps.concurrency ?? 3;
	const running = new Map<string, Promise<void>>();
	const committing = new Set<string>();
	/** One commit per session at a time; Review clicks queue up behind each other instead of failing. */
	const locks = new Map<string, Promise<unknown>>();
	function withLock<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
		const prev = locks.get(sessionId) ?? Promise.resolve();
		const next = prev.catch(() => undefined).then(fn);
		const tail = next.catch(() => undefined);
		locks.set(sessionId, tail);
		void tail.then(() => locks.get(sessionId) === tail && locks.delete(sessionId));
		return next;
	}
	/** Review decides one item at a time, so its backup waits for a quiet minute instead of running per click. */
	let backupTimer: ReturnType<typeof setTimeout> | null = null;
	function scheduleBackup() {
		if (!deps.afterCommit) return;
		if (backupTimer) clearTimeout(backupTimer);
		backupTimer = setTimeout(() => {
			backupTimer = null;
			Promise.resolve(deps.afterCommit?.()).catch((e) => console.error("[import] backup after review failed:", e));
		}, 60_000);
		(backupTimer as { unref?: () => void }).unref?.();
	}

	// --- reading rows ------------------------------------------------------------------

	const getSession = (id: string) => db.query("SELECT * FROM import_sessions WHERE id = ?").get(id) as SessionRow | null;
	const getItem = (id: string) => db.query("SELECT * FROM import_items WHERE id = ?").get(id) as ItemRow | null;
	const sessionItems = (id: string) => db.query("SELECT * FROM import_items WHERE session_id = ? ORDER BY line_no, rowid").all(id) as ItemRow[];
	const resolutionOf = (row: ItemRow): Resolution => ({ auto: null, library: null, choice: null, ...(row.resolution ? JSON.parse(row.resolution) : {}) });

	/**
	 * What committing this item would do: which choice applies and which library work (if any) it
	 * updates. One function for the screen and for commit, so what you see is what you get.
	 */
	function target(draft: ImportDraft, res: Resolution, candidates: CatalogHit[], index: LibraryIndex): { choice: Choice | null; library: string | null } {
		const choice = res.choice ?? res.auto;
		if (!choice || "skip" in choice) {
			const library = res.library && index.works.has(res.library) ? res.library : null;
			return { choice, library };
		}
		if ("manual" in choice) {
			const library = (res.library && index.works.has(res.library) ? res.library : null) ?? findByTitle(index, [draft.title], [draft.kind]);
			return { choice, library };
		}
		const hit = candidates.find((c) => sameRef(c, choice.hit));
		const library = hit
			? libraryWorkForHit(index, hit)
			: (findBySource(index, choice.hit.source, choice.hit.sourceId) ??
				(res.library && index.works.has(res.library) ? res.library : null) ??
				findByTitle(index, [draft.title], [choice.hit.kind], { manualOnly: true }));
		return { choice, library };
	}

	function itemView(row: ItemRow, index: LibraryIndex, kinds: KindRegistry): ImportItemView {
		const draft = JSON.parse(row.parsed) as ImportDraft;
		const res = resolutionOf(row);
		const candidates = row.candidates ? (JSON.parse(row.candidates) as CatalogHit[]) : [];
		const t = target(draft, res, candidates, index);
		const alreadyInLibrary = res.committed
			? res.committed.updated
				? { workId: res.committed.workId }
				: null
			: t.library && !(t.choice && "skip" in t.choice)
				? { workId: t.library }
				: null;
		return {
			id: row.id,
			lineNo: row.line_no,
			raw: row.raw_line,
			title: draft.title,
			kind: draft.kind,
			status: draft.status,
			rating: draft.rating,
			progressLabel: draft.progress ? formatProgress(draft.progress, kinds.info(draft.kind).unit) : null,
			note: draft.note,
			warnings: draft.warnings,
			state: row.state,
			candidates: candidates.map((c) => ({ ...c, inLibrary: c.inLibrary ?? null })),
			choice: t.choice,
			alreadyInLibrary,
			committed: Boolean(res.committed),
		};
	}

	function sessionView(s: SessionRow): ImportSessionView {
		const counts = db
			.query("SELECT state, COUNT(*) AS n, SUM(candidates IS NOT NULL) AS matched FROM import_items WHERE session_id = ? GROUP BY state")
			.all(s.id) as { state: ImportItemView["state"]; n: number; matched: number }[];
		const n = (state: string) => counts.find((c) => c.state === state)?.n ?? 0;
		return {
			id: s.id,
			origin: s.origin,
			createdAt: s.created_at,
			committedAt: s.committed_at,
			total: counts.reduce((a, c) => a + c.n, 0),
			autoMatched: n("auto_matched"),
			needsReview: n("needs_review"),
			resolved: n("resolved"),
			skipped: n("skipped"),
			matching: running.has(s.id),
			matchedSoFar: counts.reduce((a, c) => a + (c.matched ?? 0), 0),
		};
	}

	// --- background matching -------------------------------------------------------------

	/** Stores what matching found. Your own choice, if you already made one, is never overwritten. */
	function saveMatch(itemId: string, candidates: CatalogHit[], found: { auto: Choice | null; library: string | null }, warning?: string) {
		transaction(db, () => {
			const row = getItem(itemId);
			if (!row || row.entry_id) return;
			const draft = JSON.parse(row.parsed) as ImportDraft;
			const res = resolutionOf(row);
			const auto = draft.review ? null : found.auto;
			res.auto = auto;
			res.library = found.library;
			if (warning) draft.warnings.push(warning);
			// A perfect match settles "may be several titles" and "the kind is a guess".
			if (auto) draft.warnings = draft.warnings.filter((w) => !w.startsWith("May be more than one title") && !w.startsWith("No medium header"));
			const state = res.choice ? row.state : auto || found.library ? "auto_matched" : "needs_review";
			db.query("UPDATE import_items SET candidates = ?, resolution = ?, parsed = ?, state = ? WHERE id = ?").run(
				JSON.stringify(candidates),
				JSON.stringify(res),
				JSON.stringify(draft),
				state,
				itemId,
			);
		});
	}

	/** Lines that need no search: exported lines that name their work, and titles already in the library. */
	function quickMatch(draft: ImportDraft, index: LibraryIndex): { auto: Choice | null; library: string | null } | null {
		if (draft.ref && "manual" in draft.ref) return { auto: { manual: true }, library: findByTitle(index, [draft.title], [draft.kind]) };
		if (draft.ref) {
			const hit: HitRef = { source: draft.ref.source, sourceId: draft.ref.sourceId, kind: hitKind(draft.ref.source, draft.kind) };
			return { auto: { hit }, library: findBySource(index, hit.source, hit.sourceId) };
		}
		// Custom kinds are manual-only: no source to search, so the line becomes a hand-made work.
		if (draft.kinds.length && !draft.kinds.some(isBuiltinKind)) return { auto: { manual: true }, library: findByTitle(index, [draft.title], [draft.kind]) };
		// Hand-made library works still get a search, so commit can link them to a source.
		const library = findByTitle(index, [draft.title], draft.kinds, { sourcedOnly: true });
		return library ? { auto: null, library } : null;
	}

	async function matchSession(sessionId: string) {
		const rows = db.query("SELECT id, parsed FROM import_items WHERE session_id = ? AND candidates IS NULL ORDER BY line_no").all(sessionId) as {
			id: string;
			parsed: string;
		}[];
		const index = buildLibraryIndex(db);
		const queue: { id: string; draft: ImportDraft }[] = [];
		for (const r of rows) {
			const draft = JSON.parse(r.parsed) as ImportDraft;
			const quick = quickMatch(draft, index);
			if (quick) saveMatch(r.id, [], quick);
			else queue.push({ id: r.id, draft });
		}
		let next = 0;
		const worker = async () => {
			while (next < queue.length) {
				const { id, draft } = queue[next++]!;
				let results: CatalogHit[] = [];
				let warning: string | undefined;
				try {
					results = await deps.sources.searchForImport(draft.title, draft.kinds, draft.year);
				} catch (e) {
					warning = `Search failed: ${message(e)}`;
				}
				const auto = pickAutoMatch(draft, results);
				const candidates = results.slice(0, 5);
				if (auto && !candidates.includes(auto)) candidates.splice(4, 1, auto);
				const library = auto ? libraryWorkForHit(index, auto) : null;
				saveMatch(id, candidates, { auto: auto ? { hit: refOf(auto) } : null, library }, warning);
			}
		};
		await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
	}

	function startMatching(sessionId: string, after?: () => Promise<unknown>) {
		if (running.has(sessionId)) return;
		const p = matchSession(sessionId)
			.then(async () => {
				running.delete(sessionId); // Review stops showing "Searching…" before the clear matches are added
				if (after) await after();
			})
			.catch((e) => console.error("[import] matching stopped:", e))
			.finally(() => running.get(sessionId) === p && running.delete(sessionId));
		running.set(sessionId, p);
	}

	/** After a restart, a session that was still matching picks up where it left off. */
	function resumeIfNeeded(s: SessionRow) {
		if (s.committed_at || running.has(s.id)) return;
		const left = db.query("SELECT 1 FROM import_items WHERE session_id = ? AND candidates IS NULL LIMIT 1").get(s.id);
		if (left) startMatching(s.id);
	}

	// --- parsing -------------------------------------------------------------------------

	function parseInput(origin: ImportOrigin, text: string | undefined, path: string | undefined): ImportDraft[] {
		if (origin === "letterboxd") {
			const files = path ? readLetterboxdPath(path) : filesFromText(text ?? "");
			if (!Object.keys(files).length) {
				throw new Error("No Letterboxd files found. Choose the export ZIP, its folder, or watched.csv, ratings.csv, diary.csv, watchlist.csv.");
			}
			return letterboxdDrafts(files);
		}
		const body = text ?? (path ? readTextFile(path) : "");
		if (origin === "backloggd") return backloggdDrafts(body);
		const { drafts, links } = compendiumDrafts(body, {
			aliases: getSetting(db, "aliases"),
			groupHeaders: mediumGroups(db, getKinds(db)),
			customKinds: readCustomKinds(db),
		});
		// The note's Letterboxd/Backloggd links go back into the exported file's header.
		if (links.letterboxd || links.backloggd) {
			db.query("INSERT INTO settings (key, value) VALUES ('profile_links', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(
				JSON.stringify(links),
			);
		}
		return drafts;
	}

	// --- committing ----------------------------------------------------------------------

	function updateFromDraft(ctx: Parameters<typeof updateEntry>[0], entry: EntryRow, d: ImportDraft) {
		// Lines from an exported file are the whole truth, so blanks clear things too. Lines from
		// elsewhere only add what they actually say. Note and "why" are never touched.
		const exact = d.ref !== null;
		const patch: EntryPatch = { status: d.status };
		if (d.progress || exact) patch.progress = d.progress ? { ...d.progress } : null;
		if (d.rating !== null || exact) {
			patch.rating = d.rating;
			if (d.rating !== null && d.provisional !== null) patch.provisional = d.provisional;
		}
		if (d.loved || exact) patch.loved = d.loved;
		// Real dates from the source fill gaps; they never replace dates you set.
		if (d.startedOn && !entry.started_on) patch.startedOn = d.startedOn;
		if (d.finishedOn && !entry.finished_on) patch.finishedOn = d.finishedOn;
		updateEntry(ctx, entry.id, patch);
		// The order inside the tier comes along too (after the patch, which clears it when the rating changes).
		if (exact) setTierRank(ctx.db, entry.id, d.rating !== null ? (d.tierRank ?? null) : null);
	}

	const service: ImportService = {
		async startImport(p) {
			const parsedP = StartZ.safeParse(p);
			if (!parsedP.success) return { ok: false, error: parsedP.error.issues.map((i) => i.message).join("; ") };
			const { origin, text, path } = parsedP.data;
			if (!text?.trim() && !path) return { ok: false, error: "Paste something or choose a file first." };
			let drafts: ImportDraft[];
			try {
				drafts = parseInput(origin, text?.trim() ? text : undefined, path);
			} catch (e) {
				const code = (e as { code?: string }).code;
				return { ok: false, error: code === "ENOENT" ? "That file couldn't be found." : message(e) };
			}
			if (!drafts.some((d) => !d.skip)) return { ok: false, error: "Nothing to import was found in that." };

			const sessionId = ulid();
			transaction(db, () => {
				db.query("INSERT INTO import_sessions (id, origin, created_at) VALUES (?, ?, ?)").run(sessionId, origin, nowIso(deps.clock));
				const insert = db.query(
					"INSERT INTO import_items (id, session_id, line_no, raw_line, parsed, candidates, state, resolution) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
				);
				for (const d of drafts) {
					insert.run(
						ulid(),
						sessionId,
						d.lineNo,
						d.raw,
						JSON.stringify(d),
						d.skip ? "[]" : null,
						d.skip ? "skipped" : "needs_review",
						d.skip ? JSON.stringify({ auto: null, library: null, choice: { skip: true } }) : null,
					);
				}
			});
			startMatching(sessionId);
			return { ok: true, sessionId };
		},

		async getImportSession(p) {
			const s = getSession(z.object({ sessionId: z.string() }).parse(p).sessionId);
			if (!s) return null;
			resumeIfNeeded(s);
			const index = buildLibraryIndex(db);
			const kinds = getKinds(db);
			return { session: sessionView(s), items: sessionItems(s.id).map((r) => itemView(r, index, kinds)) };
		},

		async listImportSessions() {
			const rows = db.query("SELECT * FROM import_sessions ORDER BY created_at DESC, id DESC").all() as SessionRow[];
			return rows.map(sessionView);
		},

		async resolveImportItem(p) {
			const parsed = z.object({ itemId: z.string(), choice: ChoiceZ }).safeParse(p);
			if (!parsed.success) return { ok: false, error: "That choice isn't valid." };
			const { itemId, choice } = parsed.data;
			const row = getItem(itemId);
			if (!row) return { ok: false, error: "That item no longer exists." };
			if (row.entry_id) return { ok: false, error: "That one is already in your library." };
			const res = resolutionOf(row);
			res.choice = choice as Choice;
			db.query("UPDATE import_items SET resolution = ?, state = ? WHERE id = ?").run(
				JSON.stringify(res),
				"skip" in choice ? "skipped" : "resolved",
				itemId,
			);
			return { ok: true };
		},

		async commitImport(p) {
			const { sessionId } = z.object({ sessionId: z.string() }).parse(p);
			const session = getSession(sessionId);
			if (!session) return { ok: false, error: "That import no longer exists." };
			if (running.has(sessionId)) return { ok: false, error: "Still matching. Commit when it's done." };
			if (committing.has(sessionId)) return { ok: false, error: "Already committing." };
			committing.add(sessionId);
			try {
				return await withLock(sessionId, () => commit(session));
			} finally {
				committing.delete(sessionId);
			}
		},

		async listReview() {
			const rows = db
				.query(
					`SELECT i.*, s.origin AS origin FROM import_items i JOIN import_sessions s ON s.id = i.session_id
					 WHERE i.entry_id IS NULL AND i.state = 'needs_review' ORDER BY s.created_at, s.id, i.line_no, i.rowid`,
				)
				.all() as (ItemRow & { origin: ImportOrigin })[];
			const index = buildLibraryIndex(db);
			const kinds = getKinds(db);
			return {
				items: rows.map((r) => ({
					...itemView(r, index, kinds),
					sessionId: r.session_id,
					origin: r.origin,
					searching: r.candidates === null && running.has(r.session_id),
				})),
			};
		},

		async decideReviewItem(p) {
			const parsed = z.object({ itemId: z.string(), choice: ChoiceZ }).safeParse(p);
			if (!parsed.success) return { ok: false, error: "That choice isn't valid." };
			const { itemId, choice } = parsed.data;
			const r = await service.resolveImportItem({ itemId, choice: choice as Choice });
			if (!r.ok) return r;
			if ("skip" in choice) return { ok: true, workId: null };
			const row = getItem(itemId)!;
			const session = getSession(row.session_id);
			if (!session) return { ok: false, error: "That import no longer exists." };
			await withLock(session.id, () => commit(session, new Set([itemId]), { quietBackup: true }));
			const after = getItem(itemId)!;
			if (after.entry_id) return { ok: true, workId: resolutionOf(after).committed?.workId ?? null };
			const warnings = (JSON.parse(after.parsed) as ImportDraft).warnings;
			return { ok: false, error: warnings.at(-1) ?? "Couldn't add it." };
		},

		async rematchReview(p) {
			const parsed = z.object({ itemIds: z.array(z.string()).max(5000).optional() }).safeParse(p ?? {});
			if (!parsed.success) return { ok: false, error: "That request isn't valid." };
			const wanted = parsed.data.itemIds ? new Set(parsed.data.itemIds) : null;
			const rows = db.query("SELECT * FROM import_items WHERE entry_id IS NULL AND state = 'needs_review'").all() as ItemRow[];
			const bySession = new Map<string, string[]>();
			transaction(db, () => {
				for (const row of rows) {
					if (wanted && !wanted.has(row.id)) continue;
					if (running.has(row.session_id)) continue; // still matching anyway
					const res = resolutionOf(row);
					if (res.choice) continue; // your own pick stays
					const draft = JSON.parse(row.parsed) as ImportDraft;
					draft.warnings = draft.warnings.filter((w) => !w.startsWith("Search failed") && !w.startsWith("Couldn't fetch"));
					res.auto = null;
					db.query("UPDATE import_items SET candidates = NULL, resolution = ?, parsed = ? WHERE id = ?").run(JSON.stringify(res), JSON.stringify(draft), row.id);
					bySession.set(row.session_id, [...(bySession.get(row.session_id) ?? []), row.id]);
				}
			});
			for (const [sessionId, ids] of bySession) {
				// Lines that now match clearly go straight into the library; the rest wait on Review.
				startMatching(sessionId, async () => {
					const session = getSession(sessionId);
					if (session) await withLock(sessionId, () => commit(session, new Set(ids), { quietBackup: true }));
				});
			}
			let count = 0;
			for (const ids of bySession.values()) count += ids.length;
			return { ok: true, count };
		},

		async idle(sessionId) {
			if (sessionId) await running.get(sessionId);
			else await Promise.all([...running.values()]);
			await Promise.all([...locks.values()]);
		},
	};
	return service;

	/** Commits a session's decided items; `only` limits it to some items (Review, re-match). */
	async function commit(session: SessionRow, only?: Set<string>, opts: { quietBackup?: boolean } = {}) {
		type Plan = { row: ItemRow; draft: ImportDraft; res: Resolution; choice: Choice | null; library: string | null; workId?: string };
		const index = buildLibraryIndex(db);
		const plans: Plan[] = [];
		const problems = new Map<string, string>();
		for (const row of sessionItems(session.id)) {
			if (row.entry_id || row.state === "skipped") continue;
			if (only && !only.has(row.id)) continue;
			const draft = JSON.parse(row.parsed) as ImportDraft;
			const res = resolutionOf(row);
			const candidates = row.candidates ? (JSON.parse(row.candidates) as CatalogHit[]) : [];
			const t = target(draft, res, candidates, index);
			if (t.choice && "skip" in t.choice) continue;
			if (!t.choice && !t.library) continue; // still needs review
			plans.push({ row, draft, res, ...t });
		}

		// 1. Network first: fetch and store every new work, so the transaction below is DB-only.
		for (const plan of plans) {
			const c = plan.choice;
			if (!c || !("hit" in c)) continue;
			const hit = c.hit;
			if (plan.library) {
				// A hand-made work you already have gets linked to the source you picked. Best effort.
				const manual = (db.query("SELECT source FROM works WHERE id = ?").get(plan.library) as { source: string } | null)?.source === "manual";
				if (manual) await deps.sources.rematchWork({ workId: plan.library, ...hit }).catch(() => null);
				continue;
			}
			try {
				plan.workId = existingWorkId(db, hit.source, hit.sourceId) ?? (await deps.sources.upsertWorkFromHit(hit));
			} catch (e) {
				problems.set(plan.row.id, `Couldn't fetch its details: ${message(e)}`);
			}
		}

		// 2. One transaction for the library. Each item gets a savepoint, so one bad line can't sink the rest.
		const ctx = { db, clock: deps.clock, origin: "import" as const };
		const entryOrigin = session.origin;
		let created = 0;
		let updated = 0;
		const madeByHand = new Map<string, string>();
		transaction(db, () => {
			for (const plan of plans) {
				if (problems.has(plan.row.id)) continue;
				const { draft: d, choice } = plan;
				try {
					transaction(db, () => {
						let workId = plan.library ?? plan.workId ?? null;
						// A kind the file brought along (an export from another library) is added before its first work.
						if (d.customKind) ensureCustomKind(db, d.customKind);
						if (!workId && choice && "manual" in choice) {
							const key = `${d.kind}:${matchKey(d.title)}`;
							workId = madeByHand.get(key) ?? null;
							if (!workId) {
								workId = insertManualWork(db, { title: d.title, kind: d.kind, releaseDate: d.year ? String(d.year) : null }, deps.clock);
								madeByHand.set(key, workId);
							}
						}
						if (!workId) throw new Error("Nothing to add.");
						// An exported sourced work you'd filed under a custom kind goes back under it, saved as a hand edit.
						if (d.ref && !("manual" in d.ref) && !isBuiltinKind(d.kind) && getWorkRow(db, workId)?.kind !== d.kind) {
							updateWorkFields(db, workId, { kind: d.kind }, deps.clock);
						}
						const existing = getEntryForWork(db, workId);
						let entryId: string;
						if (existing) {
							updateFromDraft(ctx, existing, d);
							entryId = existing.id;
							updated++;
						} else {
							entryId = insertEntry(ctx, workId, {
								status: d.status,
								progress: d.progress,
								rating: d.rating,
								provisional: d.provisional ?? undefined,
								loved: d.loved,
								why: d.why,
								note: d.note,
								owned: d.owned,
								startedOn: d.startedOn,
								finishedOn: d.finishedOn,
								timesCompleted: d.timesCompleted ?? undefined,
								entryOrigin,
								tierRank: d.tierRank,
							});
							created++;
						}
						const res: Resolution = { ...plan.res, committed: { workId, updated: Boolean(existing) } };
						db.query("UPDATE import_items SET entry_id = ?, resolution = ? WHERE id = ?").run(entryId, JSON.stringify(res), plan.row.id);
					});
				} catch (e) {
					problems.set(plan.row.id, `Couldn't add it: ${message(e)}`);
				}
			}
		});

		// Problems stay in the queue with a note saying why, to fix and commit again.
		for (const [itemId, problem] of problems) {
			const row = getItem(itemId);
			if (!row) continue;
			const draft = JSON.parse(row.parsed) as ImportDraft;
			if (!draft.warnings.includes(problem)) draft.warnings.push(problem);
			db.query("UPDATE import_items SET parsed = ?, state = 'needs_review' WHERE id = ?").run(JSON.stringify(draft), itemId);
		}

		const left = db.query("SELECT COUNT(*) AS n FROM import_items WHERE session_id = ? AND entry_id IS NULL AND state != 'skipped'").get(session.id) as {
			n: number;
		};
		const skipped = db.query("SELECT COUNT(*) AS n FROM import_items WHERE session_id = ? AND state = 'skipped'").get(session.id) as { n: number };
		if (left.n === 0) db.query("UPDATE import_sessions SET committed_at = ? WHERE id = ?").run(nowIso(deps.clock), session.id);
		if (created + updated > 0 && opts.quietBackup) scheduleBackup();
		else if (created + updated > 0 && deps.afterCommit) {
			try {
				await deps.afterCommit();
			} catch (e) {
				console.error("[import] after-commit hook failed:", e);
			}
		}
		return { ok: true as const, created, updated, skipped: skipped.n, pending: left.n };
	}
}
