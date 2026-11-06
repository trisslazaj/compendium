import { useEffect, useRef } from "react";

// Placeholder for the Cmd+K palette. Search and add arrive in M2.
export function Palette({ onClose }: { onClose: () => void }) {
	const input = useRef<HTMLInputElement>(null);

	useEffect(() => {
		input.current?.focus();
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") onClose();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onClose]);

	return (
		<div className="fixed inset-0 z-50 flex items-start justify-center bg-niche/70 pt-[14vh]" onMouseDown={onClose}>
			<div
				role="dialog"
				aria-label="Command palette"
				className="w-[560px] border border-seam bg-concrete shadow-2xl"
				onMouseDown={(e) => e.stopPropagation()}
			>
				<input
					ref={input}
					placeholder="Search your library or add something…"
					className="w-full bg-transparent px-5 py-4 text-lg text-bone placeholder:text-ash-dim outline-none"
				/>
				<div className="border-t border-seam px-5 py-3 text-sm text-ash">
					Search and add arrive in M2. <span className="text-ash-dim">Esc to close.</span>
				</div>
			</div>
		</div>
	);
}
