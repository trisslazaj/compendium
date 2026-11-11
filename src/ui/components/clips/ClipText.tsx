import { useLayoutEffect, useRef, useState } from "react";
import { splitLinks } from "../../../shared/links";
import { shortUrl } from "./layout";

/**
 * A note's words: plain text with its line breaks, links drawn as links (opened through the core,
 * never by the page), and long text clamped to `lines` with a More / Less toggle. Clicks on a link
 * or the toggle don't reach the card under them.
 */
export function ClipText({ text, lines, className = "", onLink }: { text: string; lines?: number; className?: string; onLink: (url: string) => void }) {
	const box = useRef<HTMLDivElement>(null);
	const [open, setOpen] = useState(false);
	const [clamped, setClamped] = useState(false);
	// Whether the clamp cut anything off, measured before paint (and again when the text changes).
	useLayoutEffect(() => {
		const el = box.current;
		if (!el || !lines || open) return;
		setClamped(el.scrollHeight > el.clientHeight + 2);
	}, [text, lines, open]);

	return (
		<div className={className}>
			<div
				ref={box}
				className={`clip-words${lines && !open ? " clamp" : ""}`}
				style={lines && !open ? { WebkitLineClamp: lines } : undefined}
			>
				{splitLinks(text).map((p, i) =>
					"url" in p ? (
						<a
							key={i}
							href={p.url}
							title={p.url}
							className="clip-link"
							onClick={(e) => {
								e.preventDefault();
								e.stopPropagation();
								onLink(p.url);
							}}
						>
							{shortUrl(p.url)}
						</a>
					) : (
						<span key={i}>{p.text}</span>
					),
				)}
			</div>
			{lines && (clamped || open) ? (
				<button
					type="button"
					className="clip-more"
					onClick={(e) => {
						e.stopPropagation();
						setOpen(!open);
					}}
				>
					{open ? "Less" : "More"}
				</button>
			) : null}
		</div>
	);
}
