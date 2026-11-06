import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { EntryCard, Kind, LibraryQuery, Sort, Status } from "../../shared/rpc";
import { api } from "../rpc";
import { useUi } from "../state";
import { CoverCard } from "../components/CoverCard";
import { Cover } from "../components/Cover";
import { useCardKeys } from "../lib/cardKeys";
import { useKeys } from "../lib/keys";
import { KIND_LABEL, relativeDay, STATUS_LABEL, STATUS_ORDER, stars } from "../lib/format";

const SORTS: { id: Sort; label: string }[] = [
	{ id: "updated", label: "Recently updated" },
	{ id: "title", label: "Title" },
	{ id: "rating", label: "Rating" },
	{ id: "year", label: "Year" },
	{ id: "added", label: "Date added" },
];

// Filters survive leaving and coming back to the Library.
const remembered: { status: Status | "all"; group: string | null; kind: Kind | null; sort: Sort; view: "grid" | "list" } = {
	status: "all",
	group: null,
	kind: null,
	sort: "updated",
	view: "grid",
};

export function LibraryPage() {
	const { setAddOpen } = useUi();
	const [status, setStatus] = useState(remembered.status);
	const [group, setGroup] = useState(remembered.group);
	const [kind, setKind] = useState(remembered.kind);
	const [sort, setSort] = useState(remembered.sort);
	const [view, setView] = useState(remembered.view);
	const [q, setQ] = useState("");
	const [debouncedQ, setDebouncedQ] = useState("");
	const filter = useRef<HTMLInputElement>(null);

	useEffect(() => {
		Object.assign(remembered, { status, group, kind, sort, view });
	}, [status, group, kind, sort, view]);
	useEffect(() => {
		const t = setTimeout(() => setDebouncedQ(q), 120);
		return () => clearTimeout(t);
	}, [q]);

	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });
	const query: LibraryQuery = { status, group, kind, q: debouncedQ, sort };
	const lib = useQuery({ queryKey: ["library", query], queryFn: () => api.listLibrary(query), placeholderData: (prev) => prev });
	const cards = lib.data?.cards ?? [];
	const counts = lib.data?.counts;
	useCardKeys(cards);

	useKeys((e) => {
		if (e.key === "/") {
			e.preventDefault();
			filter.current?.focus();
			filter.current?.select();
		}
	});

	const groupKinds = meta.data?.groups.find((g) => g.id === group)?.kinds ?? [];
	const total = counts?.all ?? 0;

	return (
		<div className="flex flex-col">
			<header className="sticky top-0 z-10 border-b border-seam bg-soot/95 px-8 pt-6 backdrop-blur">
				<div className="flex items-end gap-4">
					<div>
						<h1 className="text-3xl tracking-wide">Library</h1>
						<p className="text-sm text-ash">{total === 1 ? "1 entry" : `${total} entries`}</p>
					</div>
					<div className="ml-auto flex items-center gap-2">
						<input
							ref={filter}
							value={q}
							onChange={(e) => setQ(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === "Escape") {
									setQ("");
									e.currentTarget.blur();
								}
								if (e.key === "ArrowDown" || e.key === "Enter") {
									e.preventDefault();
									document.querySelector<HTMLElement>("main [data-card]")?.focus();
								}
							}}
							placeholder="Filter  /"
							className="w-56 border border-seam bg-niche px-3 py-1.5 text-sm text-bone placeholder:text-ash-dim outline-none focus:border-steel-hi"
						/>
						<select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={select}>
							{SORTS.map((s) => (
								<option key={s.id} value={s.id}>
									{s.label}
								</option>
							))}
						</select>
						<div className="flex border border-seam">
							{(["grid", "list"] as const).map((v) => (
								<button
									key={v}
									type="button"
									onClick={() => setView(v)}
									className={`px-2.5 py-1.5 text-sm ${view === v ? "bg-slab text-bone" : "text-ash hover:text-bone"}`}
								>
									{v === "grid" ? "Grid" : "List"}
								</button>
							))}
						</div>
						<button type="button" onClick={() => setAddOpen(true)} className="border border-rust bg-rust/15 px-3 py-1.5 text-sm text-bone hover:bg-rust/30" title="Add manually (⌘N)">
							+ Add
						</button>
					</div>
				</div>

				<nav className="mt-5 flex gap-1 overflow-x-auto">
					{(["all", ...STATUS_ORDER] as const).map((s) => (
						<button
							key={s}
							type="button"
							onClick={() => setStatus(s)}
							className={`shrink-0 border-b-2 px-3 py-2 text-sm ${status === s ? "border-rust text-bone" : "border-transparent text-ash hover:text-bone"}`}
						>
							{s === "all" ? "All" : STATUS_LABEL[s]}
							<span className={`ml-1.5 font-mono text-xs ${counts?.[s] ? "text-ash" : "text-ash-dim/60"}`}>{counts?.[s] ?? 0}</span>
						</button>
					))}
				</nav>

				<div className="flex items-center gap-2 py-3">
					<Chip active={!group} onClick={() => (setGroup(null), setKind(null))}>
						All media
					</Chip>
					{meta.data?.groups.map((g) => (
						<Chip key={g.id} active={group === g.id} onClick={() => (setGroup(g.id), setKind(null))}>
							{g.name}
						</Chip>
					))}
					{groupKinds.length > 1 && (
						<select value={kind ?? ""} onChange={(e) => setKind((e.target.value || null) as Kind | null)} className={`${select} ml-2`}>
							<option value="">Every kind</option>
							{groupKinds.map((k) => (
								<option key={k} value={k}>
									{KIND_LABEL[k]}
								</option>
							))}
						</select>
					)}
				</div>
			</header>

			<div className="px-8 pb-16 pt-6">
				{lib.isLoading && <p className="text-ash">Loading…</p>}
				{lib.error && <p className="text-rust-hot">{String(lib.error)}</p>}
				{lib.data && cards.length === 0 && <Empty filtered={Boolean(debouncedQ || group || status !== "all")} onAdd={() => setAddOpen(true)} />}
				{cards.length > 0 &&
					(view === "list" ? (
						<ListView cards={cards} />
					) : status === "all" ? (
						<Sections cards={cards} counts={counts!} />
					) : (
						<Grid cards={cards} />
					))}
			</div>
		</div>
	);
}

function Sections({ cards, counts }: { cards: EntryCard[]; counts: Record<Status | "all", number> }) {
	const byStatus = useMemo(() => {
		const m = new Map<Status, EntryCard[]>();
		for (const c of cards) m.set(c.status, [...(m.get(c.status) ?? []), c]);
		return m;
	}, [cards]);
	return (
		<div className="flex flex-col gap-12">
			{STATUS_ORDER.filter((s) => byStatus.has(s)).map((s) => (
				<section key={s} style={{ contentVisibility: "auto", containIntrinsicSize: "auto 300px" }}>
					<h2 className="mb-4 flex items-baseline gap-2 text-lg tracking-wide">
						{STATUS_LABEL[s]}
						<span className="font-mono text-xs text-ash-dim">{counts[s]}</span>
					</h2>
					<Grid cards={byStatus.get(s)!} />
				</section>
			))}
		</div>
	);
}

function Grid({ cards }: { cards: EntryCard[] }) {
	return (
		<div className="grid gap-x-6 gap-y-7" style={{ gridTemplateColumns: "repeat(auto-fill, 150px)" }}>
			{cards.map((c) => (
				<CoverCard key={c.entryId} card={c} />
			))}
		</div>
	);
}

function ListView({ cards }: { cards: EntryCard[] }) {
	const navigate = useNavigate();
	const { setFocused } = useUi();
	return (
		<table className="w-full text-sm">
			<thead>
				<tr className="border-b border-seam text-left text-xs uppercase tracking-[0.2em] text-ash-dim">
					<th className="w-12 py-2" />
					<th className="py-2 font-normal">Title</th>
					<th className="py-2 font-normal">Kind</th>
					<th className="py-2 font-normal">Status</th>
					<th className="py-2 font-normal">Progress</th>
					<th className="py-2 font-normal">Rating</th>
					<th className="py-2 font-normal">♥</th>
					<th className="py-2 text-right font-normal">Updated</th>
				</tr>
			</thead>
			<tbody>
				{cards.map((c) => (
					<tr
						key={c.entryId}
						tabIndex={0}
						data-card
						data-entry-id={c.entryId}
						onFocus={() => setFocused(c)}
						onMouseEnter={() => setFocused(c)}
						onClick={() => navigate({ to: "/work/$workId", params: { workId: c.workId } })}
						onKeyDown={(e) => e.key === "Enter" && navigate({ to: "/work/$workId", params: { workId: c.workId } })}
						className="cursor-pointer border-b border-seam/60 text-ash outline-none hover:bg-steel-lo hover:text-bone focus-visible:bg-steel-lo focus-visible:text-bone"
					>
						<td className="py-1.5">
							<Cover title={c.title} kind={c.kind} src={c.thumb} width={28} />
						</td>
						<td className="py-1.5 text-bone">{c.title}</td>
						<td>{KIND_LABEL[c.kind]}</td>
						<td>{STATUS_LABEL[c.status]}</td>
						<td className="font-mono text-xs">{c.progressLabel}</td>
						<td className="text-bone">
							{c.provisional ? "~" : ""}
							{stars(c.rating)}
						</td>
						<td>{c.loved ? "♥" : ""}</td>
						<td className="text-right text-xs text-ash-dim">{relativeDay(c.updatedAt)}</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

function Empty({ filtered, onAdd }: { filtered: boolean; onAdd: () => void }) {
	return filtered ? (
		<p className="text-ash">Nothing here with these filters.</p>
	) : (
		<div className="max-w-md">
			<p className="text-lg">Your library is empty.</p>
			<p className="mt-2 text-sm text-ash">
				Add something by hand for now. Searching the sources arrives in M2, and importing your COMPENDIUM note in M3.
			</p>
			<button type="button" onClick={onAdd} className="mt-5 border border-rust bg-rust/15 px-3 py-1.5 text-sm text-bone hover:bg-rust/30">
				+ Add manually
			</button>
		</div>
	);
}

const select = "border border-seam bg-niche px-2 py-1.5 text-sm text-bone outline-none focus:border-steel-hi";

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
	return (
		<button
			type="button"
			onClick={onClick}
			className={`shrink-0 border px-3 py-1 text-[13px] ${active ? "border-steel-hi bg-slab text-bone" : "border-seam text-ash hover:text-bone"}`}
		>
			{children}
		</button>
	);
}
