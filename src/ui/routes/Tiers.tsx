import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { EntryCard, TierGroup } from "../../shared/rpc";
import { api } from "../rpc";
import { CoverCard } from "../components/CoverCard";
import { PageChrome, PopButton, type PopOption } from "../components/Shell";
import { useEntryKeys } from "../lib/cardKeys";
import { useReflow } from "../lib/motion";
import { useGridSelection, useOpenWork, type GridSelection } from "../lib/selection";
import { Stars } from "../components/Stars";

type Item = EntryCard & { key: string };

interface Section {
	id: string;
	rating: number | null;
	label: string;
	groups: { id: string; name: string; cards: Item[] }[];
	count: number;
}

const remembered = { lovedOnly: false, group: null as string | null };

/** One section per tier, one row per medium group, then completed-but-unrated. The RATINGS half of your COMPENDIUM. */
export function TiersPage() {
	const openWork = useOpenWork();
	const entryKeys = useEntryKeys();
	const [lovedOnly, setLovedOnly] = useState(remembered.lovedOnly);
	const [group, setGroup] = useState(remembered.group);
	useEffect(() => {
		Object.assign(remembered, { lovedOnly, group });
	}, [lovedOnly, group]);

	const data = useQuery({ queryKey: ["tiers", lovedOnly], queryFn: () => api.tiers({ lovedOnly }), placeholderData: (p) => p });
	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });

	const sections = useMemo<Section[]>(() => {
		if (!data.data) return [];
		const rows = (groups: TierGroup[]) =>
			groups
				.filter((g) => !group || g.id === group)
				.map((g) => ({ id: g.id, name: g.name, cards: g.cards.map((c) => ({ ...c, key: c.workId })) }))
				.filter((g) => g.cards.length);
		const out: Section[] = data.data.tiers.map((t) => ({ id: String(t.rating), rating: t.rating, label: t.label, groups: rows(t.groups), count: 0 }));
		out.push({ id: "unrated", rating: null, label: "Unrated", groups: rows(data.data.unrated), count: 0 });
		for (const s of out) s.count = s.groups.reduce((n, g) => n + g.cards.length, 0);
		return out.filter((s) => s.count > 0);
	}, [data.data, group]);

	// The whole layout slides when the ♥ filter, the media filter or a rating changes.
	const signature = `${lovedOnly}|${group}|${sections.map((s) => `${s.id}:${s.groups.map((g) => g.cards.map((c) => c.key).join(",")).join("/")}`).join("|")}`;
	const shownSections = useReflow(sections, signature);
	const shown = useMemo(() => shownSections.flatMap((s) => s.groups.flatMap((g) => g.cards)), [shownSections]);

	const sel = useGridSelection(shown, { onOpen: (c) => void openWork(c.workId), onKey: entryKeys.onKey });
	const rated = sections.filter((s) => s.rating !== null).reduce((n, s) => n + s.count, 0);

	const groups = meta.data?.groups ?? [];
	const mediaOptions: PopOption<string>[] = [
		{ value: "", label: "All Media", on: !group },
		"-",
		...groups.map((g) => ({ value: g.id, label: g.name, on: group === g.id })),
	];

	return (
		<>
			<PageChrome
				title="Tiers"
				subtitle={data.data ? `${rated} rated` : undefined}
				scope={
					<>
						<button type="button" className={`toggle${lovedOnly ? " on" : ""}`} aria-pressed={lovedOnly} onClick={() => setLovedOnly(!lovedOnly)}>
							<b>♥</b> Only
						</button>
						<div className="scope-right">
							<PopButton value={groups.find((g) => g.id === group)?.name ?? "All Media"} options={mediaOptions} onPick={(v) => setGroup(v || null)} />
						</div>
					</>
				}
			/>
			<div className="page">
				{data.data && shownSections.length === 0 && (
					<div className="empty">
						<b>Nothing here</b>
						{lovedOnly || group ? "No rated works match these filters." : "Rate something and it lands in its tier here."}
					</div>
				)}
				{shownSections.map((s) => (
					<section key={s.id} className="tier">
						<h2 className="sh">
							{s.rating !== null ? (
								<>
									<Stars className="stars-t" rating={s.rating} />
									<em>{s.label}</em>
								</>
							) : (
								"Unrated"
							)}
							<span>{s.rating === null ? `${s.count} finished, not rated` : s.count}</span>
						</h2>
						{s.groups.map((g) => (
							<div key={g.id} className="trow">
								<div className="tl">{g.name}</div>
								<Covers cards={g.cards} bind={sel.bind} />
							</div>
						))}
					</section>
				))}
			</div>
		</>
	);
}

function Covers({ cards, bind }: { cards: Item[]; bind: GridSelection["bind"] }) {
	return (
		<div className="tcovers">
			{cards.map((c) => (
				<CoverCard key={c.key} card={c} width={100} variant="tier" bind={bind(c.key)} />
			))}
		</div>
	);
}
