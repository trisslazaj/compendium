import { z } from "zod";
import type { Kind, Progress, SourceId, Status } from "../../shared/rpc";
import { KINDS, Unit } from "../kinds";
import type { ImportDraft } from "./match";

// Parses the COMPENDIUM note (pasted text or Notes' Markdown export) into items.
// See docs/SPEC.md, "COMPENDIUM parser". This is the M1 version, used by the dev seed;
// M3 adds matching against sources and the review queue on top of it.

export interface ParsedItem {
	lineNo: number;
	raw: string;
	title: string;
	/** Title as written, before alias expansion. */
	writtenTitle: string;
	kind: Kind;
	/** True when a token on the line (WN, (manga)…) or the progress unit decided the kind. */
	kindFromLine: boolean;
	kindHint: Kind[];
	status: Status;
	fromRatings: boolean;
	rating: number | null;
	provisional: boolean;
	loved: boolean;
	progress: Progress | null;
	note: string | null;
	why: string | null;
	owned: boolean;
	timesCompleted: number | null;
	startedOn: string | null;
	finishedOn: string | null;
	/** The hidden <!-- c:{…} --> comment from an exported line, if any. */
	meta: CompendiumMeta | null;
	warnings: string[];
}

/**
 * The hidden comment on an exported line (spec, "Format additions"). It only carries what isn't
 * visible; visible fields always win, so hand edits to the file are respected.
 */
const DateZ = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const CompendiumMetaZ = z.object({
	src: z.string().min(1).optional(),
	id: z.string().min(1).optional(),
	started: DateZ.optional(),
	finished: DateZ.optional(),
	owned: z.union([z.literal(0), z.literal(1)]).optional(),
	unit: Unit.optional(),
	season: z.number().int().positive().optional(),
	value: z.number().nonnegative().optional(),
	times: z.number().int().min(0).optional(),
	/** Text that wouldn't survive being written visibly (a note that looks like a kind word, say). */
	note: z.string().optional(),
	ptext: z.string().optional(),
	why: z.string().optional(),
	/** The exact title, when the visible one would parse differently (or for hand-made works). */
	title: z.string().optional(),
});
export type CompendiumMeta = z.infer<typeof CompendiumMetaZ>;

export interface ParseResult {
	items: ParsedItem[];
	links: { letterboxd?: string; backloggd?: string };
	skipped: { lineNo: number; text: string; reason: string }[];
}

const ALL_KINDS: Kind[] = ["manga", "anime", "manhwa", "manhua", "light_novel", "web_novel", "show", "movie", "book", "comic", "game", "album"];

/** Medium headers from the old note, plus every group name in medium_groups (added by the caller). */
const LEGACY_HEADERS: [RegExp, Kind[]][] = [
	[/^manga & web novels\s*\/\s*anime$/, ["manga", "manhwa", "manhua", "web_novel", "light_novel", "anime"]],
	[/^manga & web novels/, ["manga", "manhwa", "manhua", "web_novel", "light_novel"]],
	[/^manga & anime$/, ["manga", "anime", "manhwa", "manhua", "light_novel", "web_novel"]],
	[/^anime & tv$/, ["show", "anime"]], // no episode number? then it's a show (The Mentalist)
	[/^light & web novels$/, ["light_novel", "web_novel"]],
	[/^books$/, ["book", "comic"]],
	[/^comics$/, ["comic"]],
	[/^shows$/, ["show"]],
	[/^movies$/, ["movie"]],
	[/^games$/, ["game"]],
	[/^music$/, ["album"]],
];

const STATUS_HEADERS: [RegExp, Status | null, "ratings"?][] = [
	[/^in progress$/, "in_progress"],
	[/^caught up\b/, "caught_up"],
	[/^on hold$/, "on_hold"],
	[/^revisit$/, "revisit"],
	[/^(author )?hiatus$/, "hiatus"],
	[/^dropped$/, "dropped"],
	[/^backlog$/, "backlog"],
	[/^incomplete$/, null],
	[/^ratings$/, "completed", "ratings"],
];

const KIND_WORDS: [RegExp, Kind][] = [
	[/^(wn|web ?novel)$/i, "web_novel"],
	[/^(ln|light ?novel)$/i, "light_novel"],
	[/^(web ?comic|webtoon|manhwa)$/i, "manhwa"],
	[/^manhua$/i, "manhua"],
	[/^manga$/i, "manga"],
	[/^anime$/i, "anime"],
	[/^comic$/i, "comic"],
	[/^(show|tv)$/i, "show"],
	[/^(movie|film)$/i, "movie"],
	[/^book$/i, "book"],
	[/^game$/i, "game"],
	[/^album$/i, "album"],
];

const ITEM_MARKER = /^(?:[-–—•◦*‣]|\d+[.)])\s+(.*)$/;
const DIVIDER = /^[—–\-_=─━]{10,}$/;
const TIER = /^(★+)(½)?(?:\s*[—–-]\s*(.*))?$/;
const PROGRESS_PATTERNS: [RegExp, (m: RegExpExecArray) => Progress][] = [
	[/^S(\d+)\s*E(\d+)$/i, (m) => ({ season: Number(m[1]), value: Number(m[2]), unit: "episode", text: null })],
	[/^Ch(?:apter)?\.?\s*(\d+(?:\.\d+)?)$/i, (m) => ({ season: null, value: Number(m[1]), unit: "chapter", text: null })],
	[/^Ep(?:isode)?\.?\s*(\d+)$/i, (m) => ({ season: null, value: Number(m[1]), unit: "episode", text: null })],
	[/^Vol(?:ume)?\.?\s*(\d+(?:\.\d+)?)$/i, (m) => ({ season: null, value: Number(m[1]), unit: "volume", text: null })],
	[/^p(?:age)?\.?\s*(\d+)$/i, (m) => ({ season: null, value: Number(m[1]), unit: "page", text: null })],
	[/^Track\s*(\d+)$/i, (m) => ({ season: null, value: Number(m[1]), unit: "track", text: null })],
];

/** Cleans up pasted or exported text before parsing. */
export function normalizeText(text: string): string {
	return text
		.normalize("NFC")
		.replace(/\r\n?/g, "\n")
		.replace(/[\u2028\u2029]/g, "\n")
		.replace(/[\u00a0\u202f\u2007]/g, " ")
		.replace(/[\u200b\u200c\u200e\u200f\ufeff]/g, "")
		.split("\n")
		.map((l) =>
			l
				.replace(/^\s*#{1,6}\s+/, "") // Markdown headings
				.replace(/\*\*(.+?)\*\*|__(.+?)__/g, "$1$2") // bold
				.replace(/\\([-*_()[\]#>.!+])/g, "$1"), // Markdown escapes
		)
		.join("\n");
}

function parseProgress(s: string): Progress | null {
	for (const [re, make] of PROGRESS_PATTERNS) {
		const m = re.exec(s.trim());
		if (m) return make(m);
	}
	return null;
}

/** Finds the title/progress separator: an em dash always; an en dash or spaced hyphen only before real progress. */
function splitProgress(body: string): { title: string; right: string | null } {
	const em = body.indexOf(" — ");
	if (em > 0) return { title: body.slice(0, em).trim(), right: body.slice(em + 3).trim() };
	const m = /\s[–-]\s(?=\S)/.exec(body);
	if (m) {
		const right = body.slice(m.index + 3).trim();
		const looksLikeProgress = right.split(/\s+\/\s+/).every((part) => parseProgress(part) !== null);
		if (looksLikeProgress) return { title: body.slice(0, m.index).trim(), right };
	}
	return { title: body.trim(), right: null };
}

function guessKind(hint: Kind[], progress: Progress | null): { kind: Kind; fromLine: boolean } {
	const has = (k: Kind) => hint.includes(k);
	if (progress?.season !== null && progress?.season !== undefined && has("show")) return { kind: "show", fromLine: true };
	if (progress?.unit === "episode") {
		if (has("anime")) return { kind: "anime", fromLine: true };
		if (has("show")) return { kind: "show", fromLine: true };
	}
	if (progress?.unit === "chapter") {
		const k = (["manga", "manhwa", "manhua", "web_novel"] as Kind[]).find(has);
		if (k) return { kind: k, fromLine: true };
	}
	if (progress?.unit === "volume") {
		const k = (["light_novel", "manga", "comic"] as Kind[]).find(has);
		if (k) return { kind: k, fromLine: true };
	}
	return { kind: hint[0] ?? "manga", fromLine: false };
}

export interface ParseOptions {
	aliases?: Record<string, string>;
	/** Group names from medium_groups, so exported headers parse back. */
	groupHeaders?: { name: string; kinds: Kind[] }[];
}

export function parseCompendium(input: string, opts: ParseOptions = {}): ParseResult {
	const lines = normalizeText(input).split("\n");
	const aliases = opts.aliases ?? {};
	const groupHeaders: [RegExp, Kind[]][] = (opts.groupHeaders ?? []).map((g) => [
		new RegExp(`^${g.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
		g.kinds,
	]);
	const result: ParseResult = { items: [], links: {}, skipped: [] };

	let status: Status | null = null;
	let inRatings = false;
	let rating: number | null = null;
	let hint: Kind[] = ALL_KINDS;
	let hintKnown = false;

	lines.forEach((rawLine, i) => {
		const lineNo = i + 1;
		const line = rawLine.trim();
		if (!line || DIVIDER.test(line)) return;
		const lower = line.toLowerCase();

		if (lower === "compendium") return;
		const link = /^(letterboxd|backloggd):\s*(\S+)/i.exec(line);
		if (link) {
			result.links[link[1]!.toLowerCase() as "letterboxd" | "backloggd"] = link[2]!;
			return;
		}
		if (/^★\s*=/.test(line) || /^♥\s*=/.test(line)) return; // the legend

		// "> what it changed: …" belongs to the item above it
		const why = /^>\s*(?:what it changed:\s*)?(.*)$/i.exec(line);
		if (why && result.items.length) {
			const last = result.items[result.items.length - 1]!;
			last.why = why[1]!.trim() || last.why;
			return;
		}

		const tier = TIER.exec(line);
		if (tier) {
			rating = tier[1]!.length * 2 + (tier[2] ? 1 : 0);
			status = "completed";
			inRatings = true;
			hint = ALL_KINDS;
			hintKnown = false;
			return;
		}
		if (inRatings && lower === "unrated") {
			rating = null;
			status = "completed";
			hint = ALL_KINDS;
			hintKnown = false;
			return;
		}

		const item = ITEM_MARKER.exec(line);
		if (!item) {
			const sh = STATUS_HEADERS.find(([re]) => re.test(lower));
			if (sh) {
				status = sh[1];
				inRatings = sh[2] === "ratings";
				rating = null;
				hint = ALL_KINDS;
				hintKnown = false;
				return;
			}
			// The note's own header rules first (their kind order is tuned for it), then any renamed groups.
			const mh = [...LEGACY_HEADERS, ...groupHeaders].find(([re]) => re.test(lower));
			if (mh) {
				hint = mh[1];
				hintKnown = true;
				return;
			}
			result.skipped.push({ lineNo, text: line, reason: "Not a header or a list item" });
			return;
		}

		if (status === null) {
			result.skipped.push({ lineNo, text: line, reason: "Item before any status section" });
			return;
		}
		result.items.push(...parseItem(item[1]!, lineNo, line, { status, inRatings, rating, hint, hintKnown, aliases }));
	});

	return result;
}

/** Peels trailing "(…)" groups off a string: kind words, a 4-digit year (kept), "(rereading)", or notes. */
function stripTrailingParens(input: string): { rest: string; kind: Kind | null; notes: string[]; rereading: boolean } {
	let body = input.trim();
	let kind: Kind | null = null;
	let rereading = false;
	const notes: string[] = [];
	for (;;) {
		if (!body.endsWith(")")) break;
		let depth = 0;
		let open = -1;
		for (let i = body.length - 1; i >= 0; i--) {
			if (body[i] === ")") depth++;
			else if (body[i] === "(" && --depth === 0) {
				open = i;
				break;
			}
		}
		if (open <= 0) break;
		const inner = body.slice(open + 1, -1).trim();
		const kw = KIND_WORDS.find(([re]) => re.test(inner));
		if (kw) kind = kw[1];
		else if (/^\d{4}$/.test(inner)) break; // "Hunter x Hunter (2011)" is part of the title
		else if (/^rereading$/i.test(inner)) rereading = true;
		else notes.unshift(inner);
		body = body.slice(0, open).trim();
	}
	return { rest: body, kind, notes, rereading };
}

interface ItemContext {
	status: Status;
	inRatings: boolean;
	rating: number | null;
	hint: Kind[];
	hintKnown: boolean;
	aliases: Record<string, string>;
}

function parseItem(bodyIn: string, lineNo: number, raw: string, c: ItemContext): ParsedItem[] {
	const warnings: string[] = [];
	let body = bodyIn.trim();
	let kindToken: Kind | null = null;
	let loved = false;
	let rating = c.rating;
	let provisional = false;
	let timesCompleted: number | null = null;
	const notes: string[] = [];

	// 1. markers: hidden metadata comment, trailing ♥, inline rating, ×N
	let meta: CompendiumMeta | null = null;
	const comment = /\s*<!--\s*c:(\{[\s\S]*\})\s*-->\s*$/.exec(body);
	if (comment) {
		try {
			const r = CompendiumMetaZ.safeParse(JSON.parse(comment[1]!));
			if (r.success) meta = r.data;
		} catch {}
		if (!meta) warnings.push("The hidden comment on this line couldn't be read, so it was ignored.");
	}
	body = body.replace(/\s*<!--[\s\S]*?-->\s*$/, "");
	// An exact title from the comment is swapped for a placeholder, so nothing in it (a dash, a
	// trailing "(…)") is mistaken for progress or a note.
	const fixedTitle = meta?.title && body.startsWith(meta.title) ? meta.title : null;
	if (fixedTitle) body = TITLE_MARK + body.slice(fixedTitle.length);
	if (/\s♥$/.test(body)) {
		loved = true;
		body = body.slice(0, -1).trim();
	}
	const inline = /\s+(~)?(★+)(½)?$/.exec(body);
	if (inline) {
		rating = inline[2]!.length * 2 + (inline[3] ? 1 : 0);
		provisional = Boolean(inline[1]);
		body = body.slice(0, inline.index).trim();
	}

	// 2. trailing parentheticals: on the whole line ("— Ch. 173 (yes it's slop)") and, after the split,
	//    on the title ("The Beginning After the End (web comic) — Ch. 249")
	const takeParens = (s: string): string => {
		const r = stripTrailingParens(s);
		if (r.kind) kindToken = r.kind;
		if (r.rereading) timesCompleted = Math.max(timesCompleted ?? 1, 1);
		notes.unshift(...r.notes);
		return r.rest;
	};
	body = takeParens(body);

	// 3. title — progress
	const split = splitProgress(body);
	let title = takeParens(split.title);
	const times = /\s+×(\d+)$/.exec(title);
	if (times) {
		timesCompleted = Number(times[1]);
		title = title.slice(0, times.index).trim();
	}

	// 4. trailing WN / LN on the title
	const tail = /\s+(WN|LN)$/.exec(title);
	if (tail) {
		kindToken = tail[1] === "WN" ? "web_novel" : "light_novel";
		title = title.slice(0, tail.index).trim();
	}

	if (fixedTitle) title = title.replace(TITLE_MARK, fixedTitle);

	// "(own it)" can sit mid-title too: "Mistborn trilogy (own it) / more Sanderson"
	if (!fixedTitle) title = title.replace(/\s*\(([^()]*\bown(?:ed)?\b[^()]*)\)\s*/gi, (_m, inner: string) => {
		notes.push(inner.trim());
		return " ";
	}).replace(/\s{2,}/g, " ").trim();
	const note = notes.length ? notes.join("; ") : (meta?.note ?? null);
	const owned = meta?.owned !== undefined ? meta.owned === 1 : notes.some((n) => /\bown(ed)?\b/i.test(n));
	if (timesCompleted === null && meta?.times !== undefined) timesCompleted = meta.times;
	const fromExport = Boolean(meta?.src);

	// 5. progress, possibly two values for two kinds ("Ep. 183 / Ch. 61")
	const parts = split.right ? split.right.split(/\s+\/\s+/) : [];
	const progresses = parts.map(parseProgress);
	const twoKinds = parts.length === 2 && progresses.every(Boolean);

	if (!fromExport && (/\s(and|&)\s|\s\/\s/i.test(title) || (/\s\/\s/.test(bodyIn) && !split.right)))
		warnings.push("May be more than one title; check it.");
	if (!fromExport && !c.hintKnown && !kindToken) warnings.push("No medium header above this line, so the kind is a guess.");

	const writtenTitle = title;
	const expanded = fixedTitle ? title : expandAlias(title, c.aliases);

	const make = (progress: Progress | null, forceKind?: Kind): ParsedItem => {
		const guessed = guessKind(c.hint, progress);
		const kind = forceKind ?? kindToken ?? guessed.kind;
		return {
			lineNo,
			raw,
			title: expanded,
			writtenTitle,
			kind,
			kindFromLine: Boolean(forceKind ?? kindToken) || guessed.fromLine,
			kindHint: c.hint,
			status: c.status,
			fromRatings: c.inRatings,
			rating,
			provisional,
			loved,
			progress,
			note,
			why: null,
			owned,
			timesCompleted,
			startedOn: meta?.started ?? null,
			finishedOn: meta?.finished ?? null,
			meta,
			warnings: [...warnings],
		};
	};

	if (twoKinds) {
		return progresses.map((p) => {
			const item = make(p!, p!.unit === "episode" ? "anime" : "manga");
			item.warnings.push("One line, two entries (anime and manga); check both.");
			return item;
		});
	}
	let progress: Progress | null = split.right
		? progresses.length === 1 && progresses[0]
			? progresses[0]
			: { season: null, value: null, unit: null, text: split.right }
		: null;
	// Progress the visible line can't show: a unit (or season) with no value yet, or awkward text.
	if (meta && (meta.ptext || meta.unit || meta.season || meta.value !== undefined)) {
		if (!progress) progress = { season: meta.season ?? null, value: meta.value ?? null, unit: meta.unit ?? null, text: meta.ptext ?? null };
		else if (progress.value === null) progress = { ...progress, season: meta.season ?? progress.season, value: meta.value ?? null, unit: meta.unit ?? progress.unit };
	}
	const item = make(progress);
	if (meta?.why) item.why = meta.why;
	return [item];
}

/** Stands in for an exact title from the hidden comment while the rest of the line is parsed. */
const TITLE_MARK = "\uE000";

function expandAlias(title: string, aliases: Record<string, string>): string {
	if (aliases[title]) return aliases[title]!;
	for (const [short, full] of Object.entries(aliases)) {
		if (title.startsWith(`${short} `)) return `${full}${title.slice(short.length)}`;
	}
	return title;
}

// --- merging -----------------------------------------------------------------------

/** Lowercase, punctuation stripped, a trailing "Part N" ignored: "Chainsaw Man Part 2" matches "Chainsaw Man". */
export function normalizeTitle(t: string): string {
	return t
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.replace(/\s+part\s+\d+$/, "")
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

/**
 * Merges lines that are the same work (same normalised title and kind). The usual case: a title under
 * a status section and also under RATINGS, like Berserk under Author hiatus and ★★★★★, means
 * "on hiatus, rated 5★": status and progress from the section, rating from RATINGS (final).
 */
export function mergeItems(items: ParsedItem[]): ParsedItem[] {
	const byKey = new Map<string, ParsedItem>();
	const out: ParsedItem[] = [];
	for (const item of items) {
		// Exported lines name their work exactly, so two films called "Dune" stay two entries.
		const ref = item.meta?.src && item.meta.src !== "manual" && item.meta.id ? `${item.meta.src}:${item.meta.id}` : null;
		const key = ref ? `ref:${ref}` : `${item.kind}:${normalizeTitle(item.title)}`;
		const existing = byKey.get(key);
		if (!existing) {
			const copy = { ...item, warnings: [...item.warnings] };
			const part = item.meta?.src ? null : /\s+(part\s+\d+)$/i.exec(item.title);
			if (part) {
				copy.title = item.title.slice(0, part.index).trim();
				copy.note = [part[1], copy.note].filter(Boolean).join("; ");
			}
			byKey.set(key, copy);
			out.push(copy);
			continue;
		}
		if (existing.fromRatings === item.fromRatings) existing.warnings.push(`Also listed on line ${item.lineNo}.`);
		const [statusItem, ratingItem] = existing.fromRatings && !item.fromRatings ? [item, existing] : [existing, item];
		existing.status = statusItem.status;
		existing.progress = statusItem.progress ?? ratingItem.progress;
		existing.fromRatings = false;
		existing.rating = ratingItem.rating ?? statusItem.rating;
		existing.provisional = ratingItem.rating !== null ? ratingItem.provisional : statusItem.provisional;
		existing.loved = existing.loved || item.loved;
		existing.owned = existing.owned || item.owned;
		existing.why = existing.why ?? item.why;
		existing.startedOn = existing.startedOn ?? item.startedOn;
		existing.finishedOn = existing.finishedOn ?? item.finishedOn;
		existing.timesCompleted = existing.timesCompleted ?? item.timesCompleted;
		existing.meta = existing.meta ?? item.meta;
		const part = /\s+(part\s+\d+)$/i.exec(item.title);
		existing.note = [existing.note, part?.[1], item.note].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join("; ") || null;
	}
	return out;
}

export const isKind = (s: string): s is Kind => (KINDS as readonly string[]).includes(s);

// --- drafts for the import service ------------------------------------------------------

/** Parses and merges a COMPENDIUM note into import drafts. Unknown lines come back as skipped drafts, so nothing is dropped silently. */
export function compendiumDrafts(input: string, opts: ParseOptions = {}): { drafts: ImportDraft[]; links: ParseResult["links"] } {
	const parsed = parseCompendium(input, opts);
	const drafts: ImportDraft[] = mergeItems(parsed.items).map((item) => {
		const m = item.meta;
		const ref: ImportDraft["ref"] = m?.src === "manual" ? { manual: true } : m?.src && m.id ? { source: m.src as SourceId, sourceId: m.id } : null;
		const year = /\((\d{4})\)\s*$/.exec(item.title);
		return {
			lineNo: item.lineNo,
			raw: item.raw,
			title: item.title,
			kind: item.kind,
			kinds: item.kindFromLine ? [item.kind] : item.kindHint,
			year: year ? Number(year[1]) : null,
			status: item.status,
			rating: item.rating,
			provisional: item.rating === null ? null : item.provisional,
			loved: item.loved,
			progress: item.progress,
			note: item.note,
			why: item.why,
			owned: item.owned,
			timesCompleted: item.timesCompleted,
			startedOn: item.startedOn,
			finishedOn: item.finishedOn,
			warnings: item.warnings,
			ref,
			review: item.warnings.some((w) => w.startsWith("One line, two entries")),
		};
	});
	for (const s of parsed.skipped) {
		drafts.push({
			lineNo: s.lineNo,
			raw: s.text,
			title: s.text.replace(ITEM_MARKER, "$1").trim(),
			kind: ALL_KINDS[0]!,
			kinds: ALL_KINDS,
			year: null,
			status: "backlog",
			rating: null,
			provisional: null,
			loved: false,
			progress: null,
			note: null,
			why: null,
			owned: false,
			timesCompleted: null,
			startedOn: null,
			finishedOn: null,
			warnings: [`${s.reason}, so it was skipped.`],
			ref: null,
			skip: true,
		});
	}
	drafts.sort((a, b) => a.lineNo - b.lineNo);
	return { drafts, links: parsed.links };
}

/**
 * Would this title come back unchanged from a plain "- Title" line? The exporter asks, and writes the
 * exact title into the hidden comment when the answer is no (a trailing "(…)", a " — ", "… LN").
 */
export function titleSurvives(title: string): boolean {
	const items = parseCompendium(`IN PROGRESS\n- ${title}`).items;
	const it = items[0];
	return (
		items.length === 1 &&
		it !== undefined &&
		it.writtenTitle === title &&
		it.note === null &&
		it.progress === null &&
		it.rating === null &&
		!it.loved &&
		it.timesCompleted === null &&
		!it.kindFromLine
	);
}
