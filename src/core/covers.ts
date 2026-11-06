import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import type { CoverInput } from "../shared/rpc";
import type { Db } from "./db/database";
import { nowIso, type Clock } from "./db/time";
import { ulid } from "./db/ulid";
import { fetchUserImage, FetchError, MAX_IMAGE_BYTES, type FetchFn } from "./net/http";
import { getWorkRow } from "./works";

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

async function sips(args: string[]): Promise<string> {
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

/** Stores a cover for a work: full image, JPEG thumbnail and (for manual works) its colour. */
export async function setCover(ctx: CoverCtx, workId: string, input: CoverInput): Promise<void> {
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
		const size = await imageSize(tmpFull);
		const box = work.kind === "album" ? { w: 300, h: 300 } : { w: 300, h: 450 };
		const fit = fitWithin(size.width, size.height, box.w, box.h);
		await sips(["-s", "format", "jpeg", "-s", "formatOptions", "70", "-z", String(fit.height), String(fit.width), tmpFull, "--out", tmpThumb]);
		const thumbBytes = new Uint8Array(await Bun.file(tmpThumb).arrayBuffer());
		if (sniffImage(thumbBytes)?.ext !== "jpg") throw new CoverError("The thumbnail didn't come out as JPEG.");

		let color = work.cover_color;
		if (work.source === "manual" || !color) {
			await sips(["-s", "format", "bmp", "-z", "16", "16", tmpFull, "--out", tmpBmp]);
			color = dominantColor(readBmp(new Uint8Array(await Bun.file(tmpBmp).arrayBuffer())).pixels);
		}

		// Replace any earlier cover for this work (its extension may differ).
		for (const f of readdirSync(fullDir)) if (f.startsWith(`${workId}.`)) rmSync(join(fullDir, f), { force: true });
		const fullName = `${workId}.${type.ext}`;
		await Bun.write(join(fullDir, fullName), Bun.file(tmpFull));
		await Bun.write(join(thumbDir, `${workId}.jpg`), Bun.file(tmpThumb));
		ctx.db
			.query("UPDATE works SET cover_file = ?, cover_url = COALESCE(?, cover_url), cover_color = ?, updated_at = ? WHERE id = ?")
			.run(fullName, url, color, nowIso(ctx.clock), workId);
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
	ctx.db.query("UPDATE works SET cover_file = NULL, updated_at = ? WHERE id = ?").run(nowIso(ctx.clock), workId);
}
