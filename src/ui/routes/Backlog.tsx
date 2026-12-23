import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { Board } from "../components/board/Board";
import { useCollection } from "../components/Intent";
import { PageChrome } from "../components/Shell";
import { libraryMetaQuery } from "../lib/kinds";
import { api } from "../rpc";

// Backlog: what you want to get to. The plan is one big board you draw on (components/board); what
// you've saved and not placed yet waits on a shelf under it. /backlog?show=<work id> opens on a title.
export function BacklogPage() {
	const show = useRouterState({
		select: (s) => {
			const { show } = s.location.search as { show?: unknown };
			return typeof show === "string" && show ? show : null;
		},
	});
	const library = useCollection();
	const board = useQuery({ queryKey: ["board"], queryFn: () => api.getBoard({}) });
	const meta = useQuery(libraryMetaQuery);
	const error = library.error ?? board.error;
	if (library.data && board.data) return <Board board={board.data} cards={library.data.cards} groups={meta.data?.groups ?? []} show={show} />;
	return (
		<>
			<PageChrome title="Backlog" />
			<div className="page">{error && <p role="alert">{String(error)}</p>}</div>
		</>
	);
}
