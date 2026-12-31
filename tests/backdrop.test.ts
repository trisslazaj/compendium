import { describe, expect, mock, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getBackdrop, keepBackdrop, setBackdrop } from "../src/core/backdrop";
import { createBackupService } from "../src/core/backup";
import { imageSize } from "../src/core/covers";
import { openDatabase } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import { horizon, rises, sunAt } from "../src/ui/lib/horizon";

// format.ts reaches the RPC client, which opens a connection when it loads.
mock.module("../src/ui/rpc", () => ({ api: {}, inApp: false, onMenu: () => () => {} }));
const { titleSize } = await import("../src/ui/lib/format");

function setup() {
	const db = openDatabase(":memory:");
	migrate(db);
	const dataDir = mkdtempSync(join(tmpdir(), "compendium-data-"));
	return { db, dataDir, backups: createBackupService({ db, dataDir, appVersion: "0" }) };
}

/** A plain BMP turned into a PNG by macOS, so the picture is a real one. */
async function picture(width: number, height: number): Promise<string> {
	const dir = mkdtempSync(join(tmpdir(), "compendium-picture-"));
	const row = Math.ceil((width * 3) / 4) * 4;
	const bmp = new DataView(new ArrayBuffer(54 + row * height));
	bmp.setUint16(0, 0x424d);
	bmp.setUint32(2, bmp.byteLength, true);
	bmp.setUint32(10, 54, true);
	bmp.setUint32(14, 40, true);
	bmp.setInt32(18, width, true);
	bmp.setInt32(22, height, true);
	bmp.setUint16(26, 1, true);
	bmp.setUint16(28, 24, true);
	writeFileSync(join(dir, "a.bmp"), new Uint8Array(bmp.buffer));
	const png = join(dir, "My Picture.png");
	await Bun.spawn(["/usr/bin/sips", "-s", "format", "png", join(dir, "a.bmp"), "--out", png], { stdout: "ignore", stderr: "ignore" }).exited;
	return png;
}
const kept = (dataDir: string) => (existsSync(join(dataDir, "backdrop")) ? readdirSync(join(dataDir, "backdrop")) : []);

describe("the picture behind Now", () => {
	test("the horizon until you choose; your picture is kept when you go back to it", async () => {
		const s = setup();
		expect(getBackdrop(s)).toEqual({ show: "horizon", picture: null });
		expect(setBackdrop(s, { show: "picture" }).ok).toBe(false);
		expect(setBackdrop(s, { show: "cover" })).toEqual({ ok: true });
		const mine = await picture(3200, 1600);
		await keepBackdrop(s, mine);
		const [name] = kept(s.dataDir);
		expect(getBackdrop(s)).toEqual({ show: "picture", picture: `appdata://backdrop/${name}` });
		expect(await imageSize(join(s.dataDir, "backdrop", name!))).toEqual({ width: 2880, height: 1440 });
		// It's a copy: the original can go. Another picture replaces it.
		rmSync(mine);
		setBackdrop(s, { show: "horizon" });
		expect(getBackdrop(s).picture).not.toBeNull();
		await keepBackdrop(s, await picture(300, 200));
		expect(kept(s.dataDir)).toHaveLength(1);
		expect(kept(s.dataDir)).not.toContain(name!);
		expect(await imageSize(join(s.dataDir, "backdrop", kept(s.dataDir)[0]!))).toEqual({ width: 300, height: 200 });
	});

	test("anything wrong leaves things as they were, or falls back to the horizon", async () => {
		const s = setup();
		const text = join(s.dataDir, "notes.png");
		writeFileSync(text, "not a picture");
		expect(keepBackdrop(s, text)).rejects.toThrow("isn't a picture");
		expect(keepBackdrop(s, join(s.dataDir, "gone.png"))).rejects.toThrow("can't be read");
		expect(getBackdrop(s)).toEqual({ show: "horizon", picture: null });
		await keepBackdrop(s, await picture(40, 40));
		rmSync(join(s.dataDir, "backdrop"), { recursive: true });
		expect(getBackdrop(s)).toEqual({ show: "horizon", picture: null });
		s.db.query("UPDATE settings SET value = ? WHERE key = 'backdrop'").run('{"show":"picture","picture":"../../secret.jpg"}');
		expect(getBackdrop(s)).toEqual({ show: "horizon", picture: null });
	});

	test("it travels with a backup and with Export Everything", async () => {
		const s = setup();
		await keepBackdrop(s, await picture(40, 40));
		const shown = getBackdrop(s);
		const out = mkdtempSync(join(tmpdir(), "compendium-out-"));
		const backup = (await s.backups.backupNow({})) as { path: string };
		const zip = (await s.backups.exportEverything({ folder: out })) as { path: string; missing: number };
		expect(zip.missing).toBe(0);
		for (const { path } of [backup, zip]) {
			const fresh = setup();
			expect(await fresh.backups.restoreBackup({ path })).toEqual({ ok: true });
			expect(getBackdrop(fresh)).toEqual(shown);
			expect(kept(fresh.dataDir)).toEqual(kept(s.dataDir));
		}
	});
});

describe("the horizon", () => {
	test("each line has its share of what you finished, far to near, higher the better it was rated", () => {
		const lines = rises([2, 2, 6, 6, null, null, 8, 8, 10, 10]);
		expect(lines.map((l) => l.length)).toEqual([2, 2, 2, 2, 2]);
		const [none, middling, unrated, good, best] = lines.map((l) => l[0]!.up);
		expect([none, unrated, best]).toEqual([0, middling!, 1]);
		expect(good!).toBeGreaterThan(middling!);
	});

	test("a big library still has hills to tell apart", () => {
		const lines = rises(Array.from({ length: 5000 }, (_, i) => 2 + ((i * 7) % 9)));
		for (const l of lines) {
			expect(l).toHaveLength(34);
			expect(l.every((r) => r.at > 0 && r.at < 1 && r.up >= 0 && r.up <= 1)).toBe(true);
		}
	});

	test("the same library draws the same picture, and an empty one still has gentle hills", () => {
		const some = [8, 10, 4, null, 6, 9];
		expect(horizon(some, 1000, 800)).toEqual(horizon(some, 1000, 800));
		expect(horizon(some, 1000, 800)).not.toEqual(horizon([...some, 10], 1000, 800));
		for (const finished of [[], [8], some])
			for (const [w, h] of [[600, 500], [1056, 808], [2400, 1300]] as const) {
				const { hills } = horizon(finished, w, h);
				expect(hills).toHaveLength(5);
				for (const { points } of hills) expect(points).not.toContain("NaN");
			}
	});

	test("the sun leaves room for the words beside the cover, and the title fits it", () => {
		for (const w of [680, 776, 1056, 1376, 2200]) {
			const sun = sunAt(w, 800);
			expect(sun.x - sun.r).toBeGreaterThan(w * 0.55);
		}
		expect(titleSize("The Bear", 380)).toBe(52);
		expect(titleSize("The Beginning After the End", 380)).toBeGreaterThanOrEqual(44);
		expect(titleSize("Tensei shitara Slime Datta Ken: Trinity in Tempest", 260)).toBe(30);
	});
});
