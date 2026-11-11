// Your custom kinds (podcasts, board games, concerts…) and the registry built from them. They live in
// the custom_kinds setting; the registry (src/shared/kinds.ts) turns them, with the 12 built-ins, into
// everything the app needs to know about a kind. Custom kinds are manual-only: no source searches
// them, so their works are added by hand or moved there with the kind picker on the work page.
import { createKindRegistry, KIND_ID, unknownKindInfo, type KindRegistry } from "../shared/kinds";
import type { CustomKind, Kind, Result } from "../shared/rpc";
import { transaction, type Db } from "./db/database";
import { CustomKindsZ, UnknownKindError } from "./kinds";
import { getSetting, setSetting } from "./settings";

/**
 * Your custom kinds as stored. An unreadable custom_kinds value (a hand-edited backup) reads as none,
 * which costs the custom names (they show as plain ids), never the app.
 */
export function readCustomKinds(db: Db): CustomKind[] {
	try {
		return getSetting(db, "custom_kinds");
	} catch (e) {
		console.error("[kinds] custom_kinds can't be read, so custom kinds show plain names:", e);
		return [];
	}
}

/** This library's kinds. One small settings read, so call it once per request and pass it down. */
export function getKinds(db: Db): KindRegistry {
	return createKindRegistry(readCustomKinds(db));
}

/** Throws UnknownKindError unless the kind is built-in or one of your custom kinds. Call before writing works.kind. */
export function assertKnownKind(kinds: KindRegistry, id: string): void {
	if (!kinds.has(id)) throw new UnknownKindError(id);
}

/** How many works in your library (works with an entry) use each kind. */
export function libraryKindCounts(db: Db): Record<Kind, number> {
	const rows = db
		.query("SELECT w.kind AS kind, COUNT(*) AS n FROM works w JOIN entries e ON e.work_id = w.id GROUP BY w.kind")
		.all() as { kind: string; n: number }[];
	return Object.fromEntries(rows.map((r) => [r.kind, r.n]));
}

/**
 * Replaces your custom kinds. A kind that works in your library still use can't be removed (they'd be
 * left pointing at nothing), so move them to another kind first. Changing a kind's name, verb, unit or
 * cover shape is always fine: works store only the id. Removed kinds also leave medium_groups and
 * palette_prefixes.
 */
export function saveCustomKinds(db: Db, input: unknown): Result {
	const parsed = CustomKindsZ.safeParse(input);
	if (!parsed.success) return { ok: false, error: parsed.error.issues.map((i) => i.message).join("; ") };
	const next = parsed.data;
	return transaction(db, (): Result => {
		const removed = getKinds(db).all.filter((k) => !k.builtin && !next.some((n) => n.id === k.id));
		const counts = libraryKindCounts(db);
		for (const k of removed) {
			const n = counts[k.id] ?? 0;
			if (n > 0) {
				const works = n === 1 ? "1 work" : `${n} works`;
				return { ok: false, error: `${k.label} is still used by ${works} in your library. Move ${n === 1 ? "it" : "them"} to another kind first.` };
			}
		}
		setSetting(db, "custom_kinds", next);
		if (removed.length) dropUnknownKinds(db);
		return { ok: true };
	});
}

/** Takes kinds that no longer exist out of medium_groups and palette_prefixes. A group left empty goes too. */
function dropUnknownKinds(db: Db) {
	const kinds = getKinds(db);
	const groups = getSetting(db, "medium_groups")
		.map((g) => ({ ...g, kinds: g.kinds.filter((k) => kinds.has(k)) }))
		.filter((g) => g.kinds.length > 0);
	if (groups.length) setSetting(db, "medium_groups", groups);
	setSetting(db, "palette_prefixes", Object.fromEntries(Object.entries(getSetting(db, "palette_prefixes")).filter(([, k]) => kinds.has(k))));
}

/** Adds a custom kind unless its id is already known: an imported COMPENDIUM file can bring its own. */
export function ensureCustomKind(db: Db, kind: CustomKind): void {
	if (getKinds(db).has(kind.id)) return;
	setSetting(db, "custom_kinds", [...getSetting(db, "custom_kinds"), kind]);
}

/**
 * Makes every kind your library uses a known kind. A restored backup can hold works of a kind its own
 * settings don't define (a hand-edited file); each comes back as a plain custom kind you can rename
 * later. Returns the ids that can't be adopted because they aren't valid kind ids at all.
 */
export function adoptLibraryKinds(db: Db): string[] {
	const kinds = getKinds(db);
	const unknown = Object.keys(libraryKindCounts(db)).filter((id) => !kinds.has(id));
	const invalid = unknown.filter((id) => id.length > 40 || !KIND_ID.test(id));
	const taken = new Set(kinds.all.map((k) => k.label.toLowerCase()));
	const adopted: CustomKind[] = [];
	for (const id of unknown.filter((x) => !invalid.includes(x))) {
		const info = unknownKindInfo(id);
		// Names must be unique, so a clash ("manga_" reads as "Manga") keeps the bare id.
		const name = taken.has(info.label.toLowerCase()) ? id : info.label;
		taken.add(name.toLowerCase());
		adopted.push({ id, name, plural: name === id ? id : info.pluralLabel, unit: info.unit, verb: info.verb, coverShape: info.coverShape });
	}
	if (adopted.length) setSetting(db, "custom_kinds", [...getSetting(db, "custom_kinds"), ...adopted]);
	return invalid;
}
