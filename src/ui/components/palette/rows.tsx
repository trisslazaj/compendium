import type { ReactNode } from "react";
import type { CatalogHit, EntryCard } from "../../../shared/rpc";
import { STATUS_LABEL } from "../../lib/format";
import { isSquare, kindLabel } from "../../lib/kinds";
import { Cover, HitCover } from "../Cover";

// The palette's rows and its small key chips, shared by searching and by commands.

export type Row =
	| { type: "card"; group: string; card: EntryCard }
	| { type: "hit"; group: string; hit: CatalogHit }
	| { type: "manual"; group: string };

export const hitKey = (h: CatalogHit) => `${h.source}:${h.sourceId}`;

/** A row's identity, kept across keystrokes so a picked row stays picked. */
export const rowKey = (row: Row) => (row.type === "card" ? `c-${row.card.entryId}` : row.type === "hit" ? `h-${hitKey(row.hit)}` : "manual");

export function PaletteRow({
	row,
	text,
	on,
	command,
	onHover,
	onClick,
}: {
	row: Row;
	text: string;
	on: boolean;
	/** In a command the row is what ↩ acts on; the line above says what that does, so the row keeps its status. */
	command?: boolean;
	onHover: () => void;
	onClick: () => void;
}) {
	const base = `flex min-h-[46px] items-center gap-3 rounded-lg px-2.5 py-[5px] ${on ? "bg-fill-2" : ""}`;
	// What ↩ does on the picked row; a hit you don't have can also be added straight away.
	const keys = on && !command && (
		<span className="shrink-0 whitespace-nowrap text-[11.5px] text-text-2">
			{row.type === "hit" && !row.hit.inLibrary?.entryId ? "↩ Open · ⌘↩ Add to Backlog" : "↩ Open"}
		</span>
	);

	if (row.type === "manual") {
		return (
			<div data-on={on || undefined} className={base} onMouseMove={onHover} onClick={onClick}>
				<span className="w-6 text-center text-[17px] text-text-2">+</span>
				<span className="min-w-0 flex-1 truncate">
					Add manually{text ? <>: <b className="font-medium">“{text}”</b></> : "…"}
				</span>
				{on && <span className="text-[11.5px] text-text-2">↩</span>}
			</div>
		);
	}

	const isCard = row.type === "card";
	const title = isCard ? row.card.title : row.hit.title;
	const kind = isCard ? row.card.kind : row.hit.kind;
	const year = isCard ? row.card.year : row.hit.year;
	const by = isCard ? row.card.creator : (row.hit.creators[0]?.name ?? row.hit.subtitle);
	const guessed = !isCard && row.hit.kindFrom === "heuristic";
	const right = isCard ? (
		<span className="shrink-0 whitespace-nowrap text-[11.5px] text-text-3">
			{STATUS_LABEL[row.card.status]}
			{row.card.progressLabel ? ` · ${row.card.progressLabel}` : ""}
		</span>
	) : row.hit.inLibrary ? (
		<span className="shrink-0 whitespace-nowrap text-[11.5px] text-text-3">
			<span className="mr-1.5 font-bold text-accent">✓</span>
			In library
		</span>
	) : null;

	return (
		<div data-on={on || undefined} className={base} onMouseMove={onHover} onClick={onClick}>
			<span className="shrink-0">
				{isCard ? (
					<Cover title={title} kind={kind} src={row.card.thumb} width={isSquare(kind) ? 30 : 24} />
				) : (
					<HitCover title={title} kind={kind} url={row.hit.thumbUrl ?? row.hit.coverUrl} width={isSquare(kind) ? 30 : 24} />
				)}
			</span>
			<div className="min-w-0 flex-1">
				<div className="truncate">
					<b className="font-medium">{title}</b> {year && <span className="text-[12px] text-text-3">{year}</span>}{" "}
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
			{on && !command ? keys : right}
		</div>
	);
}

export const Key = ({ children }: { children: ReactNode }) => <i className="mx-0.5 rounded bg-fill-2 px-[5px] py-px not-italic">{children}</i>;

export const Hint = ({ k, children }: { k: string; children: ReactNode }) => (
	<span>
		<Key>{k}</Key> {children}
	</span>
);
