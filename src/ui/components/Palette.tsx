import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { CatalogHit, EntryCard, Kind, MediumGroup, Status } from "../../shared/rpc";
import { api } from "../rpc";
import { useRefreshLibrary } from "../lib/mutations";
import { STATUS_LABEL } from "../lib/format";
import { isSquare, kindLabel, libraryMetaQuery } from "../lib/kinds";
import { requestWorkFocus } from "../state";
import { Cover, HitCover } from "./Cover";
import { scaleIn } from "./Dialog";
import { useSourceSearch } from "./FindOnSources";
import { KeyHint } from "./KeyHint";
import { WorkForm } from "./WorkForm";

// The ⌘K palette: the add flow (SPEC "Command palette"). Your library answers instantly; the
// sources answer after 250 ms of quiet. ↓ moves into the results, where b / s / c act on a row.

/**
 * Kind prefixes: "mg: berserk" searches manga only. These are the defaults (002_defaults.sql); the
 * palette uses your palette_prefixes setting from the core, which may point at custom kinds too.
 */
export const PREFIXES: Record<string, Kind> = {
	m: "movie",
	s: "show",
	a: "anime",
	mg: "manga",
	mh: "manhwa",
	mu: "manhua",
	ln: "light_novel",
	wn: "web_novel",
	b: "book",
	co: "comic",
	g: "game",
	al: "album",
};

/** Kinds whose prefixes the footer shows as examples. */
const HINT_KINDS: Kind[] = ["movie", "anime", "manga", "book", "game", "album"];

export interface ParsedQuery {
	text: string;
	/** null means every kind. */
	kinds: Kind[] | null;
	/** What the scope pill says: "All", a medium group, or a kind. */
	label: string;
}

/**
 * Splits a palette query into the search text and the kinds it covers. A kind prefix beats the
 * Tab scope. The whole run of letters before the colon is the prefix, so "mg:" is manga, never
 * "m:" (movies) followed by "g": the longest prefix always wins.
 */
export function parsePaletteQuery(q: string, scope: MediumGroup | null, prefixes: Record<string, Kind> = PREFIXES): ParsedQuery {
	const start = q.trimStart();
	const m = /^([a-z]{1,3}):\s*/i.exec(start);
	const kind = m ? prefixes[m[1]!.toLowerCase()] : undefined;
	if (m && kind) return { text: start.slice(m[0].length).trim(), kinds: [kind], label: kindLabel(kind) };
	return { text: q.trim(), kinds: scope ? scope.kinds : null, label: scope ? scope.name : "All" };
}

/** Tab order for the scope: All, then each medium group; Shift+Tab goes back. */
export function nextScope(groups: MediumGroup[], current: string | null, back = false): string | null {
	const ids = [null, ...groups.map((g) => g.id)];
	const i = Math.max(0, ids.indexOf(current));
	return ids[(i + (back ? ids.length - 1 : 1)) % ids.length] ?? null;
}

type Row =
	| { type: "card"; group: string; card: EntryCard }
	| { type: "hit"; group: string; hit: CatalogHit }
	| { type: "manual"; group: string };

/** What happened to a hit while the palette was open, so its row can show ✓ without a refetch. */
type Owned = { workId: string; entryId: string | null; status: Status | null };

const hitKey = (h: CatalogHit) => `${h.source}:${h.sourceId}`;
const STATUS_FOR: Record<string, Status> = { b: "backlog", s: "in_progress", c: "completed" };

export function Palette({ onClose }: { onClose: () => void }) {
	const navigate = useNavigate();
	const refresh = useRefreshLibrary();
	const [q, setQ] = useState("");
	const [scope, setScope] = useState<string | null>(null);
	const [sel, setSel] = useState(0);
	const [mode, setMode] = useState<"input" | "results">("input");
	const [msg, setMsg] = useState<ReactNode>(null);
	const [manual, setManual] = useState(false);
	const [owned, setOwned] = useState<Record<string, Owned>>({});
	const input = useRef<HTMLInputElement>(null);
	const panel = useRef<HTMLDivElement>(null);
	const list = useRef<HTMLDivElement>(null);

	const meta = useQuery(libraryMetaQuery);
	const groups = meta.data?.groups ?? [];
	const prefixes = meta.data?.prefixes ?? PREFIXES;
	const parsed = parsePaletteQuery(q, groups.find((g) => g.id === scope) ?? null, prefixes);
	const { text, kinds } = parsed;
	const inScope = (k: Kind) => !kinds || kinds.includes(k);

	const cont = useQuery({
		queryKey: ["palette", "continue"],
		queryFn: () => api.listLibrary({ status: "in_progress", sort: "updated" }),
		enabled: !text,
	});
	const lib = useQuery({
		queryKey: ["palette", "library", text],
		queryFn: () => api.searchLibrary({ q: text }),
		enabled: Boolean(text),
		placeholderData: keepPreviousData,
	});
	const sources = useSourceSearch(text, kinds, { delay: 250 });

	// --- rows ------------------------------------------------------------------------------
	const rows: Row[] = [];
	if (!text) {
		for (const card of (cont.data?.cards ?? []).filter((c) => inScope(c.kind)).slice(0, 6)) rows.push({ type: "card", group: "Continue", card });
	} else {
		for (const card of (lib.data ?? []).filter((c) => inScope(c.kind)).slice(0, 5)) rows.push({ type: "card", group: "In Your Library", card });
		for (const g of sources.groups) for (const hit of g.hits.slice(0, 6)) rows.push({ type: "hit", group: `Add · ${g.name}`, hit });
	}
	rows.push({ type: "manual", group: rows.some((r) => r.type === "hit") ? (rows[rows.length - 1]?.group ?? "Add") : "Add" });
	const selIdx = Math.min(sel, rows.length - 1);
	const failed = sources.groups.filter((g) => g.error);

	// --- actions ---------------------------------------------------------------------------
	const close = onClose;
	const openWork = (workId: string) => {
		close();
		navigate({ to: "/work/$workId", params: { workId }, viewTransition: true });
	};
	const ownedOf = (hit: CatalogHit): Owned | null =>
		owned[hitKey(hit)] ?? (hit.inLibrary ? { workId: hit.inLibrary.workId, entryId: hit.inLibrary.entryId, status: null } : null);

	const act = async (row: Row | undefined, status: Status | null, cmd = false) => {
		if (!row) return;
		if (row.type === "manual") return setManual(true);
		try {
			if (row.type === "card") {
				const c = row.card;
				if (!status) return openWork(c.workId);
				const r = await api.updateEntry({ entryId: c.entryId, patch: { status } });
				if (!r.ok) return setMsg(<span className="text-danger">{r.error}</span>);
				refresh();
				if (status === "completed") {
					requestWorkFocus("rating");
					return openWork(c.workId);
				}
				return setMsg(
					<>
						Moved <b className="font-medium">{c.title}</b> to {STATUS_LABEL[status]}
					</>,
				);
			}
			const hit = row.hit;
			const have = ownedOf(hit);
			if (!status && !cmd) {
				if (have) return openWork(have.workId);
				close();
				return navigate({ to: "/c/$source/$kind/$sourceId", params: { source: hit.source, kind: hit.kind, sourceId: hit.sourceId }, viewTransition: true });
			}
			const st = status ?? "backlog";
			let workId: string;
			let entryId: string | null;
			if (have?.entryId) {
				// Already in the library: change the entry instead of adding a duplicate.
				const r = await api.updateEntry({ entryId: have.entryId, patch: { status: st } });
				if (!r.ok) return setMsg(<span className="text-danger">{r.error}</span>);
				workId = have.workId;
				entryId = have.entryId;
			} else {
				setMsg(<span className="text-text-2">Adding {hit.title}…</span>);
				const r = await api.addFromHit({ source: hit.source, sourceId: hit.sourceId, kind: hit.kind, status: st });
				if (!r.ok) return setMsg(<span className="text-danger">{r.error}</span>);
				workId = r.workId;
				entryId = r.entryId;
			}
			setOwned((o) => ({ ...o, [hitKey(hit)]: { workId, entryId, status: st } }));
			refresh();
			if (st === "completed" || cmd) {
				if (st === "completed") requestWorkFocus("rating");
				return openWork(workId);
			}
			setMsg(
				<>
					{have ? "Moved" : "Added"} <b className="font-medium">{hit.title}</b> to {STATUS_LABEL[st]}
				</>,
			);
		} catch (e) {
			setMsg(<span className="text-danger">{e instanceof Error ? e.message : String(e)}</span>);
		}
	};

	// --- keyboard --------------------------------------------------------------------------
	// One capture-phase listener owns the keyboard while the palette is open, so nothing on the
	// page underneath reacts. The latest state is read through a ref.
	const live = useRef({ q, rows, selIdx, mode, groups, scope, manual, act });
	live.current = { q, rows, selIdx, mode, groups, scope, manual, act };

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			const s = live.current;
			if (s.manual) return; // the Add Manually form handles its own keys
			if ((e.metaKey || e.ctrlKey) && e.key !== "Enter") return; // ⌘K closes through the Shell
			if (e.isComposing) return;
			e.stopPropagation();
			const k = e.key;
			const typeBack = () => {
				setMode("input");
				input.current?.focus();
			};
			if (k === "Escape") {
				e.preventDefault();
				return close();
			}
			if (k === "Tab") {
				e.preventDefault();
				setScope(nextScope(s.groups, s.scope, e.shiftKey));
				setSel(0);
				setMsg(null);
				return;
			}
			if (k === "ArrowDown") {
				e.preventDefault();
				setMsg(null);
				if (s.mode === "input") {
					setMode("results");
					input.current?.blur();
				} else setSel(Math.min(s.rows.length - 1, s.selIdx + 1));
				return;
			}
			if (k === "ArrowUp") {
				e.preventDefault();
				setMsg(null);
				if (s.mode === "results") {
					if (s.selIdx === 0) typeBack();
					else setSel(s.selIdx - 1);
				}
				return;
			}
			if (k === "Enter") {
				e.preventDefault();
				void s.act(s.rows[s.selIdx], null, e.metaKey || e.ctrlKey);
				return;
			}
			if (s.mode !== "results") return;
			if (STATUS_FOR[k] && !e.altKey && !e.shiftKey) {
				e.preventDefault();
				void s.act(s.rows[s.selIdx], STATUS_FOR[k]!);
				return;
			}
			// Any other key goes back to typing, and types.
			if ((k.length === 1 && !e.altKey) || k === "Backspace") {
				e.preventDefault();
				setQ(k === "Backspace" ? s.q.slice(0, -1) : s.q + k);
				setSel(0);
				setMsg(null);
				typeBack();
			}
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [close]);

	useLayoutEffect(() => {
		input.current?.focus();
		scaleIn(panel.current, { from: 0.97, y: -4, duration: 170 });
	}, []);
	useEffect(() => {
		list.current?.querySelector("[data-on]")?.scrollIntoView({ block: "nearest" });
	}, [selIdx, mode]);

	if (manual) return <WorkForm initialTitle={text} onClose={close} />;

	// --- render ----------------------------------------------------------------------------
	const results = mode === "results";
	let lastGroup = "";
	const body: ReactNode[] = [];
	rows.forEach((row, i) => {
		if (row.group !== lastGroup) {
			lastGroup = row.group;
			body.push(
				<div key={`h-${row.group}`} className="flex items-center gap-2 px-2.5 pb-1 pt-2 text-[11.5px] font-semibold text-text-3">
					{row.group}
				</div>,
			);
		}
		// While sources are still answering, say so right above the Add Manually row.
		if (row.type === "manual" && text && sources.searching) {
			body.push(
				<div key="searching" className="animate-pulse px-2.5 pb-1 pt-2 text-[11.5px] text-text-3">
					Searching sources…
				</div>,
			);
		}
		body.push(
			<PaletteRow
				key={row.type === "card" ? `c-${row.card.entryId}` : row.type === "hit" ? `h-${hitKey(row.hit)}` : "manual"}
				row={row}
				text={text}
				on={i === selIdx}
				results={results}
				owned={row.type === "hit" ? ownedOf(row.hit) : null}
				onHover={() => i !== selIdx && setSel(i)}
				onClick={() => void act(row, null)}
			/>,
		);
	});

	return (
		<div data-dialog className="fixed inset-0 z-[60] flex items-start justify-center bg-black/20 pt-[12vh]" onMouseDown={close}>
			<div
				ref={panel}
				role="dialog"
				aria-label="Search or add"
				onMouseDown={(e) => e.stopPropagation()}
				className="frosted w-[min(660px,calc(100%-60px))] overflow-hidden rounded-[14px] text-text shadow-[0_0_0_0.5px_rgba(0,0,0,0.55),inset_0_0_0_0.5px_rgba(255,255,255,0.1),0_30px_80px_rgba(0,0,0,0.5)]"
			>
				<div className="flex h-[54px] items-center gap-2.5 border-b border-line px-4 text-text-2">
					<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-[18px] w-[18px] shrink-0">
						<circle cx="7" cy="7" r="4.8" />
						<path d="m10.6 10.6 3.4 3.4" strokeLinecap="round" />
					</svg>
					<input
						ref={input}
						value={q}
						onChange={(e) => {
							setQ(e.target.value);
							setSel(0);
							setMsg(null);
							setMode("input");
						}}
						onFocus={() => setMode("input")}
						placeholder="Search your library or add something"
						autoComplete="off"
						spellCheck={false}
						className={`min-w-0 flex-1 border-0 bg-transparent text-[19px] outline-none placeholder:text-text-3 ${results ? "text-text-3" : "text-text"}`}
					/>
					<span className="flex h-[22px] shrink-0 items-center rounded-full bg-fill-2 px-2.5 text-[11.5px] text-text-2">{parsed.label}</span>
				</div>
				<div ref={list} className="max-h-[min(420px,56vh)] overflow-y-auto p-1.5">
					{body}
					{failed.length > 0 && !sources.searching && (
						<div className="px-2.5 pb-1 pt-2 text-[11px] text-text-3">
							{failed.map((g) => `${g.name}: ${g.error}`).join(" · ")}
						</div>
					)}
					{/* Scoped to movies or games without the key: say so, rather than quietly finding nothing. */}
					<KeyHint
						scope={kinds}
						className="px-2.5 pb-1 pt-2 text-[11px] text-text-3"
						onOpenSettings={() => {
							close();
							void navigate({ to: "/settings" });
						}}
					/>
				</div>
				<div className="flex flex-wrap gap-3.5 border-t border-line px-4 py-2 text-[11.5px] text-text-3">
					{msg ? (
						<span className="text-text">{msg}</span>
					) : results ? (
						<>
							<Hint k="b">Backlog</Hint>
							<Hint k="s">Start</Hint>
							<Hint k="c">Completed</Hint>
							<Hint k="⌘↩">Add &amp; open</Hint>
							<span>Type to search again</span>
						</>
					) : (
						<>
							<Hint k="Tab">Scope</Hint>
							<span>
								{/* Your own prefixes (they're editable in Settings) for a few common kinds. */}
								{HINT_KINDS.map((k) => {
									const prefix = Object.keys(prefixes).find((p) => prefixes[p] === k);
									return (
										prefix && (
											<Fragment key={k}>
												<Key>{prefix}:</Key>{" "}
											</Fragment>
										)
									);
								})}
								Prefixes
							</span>
							<Hint k="↓">Act on results</Hint>
						</>
					)}
				</div>
			</div>
		</div>
	);
}

function PaletteRow({
	row,
	text,
	on,
	results,
	owned,
	onHover,
	onClick,
}: {
	row: Row;
	text: string;
	on: boolean;
	results: boolean;
	owned: Owned | null;
	onHover: () => void;
	onClick: () => void;
}) {
	const solid = on && results;
	const base = `flex min-h-[46px] items-center gap-3 rounded-lg px-2.5 py-[5px] ${solid ? "bg-accent text-white" : on ? "bg-fill-2" : ""}`;
	const dim = solid ? "text-white/85" : "text-text-3";
	const keys = on && (
		<span className={`shrink-0 whitespace-nowrap text-[11.5px] ${solid ? "text-white/85" : "text-text-2"}`}>
			{results ? (
				<>
					↩ Open <Key solid>b</Key> Backlog <Key solid>s</Key> Start <Key solid>c</Key> Done
				</>
			) : (
				"↩ Open · ↓ for actions"
			)}
		</span>
	);

	if (row.type === "manual") {
		return (
			<div data-on={on || undefined} className={base} onMouseMove={onHover} onClick={onClick}>
				<span className={`w-6 text-center text-[17px] ${solid ? "text-white" : "text-text-2"}`}>+</span>
				<span className="min-w-0 flex-1 truncate">
					Add manually{text ? <>: <b className="font-medium">“{text}”</b></> : "…"}
				</span>
				{on && <span className={`text-[11.5px] ${solid ? "text-white/85" : "text-text-2"}`}>↩</span>}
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
		<span className={`shrink-0 whitespace-nowrap text-[11.5px] ${dim}`}>
			{STATUS_LABEL[row.card.status]}
			{row.card.progressLabel ? ` · ${row.card.progressLabel}` : ""}
		</span>
	) : owned ? (
		<span className={`shrink-0 whitespace-nowrap text-[11.5px] ${dim}`}>
			<span className={`mr-1.5 font-bold ${solid ? "text-white" : "text-accent"}`}>✓</span>
			{owned.status ? STATUS_LABEL[owned.status] : "In library"}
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
					<b className="font-medium">{title}</b> {year && <span className={`text-[12px] ${dim}`}>{year}</span>}{" "}
					<span
						title={guessed ? "Kind guessed from the source; change it on the work page" : undefined}
						className={`ml-1 rounded px-1.5 py-px text-[10.5px] font-semibold ${solid ? "bg-white/20 text-white/85" : "bg-fill text-text-2"}`}
					>
						{kindLabel(kind)}
						{guessed ? "?" : ""}
					</span>
				</div>
				{by && <div className={`truncate text-[11.5px] ${solid ? "text-white/85" : "text-text-2"}`}>{by}</div>}
			</div>
			{on ? keys : right}
		</div>
	);
}

const Key = ({ children, solid }: { children: ReactNode; solid?: boolean }) => (
	<i className={`mx-0.5 rounded px-[5px] py-px not-italic ${solid ? "bg-white/20" : "bg-fill-2"}`}>{children}</i>
);

const Hint = ({ k, children }: { k: string; children: ReactNode }) => (
	<span>
		<Key>{k}</Key> {children}
	</span>
);
