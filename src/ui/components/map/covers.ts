// Covers for the Map's canvas. Thousands of full images would cost gigabytes once decoded, so each
// thumbnail is loaded once, drawn small into a shared sheet (a texture atlas) and let go; the map
// draws from the sheets. Zoomed far in, the few covers on screen are drawn from their full images
// instead (a small cache of recent ones). Loads run a few at a time, the ones on screen first.
import { previewSrc } from "../Cover";

/** One cover's place on a sheet. */
export interface Tile {
	sheet: HTMLCanvasElement;
	sx: number;
	sy: number;
	sw: number;
	sh: number;
	/** When it landed, for a short fade-in. */
	at: number;
}

const TILE_W = 64;
const TILE_H = 96;
const SHEET = 2048;
const PER_ROW = Math.floor(SHEET / TILE_W);
const PER_SHEET = PER_ROW * Math.floor(SHEET / TILE_H);
const PARALLEL = 6;
const FULL_KEEP = 140;

type State = Tile | "loading" | "failed";

export class CoverAtlas {
	private tiles = new Map<string, State>();
	private sheets: HTMLCanvasElement[] = [];
	private used = 0;
	/** Waiting loads; the latest asked for go first (they're what's on screen now). */
	private wanted = new Map<string, { url: string; square: boolean; at: number }>();
	private active = 0;
	private full = new Map<string, HTMLImageElement | "loading" | "failed">();
	private stamp = 0;

	constructor(private onReady: () => void) {}

	/** The tile for a cover, or null while it loads (or when it can't). Asking starts the load. */
	tile(key: string, url: string | null, square: boolean): Tile | null {
		const s = this.tiles.get(key);
		if (s && s !== "loading" && s !== "failed") return s;
		if (!url || s) return null;
		this.wanted.set(key, { url, square, at: ++this.stamp });
		return null;
	}

	/** The full image, for covers drawn bigger than a tile. Null while it loads; keeps the most recent few. */
	image(key: string, url: string | null): HTMLImageElement | null {
		if (!url) return null;
		const had = this.full.get(key);
		if (had instanceof HTMLImageElement) {
			// Most recent last.
			this.full.delete(key);
			this.full.set(key, had);
			return had;
		}
		if (had) return null;
		this.full.set(key, "loading");
		const img = new Image();
		img.decoding = "async";
		img.onload = () => {
			this.full.set(key, img);
			this.trimFull();
			this.onReady();
		};
		img.onerror = () => this.full.set(key, "failed");
		img.src = previewSrc(url);
		return null;
	}

	/** Starts waiting loads, up to a few at once. Call once a frame, after asking for tiles. */
	pump() {
		while (this.active < PARALLEL && this.wanted.size) {
			let pick: string | null = null;
			let at = -1;
			for (const [key, w] of this.wanted) if (w.at > at) [pick, at] = [key, w.at];
			const job = this.wanted.get(pick!)!;
			this.wanted.delete(pick!);
			this.load(pick!, job.url, job.square);
		}
	}

	/** Forget what was asked for but hasn't started (the view moved on). */
	dropWaiting() {
		this.wanted.clear();
	}

	private load(key: string, url: string, square: boolean) {
		this.tiles.set(key, "loading");
		this.active++;
		const img = new Image();
		img.decoding = "async";
		const done = (ok: boolean) => {
			this.active--;
			if (ok) {
				try {
					this.tiles.set(key, this.place(img, square));
				} catch {
					this.tiles.set(key, "failed");
				}
				this.onReady();
			} else this.tiles.set(key, "failed");
			this.pump();
		};
		img.onload = () => done(true);
		img.onerror = () => done(false);
		img.src = previewSrc(url);
	}

	/** Draws an image into the next free tile, cropped to fill it like object-fit: cover. */
	private place(img: HTMLImageElement, square: boolean): Tile {
		const n = this.used++;
		const sheetIndex = Math.floor(n / PER_SHEET);
		let sheet = this.sheets[sheetIndex];
		if (!sheet) {
			sheet = document.createElement("canvas");
			sheet.width = SHEET;
			sheet.height = SHEET;
			this.sheets[sheetIndex] = sheet;
		}
		const slot = n % PER_SHEET;
		const sx = (slot % PER_ROW) * TILE_W;
		const sy = Math.floor(slot / PER_ROW) * TILE_H;
		const sw = TILE_W;
		const sh = square ? TILE_W : TILE_H;
		const ctx = sheet.getContext("2d")!;
		const iw = img.naturalWidth || img.width;
		const ih = img.naturalHeight || img.height;
		const scale = Math.max(sw / iw, sh / ih);
		const cw = sw / scale;
		const ch = sh / scale;
		ctx.imageSmoothingQuality = "high";
		ctx.drawImage(img, (iw - cw) / 2, (ih - ch) / 2, cw, ch, sx, sy, sw, sh);
		return { sheet, sx, sy, sw, sh, at: performance.now() };
	}

	private trimFull() {
		let extra = this.full.size - FULL_KEEP;
		for (const key of this.full.keys()) {
			if (extra-- <= 0) break;
			this.full.delete(key);
		}
	}
}
