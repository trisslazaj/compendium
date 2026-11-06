import { memo } from "react";
import type { CatalogHit } from "../../shared/rpc";
import { coverHeight, HitCover, placeholderColor } from "./Cover";
import { hitVtName } from "../routes/Catalogue";
import { kindYear } from "../lib/format";

/** "kitsu:1234": unique per hit, and the selection key on Browse. */
export const hitKey = (h: Pick<CatalogHit, "source" | "sourceId">) => `${h.source}:${h.sourceId}`;

/**
 * The view-transition name a hit's cover morphs under: the work page's name when it's already in
 * your library (that's where opening it goes), otherwise the catalogue page's.
 */
export const hitCoverVt = (h: CatalogHit) => (h.inLibrary ? `cv-${h.inLibrary.workId}` : hitVtName(h.source, h.sourceId));

/** The second line: albums show the artist, everything else "Kind · Year" or the source's own line. */
export function hitSubline(h: CatalogHit): string {
	if (h.kind === "album" && h.creators[0]) return [h.creators[0].name, h.year].filter(Boolean).join(" · ");
	return h.subtitle || kindYear(h.kind, h.year);
}

interface Props {
	hit: CatalogHit;
	width?: number;
	/** Plays the entrance (fade and rise) after this many ms; null for none. */
	enterDelay?: number | null;
	/** Adds it to the backlog (the round + on hover). Omitted for hits already in the library. */
	onAdd?: (hit: CatalogHit) => void;
	// From useGridSelection().bind(key): spread straight onto the card.
	"data-sel-key"?: string;
	"aria-selected"?: boolean;
	onClick?: () => void;
	onDoubleClick?: () => void;
}

/** A cover card for a source hit (Browse): cover, two-line title, "Kind · Year", and ✓ In Library. */
export const HitCard = memo(function HitCard({ hit, width = 150, enterDelay = null, onAdd, ...sel }: Props) {
	const inLibrary = Boolean(hit.inLibrary);
	return (
		<div
			className="card group"
			style={{
				width,
				["--c" as string]: placeholderColor(hit.title, hit.kind),
				...(enterDelay !== null ? { animation: `rise-in 320ms var(--ease-mac) ${enterDelay}ms both` } : null),
			}}
			{...sel}
		>
			<div className="card-art" style={{ height: coverHeight(hit.kind, width) }}>
				<HitCover title={hit.title} kind={hit.kind} url={hit.thumbUrl ?? hit.coverUrl} width={width} vt={hitCoverVt(hit)}>
					{inLibrary && <span className="pill lib">✓ In Library</span>}
				</HitCover>
				{!inLibrary && onAdd && (
					<button
						type="button"
						title="Add to Backlog (b)"
						aria-label={`Add ${hit.title} to Backlog`}
						onClick={(e) => {
							e.stopPropagation();
							onAdd(hit);
						}}
						onDoubleClick={(e) => e.stopPropagation()}
						className="absolute bottom-1.5 right-1.5 z-[4] grid h-6 w-6 scale-[.85] place-items-center rounded-full bg-accent text-[16px] leading-none text-white opacity-0 shadow-[0_2px_6px_rgba(0,0,0,.35)] transition-[opacity,transform] duration-150 group-hover:scale-100 group-hover:opacity-100 group-aria-selected:scale-100 group-aria-selected:opacity-100 active:scale-90"
					>
						+
					</button>
				)}
			</div>
			<div className="card-t">{hit.title}</div>
			<div className="card-s">
				<span>{hitSubline(hit)}</span>
			</div>
		</div>
	);
});
