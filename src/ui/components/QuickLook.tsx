import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import type { EntryCard, Kind, Tier } from "../../shared/rpc";
import { api } from "../rpc";
import { relDay, STATUS_LABEL, shortDate, stars } from "../lib/format";
import { isSquare, kindLabel } from "../lib/kinds";
import { Cover, HitCover } from "./Cover";
import { StarText } from "./Stars";

// Quick Look (Space): a frosted preview of the selected work that opens only when asked. The grid
// that owns the selection drives it (lib/selection.ts): arrows keep moving the selection and the
// panel follows, ↩ opens, Space or Esc closes. The Shell renders the host once.

export interface QuickLookItem {
	key: string;
	title: string;
	kind: Kind;
	year: number | null;
	creator: string | null;
	/** A local (appdata://) image, or a remote URL the core caches first. */
	thumb?: string | null;
	remoteUrl?: string | null;
	coverColor?: string | null;
	/** In your library: Quick Look fetches genres and the synopsis from the work. */
	workId?: string | null;
	loved?: boolean;
	provisional?: boolean;
	facts: { label: string; value: string }[];
	/** The grid cover's view-transition name, so the cover morphs into the panel. */
	vt?: string;
}

interface QuickLookState {
	item: QuickLookItem;
	onOpen: () => void;
	onClose: () => void;
}

// A tiny external store, so opening Quick Look re-renders only the panel.
let state: QuickLookState | null = null;
const listeners = new Set<() => void>();
export const quickLook = {
	get: () => state,
	set(next: QuickLookState | null) {
		state = next;
		listeners.forEach((l) => l());
	},
	subscribe(l: () => void) {
		listeners.add(l);
		return () => listeners.delete(l);
	},
};

/** Quick Look facts for a library card. */
export function cardQuickLook(card: EntryCard, tiers: Tier[] = []): QuickLookItem {
	const label = card.rating ? tiers.find((t) => t.rating === card.rating)?.label : null;
	const facts = [
		{ label: "Status", value: card.progressLabel ? `${STATUS_LABEL[card.status]}, ${card.progressLabel}` : STATUS_LABEL[card.status] },
		{ label: "Rating", value: card.rating ? `${card.provisional ? "~" : ""}${stars(card.rating)}${label ? ` ${label}` : ""}` : "Unrated" },
		{ label: "Updated", value: relDay(card.updatedAt) },
	];
	return {
		key: card.workId,
		title: card.title,
		kind: card.kind,
		year: card.year,
		creator: card.creator,
		thumb: card.thumb,
		coverColor: card.coverColor,
		workId: card.workId,
		loved: card.loved,
		provisional: card.provisional,
		facts,
	};
}

/**
 * Best-effort Quick Look for any grid item: library cards, or anything shaped like a source hit
 * ({ title, kind, year, thumbUrl/coverUrl, creators, inLibrary }). Returns null if it can't tell.
 */
export function autoQuickLook(item: { key: string } & Record<string, unknown>, tiers: Tier[] = []): QuickLookItem | null {
	if (typeof item.entryId === "string" && typeof item.workId === "string") return { ...cardQuickLook(item as unknown as EntryCard, tiers), key: item.key };
	const hit = (item.hit && typeof item.hit === "object" ? item.hit : item) as Record<string, unknown>;
	if (typeof hit.title !== "string" || typeof hit.kind !== "string") return null;
	const creators = Array.isArray(hit.creators) ? (hit.creators as { name: string }[]) : [];
	const inLib = hit.inLibrary as { workId: string } | null | undefined;
	const facts = [{ label: "Library", value: inLib ? "In your library" : "Not in your library" }];
	if (typeof hit.subtitle === "string" && hit.subtitle) facts.push({ label: "Details", value: hit.subtitle });
	return {
		key: item.key,
		title: hit.title,
		kind: hit.kind as Kind,
		year: typeof hit.year === "number" ? hit.year : null,
		creator: creators[0]?.name ?? null,
		remoteUrl: (hit.thumbUrl as string | null) ?? (hit.coverUrl as string | null) ?? null,
		workId: inLib?.workId ?? null,
		facts,
	};
}

export function QuickLookHost() {
	const s = useSyncExternalStore(quickLook.subscribe, quickLook.get, quickLook.get);
	if (!s) return null;
	return (
		<div className="ql" data-quicklook onMouseDown={(e) => e.target === e.currentTarget && s.onClose()}>
			<Panel item={s.item} onOpen={s.onOpen} />
		</div>
	);
}

function Panel({ item, onOpen }: { item: QuickLookItem; onOpen: () => void }) {
	const work = useQuery({
		queryKey: ["work", item.workId],
		queryFn: () => api.getWork({ workId: item.workId! }),
		enabled: Boolean(item.workId),
	});
	const w = work.data?.work;
	const e = work.data?.entry;
	const facts = [...item.facts];
	if (w?.genres.length) facts.push({ label: "Genres", value: w.genres.slice(0, 4).join(", ") });
	if (e?.finishedOn) facts.push({ label: "Finished", value: shortDate(e.finishedOn) });
	const size = isSquare(item.kind) ? 260 : 220;
	const cover = { title: item.title, kind: item.kind, width: size, viewTransitionName: item.vt, className: "flat" };
	return (
		<div className="qlp" style={{ ["--c" as string]: item.coverColor ?? undefined }} onDoubleClick={onOpen}>
			<div>
				{item.thumb || !item.remoteUrl ? (
					<Cover {...cover} src={item.thumb ?? null} dashed={item.provisional} creator={item.creator} />
				) : (
					<HitCover {...cover} url={item.remoteUrl} />
				)}
			</div>
			<div className="min-w-0">
				<div className="eyebrow">{item.year ? `${kindLabel(item.kind)} · ${item.year}` : kindLabel(item.kind)}</div>
				<h2 className="ql-title">
					{item.title}
					{item.loved && <span className="love ml-2 text-[18px]">♥</span>}
				</h2>
				{item.creator && <div className="ql-by">{item.creator}</div>}
				<div className="meta3">
					{facts.map((f) => (
						<Fact key={f.label} {...f} />
					))}
				</div>
				{w?.synopsis && <p className="ql-syn">{w.synopsis}</p>}
				<div className="ql-foot">Space or Esc to close · ↩ to open · ← → to flip through</div>
			</div>
		</div>
	);
}

function Fact({ label, value }: { label: string; value: string }) {
	// Ratings read "~★★★★½ changed something in me": stars in the accent, the tier label in italic serif.
	const m = /^(~?[★½]+) ?(.*)$/.exec(value);
	return (
		<>
			<span>{label}</span>
			{m ? (
				<span>
					<span className="text-accent"><StarText text={m[1]!} /></span>
					{m[2] && <span className="tlabel ml-2">{m[2]}</span>}
				</span>
			) : (
				<span>{value}</span>
			)}
		</>
	);
}
