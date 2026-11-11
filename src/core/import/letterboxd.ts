import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { unzipSync } from "fflate";
import { datePrecision, isDate } from "../../shared/dates";
import { parseCsvObjects } from "./csv";
import type { ImportDraft } from "./match";

// Reads a Letterboxd export (Settings → Data): the ZIP, an unzipped folder, or loose CSVs.
// See docs/SPEC.md, "Letterboxd". Rows have no TMDB ID, so films are matched by name + year.

/** The CSVs Compendium reads, as text. */
export interface LetterboxdFiles {
	watched?: string;
	ratings?: string;
	diary?: string;
	watchlist?: string;
	likes?: string;
}

const MAX_BYTES = 50 * 1024 * 1024;

/** Which file this is, from its path inside the export, or null to skip it. */
export function classifyPath(path: string): keyof LetterboxdFiles | null {
	const parts = path.replace(/\\/g, "/").toLowerCase().split("/").filter(Boolean);
	const name = parts.at(-1) ?? "";
	const parent = parts.at(-2) ?? "";
	// deleted/ and orphaned/ hold deleted content; lists/ are your lists, not your log.
	if (parts.some((p) => p === "deleted" || p === "orphaned" || p === "lists" || p === "__macosx")) return null;
	if (parent === "likes") return name === "films.csv" ? "likes" : null;
	if (name === "watched.csv") return "watched";
	if (name === "ratings.csv") return "ratings";
	if (name === "diary.csv") return "diary";
	if (name === "watchlist.csv") return "watchlist";
	return null;
}

/** A CSV with an unfamiliar name (or pasted text): guess what it is from its header row. */
export function classifyByHeader(text: string): keyof LetterboxdFiles | null {
	const header = (text.replace(/^﻿/, "").split(/\r?\n/, 1)[0] ?? "").toLowerCase();
	if (!header.includes("name") || !header.includes("year")) return null;
	if (header.includes("watched date")) return "diary";
	if (header.includes("rating")) return "ratings";
	return "watched";
}

export function filesFromZip(bytes: Uint8Array): LetterboxdFiles {
	const files: LetterboxdFiles = {};
	const entries = unzipSync(bytes, { filter: (f) => classifyPath(f.name) !== null });
	for (const [name, data] of Object.entries(entries)) {
		const kind = classifyPath(name);
		if (kind) files[kind] = new TextDecoder().decode(data);
	}
	return files;
}

function filesFromFolder(dir: string): LetterboxdFiles {
	const files: LetterboxdFiles = {};
	const walk = (d: string, depth: number) => {
		if (depth > 4) return;
		for (const name of readdirSync(d)) {
			const full = join(d, name);
			const st = statSync(full);
			if (st.isDirectory()) walk(full, depth + 1);
			else if (name.toLowerCase().endsWith(".csv") && st.size < MAX_BYTES) {
				const kind = classifyPath(relative(dir, full));
				if (kind) files[kind] = readFileSync(full, "utf8");
			}
		}
	};
	walk(dir, 0);
	return files;
}

/** Reads a ZIP, a folder or a single CSV from disk. Throws a readable Error when it isn't one. */
export function readLetterboxdPath(path: string): LetterboxdFiles {
	const st = statSync(path);
	if (st.isDirectory()) return filesFromFolder(path);
	if (st.size > MAX_BYTES) throw new Error("That file is too big to be a Letterboxd export.");
	const bytes = new Uint8Array(readFileSync(path));
	if (bytes[0] === 0x50 && bytes[1] === 0x4b) return filesFromZip(bytes); // "PK": a ZIP
	const text = new TextDecoder().decode(bytes);
	const kind = classifyPath(basename(path)) ?? classifyByHeader(text);
	if (!kind) throw new Error("That doesn't look like a Letterboxd export (a ZIP, a folder, or one of its CSVs).");
	return { [kind]: text };
}

/** Pasted CSV text: one file, recognised by its header. */
export function filesFromText(text: string): LetterboxdFiles {
	const kind = classifyByHeader(text);
	return kind ? { [kind]: text } : {};
}

// --- merging into drafts ----------------------------------------------------------------

interface Film {
	name: string;
	year: number | null;
	watched: boolean;
	watchlist: boolean;
	liked: boolean;
	rating: number | null; // 0.5–5, from ratings.csv
	diaryRating: { date: string; rating: number } | null;
	dates: Set<string>;
	order: number;
}

/** Diary dates are whole days ("2024-01-03"); one that doesn't exist (2023-02-30) is left out. */
const isDiaryDate = (s: string) => isDate(s) && datePrecision(s) === "day";

/** Merges the files into one draft per film. Diary rows join to films on Name + Year. */
export function letterboxdDrafts(files: LetterboxdFiles): ImportDraft[] {
	const films = new Map<string, Film>();
	const film = (row: Record<string, string>): Film | null => {
		const name = (row.Name ?? "").trim();
		if (!name) return null;
		const year = /^\d{4}$/.test((row.Year ?? "").trim()) ? Number(row.Year) : null;
		const key = `${name.toLowerCase()}|${year ?? ""}`;
		let f = films.get(key);
		if (!f) {
			f = { name, year, watched: false, watchlist: false, liked: false, rating: null, diaryRating: null, dates: new Set(), order: films.size + 1 };
			films.set(key, f);
		}
		return f;
	};
	const rows = (text: string | undefined) => (text ? parseCsvObjects(text) : []);
	const num = (s: string | undefined) => {
		const n = Number((s ?? "").trim());
		return (s ?? "").trim() && Number.isFinite(n) && n > 0 ? n : null;
	};

	for (const r of rows(files.watched)) {
		const f = film(r);
		if (f) f.watched = true;
	}
	for (const r of rows(files.diary)) {
		const f = film(r);
		if (!f) continue;
		f.watched = true;
		const date = (r["Watched Date"] || r.Date || "").trim();
		if (isDiaryDate(date)) f.dates.add(date);
		const rating = num(r.Rating);
		if (rating !== null && (!f.diaryRating || date >= f.diaryRating.date)) f.diaryRating = { date, rating };
	}
	for (const r of rows(files.ratings)) {
		const f = film(r);
		if (!f) continue;
		f.watched = true;
		f.rating = num(r.Rating);
	}
	for (const r of rows(files.likes)) {
		const f = film(r);
		if (f) f.liked = true;
	}
	for (const r of rows(files.watchlist)) {
		const f = film(r);
		if (f) f.watchlist = true;
	}

	return [...films.values()].map((f) => {
		const warnings: string[] = [];
		// Liking a film on Letterboxd logs it as watched, so a like alone still means seen.
		const seen = f.watched || f.liked || f.rating !== null;
		const lb = f.rating ?? f.diaryRating?.rating ?? null;
		let rating = lb === null ? null : Math.round(lb * 2);
		if (rating !== null && rating < 2) {
			rating = 2;
			warnings.push("Letterboxd ½★ became ★, the lowest rating here.");
		}
		if (rating !== null && rating > 10) rating = 10;
		const dates = [...f.dates].sort();
		const what = [seen ? "watched" : "watchlist", lb !== null ? `rated ${lb}` : null, f.liked ? "liked" : null, dates.length > 1 ? `${dates.length} diary dates` : null];
		return {
			lineNo: f.order,
			raw: `${f.name}${f.year ? ` (${f.year})` : ""} · ${what.filter(Boolean).join(" · ")}`,
			title: f.name,
			kind: "movie",
			kinds: ["movie", "show"], // miniseries and episodes are logged too
			year: f.year,
			status: seen ? "completed" : "backlog",
			rating,
			provisional: rating === null ? null : seen ? false : null,
			loved: f.liked,
			progress: null,
			note: null,
			why: null,
			owned: false,
			timesCompleted: seen ? Math.max(1, dates.length) : null,
			startedOn: null,
			finishedOn: dates.at(-1) ?? null,
			warnings,
			ref: null,
		} satisfies ImportDraft;
	});
}
