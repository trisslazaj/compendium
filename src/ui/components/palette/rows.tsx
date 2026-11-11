import type { ReactNode } from "react";
import type { CatalogHit, CommandPick, EntryCard } from "../../../shared/rpc";
import { STATUS_LABEL } from "../../lib/format";
import { isSquare, kindLabel } from "../../lib/kinds";
import { Cover, HitCover } from "../Cover";
import type { ActionRow } from "./actions";
import type { Suggestion } from "./suggest";

// The rows under the ⌘K bar: titles (search results, and the title segment's choices), the actions
// a first word could be, and the values the last segment can take.

export type Row =
	| { type: "card"; group: string; card: EntryCard }
	| { type: "hit"; group: string; hit: CatalogHit }
	| { type: "manual"; group: string };

export type TitleRow = Exclude<Row, { type: "manual" }>;

export const hitKey = (h: CatalogHit) => `${h.source}:${h.sourceId}`;

/** A row's identity, kept across keystrokes so a picked row stays picked. */
export const rowKey = (row: Row) => (row.type === "card" ? `c-${row.card.entryId}` : row.type === "hit" ? `h-${hitKey(row.hit)}` : "manual");

export const rowTitle = (row: TitleRow) => (row.type === "card" ? row.card.title : row.hit.title);
export const rowKind = (row: TitleRow) => (row.type === "card" ? row.card.kind : row.hit.kind);

/** What the core is told about a row you picked: your entry, or a hit to add. */
export const rowPick = (row: TitleRow): CommandPick =>
	row.type === "card"
		? { entryId: row.card.entryId }
		: { hit: { source: row.hit.source, sourceId: row.hit.sourceId, kind: row.hit.kind, title: row.hit.title, altTitles: row.hit.altTitles } };

/** A row's cover at any small size: your stored one, or the hit's (fetched through the core). */
export function RowCover({ row, width }: { row: TitleRow; width: number }) {
	const kind = rowKind(row);
	const w = isSquare(kind) ? Math.round(width * 1.25) : width;
	return row.type === "card" ? (
		<Cover title={row.card.title} kind={kind} src={row.card.thumb} width={w} />
	) : (
		<HitCover title={row.hit.title} kind={kind} url={row.hit.thumbUrl ?? row.hit.coverUrl} width={w} />
	);
}

const base = (on: boolean) => `flex items-center gap-3 rounded-lg px-2.5 ${on ? "bg-fill-2" : ""}`;

/** The small key cap a picked row shows for the key that takes it. */
export const Cap = ({ children }: { children: ReactNode }) => (
	<span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded bg-fill-2 px-1 text-[11px] text-text-2">{children}</span>
);

/** Where an entry stands, or that a hit is yours already: the right edge of a title row. */
export function rowStanding(row: TitleRow): ReactNode {
	if (row.type === "card") return [STATUS_LABEL[row.card.status], row.card.progressLabel].filter(Boolean).join(" · ");
	if (row.hit.inLibrary?.entryId) {
		return (
			<>
				<span className="mr-1.5 font-bold text-accent">✓</span>In library
			</>
		);
	}
	return null;
}

/** A work: cover, title, year and kind, its creator; `right` says where it stands or what ↩ does. */
export function TitleRowView({ row, on, right, onHover, onClick }: { row: Row; on: boolean; right?: ReactNode; onHover?: () => void; onClick: () => void }) {
	if (row.type === "manual") {
		return (
			<div data-on={on || undefined} className={`${base(on)} min-h-[40px]`} onMouseMove={onHover} onClick={onClick}>
				<span className="w-6 text-center text-[17px] text-text-2">+</span>
				<span className="min-w-0 flex-1 truncate text-text-2">Not here? Add it by hand…</span>
				{right}
			</div>
		);
	}
	const isCard = row.type === "card";
	const kind = rowKind(row);
	const year = isCard ? row.card.year : row.hit.year;
	const by = isCard ? row.card.creator : (row.hit.creators[0]?.name ?? row.hit.subtitle);
	const guessed = !isCard && row.hit.kindFrom === "heuristic";
	return (
		<div data-on={on || undefined} className={`${base(on)} min-h-[46px] py-[5px]`} onMouseMove={onHover} onClick={onClick}>
			<span className="flex w-[30px] shrink-0 justify-center">
				<RowCover row={row} width={24} />
			</span>
			<div className="min-w-0 flex-1">
				<div className="truncate">
					<b className="font-medium">{rowTitle(row)}</b> {year && <span className="text-[12px] text-text-3">{year}</span>}{" "}
					<span
						title={guessed ? "Kind guessed from the source; change it on the work page" : undefined}
						className="ml-1 rounded bg-fill px-1.5 py-px text-[10.5px] font-semibold text-text-2"
					>
						{kindLabel(kind)}
						{guessed ? "?" : ""}
					</span>
				</div>
				{by && <div className="truncate text-[11.5px] text-text-2">{by}</div>}
			</div>
			{right && <span className="flex shrink-0 items-center gap-2 whitespace-nowrap text-[11.5px] text-text-3">{right}</span>}
		</div>
	);
}

/** An action the first word could be: the word, what it does, and an example to copy. */
export function ActionRowView({ row, on, onHover, onClick }: { row: ActionRow; on: boolean; onHover: () => void; onClick: () => void }) {
	return (
		<div data-on={on || undefined} className={`${base(on)} h-[34px]`} onMouseMove={onHover} onClick={onClick}>
			<span className={`w-[72px] shrink-0 text-[14px] font-medium ${row.action === "delete" ? "text-danger" : "text-text"}`}>{row.word}</span>
			<span className="min-w-0 flex-1 truncate text-text-2">{row.does}</span>
			<span className="shrink-0 font-mono text-[11.5px] text-text-3">{row.example}</span>
		</div>
	);
}

/** A value the last segment can take: as typed, and what it means. `tab`: the one Tab would take. */
export function SuggestionRowView({ s, on, tab, onClick }: { s: Suggestion; on: boolean; tab: boolean; onClick: () => void }) {
	return (
		<div data-on={on || undefined} className={`${base(on)} h-[32px]`} onClick={onClick}>
			<span className="w-[96px] shrink-0 font-mono text-[12.5px] text-text">{s.text}</span>
			<span className="min-w-0 flex-1 truncate text-text-2">
				{s.stars && <span className="mr-2 text-accent">{s.stars}</span>}
				{s.label}
			</span>
			{tab && <Cap>Tab</Cap>}
		</div>
	);
}

/** A group's heading in the list. */
export const GroupHeading = ({ children }: { children: ReactNode }) => (
	<div className="flex items-center gap-2 px-2.5 pb-1 pt-2 text-[11.5px] font-semibold text-text-3">{children}</div>
);

/** A quiet line in the list: sources still answering, a source that failed, a missing key. */
export const Quiet = ({ children, pulse }: { children: ReactNode; pulse?: boolean }) => (
	<div className={`px-2.5 pb-1 pt-2 text-[11.5px] text-text-3 ${pulse ? "animate-pulse" : ""}`}>{children}</div>
);
