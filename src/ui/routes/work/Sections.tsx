import { useState, type ReactNode } from "react";
import type { WorkView } from "../../../shared/rpc";
import { formatDate, ROLE_LABEL, UNIT_PLURAL } from "../../lib/format";
import { Disclosure, Group, LinkButton, Rows } from "./parts";

// The source's facts, folded into one "About" disclosure at the end of the page (design direction,
// "Work page"): who made it, cast, details and the tracklist, each shown only when there's data.
// Nothing to show: no disclosure at all. Shared with the catalogue page.

export function WorkSections({ work }: { work: WorkView; onFind?: () => void }) {
	const d = work.details;
	const byRole = new Map<string, string[]>();
	for (const c of work.creators) byRole.set(c.role, [...(byRole.get(c.role) ?? []), c.name]);

	const units =
		work.kind === "show" && work.seasonEpisodes?.length
			? `${work.seasonEpisodes.length} season${work.seasonEpisodes.length === 1 ? "" : "s"} · ${work.seasonEpisodes.reduce((a, b) => a + b, 0)} episodes`
			: work.totalUnits && work.unit !== "none"
				? `${work.totalUnits} ${UNIT_PLURAL[work.unit]}`
				: null;
	const facts: [string, ReactNode][] = [];
	if (work.releaseDate) facts.push(["Released", formatDate(work.releaseDate)]);
	if (units) facts.push(["Length", units]);
	if (d.runtime_minutes) facts.push(["Runtime", d.runtime_minutes >= 60 ? `${Math.floor(d.runtime_minutes / 60)} h${d.runtime_minutes % 60 ? ` ${d.runtime_minutes % 60} min` : ""}` : `${d.runtime_minutes} min`]);
	if (d.network) facts.push(["Network", d.network]);
	if (d.platforms?.length) facts.push(["Platforms", d.platforms.join(", ")]);
	if (d.pages) facts.push(["Pages", d.pages]);
	if (d.magazine) facts.push(["Serialised in", d.magazine]);

	// One credit is already the creator line under the title.
	const credits = work.creators.length > 1;
	const cast = d.cast?.length ? d.cast : null;
	const tracks = d.tracks?.length ? d.tracks : null;
	if (!credits && !cast && !facts.length && !tracks) return null;

	return (
		<Disclosure title="About">
			{credits && (
				<Group title="Who Made It">
					<Rows rows={[...byRole].map(([role, names]) => [ROLE_LABEL[role] ?? role.charAt(0).toUpperCase() + role.slice(1), names.join(", ")])} />
				</Group>
			)}
			{cast && <Cast cast={cast} title={work.kind === "anime" ? "Voice Cast" : "Cast"} />}
			{facts.length > 0 && (
				<Group title="Details">
					<Rows rows={facts} />
				</Group>
			)}
			{tracks && (
				<Group title="Tracklist" count={tracks.length}>
					<ol className="max-w-[640px]">
						{tracks.map((t) => (
							<li key={t.n} className="flex gap-3 border-line py-1.5 text-[12.5px] [&+&]:border-t">
								<span className="w-6 shrink-0 text-right text-text-3">{t.n}</span>
								<span className="min-w-0 flex-1 truncate">{t.title}</span>
								{t.seconds ? (
									<span className="text-text-3">
										{Math.floor(t.seconds / 60)}:{String(t.seconds % 60).padStart(2, "0")}
									</span>
								) : null}
							</li>
						))}
					</ol>
				</Group>
			)}
		</Disclosure>
	);
}

function Cast({ cast, title }: { cast: { name: string; character?: string }[]; title: string }) {
	const [all, setAll] = useState(false);
	const shown = all ? cast : cast.slice(0, 12);
	return (
		<Group title={title} count={cast.length}>
			<div className="grid max-w-[720px] grid-cols-2 gap-x-8 gap-y-1.5 text-[12.5px] xl:grid-cols-3">
				{shown.map((c, i) => (
					<div key={`${c.name}-${i}`} className="truncate">
						{c.name}
						{c.character && <span className="text-text-2"> as {c.character}</span>}
					</div>
				))}
			</div>
			{cast.length > 12 && <LinkButton onClick={() => setAll(!all)}>{all ? "Show Less" : "Show All"}</LinkButton>}
		</Group>
	);
}
