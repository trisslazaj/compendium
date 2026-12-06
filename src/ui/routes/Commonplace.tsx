import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import type { ClipView } from "../../shared/rpc";
import { api } from "../rpc";
import { PageChrome } from "../components/Shell";
import { Cover } from "../components/Cover";
import { ClipRow } from "../components/clips/ClipRow";
import { Composer, XIcon, type ComposerHandle, type PickedWork } from "../components/clips/Composer";
import { Lightbox } from "../components/clips/Lightbox";
import { NoteMap } from "../components/clips/map/NoteMap";
import { commonplaceFor, commonplaceMapFor } from "../components/clips/route";
import { useClipActions } from "../components/clips/useClipActions";
import { flashCard, useLinking } from "../components/clips/useLinking";
import { collapseNote, NoteList } from "../components/clips/NoteList";
import { CLIP_KEYS } from "../lib/clips";
import { isSquare } from "../lib/kinds";
import { contentEl, swap } from "../lib/motion";
import { useUiActions } from "../state";
import { useOpenWork } from "../lib/selection";

// The Commonplace (docs/SPEC.md, "Commonplace"): anything worth keeping, as one kind of note. At the
// top, a field that's always ready (type, paste, drop a picture, @ a work, ⌘↩). Under it, the list:
// every note newest first in one reading column, dates in the margin, your entries' notes and "what
// it changed" among them, more loading as you scroll. A note of yours is edited where it sits; an
// entry's text opens its work. A note lists the notes it's related to under it, and any two notes
// can be related from here: the button beside a note lets out a thread, and the next note clicked
// is tied to it. /commonplace?work=<id> keeps the notes on one work (the work page links here).
//
// The same notes have a second view, the map (List | Map in the toolbar, /commonplace?view=map): laid
// out by what you've related to what (components/clips/map/NoteMap.tsx). The search and the work
// filter carry over; there they light notes instead of hiding the rest.
//
// (In the code the list is still "the wall" in a few names: CLIP_KEYS.wall, the composer's "wall"
// variant, .wall-empty. It was a wall of cards before it was a list.)

/**
 * The search, remembered while the app is open, like the Library's filters; and how far down the
 * list was when you went to the map, so coming back lands there.
 */
const remembered = { q: "", listTop: 0 };

const PLACEHOLDER = "Something worth keeping…";

/** The page's address says which notes and which view: ?work=<id>, ?view=map, ?note=<id> (the note the map opens on). */
const searchParam = (search: unknown, name: string): string | null => {
	const v = (search as Record<string, unknown>)[name];
	return typeof v === "string" && v ? v : null;
};

export function CommonplacePage(): ReactNode {
	const navigate = useNavigate();
	const openWork = useOpenWork();
	const actions = useClipActions();
	const { toast } = useUiActions();
	const qc = useQueryClient();
	const workId: string | null = useRouterState({ select: (s) => searchParam(s.location.search, "work") });
	/** The note the map opens on (a card's "2 related"). */
	const focusNote: string | null = useRouterState({ select: (s) => searchParam(s.location.search, "note") });

	// List or map. The address says which (?view=map), but switching is a change within the page, not
	// a page change: the view is this page's own state, the two cross-fade in place (swap) and the
	// address follows without a page transition. Back, or a link to the map, still sets it from the address.
	const urlMap = useRouterState({ select: (s) => searchParam(s.location.search, "view") === "map" });
	const [onMap, setOnMap] = useState(urlMap);
	const [urlSeen, setUrlSeen] = useState(urlMap);
	if (urlMap !== urlSeen) {
		setUrlSeen(urlMap);
		setOnMap(urlMap);
	}
	const setView = (map: boolean) => {
		if (map === onMap) return;
		const go = () =>
			swap(() => {
				setOnMap(map);
				void navigate({ to: "/commonplace", search: { ...(workId ? { work: workId } : {}), ...(map ? { view: "map" } : {}) }, viewTransition: false });
			});
		if (!map) return go();
		remembered.listTop = contentEl()?.scrollTop ?? 0;
		// The map's notes first (a local read), so the fade goes to the map and not to an empty one.
		void qc.fetchQuery({ queryKey: CLIP_KEYS.map, queryFn: () => api.getClipMap({}) }).then(go, go);
	};
	// Back from the map (the toggle, or Back), the list is where you left it: set in the same commit,
	// so the cross-fade's new picture is already there.
	const wasMap = useRef(onMap);
	useLayoutEffect(() => {
		const was = wasMap.current;
		wasMap.current = onMap;
		const el = contentEl();
		if (was && !onMap && el) el.scrollTop = remembered.listTop;
	}, [onMap]);
	const [q, setQ] = useState(remembered.q);
	const [query, setQuery] = useState(remembered.q.trim());
	useEffect(() => {
		remembered.q = q;
		const t = setTimeout(() => setQuery(q.trim()), 200);
		return () => clearTimeout(t);
	}, [q]);

	const filter = { workId, query };
	const wall = useInfiniteQuery({
		queryKey: CLIP_KEYS.wall(filter),
		queryFn: ({ pageParam }) => api.listClips({ before: pageParam, workId, query: query || null }),
		initialPageParam: null as string | null,
		getNextPageParam: (last) => last.next,
		placeholderData: keepPreviousData,
		enabled: !onMap,
	});
	const items = useMemo(() => wall.data?.pages.flatMap((p) => p.items) ?? [], [wall.data]);

	// The work the list is kept to: its title and cover for the scope bar and the composer's chip.
	const work = useQuery({ queryKey: ["work", workId], queryFn: () => api.getWork({ workId: workId! }), enabled: workId !== null });
	const filterWork: PickedWork | null = work.data
		? { workId: work.data.work.id, title: work.data.work.title, kind: work.data.work.kind, thumb: work.data.work.cover.thumb, positionText: work.data.entry?.progressLabel ?? null }
		: null;

	const [editing, setEditing] = useState<string | null>(null);
	const [entering, setEntering] = useState<string | null>(null);
	const [big, setBig] = useState<NonNullable<ClipView["image"]> | null>(null);
	const composer = useRef<ComposerHandle>(null);

	useEffect(() => {
		if (!entering) return;
		const t = setTimeout(() => setEntering(null), 1500);
		return () => clearTimeout(t);
	}, [entering]);

	// Leaving edit mode gives the keyboard back to the card it was on.
	const lastEdited = useRef<string | null>(null);
	useEffect(() => {
		if (editing) lastEdited.current = editing;
		else if (lastEdited.current) {
			const id = lastEdited.current;
			lastEdited.current = null;
			document.querySelector<HTMLElement>(`[data-cell="${CSS.escape(id)}"] .clip`)?.focus({ preventScroll: true });
		}
	}, [editing]);

	// A picture dropped anywhere on the page goes to the composer, and never makes the window open the file.
	useEffect(() => {
		const hasFiles = (e: DragEvent) => Boolean(e.dataTransfer?.types.includes("Files"));
		const over = (e: DragEvent) => {
			if (!hasFiles(e)) return;
			e.preventDefault();
			if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
		};
		const drop = (e: DragEvent) => {
			if (!hasFiles(e)) return;
			e.preventDefault();
			// On the map there's no field waiting: a dropped file just isn't opened by the window.
			const file = Array.from(e.dataTransfer?.files ?? []).find((f) => !f.type || f.type.startsWith("image/"));
			if (file) composer.current?.addPicture(file);
			composer.current?.focus();
		};
		window.addEventListener("dragover", over);
		window.addEventListener("drop", drop);
		return () => {
			window.removeEventListener("dragover", over);
			window.removeEventListener("drop", drop);
		};
	}, []);

	// The next page loads as the bottom of the list comes near.
	const sentinel = useRef<HTMLDivElement>(null);
	const { hasNextPage, isFetchingNextPage, fetchNextPage } = wall;
	useEffect(() => {
		const el = sentinel.current;
		if (!el || !hasNextPage || isFetchingNextPage) return;
		const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && void fetchNextPage(), { root: contentEl(), rootMargin: "0px 0px 900px 0px" });
		io.observe(el);
		return () => io.disconnect();
	}, [hasNextPage, isFetchingNextPage, fetchNextPage, items.length]);

	const save = async (d: Parameters<typeof actions.create>[0]) => {
		const clip = await actions.create(d);
		if (!clip) return false;
		setEntering(clip.id);
		// A search the new note doesn't match would hide it.
		if (q) setQ("");
		return true;
	};

	const edit = useCallback((clip: ClipView) => setEditing(clip.id), []);
	const open = useCallback((id: string) => void openWork(id), [openWork]);
	const toMapFor = useCallback(
		(id: string) => {
			remembered.listTop = contentEl()?.scrollTop ?? 0;
			void navigate(commonplaceMapFor(id));
		},
		[navigate],
	);
	const showOnMap = useCallback((clip: ClipView) => toMapFor(clip.id), [toMapFor]);
	// A related note is a click away: in the list when it's there (it may be further down than has
	// loaded, or hidden by the search), else on the map.
	const jump = useCallback(
		(id: string) => {
			const cell = document.querySelector<HTMLElement>(`[data-cell="${CSS.escape(id)}"]`);
			if (!cell) return toMapFor(id);
			cell.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
			flashCard(id);
		},
		[toMapFor],
	);
	const peek = useCallback((id: string | null) => {
		document.querySelectorAll(".clip.peek").forEach((el) => el.classList.remove("peek"));
		if (id) document.querySelector(`[data-cell="${CSS.escape(id)}"] .clip`)?.classList.add("peek");
	}, []);
	const linking = useLinking(async (from, to) => {
		if (from.related.some((r) => r.id === to)) {
			toast("Those two are already related.");
			return false;
		}
		return actions.relate(from.id, to);
	});
	const relate = linking.begin;
	const remove = useCallback((clip: ClipView) => void actions.remove(clip, collapseNote(clip.id)), [actions]);
	const link = actions.openLink;

	const render = (clip: ClipView) =>
		editing === clip.id ? (
			<div className="clip editing">
				<Composer
					variant="edit"
					autoFocus
					selfId={clip.id}
					placeholder={PLACEHOLDER}
					initial={{ body: clip.body, works: clip.works, image: clip.image, related: clip.related }}
					onSave={async (d) => {
						const ok = await actions.update(clip.id, d);
						if (ok) setEditing(null);
						return ok;
					}}
					onCancel={() => setEditing(null)}
					onDelete={() => {
						setEditing(null);
						void remove(clip);
					}}
				/>
			</div>
		) : (
			<ClipRow clip={clip} onEdit={edit} onOpenWork={open} onPicture={setBig} onDelete={remove} onLink={link} onRelated={showOnMap} onRelate={relate} onJump={jump} onPeek={peek} />
		);

	const loaded = wall.data !== undefined;
	const title = filterWork?.title ?? "this work";

	return (
		<>
			<PageChrome
				title="Commonplace"
				tools={
					<>
						<div className="seg" role="group" aria-label="View">
							<button type="button" aria-pressed={!onMap} title="Every note, newest first" onClick={() => setView(false)}>
								List
							</button>
							<button type="button" aria-pressed={onMap} title="Notes by what you've related them to" onClick={() => setView(true)}>
								Map
							</button>
						</div>
						<label className="search">
							<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
								<circle cx="7" cy="7" r="4.8" />
								<path d="m10.6 10.6 3.4 3.4" strokeLinecap="round" />
							</svg>
							<input
								value={q}
								onChange={(e) => setQ(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === "Escape") {
										if (q) setQ("");
										e.currentTarget.blur();
										e.preventDefault();
									}
									if (e.key === "Enter") {
										e.preventDefault();
										e.currentTarget.blur();
									}
								}}
								placeholder="Search notes"
								autoComplete="off"
								spellCheck={false}
							/>
						</label>
					</>
				}
				scope={
					workId ? (
						<div className="wall-filter">
							<span className="wall-filter-label">Notes on</span>
							<span className="wchip">
								{filterWork && <Cover title={filterWork.title} kind={filterWork.kind} src={filterWork.thumb} width={isSquare(filterWork.kind) ? 16 : 12} className="flat" />}
								<button type="button" className="wchip-title" title={`Open ${title}`} onClick={() => open(workId)}>
									{filterWork?.title ?? "…"}
								</button>
								<button type="button" title="Show every note" aria-label="Show every note" onClick={() => void navigate({ ...(onMap ? { to: "/commonplace" as const, search: { view: "map" } } : commonplaceFor(null)), viewTransition: false })}>
									<XIcon />
								</button>
							</span>
						</div>
					) : undefined
				}
			/>
			{onMap ? (
				<NoteMap workId={workId} query={query} focusNote={focusNote} filterWork={filterWork} onOpenWork={open} onShowList={() => setView(false)} />
			) : (
				<div className="page commonplace">
					<Composer
						key={`composer|${workId ?? ""}|${filterWork ? "w" : ""}`}
						ref={composer}
						variant="wall"
						autoFocus
						placeholder={PLACEHOLDER}
						initial={filterWork ? { body: "", works: [filterWork], image: null } : undefined}
						onSave={save}
					/>

					{wall.error ? <p className="text-danger">{String(wall.error)}</p> : null}
					{loaded && items.length === 0 && (
						<div className="wall-empty">
							{query ? (
								<>
									<b>Nothing found</b>No note says “{query}”.
								</>
							) : workId ? (
								<>
									<b>No notes on {title} yet</b>Write one above and it stays with {title}.
								</>
							) : (
								<>
									<b>Nothing kept yet</b>A quote, a thought, a picture or a link: type it above, or paste it.
									<br />
									Your take on things you log, and what they changed, show up here too.
								</>
							)}
						</div>
					)}

					<NoteList key={`list|${workId ?? ""}|${query}`} items={items} render={render} raised={editing} entering={entering} />
					<div ref={sentinel} className="wall-end">
						{isFetchingNextPage ? "Loading…" : null}
					</div>
				</div>
			)}
			{big && <Lightbox image={big} onClose={() => setBig(null)} />}
			{linking.overlay}
		</>
	);
}
