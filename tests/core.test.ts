import { describe, expect, test } from "bun:test";
import { createCore, type Shell } from "../src/core/app";
import { openDatabase } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import { InvalidSecretError, keychainStore, memoryStore, normalizeSecret } from "../src/core/secrets";
import { isUlid, ulid } from "../src/core/db/ulid";
import { nowIso, stampLocal, todayLocal } from "../src/core/db/time";

function makeCore(shellOverrides: Partial<Shell> = {}) {
	const db = openDatabase(":memory:");
	migrate(db);
	const secrets = memoryStore();
	const calls: string[] = [];
	const shell: Shell = {
		async pickFolder() {
			return "/Users/me/Backups";
		},
		async pickImageFile() {
			return null;
		},
		async pickImportFile() {
			return null;
		},
		reveal: (p) => calls.push(`reveal:${p}`),
		openExternal: (u) => calls.push(`open:${u}`),
		...shellOverrides,
	};
	const core = createCore({
		db,
		secrets,
		shell,
		app: { name: "Compendium", version: "0.1.0", channel: "test", dataDir: "/data", dbPath: ":memory:", snapshot: null },
	});
	return { core, secrets, calls };
}

describe("API keys", () => {
	test("saved keys are reported as saved, never returned", async () => {
		const { core } = makeCore();
		expect(await core.saveKey({ account: "tmdb_token", value: "  eyJhbGciOi.secret-value  " })).toEqual({ ok: true });
		const sources = await core.getSources({});
		const tmdb = sources.find((s) => s.id === "tmdb")!;
		expect(tmdb.enabled).toBe(true);
		expect(tmdb.keys).toEqual([{ account: "tmdb_token", label: "API Read Access Token", saved: true }]);
		expect(JSON.stringify(sources)).not.toContain("secret-value");
	});

	test("a source with two keys is on only when both are saved", async () => {
		const { core } = makeCore();
		await core.saveKey({ account: "igdb_client_id", value: "abc123" });
		expect((await core.getSources({})).find((s) => s.id === "igdb")!.enabled).toBe(false);
		await core.saveKey({ account: "igdb_client_secret", value: "def456" });
		expect((await core.getSources({})).find((s) => s.id === "igdb")!.enabled).toBe(true);
	});

	test("keyless sources are always on", async () => {
		const { core } = makeCore();
		const keyless = (await core.getSources({})).filter((s) => s.keyless);
		expect(keyless.map((s) => s.id).sort()).toEqual(["kitsu", "mangaupdates", "musicbrainz", "openlibrary", "tvmaze"]);
		expect(keyless.every((s) => s.enabled)).toBe(true);
	});

	test("bad input comes back as a readable error, not a crash", async () => {
		const { core } = makeCore();
		expect(await core.saveKey({ account: "tmdb_token", value: "has a space" })).toEqual({
			ok: false,
			error: expect.stringContaining("spaces"),
		});
		expect(await core.saveKey({ account: "tmdb_token", value: "   " })).toEqual({ ok: false, error: "The key is empty." });
		expect(await core.saveKey({ account: "not_a_key", value: "x" })).toEqual({ ok: false, error: 'Unknown key "not_a_key".' });
	});

	test("remove", async () => {
		const { core, secrets } = makeCore();
		await core.saveKey({ account: "lastfm_api_key", value: "abc" });
		expect(await core.removeKey({ account: "lastfm_api_key" })).toEqual({ ok: true });
		expect(await secrets.get("lastfm_api_key")).toBeNull();
	});

	test("normalizeSecret", () => {
		expect(normalizeSecret("  abc.DEF-123_x  ")).toBe("abc.DEF-123_x");
		for (const bad of ["", "a b", 'a"b', "a'b", "a\\b", "tab\there", "é"]) {
			expect(() => normalizeSecret(bad)).toThrow(InvalidSecretError);
		}
	});
});

describe("settings and shell actions", () => {
	test("choosing a backup folder stores it", async () => {
		const { core } = makeCore();
		expect(await core.getSettings({})).toEqual({ backupDir: null, theme: "dark" });
		expect(await core.chooseBackupFolder({})).toEqual({ backupDir: "/Users/me/Backups" });
		expect((await core.getSettings({})).backupDir).toBe("/Users/me/Backups");
	});

	test("cancelling the folder picker keeps the old choice", async () => {
		const { core } = makeCore({ pickFolder: async () => null });
		expect(await core.chooseBackupFolder({})).toEqual({ backupDir: null });
	});

	test("reveal only opens known folders", async () => {
		const { core, calls } = makeCore();
		expect(await core.revealInFinder({ target: "dataFolder" })).toEqual({ ok: true });
		expect(await core.revealInFinder({ target: "backupFolder" })).toEqual({ ok: false, error: "No backup folder chosen yet." });
		await expect(core.revealInFinder({ target: "/etc" as never })).rejects.toThrow();
		expect(calls).toEqual(["reveal:/data"]);
	});

	test("key pages come from the catalog, never from the UI", async () => {
		const { core, calls } = makeCore();
		expect(await core.openKeyPage({ sourceId: "tmdb" })).toEqual({ ok: true });
		expect(await core.openKeyPage({ sourceId: "https://evil.example" })).toEqual({ ok: false, error: "That source has no key page." });
		expect(calls).toEqual(["open:https://www.themoviedb.org/settings/api"]);
	});

	test("every source has a home page for About, opened only from the catalog", async () => {
		const { core, calls } = makeCore();
		const sources = await core.getSources({});
		for (const s of sources) expect(new URL(s.site).protocol).toBe("https:");
		expect(sources.find((s) => s.id === "tmdb")!.credit).toContain("not endorsed, certified, or otherwise approved by TMDB");
		expect(await core.openSourceSite({ sourceId: "kitsu" })).toEqual({ ok: true });
		expect(await core.openSourceSite({ sourceId: "https://evil.example" })).toEqual({ ok: false, error: "Unknown source." });
		expect(calls).toEqual(["open:https://kitsu.app"]);
	});

	test("app info", async () => {
		const { core } = makeCore();
		const info = await core.getAppInfo({});
		expect(info.schemaVersion).toBe(12);
		expect(info.sqliteVersion).toMatch(/^3\.\d+\.\d+$/);
		expect(info.channel).toBe("test");
	});
});

describe("ids and time", () => {
	test("ULIDs are 26 chars, valid and sort by time", () => {
		const a = ulid(1_700_000_000_000);
		const b = ulid(1_700_000_000_001);
		expect(isUlid(a)).toBe(true);
		expect(a.length).toBe(26);
		expect(a < b).toBe(true);
		expect(new Set(Array.from({ length: 1000 }, () => ulid())).size).toBe(1000);
	});

	test("timestamps are UTC ISO, dates are local", () => {
		const late = () => new Date(2026, 10, 6, 23, 30); // 11:30 pm local on Nov 6
		expect(nowIso(late)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
		expect(todayLocal(late)).toBe("2026-11-06");
		expect(stampLocal(late)).toBe("2026-11-06-2330");
	});
});

// Touches the real macOS Keychain with a throwaway service, then cleans up.
// Run with: COMPENDIUM_KEYCHAIN_TEST=1 ./hutch test
describe.skipIf(!process.env.COMPENDIUM_KEYCHAIN_TEST)("real Keychain", () => {
	test("set, read back, replace, delete", async () => {
		const store = keychainStore("io.github.trisslazaj.compendium.test");
		await store.delete("lastfm_api_key");
		expect(await store.get("lastfm_api_key")).toBeNull();
		await store.set("lastfm_api_key", "first-value-123");
		expect(await store.get("lastfm_api_key")).toBe("first-value-123");
		await store.set("lastfm_api_key", "-second.value_456");
		expect(await store.get("lastfm_api_key")).toBe("-second.value_456");
		await store.delete("lastfm_api_key");
		expect(await store.get("lastfm_api_key")).toBeNull();
	});
});
