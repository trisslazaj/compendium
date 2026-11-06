// API keys live in the macOS Keychain, one item per account, under the app's service name.
// They're written and read with macOS's own /usr/bin/security tool. The secret goes in on stdin
// (security -i), never as a command-line argument, so it never shows up in process listings.
// Secrets never leave the main process: the UI only ever learns whether a key is set.

export const SECRET_ACCOUNTS = [
	"tmdb_token",
	"igdb_client_id",
	"igdb_client_secret",
	"igdb_access_token",
	"hardcover_token",
	"lastfm_api_key",
] as const;
export type SecretAccount = (typeof SECRET_ACCOUNTS)[number];

export const isSecretAccount = (s: string): s is SecretAccount =>
	(SECRET_ACCOUNTS as readonly string[]).includes(s);

export interface SecretStore {
	get(account: SecretAccount): Promise<string | null>;
	set(account: SecretAccount, value: string): Promise<void>;
	delete(account: SecretAccount): Promise<void>;
}

export class InvalidSecretError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "InvalidSecretError";
	}
}

/** Trims and checks a pasted key. API keys and tokens are printable ASCII without spaces or quotes. */
export function normalizeSecret(raw: string): string {
	const value = raw.trim();
	if (value.length === 0) throw new InvalidSecretError("The key is empty.");
	if (value.length > 4096) throw new InvalidSecretError("That's too long to be an API key.");
	if (!/^[\x21-\x7e]+$/.test(value) || /["'\\]/.test(value)) {
		throw new InvalidSecretError("API keys can't contain spaces, quotes or backslashes. Check what was pasted.");
	}
	return value;
}

const SECURITY = "/usr/bin/security";
const NOT_FOUND = 44; // security's exit code when the item doesn't exist

async function run(args: string[], stdin?: string) {
	const proc = Bun.spawn([SECURITY, ...args], {
		stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin),
		stdout: "pipe",
		stderr: "pipe",
	});
	const [stdout, stderr, code] = await Promise.all([
		new Response(proc.stdout).text(),
		new Response(proc.stderr).text(),
		proc.exited,
	]);
	return { code, stdout, stderr };
}

export function keychainStore(service: string): SecretStore {
	const get = async (account: SecretAccount): Promise<string | null> => {
		const r = await run(["find-generic-password", "-s", service, "-a", account, "-w"]);
		if (r.code === NOT_FOUND) return null;
		if (r.code !== 0) throw new Error(`Keychain read failed (${r.code}): ${r.stderr.trim()}`);
		return r.stdout.replace(/\n$/, "");
	};
	return {
		get,
		async set(account, value) {
			const v = normalizeSecret(value);
			const r = await run(["-i"], `add-generic-password -U -s "${service}" -a "${account}" -w "${v}"\n`);
			if (r.code !== 0 || r.stderr.trim()) throw new Error(`Keychain write failed: ${r.stderr.trim() || r.code}`);
			// Read it back so a silent failure can't look like success.
			if ((await get(account)) !== v) throw new Error("Keychain write could not be verified.");
		},
		async delete(account) {
			const r = await run(["delete-generic-password", "-s", service, "-a", account]);
			if (r.code !== 0 && r.code !== NOT_FOUND) {
				throw new Error(`Keychain delete failed (${r.code}): ${r.stderr.trim()}`);
			}
		},
	};
}

/** In-memory store for tests and the browser preview. */
export function memoryStore(initial: Partial<Record<SecretAccount, string>> = {}): SecretStore {
	const data = new Map<SecretAccount, string>(Object.entries(initial) as [SecretAccount, string][]);
	return {
		async get(account) {
			return data.get(account) ?? null;
		},
		async set(account, value) {
			data.set(account, normalizeSecret(value));
		},
		async delete(account) {
			data.delete(account);
		},
	};
}
