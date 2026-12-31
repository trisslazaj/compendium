import { describe, expect, mock, test } from "bun:test";
import { openDatabase } from "../src/core/db/database";
import { migrate } from "../src/core/db/migrate";
import { getBackdrop, setBackdrop } from "../src/core/settings";
import { horizon, rises, sunAt } from "../src/ui/lib/horizon";

// format.ts reaches the RPC client, which opens a connection when it loads.
mock.module("../src/ui/rpc", () => ({ api: {}, inApp: false, onMenu: () => () => {} }));
const { titleSize } = await import("../src/ui/lib/format");

test("behind Now is the horizon until you choose the cover, and again when the choice can't be read", () => {
	const db = openDatabase(":memory:");
	migrate(db);
	expect(getBackdrop(db)).toBe("horizon");
	expect(setBackdrop(db, "cover")).toEqual({ ok: true });
	expect(getBackdrop(db)).toBe("cover");
	expect(setBackdrop(db, "picture" as never).ok).toBe(false);
	expect(getBackdrop(db)).toBe("cover");
	db.query("UPDATE settings SET value = ? WHERE key = 'backdrop'").run('{"show":"picture","picture":"a.jpg"}');
	expect(getBackdrop(db)).toBe("horizon");
	expect(setBackdrop(db, "cover")).toEqual({ ok: true });
	expect(getBackdrop(db)).toBe("cover");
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
