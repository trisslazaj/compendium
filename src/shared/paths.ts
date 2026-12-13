import type { EntryCard } from "./rpc";

export function defaultPath(kind: string) {
	switch (kind) {
		case "game":
			return "Playing";
		case "album":
			return "Listening";
		case "anime":
		case "show":
		case "movie":
			return "Watching";
		case "book":
		case "manga":
		case "manhua":
		case "manhwa":
		case "comic":
		case "light_novel":
		case "web_novel":
			return "Reading";
		default:
			return kind.charAt(0).toUpperCase() + kind.slice(1).replaceAll("_", " ");
	}
}
export const pathOf = (card: Pick<EntryCard, "kind" | "queuePath">) => card.queuePath ?? defaultPath(card.kind);

/** Same ordering on Home, in Backlog and in Pick. */
export function queuePaths(cards: EntryCard[]) {
	const paths = new Map<string, EntryCard[]>();
	for (const c of cards.filter((c) => c.queueRank != null).sort((a, b) => a.queueRank! - b.queueRank! || a.entryId.localeCompare(b.entryId))) {
		const name = pathOf(c);
		if (!paths.has(name)) paths.set(name, []);
		paths.get(name)!.push(c);
	}
	return paths;
}

export function upNext(cards: EntryCard[], limit: number) {
	const paths = queuePaths(cards);
	const result: EntryCard[] = [];
	for (let i = 0; i < limit; i++) {
		const before = result.length;
		for (const path of paths.values())
			if (path[i]) {
				result.push(path[i]!);
				if (result.length === limit) return result;
			}
		if (before === result.length) break;
	}
	return result;
}
