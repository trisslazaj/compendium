import { useState } from "react";
import type { Kind } from "../../shared/rpc";
import { KIND_LABEL, titleHue } from "../lib/format";

interface Props {
	title: string;
	kind: Kind;
	src: string | null;
	/** Card width in px; height follows the cover's shape (2:3, albums 1:1). */
	width: number;
	dashed?: boolean;
	className?: string;
}

/** A cover image, or a generated placeholder (title on a slab, tinted by a hue from the title). */
export function Cover({ title, kind, src, width, dashed, className = "" }: Props) {
	const [failed, setFailed] = useState(false);
	const height = kind === "album" ? width : Math.round(width * 1.5);
	const frame = `relative overflow-hidden bg-slab ${dashed ? "outline outline-2 outline-dashed outline-ash-dim -outline-offset-2" : ""} ${className}`;
	if (src && !failed) {
		return (
			<div className={frame} style={{ width, height }}>
				<img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover" />
			</div>
		);
	}
	const hue = titleHue(title);
	return (
		<div
			className={frame}
			style={{
				width,
				height,
				background: `linear-gradient(165deg, hsl(${hue} 14% 22%) 0%, hsl(${hue} 10% 14%) 55%, hsl(${hue} 8% 10%) 100%)`,
			}}
		>
			<div className="absolute inset-x-0 top-0 h-px" style={{ background: `hsl(${hue} 30% 45% / 0.6)` }} />
			{/* Text sits at the top, so the progress chip at the bottom never covers it. */}
			<div className="absolute inset-0 flex flex-col justify-start p-2.5 pt-3">
				<div className="text-[10px] uppercase tracking-[0.25em] text-ash-dim">{KIND_LABEL[kind]}</div>
				<div
					className="mt-1 font-sans leading-tight text-bone/90"
					style={{ fontSize: Math.max(11, Math.round(width / 9)), display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" }}
				>
					{title}
				</div>
			</div>
		</div>
	);
}
