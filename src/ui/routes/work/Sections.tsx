import { useState, type ReactNode } from "react";
import type { WorkView } from "../../../shared/rpc";
import { formatDate, ROLE_LABEL, UNIT_PLURAL } from "../../lib/format";
import { LinkButton, RELEASE_LABEL, Rows, Section } from "./parts";

// The media-specific sections under the entry row, each shown only when there's data: who made it,
// cast, seasons, details and the tracklist. Shared with the catalogue page.

export function WorkSections({ work, onFind }: { work: WorkView; onFind?: () => void }) {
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
	if (work.releaseStatus) facts.push(["Status", RELEASE_LABEL[work.releaseStatus]]);
	if (units) facts.push(["Length", units]);
	if (d.runtime_minutes) facts.push(["Runtime", d.runtime_minutes >= 60 ? `${Math.floor(d.runtime_minutes / 60)} h ${d.runtime_minutes % 60} min` : `${d.runtime_minutes} min`]);
	if (d.network) facts.push(["Network", d.network]);
	if (d.platforms?.length) facts.push(["Platforms", d.platforms.join(", ")]);
	if (d.pages) facts.push(["Pages", d.pages]);
	if (d.magazine) facts.push(["Serialised in", d.magazine]);
	if (work.country) facts.push(["Country", work.country]);

	return (
		<>
			{(byRole.size > 0 || work.editable) && <Section title="Who Made It">
				{byRole.size ? (
					<Rows rows={[...byRole].map(([role, names]) => [ROLE_LABEL[role] ?? role.charAt(0).toUpperCase() + role.slice(1), names.join(", ")])} />
				) : (
					<p className="text-[12.5px] text-text-3">
						{work.editable ? "Nobody added yet. " : "No credits from the source."}
						{work.editable && onFind && (
							<button type="button" className="text-accent hover:underline" onClick={onFind}>
								Find on sources
							</button>
						)}
					</p>
				)}
			</Section>}
			{d.cast?.length ? <Cast cast={d.cast} title={work.kind === "anime" ? "Voice Cast" : "Cast"} /> : null}
			{work.kind === "show" && work.seasonEpisodes?.length ? (
				<Section title="Seasons" count={work.seasonEpisodes.length}>
					<div className="flex flex-wrap gap-1.5">
						{work.seasonEpisodes.map((n, i) => (
							<span key={i} className="chip">
								<span className="text-text">S{i + 1}</span> · {n} ep
							</span>
						))}
					</div>
				</Section>
			) : null}
			{facts.length > 0 && (
				<Section title="Details">
					<Rows rows={facts} />
				</Section>
			)}
			{d.tracks?.length ? (
				<Section title="Tracklist" count={d.tracks.length}>
					<ol className="max-w-[640px]">
						{d.tracks.map((t) => (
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
				</Section>
			) : null}
		</>
	);
}

function Cast({ cast, title }: { cast: { name: string; character?: string }[]; title: string }) {
	const [all, setAll] = useState(false);
	const shown = all ? cast : cast.slice(0, 12);
	return (
		<Section title={title} count={cast.length}>
			<div className="grid max-w-[720px] grid-cols-2 gap-x-8 gap-y-1.5 text-[12.5px] xl:grid-cols-3">
				{shown.map((c, i) => (
					<div key={`${c.name}-${i}`} className="truncate">
						{c.name}
						{c.character && <span className="text-text-2"> as {c.character}</span>}
					</div>
				))}
			</div>
			{cast.length > 12 && <LinkButton onClick={() => setAll(!all)}>{all ? "Show Less" : "Show All"}</LinkButton>}
		</Section>
	);
}
