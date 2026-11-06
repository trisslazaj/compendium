// ULIDs: 26-character IDs that sort by creation time (48-bit ms timestamp + 80 random bits),
// written in Crockford base32. https://github.com/ulid/spec

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

// Monotonic within a millisecond: IDs made in the same ms reuse the random part plus one, so they
// still sort in the order they were made (the history timeline relies on this).
let lastTime = -1;
let lastRandom: Uint8Array | null = null;

function nextRandom(now: number): Uint8Array {
	if (now === lastTime && lastRandom) {
		const r = new Uint8Array(lastRandom);
		for (let i = r.length - 1; i >= 0; i--) {
			if (r[i] === 0xff) r[i] = 0;
			else {
				r[i]! += 1;
				break;
			}
		}
		lastRandom = r;
		return r;
	}
	lastTime = now;
	lastRandom = crypto.getRandomValues(new Uint8Array(10));
	return lastRandom;
}

export function ulid(now: number = Date.now()): string {
	if (!Number.isInteger(now) || now < 0 || now > 2 ** 48 - 1) {
		throw new RangeError(`ulid: timestamp out of range: ${now}`);
	}
	let time = "";
	let t = now;
	for (let i = 0; i < 10; i++) {
		time = ALPHABET[t % 32] + time;
		t = Math.floor(t / 32);
	}
	const bytes = nextRandom(now);
	let random = "";
	// 80 bits -> 16 base32 characters, 5 bits at a time.
	let buffer = 0;
	let bits = 0;
	for (const byte of bytes) {
		buffer = (buffer << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			random += ALPHABET[(buffer >> (bits - 5)) & 31];
			bits -= 5;
		}
		buffer &= (1 << bits) - 1;
	}
	return time + random;
}

export const isUlid = (s: string) => /^[0-9A-HJKMNP-TV-Z]{26}$/.test(s);
