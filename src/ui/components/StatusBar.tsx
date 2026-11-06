import type { ReactNode } from "react";
import { useUi } from "../state";
import { KIND_LABEL, STATUS_LABEL, stars } from "../lib/format";
import { useQuery } from "@tanstack/react-query";
import { api } from "../rpc";

/** The focused or hovered card's full summary, so the cards themselves can stay minimal. */
export function StatusBar() {
	const { focused: c } = useUi();
	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });
	const label = c?.rating ? meta.data?.tiers.find((t) => t.rating === c.rating)?.label : null;
	return (
		<footer className="flex h-9 shrink-0 items-center gap-3 border-t border-seam bg-niche px-5 text-[13px] text-ash">
			{c ? (
				<>
					<span className="truncate text-bone">{c.title}</span>
					{c.creator && <Dot>{c.creator}</Dot>}
					<Dot>{KIND_LABEL[c.kind]}{c.year ? ` · ${c.year}` : ""}</Dot>
					<Dot>
						{STATUS_LABEL[c.status]}
						{c.progressLabel ? `, ${c.progressLabel}` : ""}
					</Dot>
					{c.rating && (
						<Dot>
							<span className="text-bone">
								{c.provisional ? "~" : ""}
								{stars(c.rating)}
							</span>
							{label && <span className="ml-1.5 text-ash-dim">{label}</span>}
						</Dot>
					)}
					{c.loved && <Dot>♥</Dot>}
				</>
			) : (
				<span className="text-ash-dim">Hover or focus a cover for details</span>
			)}
			<span className="ml-auto shrink-0 font-mono text-[11px] text-ash-dim">
				←↑↓→ move · ⏎ open · = +1 · . +½ · ⇧L ♥ · b s c status
			</span>
		</footer>
	);
}

const Dot = ({ children }: { children: ReactNode }) => (
	<span className="shrink-0 before:mr-3 before:text-steel-hi before:content-['·']">{children}</span>
);
