import { z } from "zod";
import type { Db } from "./db/database";
import { Kind } from "./kinds";

// Every setting is stored as JSON in the settings table and validated here on read.
export const SETTINGS = {
	tiers: z
		.array(z.object({ rating: z.number().int().min(2).max(10), label: z.string().min(1) }))
		.length(9),
	medium_groups: z
		.array(z.object({ id: z.string().min(1), name: z.string().min(1), kinds: z.array(Kind).min(1) }))
		.min(1),
	aliases: z.record(z.string(), z.string()),
	palette_prefixes: z.record(z.string(), Kind),
	theme: z.enum(["dark", "light"]),
	backup_dir: z.string().min(1).nullable(),
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]>;

const DEFAULTS: { [K in SettingKey]?: SettingValue<K> } = {
	backup_dir: null,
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
	db.query(
		"INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
	).run(key, JSON.stringify(parsed));
}
