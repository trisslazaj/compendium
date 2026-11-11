import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { clipImageSrc } from "../../lib/clips";
import { scaleIn } from "../Dialog";

/**
 * A note's picture, large: over everything, dimmed behind, at its own shape up to the window.
 * Esc or a click anywhere closes it. data-dialog makes page keys (and the work page's Esc) stand down.
 */
export function Lightbox({ image, onClose }: { image: { url: string; width: number; height: number }; onClose: () => void }) {
	const pic = useRef<HTMLImageElement>(null);
	const close = useRef(onClose);
	close.current = onClose;
	useLayoutEffect(() => scaleIn(pic.current, { from: 0.96, duration: 220 }), []);
	useEffect(() => {
		const prev = document.activeElement as HTMLElement | null;
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape" && e.key !== " ") return;
			e.preventDefault();
			e.stopPropagation();
			close.current();
		};
		window.addEventListener("keydown", onKey, true);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			prev?.focus?.({ preventScroll: true });
		};
	}, []);

	return createPortal(
		<div data-dialog role="dialog" aria-label="Picture" className="lightbox" onMouseDown={onClose}>
			<img ref={pic} src={clipImageSrc(image)} alt="" width={image.width} height={image.height} draggable={false} />
		</div>,
		document.body,
	);
}
