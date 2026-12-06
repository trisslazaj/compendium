import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../rpc";
import type { Kind } from "../../../shared/rpc";
import { libraryMetaQuery, useKinds } from "../../lib/kinds";
import { Fold, FoldError, FoldHint, InlineField, useSaveSetting } from "./parts";

/**
 * The ⌘K palette's kind prefixes: "mg: berserk" searches manga only. One field per kind; an empty
 * field means no prefix. The core refuses anything but 1 to 3 letters, and a prefix already taken.
 */
export function PalettePrefixes() {
	const meta = useQuery(libraryMetaQuery);
	const kinds = useKinds();
	const save = useSaveSetting();
	const [error, setError] = useState<string | null>(null);
	const rows = Object.entries(meta.data?.prefixes ?? {}).map(([prefix, kind]) => ({ prefix, kind }));
	const prefixOf = (kind: Kind) => rows.find((r) => r.kind === kind)?.prefix ?? "";

	const setPrefix = (kind: Kind) => async (prefix: string) => {
		// This kind's old prefix goes; every other kind's stays as it is.
		const next = [...rows.filter((r) => r.kind !== kind), ...(prefix ? [{ prefix, kind }] : [])];
		const err = await save(() => api.savePalettePrefixes({ prefixes: next }));
		setError(err);
		return err;
	};

	return (
		<Fold label="Palette Prefixes" count={rows.length}>
			<FoldHint>Type one and a colon in ⌘K to search just that kind, as in “mg: berserk”. 1 to 3 letters.</FoldHint>
			{/* Two columns: thirteen-odd short rows read better side by side than as one tall list. */}
			<div className="grid grid-cols-2">
					{kinds.all.map((k, i) => (
						<div key={k.id} className={`flex min-h-[40px] items-center gap-3 border-line px-3.5 py-1.5 ${i >= 2 ? "border-t" : ""} ${i % 2 === 0 ? "border-r" : ""}`}>
							<span className="min-w-0 flex-1 truncate text-text-2">{k.label}</span>
							<span className="flex shrink-0 items-center gap-1 font-mono text-text-3">
								<InlineField value={prefixOf(k.id)} onCommit={setPrefix(k.id)} lowercase maxLength={3} placeholder="–" aria-label={`Prefix for ${k.label}`} className="w-[52px] text-center font-mono" />:
							</span>
						</div>
					))}
			</div>
			{error && <FoldError>{error}</FoldError>}
		</Fold>
	);
}
