// DEV ONLY, never shipped. Runs the real core against a seeded in-memory database and a fake
// Keychain, and serves it to the browser preview (Vite on :5173) over ws://127.0.0.1:5174.
// Start both with: ./hutch run preview
// Other ports, to run several previews side by side (vite.config.ts reads the same two):
//   PREVIEW_UI_PORT=5273 PREVIEW_CORE_PORT=5274 PREVIEW_DATA_DIR=<a copy ending in /dev> ./hutch run preview
import { createCore } from "../core/app";
import { openDatabase } from "../core/db/database";
import { migrate } from "../core/db/migrate";
import { seedFromCompendium } from "../core/import/seed";
import { memoryStore } from "../core/secrets";
import type { CoreApi } from "../shared/rpc";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Covers and the image cache go in a throwaway temp folder, never the repo or the real library.
// PREVIEW_DATA_DIR=<dev data folder> opens an existing DEV library instead (never the stable one).
const EXISTING = process.env.PREVIEW_DATA_DIR?.replace(/\/$/, "");
if (EXISTING && !EXISTING.endsWith("/dev")) throw new Error("PREVIEW_DATA_DIR must be a dev data folder (…/dev).");
const DATA_DIR = EXISTING ?? mkdtempSync(join(tmpdir(), "compendium-preview-"));

const PORT = Number(process.env.PREVIEW_CORE_PORT || 5174);
const UI_PORT = Number(process.env.PREVIEW_UI_PORT || 5173);
const ALLOWED_ORIGINS = new Set([`http://localhost:${UI_PORT}`, `http://127.0.0.1:${UI_PORT}`]);

const db = openDatabase(EXISTING ? join(EXISTING, "compendium.db") : ":memory:");
migrate(db);
// Seed from your private note if it's there (git-ignored), otherwise the synthetic sample.
const privateNote = new URL("../../fixtures/private/compendium.txt", import.meta.url);
const note = Bun.file(privateNote);
const seedText = (await note.exists()) ? await note.text() : await Bun.file(new URL("../../fixtures/sample-compendium.txt", import.meta.url)).text();
if (!EXISTING) seedFromCompendium(db, seedText);

const core: CoreApi = createCore({
	db,
	secrets: memoryStore({ tmdb_token: "preview-token" }),
	shell: {
		async pickFolder() {
			return "/Users/preview/Library/Mobile Documents/com~apple~CloudDocs/Compendium Backups";
		},
		async pickImageFile() {
			return null;
		},
		async pickImportFile() {
			return null;
		},
		reveal(path) {
			console.log(`[preview] would reveal ${path}`);
		},
		openExternal(url) {
			console.log(`[preview] would open ${url}`);
		},
		// "Export Everything…" writes into a throwaway folder; there's no file to restore from.
		async pickExportFolder() {
			return mkdtempSync(join(tmpdir(), "compendium-preview-export-"));
		},
		async pickRestoreFile() {
			return null;
		},
	},
	app: {
		name: "Compendium",
		version: "1.0.1",
		channel: "preview",
		dataDir: DATA_DIR,
		dbPath: ":memory:",
		snapshot: null,
	},
});

Bun.serve({
	port: PORT,
	hostname: "127.0.0.1",
	fetch(req, server) {
		// The page can't load appdata:// in a normal browser, so covers are served from the temp folder.
		const url = new URL(req.url);
		if (req.method === "GET" && url.pathname.startsWith("/appdata/")) {
			const file = resolve(DATA_DIR, decodeURIComponent(url.pathname.slice("/appdata/".length)));
			if (!file.startsWith(DATA_DIR + "/")) return new Response("forbidden", { status: 403 });
			return new Response(Bun.file(file));
		}
		// Only the preview page may connect, so no other website can drive the core.
		if (!ALLOWED_ORIGINS.has(req.headers.get("origin") ?? "")) return new Response("forbidden", { status: 403 });
		if (server.upgrade(req)) return;
		return new Response("Compendium preview core", { status: 200 });
	},
	websocket: {
		// A note's picture arrives as base64 in one call: up to 15 MB of image is about 20 MB of text.
		maxPayloadLength: 32 * 1024 * 1024,
		async message(ws, raw) {
			const { id, method, params } = JSON.parse(String(raw)) as { id: number; method: string; params: unknown };
			try {
				const fn = (core as unknown as Record<string, (p: unknown) => Promise<unknown>>)[method];
				if (typeof fn !== "function") throw new Error(`Unknown method "${method}"`);
				ws.send(JSON.stringify({ id, result: await fn(params ?? {}) }));
			} catch (e) {
				ws.send(JSON.stringify({ id, error: e instanceof Error ? e.message : String(e) }));
			}
		},
	},
});

console.log(`[preview] core on ws://127.0.0.1:${PORT}; open http://localhost:${UI_PORT}`);
