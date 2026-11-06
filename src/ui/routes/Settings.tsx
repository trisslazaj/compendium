import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../rpc";
import type { KeyFieldStatus, SourceStatus } from "../../shared/rpc";

const KIND_LABELS: Record<string, string> = {
	movie: "movies",
	show: "shows",
	anime: "anime",
	manga: "manga",
	manhwa: "manhwa",
	manhua: "manhua",
	light_novel: "light novels",
	web_novel: "web novels",
	book: "books",
	comic: "comics",
	game: "games",
	album: "albums",
};

export function SettingsPage() {
	const sources = useQuery({ queryKey: ["sources"], queryFn: () => api.getSources({}) });
	const keyed = sources.data?.filter((s) => !s.keyless) ?? [];
	const keyless = sources.data?.filter((s) => s.keyless) ?? [];

	return (
		<div className="max-w-3xl px-10 py-9">
			<h1 className="text-3xl tracking-wide">Settings</h1>

			<Section title="API keys" hint="Stored in the macOS Keychain. Once saved, a key is never shown again, anywhere.">
				{sources.isLoading && <p className="text-ash">Loading…</p>}
				{sources.error && <ErrorText>{String(sources.error)}</ErrorText>}
				<div className="flex flex-col gap-3">
					{keyed.map((s) => (
						<SourceCard key={s.id} source={s} />
					))}
				</div>
			</Section>

			<Section title="No key needed">
				<ul className="flex flex-col gap-1">
					{keyless.map((s) => (
						<li key={s.id} className="flex items-baseline gap-3">
							<StatusDot on />
							<span>{s.name}</span>
							<span className="text-sm text-ash-dim">{s.covers.map((k) => KIND_LABELS[k] ?? k).join(", ")}</span>
						</li>
					))}
				</ul>
			</Section>

			<DataSection />
			<AboutSection />
		</div>
	);
}

function SourceCard({ source }: { source: SourceStatus }) {
	return (
		<div className="border border-seam bg-concrete px-5 py-4">
			<div className="flex items-baseline gap-3">
				<StatusDot on={source.enabled} />
				<span className="text-lg">{source.name}</span>
				<span className="text-sm text-ash-dim">{source.covers.map((k) => KIND_LABELS[k] ?? k).join(", ")}</span>
				{source.getKeyUrl && (
					<button
						type="button"
						className="ml-auto text-sm text-rust hover:text-rust-hot"
						onClick={() => api.openKeyPage({ sourceId: source.id })}
					>
						Get a key ↗
					</button>
				)}
			</div>
			{source.note && <p className="mt-1 text-sm text-ash">{source.note}</p>}
			<div className="mt-3 flex flex-col gap-2">
				{source.keys.map((k) => (
					<KeyField key={k.account} field={k} />
				))}
			</div>
		</div>
	);
}

function KeyField({ field }: { field: KeyFieldStatus }) {
	const qc = useQueryClient();
	const [editing, setEditing] = useState(!field.saved);
	const [value, setValue] = useState("");
	const [error, setError] = useState<string | null>(null);
	const refresh = () => qc.invalidateQueries({ queryKey: ["sources"] });

	const save = useMutation({
		mutationFn: () => api.saveKey({ account: field.account, value }),
		onSuccess: (r) => {
			if (!r.ok) return setError(r.error);
			setValue("");
			setError(null);
			setEditing(false);
			refresh();
		},
		onError: (e) => setError(String(e)),
	});
	const remove = useMutation({
		mutationFn: () => api.removeKey({ account: field.account }),
		onSuccess: () => {
			setEditing(true);
			refresh();
		},
		onError: (e) => setError(String(e)),
	});

	return (
		<div>
			<div className="flex items-center gap-3">
				<label className="w-56 shrink-0 text-sm text-ash" htmlFor={field.account}>
					{field.label}
				</label>
				{field.saved && !editing ? (
					<>
						<span className="text-sm text-bone">Saved ✓</span>
						<button type="button" className="text-sm text-ash hover:text-bone" onClick={() => setEditing(true)}>
							Replace
						</button>
						<button
							type="button"
							className="text-sm text-ash hover:text-rust-hot"
							disabled={remove.isPending}
							onClick={() => remove.mutate()}
						>
							Remove
						</button>
					</>
				) : (
					<form
						className="flex flex-1 gap-2"
						onSubmit={(e) => {
							e.preventDefault();
							if (value.trim()) save.mutate();
						}}
					>
						<input
							id={field.account}
							type="password"
							autoComplete="off"
							spellCheck={false}
							value={value}
							onChange={(e) => setValue(e.target.value)}
							placeholder="Paste key"
							className="flex-1 border border-seam bg-niche px-3 py-1.5 font-mono text-sm text-bone placeholder:text-ash-dim outline-none focus:border-steel-hi"
						/>
						<button
							type="submit"
							disabled={!value.trim() || save.isPending}
							className="border border-seam px-3 py-1.5 text-sm text-bone hover:border-rust disabled:text-ash-dim disabled:hover:border-seam"
						>
							{save.isPending ? "Saving…" : "Save"}
						</button>
						{field.saved && (
							<button type="button" className="text-sm text-ash hover:text-bone" onClick={() => setEditing(false)}>
								Cancel
							</button>
						)}
					</form>
				)}
			</div>
			{error && <ErrorText>{error}</ErrorText>}
		</div>
	);
}

function DataSection() {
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
		<Section title="Data">
			<Row label="Data folder">
				<Path>{info.data?.dataDir ?? "…"}</Path>
				<SmallButton onClick={() => reveal("dataFolder")}>Reveal in Finder</SmallButton>
			</Row>
			<Row label="Backup folder">
				<Path>{settings.data?.backupDir ?? "Not chosen yet"}</Path>
				<SmallButton onClick={() => choose.mutate()}>{choose.isPending ? "Choosing…" : "Choose…"}</SmallButton>
				{settings.data?.backupDir && <SmallButton onClick={() => reveal("backupFolder")}>Reveal</SmallButton>}
			</Row>
			<p className="mt-2 text-sm text-ash-dim">Daily backups to this folder start in M3. iCloud Drive is a good choice.</p>
			{error && <ErrorText>{error}</ErrorText>}
		</Section>
	);
}

function AboutSection() {
	const info = useQuery({ queryKey: ["appInfo"], queryFn: () => api.getAppInfo({}) });
	const d = info.data;
	return (
		<Section title="This build">
			{d && (
				<dl className="grid grid-cols-[10rem_1fr] gap-y-1 font-mono text-sm">
					<dt className="text-ash">Version</dt>
					<dd>
						{d.version} ({d.channel})
					</dd>
					<dt className="text-ash">SQLite</dt>
					<dd>{d.sqliteVersion}</dd>
					<dt className="text-ash">Schema</dt>
					<dd>v{d.schemaVersion}</dd>
					<dt className="text-ash">Database</dt>
					<dd className="break-all">{d.dbPath}</dd>
					{d.snapshot && (
						<>
							<dt className="text-ash">Last snapshot</dt>
							<dd className="break-all">{d.snapshot}</dd>
						</>
					)}
				</dl>
			)}
		</Section>
	);
}

// --- small pieces --------------------------------------------------------------

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
	return (
		<section className="mt-10">
			<h2 className="text-xs tracking-[0.3em] uppercase text-ash">{title}</h2>
			{hint && <p className="mt-1 text-sm text-ash-dim">{hint}</p>}
			<div className="mt-4">{children}</div>
		</section>
	);
}

function Row({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex items-center gap-3 py-1.5">
			<span className="w-32 shrink-0 text-sm text-ash">{label}</span>
			{children}
		</div>
	);
}

const Path = ({ children }: { children: ReactNode }) => (
	<span className="min-w-0 flex-1 truncate font-mono text-sm text-bone" title={String(children)}>
		{children}
	</span>
);

const SmallButton = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
	<button type="button" onClick={onClick} className="shrink-0 border border-seam px-2.5 py-1 text-sm text-ash hover:text-bone hover:border-steel-hi">
		{children}
	</button>
);

const StatusDot = ({ on }: { on: boolean }) => (
	<span
		aria-label={on ? "on" : "off"}
		className={`inline-block h-2 w-2 shrink-0 ${on ? "bg-rust-hot" : "border border-ash-dim"}`}
	/>
);

const ErrorText = ({ children }: { children: ReactNode }) => <p className="mt-1 text-sm text-rust-hot">{children}</p>;
