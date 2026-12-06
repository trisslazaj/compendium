import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { closeOverlay, EASE, reducedMotion } from "../lib/motion";

// Overlay primitives shared by the work page, the palette and the forms: a frosted in-app dialog
// (never a system alert) and a native-style popup menu.

/** Overlays scale in from 96–98% (palette, dialogs, menus). */
export function scaleIn(el: Element | null | undefined, { from = 0.97, duration = 180, y = 0 } = {}) {
	if (!el || reducedMotion() || typeof el.animate !== "function") return;
	el.animate([{ opacity: 0, transform: `translateY(${y}px) scale(${from})` }, { opacity: 1, transform: "none" }], { duration, easing: EASE });
}

const PANEL_SHADOW = "shadow-[0_0_0_0.5px_rgba(0,0,0,0.55),inset_0_0_0_0.5px_rgba(255,255,255,0.1),0_30px_80px_rgba(0,0,0,0.45)]";

/**
 * Every overlay's veil (dialogs, the palette, Hotkeys, Quick Look): one strength, fading in with the
 * panel. Closing fades it out with the panel (closeOverlay, on the element marked data-overlay).
 */
export const VEIL = "bg-[rgb(0_0_0/0.22)] animate-[veil-in_180ms_cubic-bezier(.2,.8,.2,1)_both]";

/**
 * Puts keyboard focus back where it was before an overlay opened, unless what replaced the overlay
 * (a page it navigated to, another overlay) has already taken it. Call with what was focused on open.
 */
export function restoreFocus(prev: Element | null, overlay: Element | null | undefined) {
	const now = document.activeElement;
	if (prev instanceof HTMLElement && prev.isConnected && (!now || now === document.body || overlay?.contains(now) || !now.isConnected)) prev.focus({ preventScroll: true });
}

/**
 * In-app modal. Esc or a click outside closes it, fading out (closeOverlay); a Cancel button should
 * close it the same way. `data-dialog` makes page shortcuts stand down.
 */
export function Dialog({
	title,
	onClose,
	children,
	width = 560,
	footer,
	holdEdits = false,
}: {
	title: string;
	onClose: () => void;
	children: ReactNode;
	width?: number;
	/** Buttons pinned under the body, right-aligned. */
	footer?: ReactNode;
	/**
	 * For a form: once anything in it has been typed or changed, a click outside no longer closes it,
	 * so a stray click can't throw the form away. Esc and Cancel still close it.
	 */
	holdEdits?: boolean;
}) {
	const veil = useRef<HTMLDivElement>(null);
	const panel = useRef<HTMLDivElement>(null);
	const close = useRef(onClose);
	close.current = onClose;
	const edited = useRef(false);

	useLayoutEffect(() => scaleIn(panel.current, { from: 0.97, y: -4 }), []);
	useEffect(() => {
		const prev = document.activeElement;
		const el = veil.current;
		const first =
			panel.current?.querySelector<HTMLElement>("[data-autofocus]") ?? panel.current?.querySelector<HTMLElement>("input, select, textarea, button");
		first?.focus();
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== "Escape" || e.defaultPrevented) return;
			e.preventDefault();
			closeOverlay(() => close.current());
		};
		window.addEventListener("keydown", onKey);
		return () => {
			window.removeEventListener("keydown", onKey);
			restoreFocus(prev, el);
		};
	}, []);

	return (
		<div
			ref={veil}
			data-dialog
			data-overlay
			className={`fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto py-[9vh] ${VEIL}`}
			onMouseDown={() => {
				if (holdEdits && edited.current) return;
				closeOverlay(() => close.current());
			}}
		>
			<div
				ref={panel}
				role="dialog"
				aria-label={title}
				className={`frosted max-w-[calc(100vw-48px)] rounded-xl text-text ${PANEL_SHADOW}`}
				style={{ width }}
				onMouseDown={(e) => e.stopPropagation()}
				onInput={() => {
					edited.current = true;
				}}
				onChange={() => {
					edited.current = true;
				}}
			>
				<div className="px-5 pb-1 pt-4 text-[15px] font-semibold">{title}</div>
				<div className="px-5 pb-5 pt-3">{children}</div>
				{footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
			</div>
		</div>
	);
}

export function ConfirmDialog({
	title,
	body,
	confirm,
	danger = true,
	onConfirm,
	onClose,
}: {
	title: string;
	body: ReactNode;
	confirm: string;
	danger?: boolean;
	onConfirm: () => void;
	onClose: () => void;
}) {
	return (
		<Dialog
			title={title}
			onClose={onClose}
			width={420}
			footer={
				<>
					<button type="button" onClick={() => closeOverlay(onClose)} className="btn">
						Cancel
					</button>
					<button
						type="button"
						// A destructive confirm leaves Cancel focused, so ↩ can't remove anything by accident.
						data-autofocus={danger ? undefined : true}
						onClick={() => {
							onConfirm();
							onClose();
						}}
						className={danger ? "btn-primary !bg-[#d9433a]" : "btn-primary"}
					>
						{confirm}
					</button>
				</>
			}
		>
			<div className="text-[13px] leading-relaxed text-text-2">{body}</div>
		</Dialog>
	);
}

// --- popup menu ------------------------------------------------------------------------

export type MenuItem = { label: string; value: string; on?: boolean; danger?: boolean } | "-";

/**
 * A native-style popup menu under `anchor`: a check on the current item, accent highlight,
 * red for destructive items. ↑ ↓ ↩ work; Esc or a click elsewhere closes it.
 */
export function Menu({
	anchor,
	items,
	onPick,
	onClose,
	align = "left",
}: {
	anchor: HTMLElement;
	items: MenuItem[];
	onPick: (value: string) => void;
	onClose: () => void;
	align?: "left" | "right";
}) {
	const box = useRef<HTMLDivElement>(null);
	const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
	const [hot, setHot] = useState(-1);
	const picks = items.flatMap((it, i) => (it === "-" ? [] : [i]));
	const state = useRef({ hot, picks, items, onPick, onClose });
	state.current = { hot, picks, items, onPick, onClose };

	useLayoutEffect(() => {
		const r = anchor.getBoundingClientRect();
		const w = box.current?.offsetWidth ?? 200;
		const h = box.current?.offsetHeight ?? 200;
		const left = Math.max(8, Math.min(window.innerWidth - w - 8, align === "right" ? r.right - w : r.left));
		const below = r.bottom + 4;
		const top = below + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 4) : below;
		setPos({ left, top });
	}, [anchor, align]);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			const s = state.current;
			const k = e.key;
			if (k === "Escape") s.onClose();
			else if (k === "ArrowDown" || k === "ArrowUp") {
				const at = s.picks.indexOf(s.hot);
				const next = k === "ArrowDown" ? Math.min(s.picks.length - 1, at + 1) : Math.max(0, at < 0 ? s.picks.length - 1 : at - 1);
				setHot(s.picks[next] ?? -1);
			} else if (k === "Enter" && s.hot >= 0) {
				const it = s.items[s.hot];
				if (it && it !== "-") {
					s.onClose();
					s.onPick(it.value);
				}
			} else if (k !== "Tab") return;
			// The menu owns the keyboard while it's open: nothing reaches the page underneath.
			e.preventDefault();
			e.stopPropagation();
		};
		const onDown = (e: MouseEvent) => {
			if (box.current?.contains(e.target as Node) || anchor.contains(e.target as Node)) return;
			state.current.onClose();
		};
		window.addEventListener("keydown", onKey, true);
		window.addEventListener("mousedown", onDown, true);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			window.removeEventListener("mousedown", onDown, true);
		};
	}, [anchor]);

	return (
		<div ref={box} data-dialog role="menu" className="menu text-text" style={pos ?? { left: -9999, top: -9999 }}>
			{items.map((it, i) =>
				it === "-" ? (
					<hr key={i} />
				) : (
					<button
						key={it.value}
						type="button"
						role="menuitemcheckbox"
						aria-checked={Boolean(it.on)}
						onMouseEnter={() => setHot(i)}
						onMouseLeave={() => setHot(-1)}
						onClick={() => {
							onClose();
							onPick(it.value);
						}}
						className={[it.on && "on", hot === i && "hot", it.danger && (hot === i ? "!bg-[#d9433a]" : "text-danger")].filter(Boolean).join(" ")}
					>
						{it.label}
					</button>
				),
			)}
		</div>
	);
}
