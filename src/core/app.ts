import { z } from "zod";
import type { AppInfo, CoreApi, SourceStatus } from "../shared/rpc";
import type { Db } from "./db/database";
import { currentSchemaVersion } from "./db/migrate";
import { inspectSqlite } from "./db/database";
import { InvalidSecretError, isSecretAccount, type SecretStore } from "./secrets";
import { getSetting, setSetting } from "./settings";
import { SOURCES } from "./sources/catalog";

/** OS actions the core asks the shell for, so the core stays independent of Electrobun. */
export interface Shell {
	pickFolder(): Promise<string | null>;
	reveal(path: string): void;
	openExternal(url: string): void;
}

export interface CoreDeps {
	db: Db;
	secrets: SecretStore;
	shell: Shell;
	app: { name: string; version: string; channel: string; dataDir: string; dbPath: string; snapshot: string | null };
}

const AccountParam = z.object({ account: z.string() });
const SaveKeyParams = z.object({ account: z.string(), value: z.string().max(10_000) });
const RevealParams = z.object({ target: z.enum(["dataFolder", "backupFolder"]) });

export function createCore(deps: CoreDeps): CoreApi {
	const { db, secrets, shell } = deps;

	return {
		async getAppInfo(): Promise<AppInfo> {
			return {
				...deps.app,
				sqliteVersion: inspectSqlite(db).version,
				schemaVersion: currentSchemaVersion(db),
			};
		},

		async getSources(): Promise<SourceStatus[]> {
			return Promise.all(
				SOURCES.map(async (s) => {
					const keys = await Promise.all(
						s.keys.map(async (k) => ({ account: k.account, label: k.label, saved: (await secrets.get(k.account)) !== null })),
					);
					return {
						id: s.id,
						name: s.name,
						covers: s.covers,
						keyless: s.keys.length === 0,
						enabled: keys.every((k) => k.saved),
						keys,
						getKeyUrl: s.getKeyUrl,
						note: s.note,
					};
				}),
			);
		},

		async saveKey(p) {
			const { account, value } = SaveKeyParams.parse(p);
			if (!isSecretAccount(account)) return { ok: false, error: `Unknown key "${account}".` };
			try {
				await secrets.set(account, value);
				return { ok: true };
			} catch (e) {
				if (e instanceof InvalidSecretError) return { ok: false, error: e.message };
				throw e;
			}
		},

		async removeKey(p) {
			const { account } = AccountParam.parse(p);
			if (!isSecretAccount(account)) return { ok: false, error: `Unknown key "${account}".` };
			await secrets.delete(account);
			return { ok: true };
		},

		async getSettings() {
			return { backupDir: getSetting(db, "backup_dir"), theme: getSetting(db, "theme") };
		},

		async chooseBackupFolder() {
			const picked = await shell.pickFolder();
			if (picked) setSetting(db, "backup_dir", picked);
			return { backupDir: getSetting(db, "backup_dir") };
		},

		async revealInFinder(p) {
			const { target } = RevealParams.parse(p);
			const path = target === "dataFolder" ? deps.app.dataDir : getSetting(db, "backup_dir");
			if (!path) return { ok: false, error: "No backup folder chosen yet." };
			shell.reveal(path);
			return { ok: true };
		},

		async openKeyPage(p) {
			const { sourceId } = z.object({ sourceId: z.string() }).parse(p);
			// Only URLs from the source catalog can be opened, never one sent by the UI.
			const url = SOURCES.find((s) => s.id === sourceId)?.getKeyUrl;
			if (!url) return { ok: false, error: "That source has no key page." };
			shell.openExternal(url);
			return { ok: true };
		},
	};
}
