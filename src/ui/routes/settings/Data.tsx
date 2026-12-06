import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../rpc";
import { plural, relDay } from "../../lib/format";
import { useRestore } from "../../lib/restore";
import { ConfirmDialog } from "../../components/Dialog";
import { ErrorText, Fold, Group, GroupRow, Heading, Path } from "./parts";

/** Where your data lives, backups, export and restore (once at the bottom of Import). */
export function DataSection() {
	const qc = useQueryClient();
	const info = useQuery({ queryKey: ["appInfo"], queryFn: () => api.getAppInfo({}) });
	const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}) });
	const backups = useQuery({ queryKey: ["backups"], queryFn: () => api.listBackups({}) });
	const [error, setError] = useState<string | null>(null);
	// What the last export, backup or restore said: a path, or why it didn't work.
	const [note, setNote] = useState<string | null>(null);
	const done = (text: string) => {
		setError(null);
		setNote(text);
	};
	const failed = (text: string) => {
		setNote(null);
		setError(text);
	};

	const choose = useMutation({
		mutationFn: () => api.chooseBackupFolder({}),
		onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] }),
		onError: (e) => failed(String(e)),
	});
	const reveal = async (target: "dataFolder" | "backupFolder") => {
		const r = await api.revealInFinder({ target });
		if (!r.ok) failed(r.error);
	};

	const show = (r: { ok: true; path: string } | { ok: false; error: string }, what: string) => (r.ok ? done(`${what} ${r.path}`) : failed(r.error));
	const exportMd = useMutation({ mutationFn: () => api.exportCompendium({}), onSuccess: (r) => show(r, "Exported to"), onError: (e) => failed(String(e)) });
	const backup = useMutation({
		mutationFn: () => api.backupNow({}),
		onSuccess: (r) => {
			show(r, "Backed up to");
			qc.invalidateQueries({ queryKey: ["backups"] });
		},
		onError: (e) => failed(String(e)),
	});

	// Export everything: pick a folder (it opens in the backup folder), then write the ZIP there.
	const exportAll = useMutation({
		mutationFn: (folder: string) => api.exportEverything({ folder }),
		onSuccess: (r) => {
			if (!r.ok) return failed(r.error);
			const left = r.missing ? ` ${plural(r.missing, "file was", "files were")} missing and left out.` : "";
			const pictures = r.images ? ` and ${plural(r.images, "picture")} from your notes` : "";
			done(`Saved ${r.path}, with ${plural(r.covers, "cover")}${pictures}.${left}`);
		},
		onError: (e) => failed(String(e)),
	});
	const chooseExportFolder = async () => {
		setNote(null);
		const { path } = await api.pickExportFolder({});
		if (path) exportAll.mutate(path);
	};

	// Restore: a backup from the list, or any file you choose (a .json backup or an Export Everything .zip).
	const [picked, setPicked] = useState<string | null>(null);
	const [confirm, setConfirm] = useState<string | null>(null);
	const restore = useRestore((text, ok) => {
		setConfirm(null);
		if (ok) done(`${text} Your library before the restore was saved as a backup too.`);
		else failed(text);
	});
	const chooseFile = async () => {
		const { path } = await api.pickRestoreFile({});
		if (path) setPicked(path);
	};
	const list = backups.data ?? [];

	return (
		<>
			<Heading>Data</Heading>
			<Group>
				<GroupRow label="Data Folder">
					<Path>{info.data?.dataDir ?? "…"}</Path>
					<button type="button" className="btn shrink-0" onClick={() => reveal("dataFolder")}>
						Reveal in Finder
					</button>
				</GroupRow>
				<GroupRow label="Backup Folder">
					<Path>{settings.data?.backupDir ?? "Not chosen yet"}</Path>
					{settings.data?.backupDir && (
						<button type="button" className="btn-ghost shrink-0" onClick={() => reveal("backupFolder")}>
							Reveal
						</button>
					)}
					<button type="button" className="btn shrink-0" title="iCloud Drive is a good choice." onClick={() => choose.mutate()}>
						{choose.isPending ? "Choosing…" : "Choose…"}
					</button>
				</GroupRow>
				<GroupRow label="Back Up">
					<span className="min-w-0 flex-1 truncate text-[12px] text-text-3">{list[0] ? `Last ${relDay(list[0].at)}` : ""}</span>
					<button type="button" className="btn shrink-0" disabled={backup.isPending} onClick={() => backup.mutate()}>
						{backup.isPending ? "Backing up…" : "Back Up Now"}
					</button>
				</GroupRow>
				<GroupRow label="Export">
					<span className="min-w-0 flex-1 truncate text-[12px] text-text-3">{exportAll.isPending ? "A big library can take a minute." : ""}</span>
					<button
						type="button"
						className="btn shrink-0"
						disabled={exportMd.isPending}
						title="Your library in your note's layout, readable anywhere and importable again."
						onClick={() => exportMd.mutate()}
					>
						{exportMd.isPending ? "Exporting…" : "COMPENDIUM.md"}
					</button>
					<button
						type="button"
						className="btn shrink-0"
						disabled={exportAll.isPending}
						title="One ZIP with your whole library and every cover, to restore on another Mac."
						onClick={() => void chooseExportFolder()}
					>
						{exportAll.isPending ? "Exporting…" : "Everything…"}
					</button>
				</GroupRow>
				<GroupRow label="Restore">
					<span className="min-w-0 flex-1 truncate text-[12px] text-text-3">{restore.isPending ? "A big library can take a minute." : ""}</span>
					<button type="button" className="btn shrink-0" disabled={restore.isPending} onClick={() => void chooseFile()}>
						{restore.isPending ? "Restoring…" : "From a File…"}
					</button>
				</GroupRow>
			</Group>
			{list.length > 0 && (
				<Group className="mt-3">
					<Fold label="Backups" count={list.length}>
						{list.map((b) => {
							const name = b.path.split("/").pop() ?? b.path;
							return (
								<div key={b.path} className="flex min-h-[38px] items-center gap-3 border-line px-3.5 py-1 [&+&]:border-t">
									<span className="w-24 shrink-0 text-text">{relDay(b.at)}</span>
									<span className="min-w-0 flex-1 truncate text-[12px] text-text-3" title={b.path}>
										{name}
									</span>
									<span className="text-[12px] text-text-3 tabular-nums">{formatBytes(b.bytes)}</span>
									{confirm === b.path ? (
										<>
											<button type="button" className="btn-ghost" onClick={() => setConfirm(null)}>
												Cancel
											</button>
											<button type="button" className="btn-primary" disabled={restore.isPending} onClick={() => restore.mutate(b.path)}>
												{restore.isPending ? "Restoring…" : "Replace Library"}
											</button>
										</>
									) : (
										<button type="button" className="btn-ghost" onClick={() => setConfirm(b.path)}>
											Restore…
										</button>
									)}
								</div>
							);
						})}
					</Fold>
				</Group>
			)}
			{note && <p className="mt-1.5 select-text break-all text-[12px] text-text-2">{note}</p>}
			{error && <ErrorText>{error}</ErrorText>}
			{picked && (
				<ConfirmDialog
					title="Replace your library?"
					body={
						<>
							<p className="select-text break-all font-mono text-[12px] text-text">{picked.split("/").pop()}</p>
							<p className="mt-2">Everything in your library is replaced by this file. Your library as it is now is saved first, so you can go back.</p>
						</>
					}
					confirm="Restore"
					onConfirm={() => restore.mutate(picked)}
					onClose={() => setPicked(null)}
				/>
			)}
		</>
	);
}

const formatBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** The version, with the details only a bug report needs folded under it. */
export function AboutSection() {
	const info = useQuery({ queryKey: ["appInfo"], queryFn: () => api.getAppInfo({}) });
	const d = info.data;
	if (!d) return null;
	return (
		<>
			<Heading>This Build</Heading>
			<Group>
				<Fold
					label={
						<span className="flex items-center gap-4">
							<span className="w-[110px] shrink-0 text-text-2">Version</span>
							<span>
								{d.version} <span className="text-text-3">({d.channel})</span>
							</span>
						</span>
					}
				>
					<GroupRow label="SQLite">{d.sqliteVersion}</GroupRow>
					<GroupRow label="Schema">v{d.schemaVersion}</GroupRow>
					<GroupRow label="Database">
						<Path>{d.dbPath}</Path>
					</GroupRow>
					{d.snapshot && (
						<GroupRow label="Last Snapshot">
							<Path>{d.snapshot}</Path>
						</GroupRow>
					)}
				</Fold>
			</Group>
		</>
	);
}
