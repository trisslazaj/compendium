import { useEffect, type RefObject } from "react";
import { EASE, reducedMotion } from "../../lib/motion";

// Small motion for a long page: a section that scrolls into view has its covers rise into place one
// after another (28 ms apart) and its rating bars grow (45 ms apart, like stars filling). What's on
// screen when the page opens is left alone: the page change already brings it in, and a cover
// coming back from its work page must be there to morph into. Nothing moves under Reduce Motion.

/** Watches every [data-reveal] inside `root`; `key` re-reads them when the content changes. */
export function useReveal(root: RefObject<HTMLElement | null>, key: unknown) {
	useEffect(() => {
		const el = root.current;
		if (!el || reducedMotion() || typeof IntersectionObserver !== "function" || typeof el.animate !== "function") return;
		const reported = new WeakSet<Element>();
		const io = new IntersectionObserver(
			(entries) => {
				for (const e of entries) {
					// The first report says where it was when the page settled (after scroll restoring).
					const first = !reported.has(e.target);
					reported.add(e.target);
					if (!e.isIntersecting) continue;
					io.unobserve(e.target);
					if (!first) play(e.target as HTMLElement);
				}
			},
			{ rootMargin: "0px 0px -6% 0px" },
		);
		el.querySelectorAll("[data-reveal]").forEach((s) => io.observe(s));
		return () => io.disconnect();
	}, [root, key]);
}

function play(section: HTMLElement) {
	section.querySelectorAll<HTMLElement>(".st-card").forEach((card, i) =>
		card.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], {
			duration: 440,
			delay: Math.min(i, 16) * 28,
			easing: EASE,
			fill: "backwards",
		}),
	);
	section.querySelectorAll<HTMLElement>(".st-bars > i").forEach((bar, i) =>
		bar.animate([{ transform: "scaleY(0)" }, { transform: "none" }], { duration: 420, delay: 120 + i * 45, easing: EASE, fill: "backwards" }),
	);
}

/** A part that changed in place (another year): its contents fade and rise a little. */
export function settle(el: HTMLElement | null) {
	if (!el || reducedMotion() || typeof el.animate !== "function") return;
	el.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 300, easing: EASE });
}
