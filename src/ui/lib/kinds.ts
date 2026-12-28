// The kinds as the window knows them. The built-ins are there from the start; custom kinds arrive
// with the library meta query, which main.tsx loads before the first render and keeps this module in
// step with afterwards. Everything that shows a kind (labels, verbs, cover shapes, pickers) reads it
// from here, so a kind added in Settings shows up everywhere without a rebuild.
import { useQuery } from "@tanstack/react-query";
import { builtinRegistry, registryFromList, type KindRegistry } from "../../shared/kinds";
import type { Kind, KindInfo } from "../../shared/rpc";
import { api } from "../rpc";

/** The query every page shares for groups, tiers, kinds and palette prefixes. */
export const libraryMetaQuery = { queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) };

let current: KindRegistry = builtinRegistry;
let currentList: readonly KindInfo[] | null = null;

/** Swaps in the kinds the core sent. Cheap to call often: it only rebuilds when the list changes. */
export function setKinds(list: readonly KindInfo[] | undefined): KindRegistry {
	if (list && list !== currentList) {
		currentList = list;
		current = registryFromList(list);
	}
	return current;
}

/** Info for any kind; an unknown id gets plain info made from it. */
export const kindInfo = (kind: Kind): KindInfo => current.info(kind);
/** "Light Novel", "Podcast" */
export const kindLabel = (kind: Kind): string => current.info(kind).label;
/** Albums (and custom kinds set to square) get 1:1 covers; everything else is 2:3. */
export const isSquare = (kind: Kind): boolean => current.info(kind).coverShape === "square";

/** "16 books", or "3 titles" when they're not all one kind. */
export function countTitles(kinds: Kind[]): string {
	const info = new Set(kinds).size === 1 ? kindInfo(kinds[0]!) : null;
	const one = info?.noun ?? "title";
	const many = info?.nounPlural ?? "titles";
	return `${kinds.length} ${kinds.length === 1 ? one : many}`;
}

/** For components that list kinds (the pickers): re-renders when the kinds change. */
export function useKinds(): KindRegistry {
	const meta = useQuery(libraryMetaQuery);
	return setKinds(meta.data?.kinds);
}
