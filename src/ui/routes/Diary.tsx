import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { DiaryDay } from "../../shared/rpc";
import { api } from "../rpc";
import { Cover } from "../components/Cover";
import { PageChrome, PopButton, type PopOption } from "../components/Shell";
import { StarText } from "../components/Stars";
import { useOpenWork } from "../lib/selection";

// The full diary: everything you've done in the app, day by day, newest first. Home's "Lately" is
// its last 7 days as cards. Older days load a page at a time, and a page is always whole days
// (getDiary in src/core/home.ts). Imports aren't in it: an import's hundreds of rows aren't
// something you did that day. Laid out like the Commonplace's list (clips/NoteList.tsx): one
// centred column, each day once in the left margin.

// The medium filter survives leaving the page and coming back.
const remembered = { group: null as string | null };

export function DiaryPage() {
	const openWork = useOpenWork();
	const [group, setGroup] = useState(remembered.group);
	useEffect(() => {
		remembered.group = group;
	}, [group]);

	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });
	// Keyed under "library", like Home, so every entry change refreshes it (every loaded page).
	const diary = useInfiniteQuery({
		queryKey: ["library", "diary", group],
		queryFn: ({ pageParam }) => api.getDiary({ before: pageParam, group }),
		initialPageParam: null as string | null,
		getNextPageParam: (last) => last.next,
		placeholderData: (prev) => prev,
	});
	const days = useMemo(() => diary.data?.pages.flatMap((p) => p.days) ?? [], [diary.data]);

	const groups = meta.data?.groups ?? [];
	const groupName = groups.find((g) => g.id === group)?.name;
	const mediaOptions: PopOption<string>[] = [
		{ value: "", label: "All Media", on: !group },
		"-",
		...groups.map((g) => ({ value: g.id, label: g.name, on: group === g.id })),
	];

	return (
		<>
			<PageChrome title="Diary" tools={<PopButton value={groupName ?? "All Media"} options={mediaOptions} onPick={(v) => setGroup(v || null)} />} />
			<div className="page">
				{diary.error && <p className="text-danger">{String(diary.error)}</p>}
				{diary.data && days.length === 0 && (
					<div className="empty">
						<b>Nothing here yet</b>
						{group ? `Nothing from ${groupName ?? "this medium"} in your diary yet.` : "Your diary fills in as you read, watch and play."}
					</div>
				)}
				{days.length > 0 && (
					<DiaryRows days={days} onOpen={(id) => void openWork(id)}>
						{/* Lined up with the rows, past the day column. */}
						{diary.hasNextPage && (
							<div className="note-day">
								<span />
								<div>
									<button type="button" className="btn" disabled={diary.isFetchingNextPage} onClick={() => void diary.fetchNextPage()}>
										Show Earlier
									</button>
								</div>
							</div>
						)}
					</DiaryRows>
				)}
			</div>
		</>
	);
}

/** The day in the margin, then one row per work: its cover, the title, and under it "Watched 3 episodes, up to S2 E6 · Loved", stars in the accent. */
function DiaryRows({ days, onOpen, children }: { days: DiaryDay[]; onOpen: (workId: string) => void; children?: ReactNode }) {
	return (
		<div className="diary note-list">
			{days.map((day) => (
				<section key={day.day} className="note-day" aria-label={day.label}>
					<h2 className="note-date">{day.label}</h2>
					<div>
						{day.lines.map((l) => (
							<button key={l.entryId} type="button" className="drow" onClick={() => onOpen(l.workId)}>
								<Cover title={l.title} kind={l.kind} src={l.thumb} width={40} className="flat" />
								<span className="title">
									<b>{l.title}</b>
									<span className="what">
										<StarText text={l.text} starClass="st" />
									</span>
								</span>
							</button>
						))}
					</div>
				</section>
			))}
			{children}
		</div>
	);
}
