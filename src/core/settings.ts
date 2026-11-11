import { z } from "zod";
import { isBuiltinKind } from "../shared/kinds";
import type { Db } from "./db/database";
import { CustomKindsZ, KindId, UnknownKindError } from "./kinds";

// Every setting is stored as JSON in the settings table and validated here on read.
export const SETTINGS = {
	tiers: z
		.array(z.object({ rating: z.number().int().min(2).max(10), label: z.string().min(1) }))
		.length(9),
	// Kind ids here may be custom kinds; a kind that was since removed is shown as plain info, never an error.
	medium_groups: z
		.array(z.object({ id: z.string().min(1), name: z.string().min(1), kinds: z.array(KindId).min(1) }))
		.min(1),
	aliases: z.record(z.string(), z.string()),
	palette_prefixes: z.record(z.string(), KindId),
	theme: z.enum(["dark", "light"]),
	backup_dir: z.string().min(1).nullable(),
	/** Kinds you added yourself (podcasts, board games…). See src/core/customKinds.ts. */
	custom_kinds: CustomKindsZ,
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]>;

const DEFAULTS: { [K in SettingKey]?: SettingValue<K> } = {
	backup_dir: null,
	custom_kinds: [],
};

export class SettingMissingError extends Error {}

export function getSetting<K extends SettingKey>(db: Db, key: K): SettingValue<K> {
	const row = db.query("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | null;
	if (!row) {
		if (key in DEFAULTS) return DEFAULTS[key] as SettingValue<K>;
		throw new SettingMissingError(`setting "${key}" is missing`);
	}
	return SETTINGS[key].parse(JSON.parse(row.value)) as SettingValue<K>;
}

export function setSetting<K extends SettingKey>(db: Db, key: K, value: SettingValue<K>): void {
	const parsed = SETTINGS[key].parse(value);
	// Settings that point at kinds may only point at kinds that exist (built-in or custom).
	if (key === "medium_groups" || key === "palette_prefixes") {
		const kinds = key === "medium_groups" ? (parsed as SettingValue<"medium_groups">).flatMap((g) => g.kinds) : Object.values(parsed as SettingValue<"palette_prefixes">);
		const custom = new Set(getSetting(db, "custom_kinds").map((k) => k.id));
		const unknown = kinds.find((k) => !isBuiltinKind(k) && !custom.has(k));
		if (unknown) throw new UnknownKindError(unknown);
	}
	db.query(
		"INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
	).run(key, JSON.stringify(parsed));
}
