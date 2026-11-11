import { useQuery } from "@tanstack/react-query";
import type { Kind, KeyNeed } from "../../shared/rpc";
import { api } from "../rpc";
import { kindInfo } from "../lib/kinds";

// Movies need a TMDB key and games an IGDB key: no keyless source has them, so without the key a
// search for them quietly finds nothing. The core works out which kinds those are from the source
// catalog (src/core/keyNeeds.ts); this says so, in one quiet line, wherever a search is scoped to them.

/**
 * Kinds that only keyed sources search. Keyed under "sources", so saving or removing a key in
 * Settings (which refreshes "sources") refreshes this too.
 */
export function useKeyNeeds(): KeyNeed[] {
	return useQuery({ queryKey: ["sources", "keyNeeds"], queryFn: () => api.keyNeeds({}), staleTime: 60_000 }).data ?? [];
}

/** The kinds in `scope` that nothing can search until a key is added. None for an unscoped search. */
export function useMissingKeys(scope: readonly Kind[] | null | undefined): KeyNeed[] {
	const needs = useKeyNeeds();
	if (!scope?.length) return [];
	return needs.filter((n) => n.missing && scope.includes(n.kind));
}

const article = (name: string) => (/^[AEIOU]/i.test(name) ? "an" : "a");
const joined = (xs: string[], word: string) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} ${word} ${xs[xs.length - 1]}` : (xs[0] ?? ""));

/** "Movies need a TMDB key and games an IGDB key." */
export function keyNeedSentence(needs: KeyNeed[]): string {
	const parts = needs.map((n, i) => {
		const names = joined(
			n.sources.map((s) => s.name),
			"or",
		);
		return `${kindInfo(n.kind).nounPlural}${i === 0 ? " need" : ""} ${article(names)} ${names} key`;
	});
	const s = joined(parts, "and");
	return s ? `${s[0]!.toUpperCase()}${s.slice(1)}.` : "";
}

/** One quiet line when a search scoped to these kinds can't find anything for want of a key. */
export function KeyHint({ scope, onOpenSettings, className = "text-[11.5px] text-text-3" }: { scope: readonly Kind[] | null | undefined; onOpenSettings: () => void; className?: string }) {
	const missing = useMissingKeys(scope);
	if (!missing.length) return null;
	return (
		<p className={className}>
			{keyNeedSentence(missing)}{" "}
			<button type="button" className="text-accent hover:underline" onClick={onOpenSettings}>
				Open Settings
			</button>
		</p>
	);
}
