// Writes your library back out as COMPENDIUM.md, in your note's own layout, losslessly: what you'd
// want to read is visible (♥, ~★ ratings, ×2, (rereading), "what it changed"), and one hidden
// <!-- c:{…} --> comment per line carries the rest. See docs/SPEC.md, "Format additions" and
// "Export and backup". The parser in src/core/import/compendium.ts reads it back.
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isBuiltinKind, type KindRegistry } from "../../shared/kinds";
import type { BuiltinKind, CustomKind, Kind, Progress, Status, Unit } from "../../shared/rpc";
import { getKinds, readCustomKinds } from "../customKinds";
import type { Db } from "../db/database";
import { formatProgress } from "../entries";
import { parseCompendium, titleSurvives, type CompendiumMeta, type ParseOptions } from "../import/compendium";
import { toCsv } from "../import/csv";
import { mediumGroups, OTHER_GROUP } from "../library";
import { getSetting } from "../settings";

interface Row {
	title: string;
	kind: Kind;
	year: number | null;
	creators: string;
	source: string;
	source_id: string | null;
	source_url: string | null;
	status: Status;
	progress_season: number | null;
	progress_value: number | null;
	progress_unit: Unit | null;
	progress_text: string | null;
	rating: number | null;
	rating_provisional: number;
	loved: number;
	why: string | null;
	note: string | null;
	owned: number;
	started_on: string | null;
	finished_on: string | null;
	times_completed: number;
	tier_rank: number | null;
}

export const DIVIDER = "—".repeat(64);
const LEGEND = "★ = how good it is   ♥ = how much I loved it";

const SECTIONS: { header: string; status: Status }[] = [
	{ header: "CAUGHT UP", status: "caught_up" },
	{ header: "On hold", status: "on_hold" },
	{ header: "Revisit", status: "revisit" },
	{ header: "Author hiatus", status: "hiatus" },
	{ header: "Dropped", status: "dropped" },
];

/** How a built-in kind is written when its group holds more than one kind. A custom kind is "(its name)". */
const KIND_TOKEN: Record<BuiltinKind, string> = {
	web_novel: "WN",
	light_novel: "LN",
	manga: "(manga)",
	manhwa: "(manhwa)",
	manhua: "(manhua)",
	anime: "(anime)",
	comic: "(comic)",
	book: "(book)",
	show: "(show)",
	movie: "(movie)",
	game: "(game)",
	album: "(album)",
};

export function stars(rating: number): string {
	return "★".repeat(Math.floor(rating / 2)) + (rating % 2 ? "½" : "");
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const OWN = /\bown(ed)?\b/i;

/** Does this note come back unchanged from "(note)" at the end of a line? */
function noteSurvives(note: string, opts: ParseOptions): boolean {
	const it = parseCompendium(`IN PROGRESS\n- X — Y (${note})`, opts).items;
	return (
		it.length === 1 && it[0]!.title === "X" && it[0]!.progress?.text === "Y" && it[0]!.note === note && !it[0]!.kindFromLine && it[0]!.timesCompleted === null
	);
}

/** Does this progress text come back unchanged after " — "? */
function progressTextSurvives(text: string, opts: ParseOptions): boolean {
	const it = parseCompendium(`IN PROGRESS\n- X — ${text}`, opts).items;
	return it.length === 1 && it[0]!.progress?.text === text && it[0]!.progress.value === null && it[0]!.note === null && it[0]!.rating === null && !it[0]!.loved;
}

/** What renderLine needs beyond the row: the kinds, and how the parser will read the file back. */
export interface LineContext {
	kinds: KindRegistry;
	/** Parser options with your custom kinds, so "does this read back the same?" checks know their names. */
	parse: ParseOptions;
}

/** "WN", "(manga)", "(podcast)": how a line says its kind when its group header can't. */
const kindToken = (kind: Kind, kinds: KindRegistry) => (isBuiltinKind(kind) ? KIND_TOKEN[kind] : `(${kinds.info(kind).noun})`);

/** One item line (plus its "what it changed" line). */
export function renderLine(r: Row, needsKindToken: boolean, ctx: LineContext): string[] {
	const meta: CompendiumMeta = { src: r.source };
	if (r.source_id) meta.id = r.source_id;
	// A custom kind's visible token is only its name, so the id travels in the comment.
	if (!isBuiltinKind(r.kind)) meta.kind = r.kind;
	const title = oneLine(r.title);
	// Hand-made works have nothing but their title, so it always travels exactly.
	if (r.source === "manual" || !titleSurvives(title, ctx.parse)) meta.title = title;

	const novel = r.kind === "web_novel" || r.kind === "light_novel";
	let head = title;
	if (needsKindToken && novel) head += ` ${kindToken(r.kind, ctx.kinds)}`;
	const visibleTimes = r.times_completed >= 2 ? r.times_completed : r.status !== "completed" && r.times_completed >= 1 ? 1 : null;
	if (r.times_completed >= 2) head += ` ×${r.times_completed}`;
	if (r.status !== "completed" && r.times_completed >= 1) head += " (rereading)";
	if (needsKindToken && !novel) head += ` ${kindToken(r.kind, ctx.kinds)}`;
	const impliedTimes = visibleTimes ?? (r.status === "completed" ? 1 : 0);
	if (impliedTimes !== r.times_completed) meta.times = r.times_completed;

	// Progress: visible when it reads back the same, else in the comment.
	const progress: Progress = { season: r.progress_season, value: r.progress_value, unit: r.progress_unit, text: r.progress_text };
	let label: string | null = null;
	if (progress.text !== null) {
		if (oneLine(progress.text) === progress.text && progressTextSurvives(progress.text, ctx.parse)) label = progress.text;
		else meta.ptext = progress.text;
	} else label = formatProgress(progress, ctx.kinds.info(r.kind).unit);
	if (label === null || progress.text !== null) {
		if (progress.value !== null) meta.value = progress.value;
		if (progress.unit !== null) meta.unit = progress.unit;
		if (progress.season !== null) meta.season = progress.season;
	}

	let line = `- ${head}`;
	if (label) line += ` — ${label}`;
	let noteShown = false;
	if (r.note !== null) {
		const n = r.note.trim();
		if (!/[\n\r]/.test(r.note) && noteSurvives(n, ctx.parse)) {
			line += ` (${n})`;
			noteShown = true;
		} else meta.note = r.note;
	}
	const ownedFromNote = noteShown && OWN.test(r.note!);
	if ((r.owned === 1) !== ownedFromNote) meta.owned = r.owned === 1 ? 1 : 0;
	if (r.rating !== null && (r.status !== "completed" || r.rating_provisional === 1)) {
		line += ` ${r.rating_provisional === 1 ? "~" : ""}${stars(r.rating)}`;
	}
	if (r.loved === 1) line += " ♥";
	if (r.started_on) meta.started = r.started_on;
	if (r.finished_on) meta.finished = r.finished_on;
	// Your order inside the tier. RATINGS already lists in that order; the exact rank travels here.
	if (r.tier_rank !== null && r.rating !== null) meta.rank = r.tier_rank;

	const lines = [line];
	if (r.why !== null) {
		if (/[\n\r]/.test(r.why.trim())) meta.why = r.why;
		else lines.push(`  > what it changed: ${r.why.trim()}`);
	}
	// "<" and ">" are escaped so nothing inside can close the comment early.
	lines[0] += ` <!-- c:${JSON.stringify(meta).replace(/</g, "\\u003c").replace(/>/g, "\\u003e")} -->`;
	return lines;
}

/** The whole file, in the note's layout. */
export function renderCompendium(db: Db): string {
	const kinds = getKinds(db);
	const custom = readCustomKinds(db);
	const ctx: LineContext = { kinds, parse: { customKinds: custom } };
	// Your groups plus the trailing "Other" (custom kinds you haven't placed), whose lines always carry their kind.
	const groups = mediumGroups(db, kinds);
	const tiers = [...getSetting(db, "tiers")].sort((a, b) => b.rating - a.rating);
	const rows = db
		.query(
			`SELECT w.title, w.kind, w.year, w.creators, w.source, w.source_id, w.source_url, e.status, e.progress_season, e.progress_value,
			        e.progress_unit, e.progress_text, e.rating, e.rating_provisional, e.loved, e.why, e.note, e.owned, e.started_on,
			        e.finished_on, e.times_completed, e.tier_rank
			   FROM entries e JOIN works w ON w.id = e.work_id`,
		)
		.all() as Row[];
	rows.sort((a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base" }));

	// Each kind goes in the first group that holds it; a kind no group holds goes in the last one, always with its token.
	const groupIndex = (k: Kind) => {
		const i = groups.findIndex((g) => g.kinds.includes(k));
		return i < 0 ? groups.length - 1 : i;
	};
	const needsToken = (r: Row) => {
		const g = groups[groupIndex(r.kind)]!;
		return g.id === OTHER_GROUP.id || g.kinds.length > 1 || !g.kinds.includes(r.kind);
	};
	const byGroup = (list: Row[], keepEmpty: boolean): string[] => {
		const out: string[] = [];
		groups.forEach((g, i) => {
			const members = list.filter((r) => groupIndex(r.kind) === i);
			if (!members.length && !keepEmpty) return;
			out.push(g.name, ...members.flatMap((r) => renderLine(r, needsToken(r), ctx)), "");
		});
		return out;
	};
	const withStatus = (s: Status) => rows.filter((r) => r.status === s);

	const links = readLinks(db);
	const out: string[] = ["COMPENDIUM"];
	if (links.letterboxd) out.push(`Letterboxd: ${links.letterboxd}`);
	if (links.backloggd) out.push(`Backloggd: ${links.backloggd}`);
	out.push(LEGEND);
	// The custom kinds this file uses, so another library can import it without losing them.
	const used: CustomKind[] = custom.filter((k) => rows.some((r) => r.kind === k.id));
	if (used.length) out.push(`<!-- c-kinds:${JSON.stringify(used).replace(/</g, "\\u003c").replace(/>/g, "\\u003e")} -->`);
	out.push("", DIVIDER, "", "IN PROGRESS", "", ...byGroup(withStatus("in_progress"), false), DIVIDER, "", "INCOMPLETE", "");
	for (const s of SECTIONS) out.push(s.header, ...byGroup(withStatus(s.status), false), "");
	out.push(DIVIDER, "", "BACKLOG", "", ...byGroup(withStatus("backlog"), false), DIVIDER, "", "RATINGS", "");
	const done = withStatus("completed");
	// Inside a tier, as on the Tiers screen: ranked entries by rank, then the unranked ones in the
	// title order they already have (sort is stable).
	const byRank = (a: Row, b: Row) =>
		a.tier_rank !== null && b.tier_rank !== null ? a.tier_rank - b.tier_rank : Number(a.tier_rank === null) - Number(b.tier_rank === null);
	for (const t of tiers) {
		out.push(`${stars(t.rating)} — ${t.label}`, ...byGroup(done.filter((r) => r.rating === t.rating).sort(byRank), true));
	}
	out.push("Unrated", ...byGroup(done.filter((r) => r.rating === null), true));
	return `${out.join("\n").replace(/\n{3,}/g, "\n\n").trim()}\n`;
}

/** The Letterboxd and Backloggd links from the imported note (settings row "profile_links"). */
function readLinks(db: Db): { letterboxd?: string; backloggd?: string } {
	const row = db.query("SELECT value FROM settings WHERE key = 'profile_links'").get() as { value: string } | null;
	if (!row) return {};
	try {
		const v = JSON.parse(row.value) as Record<string, unknown>;
		const str = (x: unknown) => (typeof x === "string" && /^https?:\/\/\S+$/.test(x) ? x : undefined);
		return { letterboxd: str(v.letterboxd), backloggd: str(v.backloggd) };
	} catch {
		return {};
	}
}

/** One row per entry with its work's fields, for a spreadsheet. */
export function renderEntriesCsv(db: Db): string {
	const kinds = getKinds(db);
	const rows = db
		.query(
			`SELECT w.title, w.kind, w.year, w.creators, w.source, w.source_id, w.source_url, e.*
			   FROM entries e JOIN works w ON w.id = e.work_id ORDER BY w.title COLLATE NOCASE`,
		)
		.all() as Row[];
	const header = ["title", "kind", "year", "creator", "status", "progress", "rating", "provisional", "loved", "owned", "started_on", "finished_on", "times_completed", "note", "why", "source", "source_id", "source_url"];
	return toCsv(
		header,
		rows.map((r) => {
			let creator = "";
			try {
				creator = (JSON.parse(r.creators) as { name: string }[])[0]?.name ?? "";
			} catch {}
			const progress = formatProgress({ season: r.progress_season, value: r.progress_value, unit: r.progress_unit, text: r.progress_text }, kinds.info(r.kind).unit);
			return [r.title, r.kind, r.year, creator, r.status, progress, r.rating === null ? "" : r.rating / 2, r.rating_provisional, r.loved, r.owned, r.started_on, r.finished_on, r.times_completed, r.note, r.why, r.source, r.source_id, r.source_url];
		}),
	);
}

function writeAtomic(path: string, text: string) {
	const tmp = `${path}.tmp`;
	writeFileSync(tmp, text);
	renameSync(tmp, path);
}

/** Writes <dataDir>/exports/COMPENDIUM.md (and entries.csv beside it). Returns the Markdown file's path. */
export function writeCompendiumExport(db: Db, dataDir: string): string {
	const dir = join(dataDir, "exports");
	mkdirSync(dir, { recursive: true });
	const path = join(dir, "COMPENDIUM.md");
	writeAtomic(path, renderCompendium(db));
	writeAtomic(join(dir, "entries.csv"), renderEntriesCsv(db));
	return path;
}
