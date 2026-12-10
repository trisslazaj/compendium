import { useQuery } from "@tanstack/react-query";
import { api } from "../../rpc";
import tmdbLogo from "../../assets/tmdb.svg";
import { Fold, Group, GroupRow, Heading, Path, ROW } from "./parts";

/**
 * The end of Settings: the version (with the details only a bug report needs folded under it) and
 * a credit for every data source, with what its terms ask us to say. TMDB's terms want its logo
 * beside the sentence; the logo is their approved file, unchanged.
 */
export function AboutSection() {
	const info = useQuery({ queryKey: ["appInfo"], queryFn: () => api.getAppInfo({}) });
	const sources = useQuery({ queryKey: ["sources"], queryFn: () => api.getSources({}), staleTime: 60_000 });
	const d = info.data;
	if (!d) return null;
	return (
		<>
			<Heading>About</Heading>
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
			{sources.data && (
				<>
					<h3 className="sh3 mb-2 mt-6">Data From</h3>
					<Group>
						{sources.data.map((s) => (
							<div key={s.id} className={ROW}>
								<span className="w-[110px] shrink-0 text-text-2">
									{s.id === "tmdb" ? <img src={tmdbLogo} alt="TMDB" className="h-[11px] w-auto" /> : s.name}
								</span>
								<span className="min-w-0 flex-1 text-[12px] text-text-3">{s.credit}</span>
								<button type="button" className="shrink-0 text-[12px] text-text-2 hover:text-text" onClick={() => api.openSourceSite({ sourceId: s.id })}>
									{new URL(s.site).hostname.replace(/^www\./, "")} ↗
								</button>
							</div>
						))}
					</Group>
				</>
			)}
		</>
	);
}
