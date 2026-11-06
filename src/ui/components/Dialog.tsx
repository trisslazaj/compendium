import { useEffect, useRef, type ReactNode } from "react";

/** In-app modal (never a system alert). Esc or a click outside closes it. */
export function Dialog({ title, onClose, children, width = 560 }: { title: string; onClose: () => void; children: ReactNode; width?: number }) {
	const panel = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const prev = document.activeElement as HTMLElement | null;
		const first = panel.current?.querySelector<HTMLElement>("input, select, textarea, button");
		first?.focus();
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				e.preventDefault();
				onClose();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => {
			window.removeEventListener("keydown", onKey);
			prev?.focus?.();
		};
	}, [onClose]);
	return (
		<div data-dialog className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-niche/75 py-[8vh]" onMouseDown={onClose}>
			<div
				ref={panel}
				role="dialog"
				aria-label={title}
				className="border border-seam bg-concrete shadow-2xl"
				style={{ width }}
				onMouseDown={(e) => e.stopPropagation()}
			>
				<div className="border-b border-seam px-6 py-4 text-xs uppercase tracking-[0.3em] text-ash">{title}</div>
				<div className="px-6 py-5">{children}</div>
			</div>
		</div>
	);
}

export function ConfirmDialog({
	title,
	body,
	confirm,
	onConfirm,
	onClose,
}: {
	title: string;
	body: ReactNode;
	confirm: string;
	onConfirm: () => void;
	onClose: () => void;
}) {
	return (
		<Dialog title={title} onClose={onClose} width={440}>
			<div className="text-sm text-bone">{body}</div>
			<div className="mt-6 flex justify-end gap-2">
				<button type="button" onClick={onClose} className="border border-seam px-3 py-1.5 text-sm text-ash hover:text-bone">
					Cancel
				</button>
				<button
					type="button"
					onClick={() => {
						onConfirm();
						onClose();
					}}
					className="border border-rust bg-rust/20 px-3 py-1.5 text-sm text-bone hover:bg-rust/35"
				>
					{confirm}
				</button>
			</div>
		</Dialog>
	);
}
