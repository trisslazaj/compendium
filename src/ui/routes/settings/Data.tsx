import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../rpc";
import { ErrorText, Group, GroupRow, Heading, Path } from "./parts";

export function DataSection() {
	const qc = useQueryClient();
	const info = useQuery({ queryKey: ["appInfo"], queryFn: () => api.getAppInfo({}) });
	const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}) });
	const [error, setError] = useState<string | null>(null);
	const choose = useMutation({
		mutationFn: () => api.chooseBackupFolder({}),
		onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] }),
		onError: (e) => setError(String(e)),
	});
	const reveal = async (target: "dataFolder" | "backupFolder") => {
		const r = await api.revealInFinder({ target });
		setError(r.ok ? null : r.error);
	};

	return (
		<>
			<Heading hint="Backups are saved to the backup folder. iCloud Drive is a good choice.">Data</Heading>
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
					<button type="button" className="btn shrink-0" onClick={() => choose.mutate()}>
						{choose.isPending ? "Choosing…" : "Choose…"}
					</button>
				</GroupRow>
			</Group>
			{error && <ErrorText>{error}</ErrorText>}
		</>
	);
}

export function AboutSection() {
	const info = useQuery({ queryKey: ["appInfo"], queryFn: () => api.getAppInfo({}) });
	const d = info.data;
	if (!d) return null;
	return (
		<>
			<Heading>This Build</Heading>
			<Group>
				<GroupRow label="Version">
					{d.version} <span className="text-text-3">({d.channel})</span>
				</GroupRow>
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
			</Group>
		</>
	);
}
