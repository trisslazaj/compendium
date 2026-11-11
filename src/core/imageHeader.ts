// What kind of image a file is and how big it is, read from its first bytes. The Commonplace keeps
// pasted images (src/core/clips.ts) and stores their size, so the window can lay a note out before the
// picture loads. Only the four formats every WebKit shows are accepted: PNG, JPEG, WebP and GIF.
// The type always comes from the bytes, never from a file name or a declared type.

export type ImageType = "png" | "jpg" | "webp" | "gif";

export interface ImageHeader {
	type: ImageType;
	/** As the image is shown: a JPEG whose EXIF orientation turns it sideways has its sides swapped. */
	width: number;
	height: number;
}

/** The image's type and size, or null when it isn't a PNG, JPEG, WebP or GIF this can read. */
export function readImageHeader(b: Uint8Array): ImageHeader | null {
	const at = (i: number, ...v: number[]) => i + v.length <= b.length && v.every((x, k) => b[i + k] === x);
	const size = (type: ImageType, width: number, height: number): ImageHeader | null =>
		width > 0 && height > 0 ? { type, width, height } : null;

	// PNG: the signature, then the IHDR chunk with width and height as 32-bit big-endian numbers.
	if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) && at(12, 0x49, 0x48, 0x44, 0x52)) {
		return b.length >= 24 ? size("png", u32be(b, 16), u32be(b, 20)) : null;
	}
	// GIF87a or GIF89a: the logical screen's width and height, 16-bit little-endian.
	if (at(0, 0x47, 0x49, 0x46, 0x38) && (at(4, 0x37, 0x61) || at(4, 0x39, 0x61))) {
		return b.length >= 10 ? size("gif", u16le(b, 6), u16le(b, 8)) : null;
	}
	// WebP: a RIFF file whose first chunk says which of the three encodings it is.
	if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return webp(b);
	// JPEG: walk the segments to the frame header.
	if (at(0, 0xff, 0xd8, 0xff)) return jpeg(b);
	return null;
}

const u16le = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);
const u16be = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!;
const u24le = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);
const u32be = (b: Uint8Array, i: number) => ((b[i]! << 24) >>> 0) + (b[i + 1]! << 16) + (b[i + 2]! << 8) + b[i + 3]!;
const u32le = (b: Uint8Array, i: number) => (b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16) | (b[i + 3]! << 24)) >>> 0;

/** https://developers.google.com/speed/webp/docs/riff_container */
function webp(b: Uint8Array): ImageHeader | null {
	if (b.length < 30) return null;
	const chunk = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!);
	let width = 0;
	let height = 0;
	if (chunk === "VP8 ") {
		// Lossy: a key frame's start code, then 14-bit width and height.
		if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
		width = u16le(b, 26) & 0x3fff;
		height = u16le(b, 28) & 0x3fff;
	} else if (chunk === "VP8L") {
		// Lossless: a signature byte, then width - 1 and height - 1 in 14 bits each.
		if (b[20] !== 0x2f) return null;
		const bits = u32le(b, 21);
		width = (bits & 0x3fff) + 1;
		height = ((bits >>> 14) & 0x3fff) + 1;
	} else if (chunk === "VP8X") {
		// Extended (animation, alpha, metadata): the canvas size minus one, 24 bits each.
		width = u24le(b, 24) + 1;
		height = u24le(b, 27) + 1;
	} else return null;
	return width > 0 && height > 0 ? { type: "webp", width, height } : null;
}

/** Start-of-frame markers carry the size: C0–CF, except C4 (Huffman tables), C8 (reserved) and CC (arithmetic coding). */
const isFrameMarker = (m: number) => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

function jpeg(b: Uint8Array): ImageHeader | null {
	let orientation = 1;
	let i = 2;
	while (i + 4 <= b.length) {
		if (b[i] !== 0xff) return null;
		const marker = b[i + 1]!;
		// Padding before a marker, and markers with no length (restart markers, start of image).
		if (marker === 0xff) {
			i++;
			continue;
		}
		if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
			i += 2;
			continue;
		}
		// The image data starts (or the file ends) before any frame header: not something to keep.
		if (marker === 0xda || marker === 0xd9) return null;
		const length = u16be(b, i + 2);
		if (length < 2) return null;
		if (marker === 0xe1) orientation = exifOrientation(b, i + 4, i + 2 + length) ?? orientation;
		if (isFrameMarker(marker)) {
			if (i + 9 > b.length) return null;
			const height = u16be(b, i + 5);
			const width = u16be(b, i + 7);
			if (!width || !height) return null;
			// Orientations 5 to 8 turn the picture a quarter, so it shows taller than it's stored (or wider).
			return orientation >= 5 && orientation <= 8 ? { type: "jpg", width: height, height: width } : { type: "jpg", width, height };
		}
		i += 2 + length;
	}
	return null;
}

/**
 * The orientation tag (0x0112) from an APP1 "Exif" segment between `start` and `end`, or null.
 * EXIF is a small TIFF file: a byte order ("II" little-endian, "MM" big-endian), then the first
 * directory of 12-byte entries.
 */
function exifOrientation(b: Uint8Array, start: number, end: number): number | null {
	end = Math.min(end, b.length);
	// "Exif" and two zero bytes, then the TIFF header.
	if (start + 14 > end || String.fromCharCode(b[start]!, b[start + 1]!, b[start + 2]!, b[start + 3]!) !== "Exif") return null;
	const tiff = start + 6;
	const little = b[tiff] === 0x49 && b[tiff + 1] === 0x49;
	if (!little && !(b[tiff] === 0x4d && b[tiff + 1] === 0x4d)) return null;
	const u16 = (i: number) => (little ? u16le(b, i) : u16be(b, i));
	const u32 = (i: number) => (little ? u32le(b, i) : u32be(b, i));
	if (u16(tiff + 2) !== 42) return null;
	const dir = tiff + u32(tiff + 4);
	if (dir + 2 > end) return null;
	const count = u16(dir);
	for (let k = 0; k < count; k++) {
		const entry = dir + 2 + k * 12;
		if (entry + 12 > end) return null;
		if (u16(entry) === 0x0112) return u16(entry + 8);
	}
	return null;
}
