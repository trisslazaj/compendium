// Which kinds can't be found without an API key. Read from the search order (sources/registry.ts)
// and the source catalog (sources/catalog.ts), so nothing here names a kind: today that's movies
// (TMDB) and games (IGDB), because no keyless source has them.
import { BUILTIN_KINDS } from "../shared/kinds";
import type { KeyNeed } from "../shared/rpc";
import type { SecretStore } from "./secrets";
import { SOURCES, type SourceInfo } from "./sources/catalog";
import { SEARCH_ORDER } from "./sources/registry";

/**
 * Every built-in kind that only keyed sources search, with those sources. `missing` is true while
 * none of them has all its keys saved: a search for that kind then finds nothing at all.
 */
export async function keyNeeds(secrets: SecretStore): Promise<KeyNeed[]> {
	const byId = new Map(SOURCES.map((s) => [s.id, s]));
	const hasKeys = async (s: SourceInfo) => (await Promise.all(s.keys.map((k) => saved(secrets, k.account)))).every(Boolean);
	const needs: KeyNeed[] = [];
	for (const kind of BUILTIN_KINDS) {
		const chain = SEARCH_ORDER[kind].map((id) => byId.get(id)).filter((s): s is SourceInfo => s !== undefined);
		if (!chain.length || chain.some((s) => s.keys.length === 0)) continue; // a keyless source covers it
		const ready = await Promise.all(chain.map(hasKeys));
		needs.push({ kind, sources: chain.map((s) => ({ id: s.id, name: s.name })), missing: !ready.some(Boolean) });
	}
	return needs;
}

/** A Keychain hiccup reads as "no key", the same as the source registry treats it. */
async function saved(secrets: SecretStore, account: SourceInfo["keys"][number]["account"]): Promise<boolean> {
	try {
		const value = await secrets.get(account);
		return value !== null && value !== "";
	} catch {
		return false;
	}
}
