import { Dice } from "../components/Dice";
import { useMemo, useState, type DragEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { EntryCard } from "../../shared/rpc";
import { defaultPath, pathOf, queuePaths } from "../../shared/paths";
import { Cover } from "../components/Cover";
import { PageChrome, PopButton } from "../components/Shell";
import { useCollection, useIntent } from "../components/Intent";
import { openThread } from "../components/Thread";
import { kindYear } from "../lib/format";
import { useKeys } from "../lib/keys";
import { contentEl, useReflow } from "../lib/motion";
import { useOpenWork } from "../lib/selection";
import { api } from "../rpc";

const remembered = { group: "", query: "", focus: "" };
const token = "application/x-compendium-title";
type Edit = { workId: string; field: "reason" | "path"; text: string };

export function BacklogPage() {
	const library = useCollection();
	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });
	const groups = meta.data?.groups ?? [];
	const open = useOpenWork();
	const navigate = useNavigate();
	const [focus, setFocus] = useState(remembered.focus);
	const [query, setQuery] = useState(remembered.query);
	const [group, setGroup] = useState(remembered.group);
	const [edit, setEdit] = useState<Edit | null>(null);
	const [drop, setDrop] = useState("");
	const { queue, change, busy } = useIntent();
	const incoming = useMemo(() => library.data?.cards.filter((c) => c.status === "backlog") ?? [], [library.data]);
	const all = useReflow(incoming, incoming.map((c) => [c.workId, c.queueRank, c.queuePath].join(":")).join("|"));
	const paths = useMemo(() => queuePaths(all), [all]);
	const q = query.trim().toLowerCase();
	const match = (c: EntryCard) =>
		(!group || group === c.groupId) && (!q || [c.title, c.creator, c.reason, c.queueRank != null ? pathOf(c) : null].some((t) => t?.toLowerCase().includes(q)));
	const saved = all.filter((c) => c.queueRank == null && match(c));
	const lanes = [...paths].map(([name, cards]) => ({ name, cards: cards.filter(match) })).filter((p) => p.cards.length);
	const visible = [...lanes.flatMap((p) => p.cards), ...saved];
	const select = (key: string) => {
		setFocus((remembered.focus = key));
		setEdit(null);
	};
	const filter = (g: string, text: string) => {
		setGroup((remembered.group = g));
		setQuery((remembered.query = text));
		select("");
		contentEl()?.scrollTo(0, 0);
	};
	useKeys((e) => {
		if (e.altKey || e.ctrlKey || e.metaKey || edit) return;
		if (e.key === "Escape") {
			select("");
			return;
		}
		if (!["ArrowRight", "ArrowLeft"].includes(e.key) || (e.target as Element)?.closest?.("input,textarea,select")) return;
		const i = visible.findIndex((c) => c.workId === focus);
		const next = visible[i < 0 ? 0 : i + (e.key === "ArrowRight" ? 1 : -1)];
		if (next) {
			e.preventDefault();
			select(next.workId);
			document.getElementById("save-" + next.workId)?.scrollIntoView({ block: "nearest" });
		}
	});
	const move = async (c: EntryCard, name: string, rank: "last" | number) => {
		if (await queue(c, rank, name === defaultPath(c.kind) ? null : name)) select("");
	};
	const place = (c: EntryCard, name: string, other: EntryCard, after: boolean) => {
		if (other.workId === c.workId) return;
		const items = (paths.get(name) ?? []).filter((x) => x.workId !== c.workId);
		// Equal ranks on one path are alternatives. Drop above or below the whole fork.
		const ranks = [...new Set(items.map((x) => x.queueRank!))];
		const index = ranks.indexOf(other.queueRank!) + (after ? 1 : 0);
		const a = ranks[index - 1],
			b = ranks[index];
		void move(c, name, a == null ? b! - 1 : b == null ? a + 1 : (a + b) / 2);
	};
	const dropped = (e: DragEvent) => {
		e.preventDefault();
		e.stopPropagation();
		setDrop("");
		return all.find((c) => c.workId === e.dataTransfer.getData(token));
	};
	const input = (c: EntryCard, draft: Edit) => {
		const reason = draft.field === "reason";
		const save = async () => {
			const text = draft.text.trim();
			if (!text || busy) return;
			if (reason) {
				if (await change({ action: "reason", workId: c.workId, body: text })) setEdit(null);
			} else await move(c, [...paths.keys()].find((n) => n.toLowerCase() === text.toLowerCase()) ?? text, "last");
		};
		const Field = reason ? "textarea" : "input";
		return (
			<form
				className="path-editor"
				onSubmit={(e) => {
					e.preventDefault();
					void save();
				}}
			>
				<Field
					autoFocus
					aria-label={reason ? "Reason for " + c.title : "New path for " + c.title}
					placeholder={reason ? "What made you save it?" : "Path name"}
					maxLength={reason ? 50000 : 48}
					value={draft.text}
					onChange={(e) => setEdit({ ...draft, text: e.target.value })}
					onKeyDown={(e) => {
						e.stopPropagation();
						if (e.key === "Escape") setEdit(null);
						if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
							e.preventDefault();
							void save();
						}
					}}
				/>
				<button disabled={busy || !draft.text.trim()} className="thread-link">
					{reason ? "Save" : "Move"}
				</button>
				<button type="button" className="intent-link" onClick={() => setEdit(null)}>
					Cancel
				</button>
			</form>
		);
	};
	const row = (c: EntryCard, i: number) => {
		const active = focus === c.workId;
		const queued = c.queueRank != null;
		const name = pathOf(c);
		const list = paths.get(name) ?? [];
		const index = list.indexOf(c);
		const before = list[index - 1],
			after = list[index + 1];
		const fork = queued && i > 0 && before?.queueRank === c.queueRank;
		const first = queued && i === 0;
		const alternatives = active ? lanes.flatMap((p) => p.cards.filter((x) => x.workId !== c.workId && (name !== p.name || x.queueRank !== c.queueRank))) : [];
		const width = first ? 78 : 46;
		const choices = [...new Set([defaultPath(c.kind), ...paths.keys()])];
		return (
			<article
				key={c.workId}
				id={"save-" + c.workId}
				className={[
					"path-row",
					first ? "path-head" : "",
					fork ? "path-fork" : "",
					active ? "active" : "",
					drop === c.workId + "-before" ? "insert-before" : drop === c.workId + "-after" ? "insert-after" : "",
				].join(" ")}
				onDragOver={(e) => {
					if (!queued || !e.dataTransfer.types.includes(token)) return;
					e.preventDefault();
					e.stopPropagation();
					const box = e.currentTarget.getBoundingClientRect();
					setDrop(c.workId + (e.clientY > box.top + box.height / 2 ? "-after" : "-before"));
				}}
				onDrop={(e) => {
					if (!queued) return;
					const from = dropped(e);
					if (from) place(from, name, c, drop === c.workId + "-after");
				}}
			>
				<div
					className="path-line"
					draggable={!edit}
					onDragStart={(e) => {
						e.dataTransfer.setData(token, c.workId);
						e.dataTransfer.effectAllowed = "move";
					}}
					onDragEnd={() => setDrop("")}
				>
					{fork && <span className="fork-label">or</span>}
					<button className="path-art" aria-label={"Open " + c.title} title={"Open " + c.title} onClick={() => void open(c.workId)}>
						<Cover title={c.title} kind={c.kind} width={width} src={c.thumb} creator={c.creator} vt={"cv-" + c.workId} />
					</button>
					<button className="path-name" aria-expanded={active} onClick={() => select(active ? "" : c.workId)}>
						<strong>{c.title}</strong>
						<span className={c.reason ? "path-reason" : ""}>{c.reason || kindYear(c.kind, c.year)}</span>
					</button>
					{!queued && (
						<button className="path-plus" disabled={busy} aria-label={"Queue " + c.title} title={"Add to " + name} onClick={() => void move(c, name, "last")}>
							+
						</button>
					)}
					<button className="path-more" aria-label={"Options for " + c.title} aria-expanded={active} onClick={() => select(active ? "" : c.workId)}>
						•••
					</button>
				</div>
				{active &&
					(edit?.workId === c.workId ? (
						input(c, edit)
					) : (
						<div className="path-tools">
							{queued && list.length > 1 && (
								<>
									<button aria-label={"Move " + c.title + " up"} disabled={!before || busy} onClick={() => before && place(c, name, before, false)}>
										↑
									</button>
									<button aria-label={"Move " + c.title + " down"} disabled={!after || busy} onClick={() => after && place(c, name, after, true)}>
										↓
									</button>
								</>
							)}
							<PopButton<string>
								value={queued ? "Move to" : "Queue in"}
								options={[
									...choices.map((n, i) => ({ value: String(i), label: n, on: queued && name === n })),
									"-",
									{ value: "new", label: "New path…", on: false },
								]}
								onPick={(v) => {
									if (v === "new") setEdit({ workId: c.workId, field: "path", text: "" });
									else if (!queued || name !== choices[Number(v)]) void move(c, choices[Number(v)]!, "last");
								}}
							/>
							{alternatives.length > 0 && (
								<PopButton<string>
									value="Alternative to…"
									options={alternatives.map((x) => ({ value: x.workId, label: pathOf(x) + " · " + x.title }))}
									onPick={(id) => {
										const other = alternatives.find((x) => x.workId === id);
										if (other) void move(c, pathOf(other), other.queueRank!);
									}}
								/>
							)}
							<button onClick={() => setEdit({ workId: c.workId, field: "reason", text: c.reason ?? "" })}>{c.reason ? "Edit reason" : "Add reason"}</button>
							{c.reasonId && (
								<button className="thread-link" onClick={() => openThread(c.reasonId!)}>
									Follow thread ↗
								</button>
							)}
							{queued && (
								<button
									disabled={busy}
									onClick={() =>
										void queue(c, null).then((ok) => {
											if (ok) select("");
										})
									}
								>
									Move to Saved
								</button>
							)}
						</div>
					))}
			</article>
		);
	};
	const pick = (pool: "queue" | "saved") => {
		if (q) {
			const set = pool === "saved" ? saved : lanes.flatMap(({ cards }) => cards.filter((c) => c.queueRank === cards[0]!.queueRank));
			return void open(set[Math.floor(Math.random() * set.length)]!.workId);
		}
		void navigate({ to: "/pick", search: { ask: "pick from " + pool, group: group || undefined } });
	};
	return (
		<>
			<PageChrome
				title="Backlog"
				tools={
					<>
						<PopButton
							value={groups.find((g) => g.id === group)?.name ?? "All Media"}
							options={[{ value: "", label: "All Media", on: !group }, ...groups.map((g) => ({ value: g.id, label: g.name, on: group === g.id }))]}
							onPick={(g) => filter(g, query)}
						/>
						<label className="search">
							<input
								type="search"
								aria-label="Search backlog"
								placeholder="Title, reason or path"
								value={query}
								onChange={(e) => filter(group, e.target.value)}
							/>
						</label>
					</>
				}
			/>
			<div className="page backlog">
				{library.error ? (
					<p role="alert">{String(library.error)}</p>
				) : !visible.length && library.data ? (
					<div className="empty">
						<b>{group || q ? "No matches" : "Save something for later"}</b>
						{group || q ? (
							<button className="btn" onClick={() => filter("", "")}>
								Clear filters
							</button>
						) : (
							<button className="btn" onClick={() => void navigate({ to: "/browse" })}>
								Browse
							</button>
						)}
					</div>
				) : (
					!!visible.length && (
						<>
							{lanes.length > 0 && (
								<section className="up-next">
									<div className="backlog-head">
										<h2 className="serif">Up next</h2>
										<Dice label="Pick from Up next" onPick={() => pick("queue")} />
									</div>
									<div className="paths">
										{lanes.map(({ name, cards }) => (
											<section
												key={name}
												className={"path" + (drop === "path-" + name ? " receiving" : "")}
												aria-label={name}
												onDragOver={(e) => {
													if (e.dataTransfer.types.includes(token)) {
														e.preventDefault();
														setDrop("path-" + name);
													}
												}}
												onDragLeave={(e) => {
													if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop("");
												}}
												onDrop={(e) => {
													const from = dropped(e);
													if (from) void move(from, name, "last");
												}}
											>
												<header>
													<h3>{name}</h3>
													<span>{cards.length}</span>
													<svg viewBox="0 0 160 24" preserveAspectRatio="none" aria-hidden="true">
														<path d="M1 12C44 12 37 1 65 4S95 23 124 15T160 12" />
														<path d="M1 12Q43 13 64 17T104 11T160 12" />
													</svg>
												</header>
												{cards.map(row)}
											</section>
										))}
									</div>
								</section>
							)}
							{saved.length > 0 && (
								<section>
									<div className="backlog-head">
										<h2 className="serif">Saved</h2>
										<span>{saved.length}</span>
										<Dice label="Pick from Saved" onPick={() => pick("saved")} />
									</div>
									<div className="saved-index">{saved.map(row)}</div>
								</section>
							)}
						</>
					)
				)}
			</div>
		</>
	);
}
