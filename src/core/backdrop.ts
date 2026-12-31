// The picture behind Home: the horizon the window draws, the cover of what you're on, or a picture of
// your own. Yours is copied into the data folder as backdrop/<ULID>.jpg, so moving or deleting the
// original changes nothing, and it travels with backups (src/core/backup.ts).
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Backdrop, Result } from "../shared/rpc";
import { CoverError, fitWithin, imageSize, sips, sniffImage } from "./covers";
import type { Db } from "./db/database";
import { ulid } from "./db/ulid";
import { getSetting, SETTINGS, setSetting, type SettingValue } from "./settings";

export const BACKDROP_DIR = "backdrop";
const MAX_BYTES = 100 * 1024 * 1024;
/** The longest side kept: enough for a big window on a 2x display. */
const MAX_SIDE = 2880;

export interface BackdropCtx {
	db: Db;
	dataDir: string;
}

/** The picture named by a stored backdrop setting (its JSON), or null. A backup's name is only trusted through here. */
export function backdropFile(value: unknown): string | null {
	try {
		return SETTINGS.backdrop.parse(JSON.parse(String(value))).picture;
	} catch {
		return null;
	}
}

/** The choice as stored. One this version can't read is the horizon, never an error: it's only decoration. */
function stored(db: Db): SettingValue<"backdrop"> {
	try {
		return getSetting(db, "backdrop");
	} catch {
		return { show: "horizon", picture: null };
	}
}

/** What to show. A picture whose file is gone counts as never chosen. */
export function getBackdrop({ db, dataDir }: BackdropCtx): Backdrop {
	const { show, picture } = stored(db);
	if (picture && existsSync(join(dataDir, BACKDROP_DIR, picture))) return { show, picture: `appdata://${BACKDROP_DIR}/${picture}` };
	return { show: show === "picture" ? "horizon" : show, picture: null };
}

export function setBackdrop(ctx: BackdropCtx, raw: { show: Backdrop["show"] }): Result {
	const { show } = z.object({ show: SETTINGS.backdrop.shape.show }).parse(raw);
	if (show === "picture" && !getBackdrop(ctx).picture) return { ok: false, error: "Choose a picture first." };
	setSetting(ctx.db, "backdrop", { show, picture: stored(ctx.db).picture });
	return { ok: true };
}

/** Keeps a copy of a picture from this Mac, no bigger than it needs to be, and shows it in place of the last one. */
export async function keepBackdrop({ db, dataDir }: BackdropCtx, path: string): Promise<void> {
	let size: number;
	let head: Uint8Array;
	try {
		size = statSync(path).size;
		head = new Uint8Array(await Bun.file(path).slice(0, 32).arrayBuffer());
	} catch {
		throw new CoverError("That file can't be read.");
	}
	if (size > MAX_BYTES) throw new CoverError("That picture is over 100 MB.");
	if (!sniffImage(head)) throw new CoverError("That file isn't a picture Compendium can read (JPEG, PNG, WebP, GIF, HEIC, AVIF or TIFF).");

	const dir = join(dataDir, BACKDROP_DIR);
	const tmpDir = join(dataDir, "tmp");
	for (const d of [dir, tmpDir]) mkdirSync(d, { recursive: true });
	const name = `${ulid()}.jpg`;
	const tmp = join(tmpDir, name);
	try {
		const { width, height } = await imageSize(path);
		const fit = fitWithin(width, height, MAX_SIDE, MAX_SIDE);
		await sips(["-s", "format", "jpeg", "-s", "formatOptions", "82", "-z", String(fit.height), String(fit.width), path, "--out", tmp]);
		renameSync(tmp, join(dir, name));
	} finally {
		rmSync(tmp, { force: true });
	}
	const last = stored(db).picture;
	setSetting(db, "backdrop", { show: "picture", picture: name });
	if (last) rmSync(join(dir, last), { force: true });
}
