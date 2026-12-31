import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import type { CoverInput } from "../shared/rpc";
import type { Db } from "./db/database";
import { nowIso, type Clock } from "./db/time";
import { ulid } from "./db/ulid";
import { fetchUserImage, FetchError, MAX_IMAGE_BYTES, type FetchFn } from "./net/http";
import { getWorkRow, type WorkRow } from "./works";

// Covers live in the data folder: covers/full/{work_id}.{ext} as downloaded, and
// covers/thumb/{work_id}.jpg made with macOS's sips (JPEG, quality 70, never upscaled).

export class CoverError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "CoverError";
	}
}

const SIPS = "/usr/bin/sips";

/** Recognises common image formats by their first bytes (never trust a file name or header). */
export function sniffImage(b: Uint8Array): { ext: string } | null {
	const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x);
	if (at(0, 0xff, 0xd8, 0xff)) return { ext: "jpg" };
	if (at(0, 0x89, 0x50, 0x4e, 0x47)) return { ext: "png" };
	if (at(0, 0x47, 0x49, 0x46, 0x38)) return { ext: "gif" };
	if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return { ext: "webp" };
	if (at(4, 0x66, 0x74, 0x79, 0x70) && (at(8, 0x68, 0x65, 0x69, 0x63) || at(8, 0x6d, 0x69, 0x66, 0x31) || at(8, 0x68, 0x65, 0x69, 0x78)))
		return { ext: "heic" };
	if (at(4, 0x66, 0x74, 0x79, 0x70) && at(8, 0x61, 0x76, 0x69, 0x66)) return { ext: "avif" };
	if (at(0, 0x49, 0x49, 0x2a, 0x00) || at(0, 0x4d, 0x4d, 0x00, 0x2a)) return { ext: "tiff" };
	return null;
}

export async function sips(args: string[]): Promise<string> {
	const proc = Bun.spawn([SIPS, ...args], { stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	if (code !== 0) throw new CoverError(`Couldn't process that image (${err.trim() || `sips exit ${code}`}).`);
	return out;
}

export async function imageSize(path: string): Promise<{ width: number; height: number }> {
	const out = await sips(["-g", "pixelWidth", "-g", "pixelHeight", path]);
	const width = Number(/pixelWidth:\s*(\d+)/.exec(out)?.[1]);
	const height = Number(/pixelHeight:\s*(\d+)/.exec(out)?.[1]);
	if (!width || !height) throw new CoverError("Couldn't read that image's size.");
	return { width, height };
}

/** Size that fits inside the box, keeping proportions, never larger than the original. */
export function fitWithin(w: number, h: number, boxW: number, boxH: number) {
	const scale = Math.min(boxW / w, boxH / h, 1);
	return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** Reads a small 24/32-bit BMP (as written by sips) into RGB pixels. */
export function readBmp(b: Uint8Array): { width: number; height: number; pixels: [number, number, number][] } {
	const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
	if (b[0] !== 0x42 || b[1] !== 0x4d) throw new CoverError("Not a BMP.");
	const offset = dv.getUint32(10, true);
	const width = dv.getInt32(18, true);
	const rawHeight = dv.getInt32(22, true);
	const bpp = dv.getUint16(28, true);
	if (bpp !== 24 && bpp !== 32) throw new CoverError(`Unsupported BMP depth ${bpp}.`);
	const height = Math.abs(rawHeight);
	const bytesPerPixel = bpp / 8;
	const rowSize = Math.ceil((width * bytesPerPixel) / 4) * 4;
	const pixels: [number, number, number][] = [];
	for (let y = 0; y < height; y++) {
		const row = offset + y * rowSize;
		for (let x = 0; x < width; x++) {
			const i = row + x * bytesPerPixel;
			pixels.push([b[i + 2]!, b[i + 1]!, b[i]!]);
		}
	}
	return { width, height, pixels };
}

/**
 * Picks a cover's characteristic colour: pixels are bucketed by hue and weighted by saturation and
 * brightness, so a small vivid area beats a large grey one. Mostly-grey covers get their average.
 */
export function dominantColor(pixels: [number, number, number][]): string {
	const buckets = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
	let avg = [0, 0, 0];
	for (const [r, g, b] of pixels) {
		avg = [avg[0]! + r, avg[1]! + g, avg[2]! + b];
		const max = Math.max(r, g, b) / 255;
		const min = Math.min(r, g, b) / 255;
		const s = max === 0 ? 0 : (max - min) / max;
		const weight = s * s * max;
		if (weight < 0.02) continue;
		let h = 0;
		const d = max - min;
		if (d > 0) {
			const [rn, gn, bn] = [r / 255, g / 255, b / 255];
			if (max === rn) h = ((gn - bn) / d) % 6;
			else if (max === gn) h = (bn - rn) / d + 2;
			else h = (rn - gn) / d + 4;
			h = (h * 60 + 360) % 360;
		}
		const bucket = buckets[Math.floor(h / 30) % 12]!;
		bucket.w += weight;
		bucket.r += r * weight;
		bucket.g += g * weight;
		bucket.b += b * weight;
	}
	const best = buckets.reduce((a, b) => (b.w > a.w ? b : a));
	const hex = (v: number) => Math.round(v).toString(16).padStart(2, "0");
	if (best.w < pixels.length * 0.03) {
		const n = Math.max(pixels.length, 1);
		return `#${hex(avg[0]! / n)}${hex(avg[1]! / n)}${hex(avg[2]! / n)}`;
	}
	return `#${hex(best.r / best.w)}${hex(best.g / best.w)}${hex(best.b / best.w)}`;
}

export interface CoverCtx {
	db: Db;
	dataDir: string;
	clock?: Clock;
	fetch?: FetchFn;
}

async function readInput(input: CoverInput, fetchFn?: FetchFn): Promise<{ bytes: Uint8Array; url: string | null }> {
	if ("url" in input) {
		try {
			const r = await fetchUserImage(input.url, { fetch: fetchFn });
			return { bytes: r.bytes, url: r.finalUrl };
		} catch (e) {
			if (e instanceof FetchError) throw new CoverError(e.message);
			throw e;
		}
	}
	let size: number;
	try {
		size = statSync(input.path).size;
	} catch {
		throw new CoverError("That file can't be read.");
	}
	if (size > MAX_IMAGE_BYTES) throw new CoverError("That image is over 10 MB.");
	return { bytes: new Uint8Array(await Bun.file(input.path).arrayBuffer()), url: null };
}

/** Writes a JPEG thumbnail (quality 70) that fits 300×450, or 300×300 for albums. Small covers are never upscaled. */
async function writeThumbnail(fullPath: string, thumbPath: string, kind: string): Promise<void> {
	const size = await imageSize(fullPath);
	const box = kind === "album" ? { w: 300, h: 300 } : { w: 300, h: 450 };
	const fit = fitWithin(size.width, size.height, box.w, box.h);
	await sips(["-s", "format", "jpeg", "-s", "formatOptions", "70", "-z", String(fit.height), String(fit.width), fullPath, "--out", thumbPath]);
	const thumbBytes = new Uint8Array(await Bun.file(thumbPath).arrayBuffer());
	if (sniffImage(thumbBytes)?.ext !== "jpg") throw new CoverError("The thumbnail didn't come out as JPEG.");
}

/** Stores a cover for a work: full image, JPEG thumbnail and (for manual works) its colour. */
export async function setCover(ctx: CoverCtx, workId: string, input: CoverInput, source?: { url: string; expected: WorkRow }): Promise<void> {
	const work = getWorkRow(ctx.db, workId);
	if (!work) throw new CoverError("No such work.");
	const { bytes, url } = await readInput(input, ctx.fetch);
	const type = sniffImage(bytes);
	if (!type) throw new CoverError("That file isn't an image Compendium can read (JPEG, PNG, WebP, GIF, HEIC, AVIF or TIFF).");

	const fullDir = join(ctx.dataDir, "covers", "full");
	const thumbDir = join(ctx.dataDir, "covers", "thumb");
	const tmpDir = join(ctx.dataDir, "tmp");
	for (const d of [fullDir, thumbDir, tmpDir]) mkdirSync(d, { recursive: true });

	// Work in tmp/, then move into place, so a failure never leaves a half-written cover.
	const stamp = ulid();
	const tmpFull = join(tmpDir, `${stamp}.${type.ext}`);
	const tmpThumb = join(tmpDir, `${stamp}-thumb.jpg`);
	const tmpBmp = join(tmpDir, `${stamp}.bmp`);
	try {
		await Bun.write(tmpFull, bytes);
		await writeThumbnail(tmpFull, tmpThumb, work.kind);

		let color = work.cover_color;
		if (work.source === "manual" || !color) {
			await sips(["-s", "format", "bmp", "-z", "16", "16", tmpFull, "--out", tmpBmp]);
			color = dominantColor(readBmp(new Uint8Array(await Bun.file(tmpBmp).arrayBuffer())).pixels);
		}

		// A slow background request must not overwrite a newer choice, removal or rematch.
		if (source) {
			const current = getWorkRow(ctx.db, workId);
			const prev = source.expected;
			if (!current || current.source_id !== prev.source_id || current.source !== prev.source || current.cover_file !== prev.cover_file ||
				current.cover_url !== prev.cover_url || current.updated_at !== prev.updated_at) return;
		}
		// Replace any earlier cover for this work (its extension may differ).
		const fullName = `${workId}.${type.ext}`;
		renameSync(tmpFull, join(fullDir, fullName));
		renameSync(tmpThumb, join(thumbDir, `${workId}.jpg`));
		for (const f of readdirSync(fullDir)) if (f !== fullName && f.startsWith(`${workId}.`)) rmSync(join(fullDir, f), { force: true });
		ctx.db
			.query("UPDATE works SET cover_file = ?, cover_url = COALESCE(?, cover_url), cover_color = ?, updated_at = ? WHERE id = ?")
			.run(fullName, source?.url ?? url, color, nowIso(ctx.clock), workId);
	} finally {
		for (const f of [tmpFull, tmpThumb, tmpBmp]) rmSync(f, { force: true });
	}
}

export function removeCover(ctx: CoverCtx, workId: string): void {
	const fullDir = join(ctx.dataDir, "covers", "full");
	try {
		for (const f of readdirSync(fullDir)) if (f.startsWith(`${workId}.`)) rmSync(join(fullDir, f), { force: true });
	} catch {
		// no covers folder yet
	}
	rmSync(join(ctx.dataDir, "covers", "thumb", `${workId}.jpg`), { force: true });
	// Remember deliberate removal separately from a download that never finished.
	ctx.db.query(`UPDATE works SET cover_file = NULL,
		cover_url = CASE WHEN source = 'igdb' THEN NULL ELSE cover_url END,
		overrides = CASE WHEN source = 'igdb' THEN json_set(overrides, '$.cover', json('true')) ELSE overrides END,
		updated_at = ? WHERE id = ?`).run(nowIso(ctx.clock), workId);
}

// --- after a restore (src/core/backup.ts) ------------------------------------------------

/** A plain file name like "<work id>.jpg": safe to join onto covers/full or covers/thumb. */
export const isCoverFileName = (name: unknown): name is string => typeof name === "string" && /^[A-Za-z0-9_-]{1,64}\.[A-Za-z0-9]{1,5}$/.test(name);

/**
 * Makes the thumbnail of every work whose full-size cover is on disk but whose thumbnail isn't.
 * Written in tmp/ and moved into place, like setCover. Returns how many it made.
 */
export async function makeMissingThumbnails(ctx: Pick<CoverCtx, "db" | "dataDir">): Promise<number> {
	const rows = ctx.db.query("SELECT id, kind, cover_file FROM works WHERE cover_file IS NOT NULL ORDER BY rowid").all() as { id: string; kind: string; cover_file: string }[];
	const tmpDir = join(ctx.dataDir, "tmp");
	let made = 0;
	for (const r of rows) {
		const thumbName = `${r.id}.jpg`;
		if (!isCoverFileName(r.cover_file) || !isCoverFileName(thumbName)) continue;
		const full = join(ctx.dataDir, "covers", "full", r.cover_file);
		const thumb = join(ctx.dataDir, "covers", "thumb", thumbName);
		if (!existsSync(full) || existsSync(thumb)) continue;
		const tmp = join(tmpDir, `${ulid()}-thumb.jpg`);
		try {
			mkdirSync(tmpDir, { recursive: true });
			mkdirSync(join(ctx.dataDir, "covers", "thumb"), { recursive: true });
			await writeThumbnail(full, tmp, r.kind);
			renameSync(tmp, thumb);
			made++;
		} catch {
			// An image sips can't read keeps no thumbnail; the library shows placeholder art for it.
		} finally {
			rmSync(tmp, { force: true });
		}
	}
	return made;
}

/** How many covers download at once after a restore. Few, so a search you run meanwhile never waits behind hundreds. */
const REFILL_WORKERS = 3;

export interface CoverRefill {
	/** Starts a pass (or queues one after the pass that's running). Returns how many covers are missing now. */
	start(): number;
}

/**
 * Brings back covers a restore couldn't: every work whose cover file isn't on disk downloads it
 * again from cover_url, in the background. `store` is the source service's storeCover, so each
 * download goes through the host allowlist, the image cache and the per-host rate limiters like
 * any other. Hand-made works are skipped: their covers can't be downloaded, so a restore copies
 * them back instead. A download that fails leaves the work as it was, to be tried at the next start.
 */
export function createCoverRefill(deps: {
	db: Db;
	dataDir: string;
	store: (workId: string, coverUrl: string | null) => Promise<void>;
	/** Called every few seconds while covers land, and once at the end, so the window can refresh. */
	onChange?: () => void;
}): CoverRefill {
	let running: Promise<void> | null = null;
	let again = false;

	function missing() {
		// Legacy nulls on other sources can be intentional. Recover never-downloaded game art
		// by IGDB id even when the metadata contained no primary URL.
		const rows = deps.db.query(`SELECT id, cover_file, cover_url FROM works
			WHERE source <> 'manual' AND (
				(cover_file IS NOT NULL AND cover_url LIKE 'https://%') OR
				(cover_file IS NULL AND source = 'igdb' AND source_id IS NOT NULL AND
				 COALESCE(json_extract(overrides, '$.cover'), 0) = 0)
			) ORDER BY rowid`).all() as { id: string; cover_file: string | null; cover_url: string | null }[];
		return rows.filter((r) => isCoverFileName(r.id + ".jpg") &&
			(r.cover_file === null || (isCoverFileName(r.cover_file) && !existsSync(join(deps.dataDir, "covers", "full", r.cover_file)))));
	}

	async function drain() {
		do {
			again = false;
			const queue = missing();
			let told = Date.now();
			const worker = async () => {
				for (let w = queue.shift(); w; w = queue.shift()) {
					try {
						await deps.store(w.id, w.cover_url);
					} catch {
						// storeCover never throws; this keeps one bad cover from stopping the rest
					}
					if (Date.now() - told > 2000) {
						told = Date.now();
						deps.onChange?.();
					}
				}
			};
			await Promise.all(Array.from({ length: REFILL_WORKERS }, worker));
		} while (again);
		deps.onChange?.();
	}

	return {
		start() {
			const count = missing().length;
			if (count === 0) return 0;
			if (running) again = true;
			else running = drain().finally(() => (running = null));
			return count;
		},
	};
}
