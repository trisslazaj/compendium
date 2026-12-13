import { memo, useState, type CSSProperties, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, inApp } from "../rpc";
import type { Kind } from "../../shared/rpc";
import { isSquare, kindLabel } from "../lib/kinds";
import { PREVIEW_CORE_HOST } from "../preview";

interface Props {
	title: string;
	kind: Kind;
	src: string | null;
	/** Width in px; height follows the kind's cover shape (2:3, or 1:1 for albums and square custom kinds). */
	width: number;
	/** Provisional rating: a dashed outline 3 px outside the cover. */
	dashed?: boolean;
	className?: string;
	/** Main creator, printed on some placeholder designs. */
	creator?: string | null;
	/** The name this cover takes in a view transition ("cv-<workId>"), applied on demand by lib/motion. */
	vt?: string;
	/** A fixed view-transition name, for the one cover a page is about (work page, Quick Look). */
	viewTransitionName?: string;
	/** Overlays inside the cover's frame: pills, the + button. */
	children?: ReactNode;
	style?: CSSProperties;
}

/** Corner radius: 4% of the width, never under 3 px. */
export const coverRadius = (width: number) => Math.max(3, Math.round(width * 0.04));
export const coverHeight = (kind: Kind, width: number) => (isSquare(kind) ? width : Math.round(width * 1.5));

/** Thumbnails are made to fit 300 px wide (src/core/covers.ts): sharp up to a 150 px cover on a 2× display. */
const THUMB_WIDTH = 300;

/**
 * The image for a cover drawn `width` px wide: the thumbnail while it has the pixels for a 2×
 * display, the full-size image past that.
 */
export function coverSrc(urls: { thumb: string | null; full: string | null }, width: number): string | null {
	if (width * 2 > THUMB_WIDTH && urls.full) return urls.full;
	return urls.thumb;
}

/**
 * The one cover component, used at every size: the image, or generated placeholder art when there
 * is none. Soft shadow and a 0.5 px inner edge come from the .cover class in theme.css.
 */
export function Cover({ title, kind, src, width, dashed, className = "", creator, vt, viewTransitionName, children, style }: Props) {
	const [failed, setFailed] = useState<string | null>(null);
	const height = coverHeight(kind, width);
	const showImage = Boolean(src) && failed !== src;
	return (
		<div
			className={`cover${isSquare(kind) ? " sq" : ""}${dashed ? " prov" : ""} ${className}`}
			data-vt={vt}
			style={{ width, height, ["--r" as string]: `${coverRadius(width)}px`, viewTransitionName, ...style }}
		>
			<div className="cover-clip">
				{showImage ? (
					<img src={previewSrc(src!)} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setFailed(src)} />
				) : (
					<PlaceholderArt title={title} kind={kind} width={width} creator={creator ?? null} />
				)}
			</div>
			{children}
		</div>
	);
}

/**
 * A cover for a source hit (palette, Browse, import review): asks the core to download the remote
 * image into the cache, then shows the local copy. The window never loads remote images directly.
 */
export function HitCover({
	title,
	kind,
	url,
	width,
	className,
	vt,
	viewTransitionName,
	children,
}: {
	title: string;
	kind: Kind;
	url: string | null;
	width: number;
	className?: string;
	vt?: string;
	viewTransitionName?: string;
	children?: ReactNode;
}) {
	const img = useQuery({
		queryKey: ["img", url],
		queryFn: () => api.cacheImage({ url: url! }),
		enabled: Boolean(url),
		staleTime: (q) => q.state.data?.src ? Infinity : 30_000,
	});
	return (
		<Cover title={title} kind={kind} src={img.data?.src ?? null} width={width} className={className} vt={vt} viewTransitionName={viewTransitionName}>
			{children}
		</Cover>
	);
}

// --- placeholder art -------------------------------------------------------------------
// Ported from the design mock (docs/design/app/covers.js): a handful of poster designs, picked and
// coloured from a hash of the title, drawn at 150 px wide and scaled, so every size matches.

interface Recipe {
	tpl: "tower" | "sun" | "field" | "type" | "noise" | "tech" | "album";
	a: string;
	b: string;
	ink: string;
	acc: string;
	g: string;
	sun: string;
	glow: string;
	serif: boolean;
	hz: number;
	mark: "peaks" | "ring" | "dot" | "block";
}

const PALETTES = [
	{ a: "#2b3a4a", b: "#0e141b", ink: "#e8dcc4", acc: "#d0703c", g: "rgba(10,14,18,.6)", sun: "#d0703c", glow: "rgba(208,112,60,.4)" },
	{ a: "#d9d4c7", b: "#8d877a", ink: "#1a1a18", acc: "#b8362a", g: "rgba(40,36,30,.55)", sun: "#1a1a18", glow: "rgba(0,0,0,0)" },
	{ a: "#7a2a22", b: "#250b08", ink: "#f1e2cc", acc: "#f0b44a", g: "rgba(10,3,2,.6)", sun: "#f0b44a", glow: "rgba(240,180,74,.4)" },
	{ a: "#1f4a44", b: "#08161a", ink: "#d8efe6", acc: "#e9c46a", g: "rgba(4,12,12,.6)", sun: "#e9c46a", glow: "rgba(233,196,106,.35)" },
	{ a: "#e9c46a", b: "#c08a2e", ink: "#1d1408", acc: "#9a2f1f", g: "rgba(70,40,10,.5)", sun: "#9a2f1f", glow: "rgba(0,0,0,0)" },
	{ a: "#3c2f57", b: "#120d1f", ink: "#efe4ff", acc: "#ff8fa3", g: "rgba(10,6,18,.6)", sun: "#ff8fa3", glow: "rgba(255,143,163,.35)" },
	{ a: "#cfd8dc", b: "#6d7f88", ink: "#1b262c", acc: "#c0392b", g: "rgba(20,30,36,.5)", sun: "#c0392b", glow: "rgba(0,0,0,0)" },
	{ a: "#556b2f", b: "#1c2410", ink: "#f0ead2", acc: "#e07a2f", g: "rgba(10,14,6,.6)", sun: "#f0ead2", glow: "rgba(240,234,210,.3)" },
	{ a: "#f2efe8", b: "#d9d2c3", ink: "#121212", acc: "#d1352b", g: "rgba(18,18,18,.5)", sun: "#d1352b", glow: "rgba(0,0,0,0)" },
	{ a: "#0f2847", b: "#030a16", ink: "#9fd0ff", acc: "#ffd166", g: "rgba(60,110,180,.45)", sun: "#ffd166", glow: "rgba(255,209,102,.35)" },
	{ a: "#e07a5f", b: "#7a2e1e", ink: "#fff1e0", acc: "#2a1a12", g: "rgba(60,20,10,.55)", sun: "#2a1a12", glow: "rgba(0,0,0,0)" },
	{ a: "#22223b", b: "#0b0b16", ink: "#c9ada7", acc: "#9a8c98", g: "rgba(5,5,12,.6)", sun: "#c9ada7", glow: "rgba(201,173,167,.3)" },
];

const hash = (s: string) => {
	let h = 2166136261;
	for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
	return h >>> 0;
};

function mulberry32(seed: number) {
	let a = seed;
	return () => {
		a |= 0;
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const hexA = (h: string, alpha: number) => {
	const n = parseInt(h.slice(1), 16);
	return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
};

const mix = (x: string, y: string) =>
	"#" +
	[1, 3, 5]
		.map((i) => Math.round((parseInt(x.slice(i, i + 2), 16) + parseInt(y.slice(i, i + 2), 16)) / 2).toString(16).padStart(2, "0"))
		.join("");

function recipeFor(title: string, kind: Kind): Recipe {
	const h = hash(title + kind);
	const p = PALETTES[h % PALETTES.length]!;
	const marks = ["peaks", "ring", "dot", "block"] as const;
	const tpls: Recipe["tpl"][] =
		isSquare(kind)
			? ["album"]
			: kind === "book" || kind === "comic"
				? ["field", "sun", "type", "noise"]
				: kind === "movie" || kind === "show"
					? ["field", "sun", "tech", "noise"]
					: ["tower", "sun", "type", "tech", "noise", "field"];
	return { ...p, tpl: tpls[(h >>> 3) % tpls.length]!, serif: kind === "book" && (h & 1) === 1, hz: 60 + ((h >>> 7) % 16), mark: marks[(h >>> 4) & 3]! };
}

/** The colour a placeholder reads as, for the selection glow when a work has no cover colour. */
export const placeholderColor = (title: string, kind: Kind) => {
	const r = recipeFor(title, kind);
	return mix(r.a, r.b);
};

const PlaceholderArt = memo(function PlaceholderArt({ title, kind, width, creator }: { title: string; kind: Kind; width: number; creator: string | null }) {
	const v = recipeFor(title, kind);
	const R = mulberry32(hash(title) * 977 + 13);
	const words = title.split(/\s+/).filter(Boolean);
	const longest = Math.max(1, ...words.map((w) => w.length));
	const fit = (fs: number, k = 0.6) => Math.min(fs, Math.floor(130 / (longest * k)));
	const lines = (
		<>
			{words.map((w, i) => (
				<span key={i}>
					{i > 0 && <br />}
					{w}
				</span>
			))}
		</>
	);
	const art: ReactNode[] = [];
	const i = (style: CSSProperties) => art.push(<i key={art.length} style={style} />);
	let text: ReactNode = null;

	switch (v.tpl) {
		case "tower": {
			for (let n = 0; n < 4; n++) i({ left: (R() * 150) | 0, top: 0, width: 1, height: (70 + R() * 130) | 0, background: "rgba(18,19,18,.32)" });
			for (let n = 0; n < 7; n++) {
				const left = (R() * 126) | 0;
				const w = 8 + ((R() * 30) | 0);
				const top = 62 + ((R() * 118) | 0);
				i({ left, top, width: w, bottom: 20, background: `rgba(18,19,18,${(0.1 + n * 0.06).toFixed(2)})` });
			}
			for (let n = 0; n < 3; n++) i({ left: 0, right: 0, top: 96 + ((R() * 90) | 0), height: 2, background: "rgba(18,19,18,.24)" });
			i({ left: 0, right: 0, bottom: 0, height: 20, background: "rgba(15,16,15,.5)" });
			i({ left: 66 + ((R() * 18) | 0), bottom: 20, width: 2, height: 7, background: "#0d0d0c" });
			text = (
				<b className="ct heavy" style={{ color: v.ink, fontSize: fit(38) }}>
					{title}
				</b>
			);
			break;
		}
		case "sun": {
			i({ left: 40, top: 62, width: 70, height: 70, borderRadius: "50%", background: v.sun, boxShadow: `0 0 34px 8px ${v.glow}` });
			i({ left: -30, right: -30, bottom: -62, height: 132, borderRadius: "50%", background: "rgba(0,0,0,.55)" });
			text = (
				<b className="ct heavy" style={{ color: v.ink, fontSize: fit(32) }}>
					{title}
				</b>
			);
			break;
		}
		case "field": {
			const p = () => `${(R() * 16) | 0}%`;
			i({
				left: 0,
				right: 0,
				bottom: 0,
				height: `${100 - v.hz + 6}%`,
				background: v.g,
				clipPath: `polygon(0 ${p()},18% ${p()},40% ${p()},63% ${p()},82% ${p()},100% ${p()},100% 100%,0 100%)`,
			});
			i({ left: 0, right: 0, bottom: 0, height: `${100 - v.hz - 8}%`, background: v.g });
			i({ left: 58 + ((R() * 34) | 0), top: `calc(${v.hz}% - 3px)`, width: 2, height: 7, background: "rgba(0,0,0,.75)" });
			text = (
				<b className={`ct ${v.serif ? "serif" : "spaced"}`} style={{ color: v.ink }}>
					{title}
				</b>
			);
			break;
		}
		case "type": {
			const fs = Math.min(60, Math.floor(130 / (longest * 0.6)));
			i({ left: 0, right: 0, top: "15%", height: 5, background: v.acc });
			art.push(
				<i
					key="by"
					style={{ left: 10, right: 10, top: "calc(15% + 13px)", font: "600 7px/1 var(--font-sans)", letterSpacing: ".22em", color: v.acc, whiteSpace: "nowrap", overflow: "hidden" }}
				>
					{(creator ?? kindLabel(kind)).toUpperCase()}
				</i>,
			);
			text = (
				<b className="ct heavy" style={{ top: "auto", bottom: 28, color: v.ink, fontSize: fs }}>
					{lines}
				</b>
			);
			break;
		}
		case "noise": {
			const cs = [v.a, v.b, v.acc, v.ink, v.acc];
			for (let n = 0; n < 7; n++) {
				const c = cs[n % cs.length]!;
				const s = 60 + ((R() * 110) | 0);
				i({
					left: -40 + ((R() * 150) | 0),
					top: -30 + ((R() * 200) | 0),
					width: s,
					height: s,
					borderRadius: "50%",
					background: `radial-gradient(closest-side,${hexA(c, 0.85)},${hexA(c, 0)})`,
				});
			}
			text = (
				<b className="ct heavy" style={{ top: "auto", bottom: 28, color: v.ink, fontSize: fit(24) }}>
					{lines}
				</b>
			);
			break;
		}
		case "tech": {
			i({
				inset: 0,
				background: `repeating-linear-gradient(90deg,${hexA(v.ink, 0.07)} 0 1px,transparent 1px 12px),repeating-linear-gradient(0deg,${hexA(v.ink, 0.07)} 0 1px,transparent 1px 12px)`,
			});
			const cx = 22 + ((R() * 36) | 0);
			const cy = 44 + ((R() * 44) | 0);
			i({ left: cx, top: cy, width: 86, height: 86, borderRadius: "50%", border: `1px solid ${hexA(v.ink, 0.45)}` });
			i({ left: cx + 43, top: cy - 16, width: 1, height: 118, background: hexA(v.ink, 0.3) });
			i({ left: cx - 16, top: cy + 43, width: 118, height: 1, background: hexA(v.ink, 0.3) });
			i({ left: cx + 39, top: cy + 39, width: 9, height: 9, background: v.ink });
			text = (
				<b className="ct tech" style={{ color: v.ink }}>
					{title}
				</b>
			);
			break;
		}
		case "album": {
			if (v.mark === "peaks")
				i({
					left: 0,
					right: 0,
					bottom: 0,
					height: "62%",
					background: v.ink,
					opacity: 0.88,
					clipPath: "polygon(0 100%,0 58%,12% 30%,22% 52%,37% 6%,50% 48%,63% 20%,77% 56%,90% 34%,100% 50%,100% 100%)",
				});
			if (v.mark === "ring") i({ left: 30, top: 22, width: 90, height: 90, borderRadius: "50%", border: `2px solid ${v.ink}`, opacity: 0.8 });
			if (v.mark === "dot") i({ left: 52, top: 44, width: 46, height: 46, borderRadius: "50%", background: v.ink, boxShadow: `0 0 30px ${hexA(v.ink, 0.35)}` });
			if (v.mark === "block") i({ left: 86, top: 50, width: 44, height: 44, background: v.ink });
			text = (
				<b className="ct alb" style={{ color: v.ink }}>
					{title}
					{creator && (
						<>
							<br />
							<span>{creator}</span>
						</>
					)}
				</b>
			);
			break;
		}
	}

	return (
		<div className={`cvs${isSquare(kind) ? " sq" : ""}`} style={{ transform: `scale(${width / 150})` }}>
			<div className="cv" style={{ background: `linear-gradient(180deg,${v.a},${v.b})` }}>
				{art}
				{text}
			</div>
		</div>
	);
});

/** The browser preview can't load appdata://, so its core serves the same files over http (covers, and note pictures too). */
export const previewSrc = (src: string) => (inApp || !src.startsWith("appdata://") ? src : src.replace("appdata://", `http://${PREVIEW_CORE_HOST}/appdata/`));
