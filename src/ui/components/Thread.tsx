import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { CatalogHit, ClipView, EntryCard } from "../../shared/rpc";
import { api } from "../rpc";
import { CLIP_KEYS, clipImageSrc } from "../lib/clips";
import { markInLibrary, useRefreshLibrary } from "../lib/mutations";
import { kindYear, shortDate } from "../lib/format";
import { Cover, HitCover } from "./Cover";
import { Dialog } from "./Dialog";
import { useSourceSearch } from "./FindOnSources";

// One reader above the current view. Closing it leaves the list, pick or map exactly in place.
let current: string | null = null;
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
	listeners.add(fn);
	return () => {
		listeners.delete(fn);
	};
}
export function openThread(id: string | null) {
	current = id;
	listeners.forEach((fn) => fn());
}
export function ThreadHost() {
	const id = useSyncExternalStore(subscribe, () => current);
	return id ? <Reader key={id} start={id} /> : null;
}

type Destination = { card: EntryCard } | { hit: CatalogHit };

function Reader({ start }: { start: string }) {
	const map = useQuery({ queryKey: CLIP_KEYS.map, queryFn: () => api.getClipMap({}) });
	const refresh = useRefreshLibrary();
	const qc = useQueryClient();
	const [path, setPath] = useState<string[] | null>(null);
	const [mode, setMode] = useState<"read" | "edit" | "lead" | "reply">("read");
	const [selected, setSelected] = useState<string | null>(null);
	const [target, setTarget] = useState<Destination | null>(null);
	const [words, setWords] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const end = useRef<HTMLDivElement>(null);
	const notes = new Map(map.data?.notes.map((n) => [n.id, n]));
	const edges = (map.data?.trails ?? []).filter(([a, b]) => notes.has(a) && notes.has(b));
	const parents = (id: string) => edges.filter(([, b]) => b === id).map(([a]) => a);
	const children = (id: string) => edges.filter(([a]) => a === id).map(([, b]) => b);
	const route = path?.filter((id) => notes.has(id)) ?? [start];
	// Follow the first explicit source backwards, stopping at a loop. Alternate paths
	// are always available on their destination. Plain "relate" never implies direction.
	if (!path) {
		const seen = new Set(route);
		let p = parents(start)[0];
		while (p && !seen.has(p)) {
			seen.add(p);
			route.unshift(p);
			p = parents(p)[0];
		}
		// A single continuation reads like a conversation. A fork stays a choice.
		let branch = children(start);
		while (branch.length === 1 && !seen.has(branch[0]!)) {
			const child = branch[0]!;
			seen.add(child);
			route.push(child);
			branch = children(child);
		}
	}
	const id = selected ?? route.at(-1) ?? start;
	const note = notes.get(id);
	const label = (key: string) => notes.get(key)?.works[0]?.title || notes.get(key)?.body.slice(0, 44) || "Picture";
	useEffect(() => {
		const anchor = mode === "read" && !path ? document.querySelector(".thread-reader [data-start]") : end.current;
		anchor?.scrollIntoView({ block: "nearest" });
	}, [id, mode, target, map.isSuccess]);
	const reset = () => {
		setMode("read");
		setSelected(null);
		setTarget(null);
		setWords("");
		setError("");
	};
	const follow = (key: string) => {
		reset();
		const prefix = route.slice(0, route.indexOf(id) + 1);
		setPath(prefix.includes(key) ? prefix.slice(0, prefix.indexOf(key) + 1) : [...prefix, key]);
	};
	const origin = note?.works[0];
	const reason = target && "card" in target ? target.card.reason : null;
	const save = async () => {
		if (busy || !note) return;
		setBusy(true);
		setError("");
		let added = false;
		try {
			if (mode === "edit") {
				if (!words.trim() && !note.image) return;
				const r = note.entryId
					? await api.updateEntry({ entryId: note.entryId, patch: note.source === "entry_why" ? { why: words } : { note: words } })
					: await api.updateClip({ id, body: words });
				if (!r.ok) throw new Error(r.error);
				await qc.invalidateQueries({ queryKey: CLIP_KEYS.all });
				for (const key of ["home", "work", "library", "palette"]) void qc.invalidateQueries({ queryKey: [key] });
				void qc.invalidateQueries({ queryKey: ["pick"], refetchType: "none" });
				reset();
				return;
			}
			let workId = origin?.workId;
			if (mode === "lead") {
				if (!target) return;
				if ("card" in target) workId = target.card.workId;
				else {
					const h = target.hit;
					const result = await api.addFromHit({ source: h.source, sourceId: h.sourceId, kind: h.kind, status: "backlog" });
					if (!result.ok) throw new Error(result.error);
					added = true;
					workId = result.workId;
					markInLibrary(qc, h, result);
					refresh();
				}
			}
			const result = await api.changeIntent(
				mode === "reply"
					? { action: "reply", from: id, body: words, workId }
					: { action: "lead", from: id, workId: workId!, body: reason || words.trim() || "From " + (origin?.title || "Commonplace") },
			);
			if (!result.ok) throw new Error(result.error);
			await qc.invalidateQueries({ queryKey: CLIP_KEYS.all });
			// An existing title just gained a reason. Keep the current Pick in place.
			if (mode === "lead" && !added) {
				for (const key of ["library", "home"]) void qc.invalidateQueries({ queryKey: [key] });
				void qc.invalidateQueries({ queryKey: ["pick"], refetchType: "none" });
			}
			if (result.noteId) follow(result.noteId);
		} catch (e) {
			setError((added ? "Saved to Backlog. Couldn’t link it. " : "") + (e instanceof Error ? e.message : String(e)));
		} finally {
			setBusy(false);
		}
	};
	const next = children(id);
	const related = note?.related.filter((r) => !route.includes(r.id) && !next.includes(r.id) && !parents(id).includes(r.id)) ?? [];
	return (
		<Dialog
			title="Commonplace"
			width={680}
			holdEdits
			onClose={() => {
				if (!busy) mode === "read" ? openThread(null) : reset();
			}}
		>
			<div className="thread-reader">
				<button className="intent-link thread-done" disabled={busy || mode !== "read"} onClick={() => openThread(null)}>
					Done
				</button>
				{!note && <p>{map.isLoading ? "Loading…" : map.error ? String(map.error) : "This note is no longer available."}</p>}
				{route.map((key, index) => {
					const n = notes.get(key);
					if (!n) return null;
					const reply = parents(key).length > 0 && !map.data?.reasonIds?.includes(key);
					const alternatives = parents(key).filter((parent) => parent !== route[index - 1]);
					const forks = index === route.length - 1 ? [] : children(key).filter((child) => !route.includes(child));
					return (
						<article key={key} data-start={key === start ? "" : undefined} className={"thread-step" + (key === selected ? " editing" : "")}>
							{index < route.length - 1 && (
								<svg aria-hidden="true" className="thread-wire" viewBox="0 0 34 100" preserveAspectRatio="none">
									<path pathLength="1" d="M17 0C17 26 39 38 21 48S6 35 15 41S24 68 17 100" />
								</svg>
							)}
							<div>
								{n.works[0] && !reply ? (
									<Cover title={n.works[0].title} kind={n.works[0].kind} src={n.works[0].thumb} width={74} />
								) : (
									<span className="thread-knot" />
								)}
							</div>
							<div>
								<div className="thread-heading">
									<h3 className="thread-title serif">{reply ? "Reply" : n.works.map((w) => w.title).join(" · ") || "Commonplace"}</h3>
									{mode === "read" && (
										<button
											className="intent-link edit-note"
											aria-label={"Edit " + (n.body.slice(0, 52) || label(key))}
											onClick={() => {
												setSelected(key);
												setMode("edit");
												setWords(n.body);
											}}
										>
											Edit
										</button>
									)}
								</div>
								<div className="thread-stamp">
									{[map.data?.reasonIds?.includes(key) ? "Saved" : n.works[0]?.positionText, shortDate(n.createdAt)].filter(Boolean).join(" · ")}
								</div>
								{n.image && <img className="thread-picture" src={clipImageSrc(n.image)} alt="Attached picture" />}
								{!(key === selected && mode === "edit") && <p className="serif">{n.body}</p>}
								{mode === "read" && (
									<div className="thread-actions">
										<button
											className="intent-link"
											onClick={() => {
												setSelected(key);
												setMode("reply");
											}}
										>
											Reply
										</button>
										<button
											className="thread-link"
											onClick={() => {
												setSelected(key);
												setMode("lead");
											}}
										>
											This led me to…
										</button>
									</div>
								)}
								{key === selected && mode !== "read" && (
									<div
										className="thread-compose"
										ref={end}
										onKeyDown={(e) => {
											if (e.key === "Escape") {
												e.preventDefault();
												e.stopPropagation();
												if (!busy) reset();
											}
										}}
									>
										{mode === "lead" && !target && note && <FindDestination note={note} choose={setTarget} />}
										{(mode === "edit" || mode === "reply" || target) && (
											<>
												{target && <h3 className="serif">→ {("card" in target ? target.card : target.hit).title}</h3>}
												{reason ? (
													<p className="serif">{reason}</p>
												) : (
													<textarea
														rows={mode === "edit" ? 4 : 2}
														aria-label={(mode === "edit" ? "Edit " : mode === "reply" ? "Reply to " : "Reason for ") + label(id)}
														autoFocus
														placeholder={mode === "edit" ? "Your note" : mode === "reply" ? "What do you think now?" : "Why this one? (optional)"}
														value={words}
														onChange={(e) => setWords(e.target.value)}
														maxLength={note?.entryId && mode === "edit" ? 5000 : 50000}
														onKeyDown={(e) => {
															if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && (target || words.trim())) void save();
														}}
													/>
												)}
											</>
										)}
										{
											<div className="intent-actions">
												{(target || mode !== "lead") && (
													<button
														className="btn-primary"
														disabled={busy || (mode !== "lead" && !words.trim() && !(mode === "edit" && note?.image))}
														onClick={() => void save()}
													>
														{busy
															? "Saving…"
															: mode === "edit"
																? "Save changes"
																: mode === "reply"
																	? "Save reply"
																	: target && "hit" in target
																		? "Save & link"
																		: "Link"}
													</button>
												)}
												<button disabled={busy} className="intent-link" onClick={reset}>
													Cancel
												</button>
											</div>
										}
										{error && (
											<p role="alert" className="text-danger">
												{error}
											</p>
										)}
									</div>
								)}
								{mode === "read" &&
									forks.map((child) => (
										<button className="thread-next" key={child} onClick={() => setPath([...route.slice(0, index + 1), child])}>
											↳ {map.data?.reasonIds?.includes(child) ? label(child) : notes.get(child)!.body.slice(0, 56)} →
										</button>
									))}
								{mode === "read" &&
									alternatives.map((a) => (
										<button className="intent-link" key={a} onClick={() => setPath([a, ...route.slice(index).filter((v) => v !== a)])}>
											Also from {label(a)}
										</button>
									))}
							</div>
						</article>
					);
				})}
				<div className="thread-end" ref={mode === "read" ? end : null}>
					{note && mode === "read" && (
						<>
							{next.map((key) => (
								<button className="thread-next" key={key} onClick={() => follow(key)}>
									{route.includes(key)
										? "Back to " + label(key)
										: map.data?.reasonIds?.includes(key)
											? "Led to " + label(key)
											: "Reply · " + (notes.get(key)!.body.slice(0, 54) || shortDate(notes.get(key)!.createdAt))}{" "}
									→
								</button>
							))}
							{related.map((r) => (
								<button key={r.id} className="thread-next" onClick={() => follow(r.id)}>
									Related · {r.workTitle || r.excerpt || "Picture"} →
								</button>
							))}
						</>
					)}
				</div>
			</div>
		</Dialog>
	);
}

function FindDestination({ note, choose }: { note: ClipView; choose: (dest: Destination) => void }) {
	const [q, setQ] = useState("");
	const [remote, setRemote] = useState(false);
	const local = useQuery({ queryKey: ["library", "thread", q], queryFn: () => api.listLibrary({ status: "all", q, sort: "updated" }) });
	const cards = local.data?.cards.filter((c) => c.reasonId !== note.id).slice(0, 6) ?? [];
	const { groups, searching } = useSourceSearch(q, null, { enabled: remote });
	const hits = groups.flatMap((g) => g.hits.filter((h) => !h.inLibrary).slice(0, 4));
	return (
		<div className="thread-search">
			<input
				autoFocus
				type="search"
				placeholder="Find a title…"
				value={q}
				maxLength={200}
				onChange={(e) => {
					setQ(e.target.value);
					setRemote(false);
				}}
				onKeyDown={(e) => {
					if (e.key === "Enter" && cards[0]) choose({ card: cards[0] });
				}}
			/>
			{cards.map((c) => (
				<button key={c.workId} onClick={() => choose({ card: c })}>
					<Cover title={c.title} kind={c.kind} width={26} src={c.thumb} />
					{c.title}
					<small>{kindYear(c.kind, c.year)}</small>
				</button>
			))}
			{q.trim() && !remote && (
				<button className="thread-link" onClick={() => setRemote(true)}>
					Search sources for “{q}”
				</button>
			)}
			{remote &&
				hits.map((h) => (
					<button key={h.source + h.kind + h.sourceId} onClick={() => choose({ hit: h })}>
						<HitCover title={h.title} kind={h.kind} width={26} url={h.thumbUrl ?? h.coverUrl} />
						{h.title}
						<small>{kindYear(h.kind, h.year)}</small>
					</button>
				))}
			{remote && !hits.length && <p>{searching ? "Searching…" : (groups.find((g) => g.error)?.error ?? "No other matches")}</p>}
		</div>
	);
}
