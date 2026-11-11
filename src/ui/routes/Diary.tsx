import { useEffect, useMemo, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { api } from "../rpc";
import { PageChrome, PopButton, type PopOption } from "../components/Shell";
import { useOpenWork } from "../lib/selection";
import { Diary } from "./Home";

// The full diary: everything you've done in the app, day by day, newest first. Home's "Lately" is
// its first few lines. Older days load a page at a time, and a page is always whole days
// (getDiary in src/core/home.ts). Imports aren't in it: an import's hundreds of rows aren't
// something you did that day.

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
			<PageChrome
				title="Diary"
				scope={
					<div className="scope-right">
						<PopButton value={groupName ?? "All Media"} options={mediaOptions} onPick={(v) => setGroup(v || null)} />
					</div>
				}
			/>
			<div className="page">
				{diary.error && <p className="text-danger">{String(diary.error)}</p>}
				{diary.data && days.length === 0 && (
					<div className="empty">
						<b>Nothing here yet</b>
						{group ? `Nothing from ${groupName ?? "this medium"} in your diary yet.` : "Your diary fills in as you read, watch and play."}
					</div>
				)}
				{days.length > 0 && (
					<>
						<Diary days={days} onOpen={(id) => void openWork(id)} />
						{/* Lined up with the rows, under the day column. */}
						<div className="mt-4 grid max-w-[680px] grid-cols-[76px_minmax(0,1fr)] gap-2.5">
							<span />
							{diary.hasNextPage ? (
								<div>
									<button type="button" className="btn" disabled={diary.isFetchingNextPage} onClick={() => void diary.fetchNextPage()}>
										Show Earlier
									</button>
								</div>
							) : (
								<p className="quiet m-0">That's the start of your diary. Imported entries aren't in it.</p>
							)}
						</div>
					</>
				)}
			</div>
		</>
	);
}
