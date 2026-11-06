import type { ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { EntryCard } from "../../shared/rpc";
import { useUi } from "../state";
import { Cover } from "./Cover";

/** A cover in the grid. Minimal on purpose: details live in the status bar and on the detail page. */
export function CoverCard({ card, width = 150 }: { card: EntryCard; width?: number }) {
	const navigate = useNavigate();
	const { setFocused } = useUi();
	const glow = card.coverColor ?? "#8a908b";
	return (
		<button
			type="button"
			data-card
			data-entry-id={card.entryId}
			onClick={() => navigate({ to: "/work/$workId", params: { workId: card.workId } })}
			onFocus={() => setFocused(card)}
			onMouseEnter={() => setFocused(card)}
			className="group relative flex flex-col text-left outline-none"
			style={{ width, ["--glow" as string]: `${glow}55` }}
		>
			<div className="relative transition-transform duration-200 ease-out group-hover:-translate-y-1 group-focus-visible:-translate-y-1">
				<Cover
					title={card.title}
					kind={card.kind}
					src={card.thumb}
					width={width}
					dashed={card.provisional}
					className="shadow-[0_6px_18px_-6px_rgba(0,0,0,0.7)] transition-shadow duration-200 group-hover:shadow-[0_14px_30px_-10px_var(--glow)] group-focus-visible:shadow-[0_14px_30px_-10px_var(--glow)] group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-rust-hot"
				/>
				{card.progressLabel && (
					<span className="absolute bottom-1.5 left-1.5 max-w-[62%] truncate bg-niche/85 px-1.5 py-0.5 font-mono text-[10px] text-bone">
						{card.progressLabel}
					</span>
				)}
				<span className="absolute bottom-1.5 right-1.5 flex gap-1">
					{card.loved && <Badge>♥</Badge>}
					{card.rereading && <Badge>Reread</Badge>}
					{!card.rereading && card.timesCompleted > 1 && <Badge>×{card.timesCompleted}</Badge>}
					{card.needsWhy && <Badge tone="rust">why?</Badge>}
				</span>
			</div>
			<span
				className="mt-2 text-[13px] leading-snug text-ash group-hover:text-bone group-focus-visible:text-bone"
				style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}
			>
				{card.title}
			</span>
		</button>
	);
}

function Badge({ children, tone }: { children: ReactNode; tone?: "rust" }) {
	return (
		<span className={`bg-niche/85 px-1.5 py-0.5 font-mono text-[10px] ${tone === "rust" ? "text-rust-hot" : "text-bone"}`}>{children}</span>
	);
}
