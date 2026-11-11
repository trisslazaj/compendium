// ZIP files for "Export everything" (docs/SPEC.md, "Export and backup"). An export can hold
// thousands of covers, so neither direction ever holds the whole archive in memory:
// - writing streams through fflate's Zip one file at a time, straight to disk;
// - reading uses the archive's table of contents (the central directory at the end of the file)
//   and reads one file's bytes only when it's asked for.
// There's no ZIP64, so an archive tops out at 4 GB and 65,535 files, far more than an export needs.
import { fstatSync, openSync, closeSync, readSync, writeSync } from "node:fs";
import { inflateSync, Zip, ZipDeflate, ZipPassThrough } from "fflate";

export class ZipError extends Error {}

const DAMAGED = "That ZIP is damaged or incomplete.";
// 32-bit sizes and offsets, with room left for the table of contents at the end.
const MAX_ARCHIVE_BYTES = 0xffff_ffff - 64 * 1024 * 1024;
const MAX_FILES = 0xffff;

// --- writing -----------------------------------------------------------------------------

/** Writes a ZIP into an open file, one entry at a time. Call end() last, or the ZIP isn't valid. */
export class ZipWriter {
	private readonly zip: Zip;
	private bytes = 0;
	private files = 0;
	private failure: Error | null = null;

	constructor(fd: number) {
		// fflate hands over each finished piece synchronously, so it goes to disk at once.
		this.zip = new Zip((err, chunk) => {
			if (err) this.failure = err;
			else {
				writeAll(fd, chunk);
				this.bytes += chunk.length;
			}
		});
	}

	/** Adds a file. Covers are stored as they are (JPEG, PNG and WebP are compressed already); text is deflated. */
	add(name: string, data: Uint8Array, compress: boolean): void {
		if (++this.files > MAX_FILES || this.bytes + data.length > MAX_ARCHIVE_BYTES) {
			throw new ZipError("That's more than one ZIP can hold (4 GB or 65,535 files).");
		}
		const file = compress ? new ZipDeflate(name, { level: 6 }) : new ZipPassThrough(name);
		this.zip.add(file);
		file.push(data, true);
		if (this.failure) throw this.failure;
	}

	/** Writes the table of contents. */
	end(): void {
		this.zip.end();
		if (this.failure) throw this.failure;
	}
}

function writeAll(fd: number, chunk: Uint8Array) {
	for (let done = 0; done < chunk.length; ) done += writeSync(fd, chunk, done, chunk.length - done);
}

// --- reading -----------------------------------------------------------------------------

export interface ZipEntry {
	name: string;
	/** 0 stored, 8 deflated. */
	method: number;
	flags: number;
	crc: number;
	compressedSize: number;
	size: number;
	/** Where the entry's local header starts. */
	offset: number;
}

export interface ZipArchive {
	entries: ZipEntry[];
	/** One entry's bytes, checked against its size and CRC. Refuses anything over maxBytes before reading it. */
	read(entry: ZipEntry, maxBytes: number): Uint8Array;
	close(): void;
}

const u16 = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);
const u32 = (b: Uint8Array, i: number) => (b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16) | (b[i + 3]! << 24)) >>> 0;

/** Exactly `length` bytes from `position`; a file that ends sooner is damaged. */
function readAt(fd: number, position: number, length: number): Uint8Array {
	const out = new Uint8Array(length);
	for (let done = 0; done < length; ) {
		const n = readSync(fd, out, done, length - done, position + done);
		if (n === 0) throw new ZipError(DAMAGED);
		done += n;
	}
	return out;
}

/** Opens a ZIP and reads its table of contents. Throws ZipError when it isn't a whole ZIP. */
export function openZip(path: string): ZipArchive {
	const fd = openSync(path, "r");
	try {
		const size = fstatSync(fd).size;
		// The end record is the last 22 bytes, plus a comment of up to 64 KB: search backwards for it.
		const tailStart = Math.max(0, size - (22 + 0xffff));
		const tail = readAt(fd, tailStart, size - tailStart);
		let end = -1;
		for (let i = tail.length - 22; i >= 0; i--) {
			if (u32(tail, i) === 0x06054b50) {
				end = i;
				break;
			}
		}
		if (end < 0) throw new ZipError(DAMAGED);
		const count = u16(tail, end + 10);
		const dirSize = u32(tail, end + 12);
		const dirOffset = u32(tail, end + 16);
		if (count === 0xffff || dirOffset === 0xffff_ffff) throw new ZipError("That ZIP is too big for Compendium to read.");
		if (dirOffset + dirSize > tailStart + end) throw new ZipError(DAMAGED);

		const dir = readAt(fd, dirOffset, dirSize);
		const names = new TextDecoder();
		const entries: ZipEntry[] = [];
		for (let p = 0, n = 0; n < count; n++) {
			if (p + 46 > dir.length || u32(dir, p) !== 0x02014b50) throw new ZipError(DAMAGED);
			const nameLength = u16(dir, p + 28);
			entries.push({
				flags: u16(dir, p + 8),
				method: u16(dir, p + 10),
				crc: u32(dir, p + 16),
				compressedSize: u32(dir, p + 20),
				size: u32(dir, p + 24),
				offset: u32(dir, p + 42),
				name: names.decode(dir.subarray(p + 46, p + 46 + nameLength)),
			});
			p += 46 + nameLength + u16(dir, p + 30) + u16(dir, p + 32);
		}

		return {
			entries,
			read(entry, maxBytes) {
				if (entry.flags & 1) throw new ZipError("That ZIP is password-protected.");
				if (entry.size > maxBytes) throw new ZipError(`${entry.name} in that ZIP is too big.`);
				if (entry.method !== 0 && entry.method !== 8) throw new ZipError(`${entry.name} in that ZIP is compressed in a way Compendium can't read.`);
				const header = readAt(fd, entry.offset, 30);
				if (u32(header, 0) !== 0x04034b50) throw new ZipError(DAMAGED);
				const start = entry.offset + 30 + u16(header, 26) + u16(header, 28);
				if (start + entry.compressedSize > dirOffset) throw new ZipError(DAMAGED);
				const raw = readAt(fd, start, entry.compressedSize);
				let data: Uint8Array;
				try {
					// Inflating into a buffer of the promised size means a lying entry can't balloon in memory.
					data = entry.method === 0 ? raw : inflateSync(raw, { out: new Uint8Array(entry.size) });
				} catch {
					throw new ZipError(DAMAGED);
				}
				if (data.length !== entry.size || Bun.hash.crc32(data) >>> 0 !== entry.crc) throw new ZipError(DAMAGED);
				return data;
			},
			close: () => closeSync(fd),
		};
	} catch (e) {
		closeSync(fd);
		throw e;
	}
}

/**
 * A name that stays inside the folder it would be unpacked into: relative, forward slashes only,
 * no "." or ".." parts, no empty parts (except the trailing slash of a folder entry).
 */
export function isSafeEntryName(name: string): boolean {
	if (!name || name.length > 255 || name.startsWith("/") || name.includes("\\") || name.includes("\0") || /^[A-Za-z]:/.test(name)) return false;
	const parts = name.split("/");
	return parts.every((part, i) => part !== "." && part !== ".." && (part !== "" || i === parts.length - 1));
}
