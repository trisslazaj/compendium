import { memo } from "react";
import type { CatalogHit } from "../../shared/rpc";
import { coverHeight, HitCover, placeholderColor } from "./Cover";
import { hitVtName } from "../routes/Catalogue";
import { kindYear } from "../lib/format";
import { bump } from "../lib/motion";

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
			className="card"
			style={{
				width,
				["--c" as string]: placeholderColor(hit.title, hit.kind),
				...(enterDelay !== null ? { animation: `rise-in 320ms var(--ease-mac) ${enterDelay}ms both` } : null),
			}}
			{...sel}
		>
			<div className="card-art" style={{ aspectRatio: width / coverHeight(hit.kind, width) }}>
				<HitCover title={hit.title} kind={hit.kind} url={hit.thumbUrl ?? hit.coverUrl} width={width} vt={hitCoverVt(hit)}>
					{inLibrary && <span className="pill lib">✓ In Library</span>}
				</HitCover>
				{/* The library card's round + (.plus, CoverCard): the same look, hover and bump. */}
				{!inLibrary && onAdd && (
					<button
						type="button"
						className="plus"
						title="Add to Backlog"
						aria-label={`Add ${hit.title} to Backlog`}
						onClick={(e) => {
							e.stopPropagation();
							bump(e.currentTarget);
							onAdd(hit);
						}}
						onDoubleClick={(e) => e.stopPropagation()}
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
