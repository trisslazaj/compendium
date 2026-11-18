import { useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Kind, WorkView } from "../../../shared/rpc";
import { api } from "../../rpc";
import { useUiActions } from "../../state";
import { Menu } from "../../components/Dialog";
import { WhereToFind } from "../../components/WhereToFind";
import { kindLabel, useKinds } from "../../lib/kinds";
import { Chevron, RELEASE_LABEL } from "./parts";

// The top of the work page: kind, title, creator, genres, synopsis and where the data came from.

export function Hero({ work, onKind }: { work: WorkView; onKind?: (k: Kind) => void }) {
	const sourceName = useSourceName(work.source);
	const creator = work.creators[0]?.name;
	const alt = work.altTitles.find((t) => t !== work.title);
	const [kindMenu, setKindMenu] = useState<HTMLElement | null>(null);
	const kinds = useKinds();
	const rest = [work.year, work.releaseStatus && work.releaseStatus !== "finished" ? RELEASE_LABEL[work.releaseStatus] : null].filter(Boolean);
	return (
		<header>
			<div className="flex items-center text-[11.5px] font-semibold uppercase tracking-[0.04em] text-text-2">
				{onKind ? (
					<button
						type="button"
						title="Change which medium this is"
						className={`-ml-1.5 flex items-center gap-1 rounded-md px-1.5 py-0.5 uppercase tracking-[0.04em] hover:bg-fill hover:text-text ${kindMenu ? "bg-fill text-text" : ""}`}
						onClick={(e) => setKindMenu(kindMenu ? null : e.currentTarget)}
					>
						{kindLabel(work.kind)}
						<Chevron />
					</button>
				) : (
					kindLabel(work.kind)
				)}
				{rest.map((x) => (
					<span key={String(x)} className="whitespace-pre">
						{" · "}
						{x}
					</span>
				))}
			</div>
			{kindMenu && onKind && (
				<Menu
					anchor={kindMenu}
					items={kinds.all.map((k) => ({ label: k.label, value: k.id, on: k.id === work.kind }))}
					onPick={(v) => onKind(v as Kind)}
					onClose={() => setKindMenu(null)}
				/>
			)}
			<h1 className="serif mb-1 mt-1.5 text-[36px] font-semibold leading-[1.08] tracking-[-0.005em] text-text">{work.title}</h1>
			{(creator || alt) && (
				<div className="text-[14px] text-text-2">
					{creator}
					{alt && <span className={creator ? "ml-2 text-text-3" : "text-text-3"}>{alt}</span>}
				</div>
			)}
			{(work.genres.length > 0 || work.tags.length > 0) && (
				<div className="my-3.5">
					{work.genres.length > 0 && (
						<div className="flex flex-wrap gap-1.5">
							{work.genres.map((g) => (
								<span key={g} className="chip">
									{g}
								</span>
							))}
						</div>
					)}
					{work.tags.length > 0 && <Tags tags={work.tags} spaced={work.genres.length > 0} />}
				</div>
			)}
			{work.synopsis ? (
				<Synopsis text={work.synopsis} />
			) : (
				<p className={`max-w-[640px] text-[13.5px] text-text-3 ${work.genres.length || work.tags.length ? "" : "mt-3"}`}>
					No synopsis{work.source === "manual" ? " yet." : " from the source."}
				</p>
			)}
			<div className="mt-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[12px]">
				<SourceLine source={work.source} sourceName={sourceName} url={work.sourceUrl} workId={editableWorkId(work)} />
				<WhereToFind kind={work.kind} title={work.title} creator={creator} year={work.year} />
			</div>
		</header>
	);
}

/** Tags sit under the genre chips as one quiet line of text: a dozen, then "+N more". */
function Tags({ tags, spaced }: { tags: string[]; spaced: boolean }) {
	const [all, setAll] = useState(false);
	const shown = all ? tags : tags.slice(0, TAGS_SHOWN);
	return (
		<p className={`max-w-[640px] text-[12px] leading-[1.5] text-text-3 [user-select:text] ${spaced ? "mt-2" : ""}`}>
			{shown.join(" · ")}
			{tags.length > TAGS_SHOWN && (
				<button type="button" className="ml-1.5 text-text-2 hover:text-text" onClick={() => setAll(!all)}>
					{all ? "Fewer" : `+${tags.length - TAGS_SHOWN} more`}
				</button>
			)}
		</p>
	);
}

const TAGS_SHOWN = 12;

function Synopsis({ text }: { text: string }) {
	const [open, setOpen] = useState(false);
	const [clipped, setClipped] = useState(false);
	const p = useRef<HTMLParagraphElement>(null);
	useLayoutEffect(() => {
		const el = p.current;
		if (el && !open) setClipped(el.scrollHeight > el.clientHeight + 1);
	}, [text, open]);
	return (
		<div className="max-w-[640px]">
			<p
				ref={p}
				className="whitespace-pre-line text-[13.5px] leading-[1.5] text-text/85 [user-select:text]"
				style={open ? undefined : { display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" }}
			>
				{text}
			</p>
			{(clipped || open) && (
				<button type="button" className="mt-1 text-[12px] font-medium text-text-2 hover:text-text" onClick={() => setOpen(!open)}>
					{open ? "Less" : "More"}
				</button>
			)}
		</div>
	);
}

/** Where the details came from, with a link back (TVmaze's licence and MangaUpdates' policy ask for one). Sits in the Hero's last line. */
function SourceLine({ source, sourceName, url, workId }: { source: string; sourceName: string; url: string | null; workId?: string }) {
	const { toast } = useUiActions();
	if (source === "manual") return <span className="text-text-3">Added by hand</span>;
	if (url && workId)
		return (
			<>
				<span className="text-text-3">Data from {sourceName}</span>
				<button
					type="button"
					title={url}
					className="text-accent hover:underline"
					onClick={async () => {
						const r = await api.openSourcePage({ workId });
						if (!r.ok) toast(r.error);
					}}
				>
					View on {sourceName} ↗
				</button>
			</>
		);
	return (
		<>
			<span className="text-text-3">From {sourceName}</span>
			{url && (
				<button
					type="button"
					title={url}
					className="text-accent hover:underline"
					onClick={() => {
						const copied = navigator.clipboard?.writeText(url);
						if (!copied) return toast(url);
						copied.then(
							() => toast(`Copied the ${sourceName} link.`),
							() => toast(url),
						);
					}}
				>
					Copy {sourceName} link
				</button>
			)}
		</>
	);
}

/** Works in the library have a real id; catalogue previews (not stored yet) don't, so they keep the copy link. */
const editableWorkId = (work: { id: string; createdAt?: string }) => (work.id && !work.id.includes(":") ? work.id : undefined);

/** Display name for a source id, from the source catalog (cached; Settings uses the same query). */
export function useSourceName(id: string): string {
	const sources = useQuery({ queryKey: ["sources"], queryFn: () => api.getSources({}), staleTime: 60_000 });
	return sources.data?.find((s) => s.id === id)?.name ?? id.charAt(0).toUpperCase() + id.slice(1);
}
