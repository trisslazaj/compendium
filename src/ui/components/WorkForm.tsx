import { useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { CoverInput, Creator, Kind, Status, Unit, WorkInput, WorkView } from "../../shared/rpc";
import { api } from "../rpc";
import { useRefreshLibrary } from "../lib/mutations";
import { KIND_LABEL, KINDS, ROLES, ROLE_LABEL, STATUS_LABEL, STATUS_ORDER, UNIT_LABEL } from "../lib/format";
import { useUiActions } from "../state";
import { Dialog } from "./Dialog";

const UNITS: Unit[] = ["chapter", "episode", "volume", "page", "track", "none"];
const DEFAULT_UNIT: Record<Kind, Unit> = {
	movie: "none",
	show: "episode",
	anime: "episode",
	manga: "chapter",
	manhwa: "chapter",
	manhua: "chapter",
	web_novel: "chapter",
	light_novel: "volume",
	comic: "volume",
	book: "none",
	game: "none",
	album: "none",
};
const DEFAULT_ROLE: Record<Kind, string> = {
	movie: "director",
	show: "creator",
	anime: "studio",
	manga: "author",
	manhwa: "author",
	manhua: "author",
	web_novel: "author",
	light_novel: "author",
	comic: "writer",
	book: "author",
	game: "developer",
	album: "musician",
};

/** Add a work by hand (optionally prefilled with `initialTitle`), or (with `work`) edit a hand-added one. */
export function WorkForm({ work, onClose, initialTitle }: { work?: WorkView; onClose: () => void; initialTitle?: string }) {
	const navigate = useNavigate();
	const refresh = useRefreshLibrary();
	const { toast } = useUiActions();
	const editing = Boolean(work);

	const [title, setTitle] = useState(work?.title ?? initialTitle ?? "");
	const [kind, setKind] = useState<Kind>(work?.kind ?? "manga");
	const [status, setStatus] = useState<Status>("backlog");
	const [releaseDate, setReleaseDate] = useState(work?.releaseDate ?? "");
	const [creators, setCreators] = useState<Creator[]>(work?.creators.length ? work.creators : [{ name: "", role: DEFAULT_ROLE[work?.kind ?? "manga"] }]);
	const [unit, setUnit] = useState<Unit>(work?.unit ?? DEFAULT_UNIT[work?.kind ?? "manga"]);
	const [totalUnits, setTotalUnits] = useState(work?.totalUnits?.toString() ?? "");
	const [seasons, setSeasons] = useState(work?.seasonEpisodes?.join(", ") ?? "");
	const [synopsis, setSynopsis] = useState(work?.synopsis ?? "");
	const [coverPath, setCoverPath] = useState<string | null>(null);
	const [coverUrl, setCoverUrl] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const changeKind = (k: Kind) => {
		setKind(k);
		if (!editing) setUnit(DEFAULT_UNIT[k]);
		setCreators((cs) => cs.map((c, i) => (i === 0 && !c.name ? { ...c, role: DEFAULT_ROLE[k] } : c)));
	};

	const build = (): WorkInput | string => {
		if (!title.trim()) return "A title is needed.";
		if (releaseDate && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(releaseDate.trim())) return "Release date: use 2005, 2005-04 or 2005-04-13.";
		const total = totalUnits.trim() ? Number(totalUnits) : null;
		if (total !== null && (!Number.isInteger(total) || total <= 0)) return "Total must be a whole number.";
		const seasonList = seasons.trim() ? seasons.split(/[\s,]+/).filter(Boolean).map(Number) : null;
		if (seasonList && seasonList.some((n) => !Number.isInteger(n) || n <= 0)) return "Seasons: episode counts like 10, 10, 8.";
		return {
			title: title.trim(),
			kind,
			releaseDate: releaseDate.trim() || null,
			creators: creators.filter((c) => c.name.trim()).map((c) => ({ name: c.name.trim(), role: c.role })),
			unit,
			totalUnits: kind === "show" ? (seasonList ? seasonList.reduce((a, b) => a + b, 0) : total) : total,
			seasonEpisodes: kind === "show" ? seasonList : null,
			synopsis: synopsis.trim() || null,
		};
	};

	const cover = (): CoverInput | undefined => (coverPath ? { path: coverPath } : coverUrl.trim() ? { url: coverUrl.trim() } : undefined);

	const submit = async () => {
		const input = build();
		if (typeof input === "string") return setError(input);
		setBusy(true);
		setError(null);
		try {
			if (work) {
				const r = await api.updateWork({ workId: work.id, patch: input, cover: cover() });
				if (!r.ok) return setError(r.error);
				refresh();
				onClose();
			} else {
				const r = await api.addManual({ work: input, status, cover: cover() });
				if (!r.ok) return setError(r.error);
				if (r.coverError) toast(`Added, but the cover didn't work: ${r.coverError}`, "error");
				refresh();
				onClose();
				navigate({ to: "/work/$workId", params: { workId: r.workId } });
			}
		} catch (e) {
			setError(String(e));
		} finally {
			setBusy(false);
		}
	};

	return (
		<Dialog title={editing ? "Edit Details" : "Add Manually"} onClose={onClose} width={600}>
			<form
				className="flex flex-col gap-3.5"
				onSubmit={(e) => {
					e.preventDefault();
					void submit();
				}}
			>
				<Field label="Title">
					<input className={input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Berserk" />
				</Field>
				<div className="grid grid-cols-2 gap-3">
					<Field label="Kind">
						<select className={input} value={kind} onChange={(e) => changeKind(e.target.value as Kind)}>
							{KINDS.map((k) => (
								<option key={k} value={k}>
									{KIND_LABEL[k]}
								</option>
							))}
						</select>
					</Field>
					{editing ? (
						<Field label="Released">
							<input className={input} value={releaseDate} onChange={(e) => setReleaseDate(e.target.value)} placeholder="1989 or 1989-08-25" />
						</Field>
					) : (
						<Field label="Status">
							<select className={input} value={status} onChange={(e) => setStatus(e.target.value as Status)}>
								{STATUS_ORDER.map((s) => (
									<option key={s} value={s}>
										{STATUS_LABEL[s]}
									</option>
								))}
							</select>
						</Field>
					)}
				</div>
				{!editing && (
					<Field label="Released">
						<input className={input} value={releaseDate} onChange={(e) => setReleaseDate(e.target.value)} placeholder="1989 or 1989-08-25" />
					</Field>
				)}
				<Field label="Who made it">
					<div className="flex flex-col gap-2">
						{creators.map((c, i) => (
							<div key={i} className="flex gap-2">
								<input
									className="field min-w-0 flex-1"
									value={c.name}
									placeholder="Kentaro Miura"
									onChange={(e) => setCreators((cs) => cs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
								/>
								<select
									className="field w-36 shrink-0"
									value={c.role}
									onChange={(e) => setCreators((cs) => cs.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))}
								>
									{ROLES.map((r) => (
										<option key={r} value={r}>
											{ROLE_LABEL[r]}
										</option>
									))}
								</select>
							</div>
						))}
						<button type="button" className="btn-ghost -ml-2 self-start" onClick={() => setCreators((cs) => [...cs, { name: "", role: "artist" }])}>
							+ Another person or studio
						</button>
					</div>
				</Field>
				{kind === "show" ? (
					<Field label="Episodes per season" hint="So +1 rolls S4 E10 over to S5 E1. Like: 10, 10, 10, 8">
						<input className={input} value={seasons} onChange={(e) => setSeasons(e.target.value)} placeholder="10, 10, 10, 10" />
					</Field>
				) : (
					<div className="grid grid-cols-2 gap-3">
						<Field label="Progress in">
							<select className={input} value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
								{UNITS.map((u) => (
									<option key={u} value={u}>
										{UNIT_LABEL[u]}
									</option>
								))}
							</select>
						</Field>
						<Field label="Total" hint="Leave empty if ongoing">
							<input className={input} value={totalUnits} onChange={(e) => setTotalUnits(e.target.value)} inputMode="numeric" disabled={unit === "none"} />
						</Field>
					</div>
				)}
				<Field label="Cover" hint="A file, or a link to an image (https). It's downloaded once.">
					<div className="flex items-center gap-2">
						<button
							type="button"
							className="btn shrink-0"
							onClick={async () => {
								const r = await api.pickImageFile({});
								if (r.path) {
									setCoverPath(r.path);
									setCoverUrl("");
								}
							}}
						>
							Choose file…
						</button>
						{coverPath ? (
							<span className="min-w-0 flex-1 truncate text-[12.5px] text-text" title={coverPath}>
								{coverPath.split("/").pop()}
								<button type="button" className="ml-2 text-text-3 hover:text-text" onClick={() => setCoverPath(null)}>
									×
								</button>
							</span>
						) : (
							<input className="field min-w-0 flex-1" value={coverUrl} onChange={(e) => setCoverUrl(e.target.value)} placeholder="or paste https://…" />
						)}
					</div>
				</Field>
				<Field label="Synopsis">
					<textarea className={`${input} h-20 resize-none leading-snug`} value={synopsis} onChange={(e) => setSynopsis(e.target.value)} />
				</Field>
				{error && <p className="text-[12.5px] text-danger">{error}</p>}
				<div className="-mx-5 -mb-5 mt-1 flex justify-end gap-2 border-t border-line px-5 py-3">
					<button type="button" onClick={onClose} className="btn">
						Cancel
					</button>
					<button type="submit" disabled={busy} className="btn-primary">
						{busy ? "Saving…" : editing ? "Save" : "Add to Library"}
					</button>
				</div>
			</form>
		</Dialog>
	);
}

const input = "field w-full disabled:opacity-40";

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
	return (
		<div className="flex flex-col gap-1">
			<span className="text-[12px] font-semibold text-text-2">{label}</span>
			{children}
			{hint && <span className="text-[11.5px] text-text-3">{hint}</span>}
		</div>
	);
}
