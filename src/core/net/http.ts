// Network entry points: sourceFetch.ts (source API calls) and images.ts (cover images) both check the
// allowlist on every redirect hop. fetchUserImage here is the one exception: a cover URL you paste yourself.

export const USER_AGENT = "Compendium/1.0.1 ( https://github.com/trisslazaj/compendium )";
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_REDIRECTS = 5;

export class FetchError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "FetchError";
	}
}

export type FetchFn = (input: string | URL, init?: RequestInit) => Promise<Response>;

/**
 * Downloads an image from a URL the user pasted. Any https host is allowed, but every redirect hop
 * must stay on https, the answer must be an image, and it must fit in 10 MB.
 */
export async function fetchUserImage(
	raw: string,
	opts: { fetch?: FetchFn; timeoutMs?: number } = {},
): Promise<{ bytes: Uint8Array; contentType: string; finalUrl: string }> {
	const doFetch = opts.fetch ?? fetch;
	let url: URL;
	try {
		url = new URL(raw.trim());
	} catch {
		throw new FetchError("That doesn't look like a link.");
	}
	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		if (url.protocol !== "https:") throw new FetchError("Only https:// links are allowed.");
		let res: Response;
		try {
			res = await doFetch(url, {
				redirect: "manual",
				headers: { "User-Agent": USER_AGENT, Accept: "image/*" },
				signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
			});
		} catch (e) {
			throw new FetchError(e instanceof Error && e.name === "TimeoutError" ? "The server took too long to answer." : "Couldn't reach that server.");
		}
		if (res.status >= 300 && res.status < 400) {
			const location = res.headers.get("location");
			if (!location) throw new FetchError(`The server redirected (${res.status}) without saying where.`);
			url = new URL(location, url);
			continue;
		}
		if (!res.ok) throw new FetchError(`The server answered ${res.status}.`);
		const contentType = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
		if (!contentType.startsWith("image/")) throw new FetchError("That link isn't an image.");
		const declared = Number(res.headers.get("content-length") ?? 0);
		if (declared > MAX_IMAGE_BYTES) throw new FetchError("That image is over 10 MB.");
		const bytes = await readCapped(res, MAX_IMAGE_BYTES);
		return { bytes, contentType, finalUrl: url.toString() };
	}
	throw new FetchError("Too many redirects.");
}

async function readCapped(res: Response, max: number): Promise<Uint8Array> {
	if (!res.body) return new Uint8Array(await res.arrayBuffer());
	const chunks: Uint8Array[] = [];
	let total = 0;
	for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
		total += chunk.byteLength;
		if (total > max) throw new FetchError("That image is over 10 MB.");
		chunks.push(chunk);
	}
	const out = new Uint8Array(total);
	let offset = 0;
	for (const c of chunks) {
		out.set(c, offset);
		offset += c.byteLength;
	}
	return out;
}
