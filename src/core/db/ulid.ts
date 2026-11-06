// ULIDs: 26-character IDs that sort by creation time (48-bit ms timestamp + 80 random bits),
// written in Crockford base32. https://github.com/ulid/spec

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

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
	const bytes = crypto.getRandomValues(new Uint8Array(10));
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
