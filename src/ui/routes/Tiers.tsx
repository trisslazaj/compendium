import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { TierGroup } from "../../shared/rpc";
import { api } from "../rpc";
import { CoverCard } from "../components/CoverCard";
import { useCardKeys } from "../lib/cardKeys";
import { stars } from "../lib/format";

export function TiersPage() {
	const [lovedOnly, setLovedOnly] = useState(false);
	const data = useQuery({ queryKey: ["tiers", lovedOnly], queryFn: () => api.tiers({ lovedOnly }), placeholderData: (p) => p });
	const sections = data.data?.tiers ?? [];
	const all = [...sections.flatMap((s) => s.groups), ...(data.data?.unrated ?? [])].flatMap((g) => g.cards);
	useCardKeys(all);
	const rated = sections.reduce((n, s) => n + s.groups.reduce((m, g) => m + g.cards.length, 0), 0);

	return (
		<div className="px-8 pb-16 pt-6">
			<header className="flex items-end gap-4">
				<div>
					<h1 className="text-3xl tracking-wide">Tiers</h1>
					<p className="text-sm text-ash">{rated} rated, ranked within each medium</p>
				</div>
				<button
					type="button"
					onClick={() => setLovedOnly(!lovedOnly)}
					className={`ml-auto border px-3 py-1.5 text-sm ${lovedOnly ? "border-rust bg-rust/20 text-bone" : "border-seam text-ash hover:text-bone"}`}
				>
					♥ only
				</button>
			</header>

			{data.data && rated === 0 && <p className="mt-10 text-ash">{lovedOnly ? "Nothing loved and rated yet." : "Nothing rated yet."}</p>}

			<div className="mt-8 flex flex-col gap-12">
				{sections
					.filter((s) => s.groups.some((g) => g.cards.length))
					.map((s) => (
						<section key={s.rating} style={{ contentVisibility: "auto", containIntrinsicSize: "auto 320px" }}>
							<h2 className="flex items-baseline gap-4 border-b border-seam pb-2">
								<span className="text-2xl tracking-wider text-rust-hot">{stars(s.rating)}</span>
								<span className="text-lg text-bone">{s.label}</span>
							</h2>
							<Groups groups={s.groups} />
						</section>
					))}
				{data.data && data.data.unrated.some((g) => g.cards.length) && (
					<section>
						<h2 className="flex items-baseline gap-4 border-b border-seam pb-2">
							<span className="text-lg text-ash">Unrated</span>
							<span className="text-sm text-ash-dim">finished, but no rating yet</span>
						</h2>
						<Groups groups={data.data.unrated} />
					</section>
				)}
			</div>
		</div>
	);
}

function Groups({ groups }: { groups: TierGroup[] }) {
	return (
		<div className="mt-5 flex flex-col gap-6">
			{groups
				.filter((g) => g.cards.length)
				.map((g) => (
					<div key={g.id} className="flex gap-6">
						<div className="w-36 shrink-0 pt-1 text-xs uppercase tracking-[0.2em] text-ash">
							{g.name}
							<div className="mt-1 font-mono normal-case tracking-normal text-ash-dim">{g.cards.length}</div>
						</div>
						<div className="flex flex-wrap gap-x-5 gap-y-6">
							{g.cards.map((c) => (
								<CoverCard key={c.entryId} card={c} width={120} />
							))}
						</div>
					</div>
				))}
		</div>
	);
}
