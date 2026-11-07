import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../rpc";
import type { KeyFieldStatus, Result, SourceStatus } from "../../shared/rpc";
import { KIND_LABEL } from "../lib/format";
import { Stars } from "../components/Stars";

// --- appearance --------------------------------------------------------------------------

type Theme = "dark" | "light";
const THEME_KEY = "compendium-theme";

function storedTheme(): Theme {
	try {
		return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
	} catch {
		return "dark";
	}
}

/** Dark is the default; light is the "light" class on <html> (theme.css). Native controls follow via color-scheme. */
export function applyTheme(theme: Theme, remember = true) {
	const root = document.documentElement;
	root.classList.toggle("light", theme === "light");
	root.style.colorScheme = theme;
	if (remember) {
		try {
			localStorage.setItem(THEME_KEY, theme);
		} catch {
			// Private storage can refuse; the choice then lasts until the window closes.
		}
	}
}

// The router imports this module at startup, so the remembered theme is on before the first paint
// of any page, not only once Settings opens.
if (typeof document !== "undefined") applyTheme(storedTheme(), false);

// --- the page ----------------------------------------------------------------------------

const kindList = (kinds: string[]) => kinds.map((k) => KIND_LABEL[k as keyof typeof KIND_LABEL] ?? k).join(", ");

export function SettingsPage() {
	const sources = useQuery({ queryKey: ["sources"], queryFn: () => api.getSources({}) });
	const keyed = sources.data?.filter((s) => !s.keyless) ?? [];
	const keyless = sources.data?.filter((s) => s.keyless) ?? [];

	return (
		<div className="max-w-[700px] px-9 pb-16 pt-7">
			<h1 className="serif text-[28px] font-semibold leading-tight">Settings</h1>

			<Appearance />

			<Heading hint="Stored in the macOS Keychain. Once saved, a key is never shown again, anywhere.">API Keys</Heading>
			{sources.isLoading && <p className="text-text-3">Loading…</p>}
			{sources.error && <ErrorText>{String(sources.error)}</ErrorText>}
			<div className="flex flex-col gap-3">
				{keyed.map((s) => (
					<KeyedSource key={s.id} source={s} />
				))}
			</div>

			<Heading>Sources Without Keys</Heading>
			<Group>
				{keyless.map((s) => (
					<GroupRow key={s.id} label={s.name}>
						<span className="min-w-0 flex-1 truncate text-[12px] text-text-3">{kindList(s.covers)}</span>
						<TestButton sourceId={s.id} />
					</GroupRow>
				))}
			</Group>

			<TierLabels />
			<DataSection />
			<AboutSection />
		</div>
	);
}

function Appearance() {
	const [theme, setTheme] = useState<Theme>(() => (document.documentElement.classList.contains("light") ? "light" : "dark"));
	const pick = (t: Theme) => {
		setTheme(t);
		const go = () => applyTheme(t);
		// The whole window cross-fades between themes where view transitions exist.
		const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
		if (doc.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) doc.startViewTransition(go);
		else go();
	};
	return (
		<>
			<Heading first>Appearance</Heading>
			<Group>
				<GroupRow label="Theme">
					<div className="seg">
						{(["dark", "light"] as const).map((t) => (
							<button key={t} type="button" aria-pressed={theme === t} onClick={() => pick(t)}>
								{t === "dark" ? "Dark" : "Light"}
							</button>
						))}
					</div>
				</GroupRow>
			</Group>
		</>
	);
}

function KeyedSource({ source }: { source: SourceStatus }) {
	return (
		<Group>
			<div className="flex min-h-[42px] items-center gap-2.5 px-3.5 py-2">
				<StatusDot on={source.enabled} />
				<span className="font-medium">{source.name}</span>
				<span className="min-w-0 flex-1 truncate text-[12px] text-text-3">{kindList(source.covers)}</span>
				{source.getKeyUrl && (
					<button type="button" className="shrink-0 text-[12px] text-accent hover:underline" onClick={() => api.openKeyPage({ sourceId: source.id })}>
						Get a key ↗
					</button>
				)}
			</div>
			{source.note && <p className="border-t border-line px-3.5 py-2 text-[12px] text-text-2">{source.note}</p>}
			{source.keys.map((k) => (
				<KeyField key={k.account} field={k} />
			))}
			<div className="flex min-h-[40px] items-center gap-3 border-t border-line px-3.5 py-1.5">
				<span className="min-w-0 flex-1 text-[12px] text-text-3">{source.enabled ? "On" : "Off until every key is saved"}</span>
				<TestButton sourceId={source.id} disabled={!source.enabled} />
			</div>
		</Group>
	);
}

/** Asks the source for one tiny thing and shows whether it answered (api.testSource). */
function TestButton({ sourceId, disabled }: { sourceId: string; disabled?: boolean }) {
	const [busy, setBusy] = useState(false);
	const [result, setResult] = useState<Result | null>(null);
	const run = async () => {
		setBusy(true);
		setResult(null);
		try {
			setResult(await api.testSource({ sourceId }));
		} catch (e) {
			setResult({ ok: false, error: e instanceof Error ? e.message : String(e) });
		} finally {
			setBusy(false);
		}
	};
	return (
		<span className="flex min-w-0 shrink-0 items-center gap-2.5">
			{result &&
				(result.ok ? (
					<span className="text-[12px] text-accent">✓ Works</span>
				) : (
					<span className="max-w-[260px] truncate text-[12px] text-danger" title={result.error}>
						{result.error}
					</span>
				))}
			<button type="button" className="btn" disabled={disabled || busy} onClick={run}>
				{busy ? "Testing…" : "Test"}
			</button>
		</span>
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
		<div className="border-t border-line px-3.5 py-2">
			<div className="flex min-h-[28px] items-center gap-3">
				<label className="w-[150px] shrink-0 text-text-2" htmlFor={field.account}>
					{field.label}
				</label>
				{field.saved && !editing ? (
					<>
						<span className="flex-1 text-text">Saved ✓</span>
						<button type="button" className="btn-ghost" onClick={() => setEditing(true)}>
							Replace
						</button>
						<button type="button" className="btn-ghost hover:!text-danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
							Remove
						</button>
					</>
				) : (
					<form
						className="flex min-w-0 flex-1 gap-2"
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
							className="field min-w-0 flex-1 !py-1 font-mono"
						/>
						<button type="submit" disabled={!value.trim() || save.isPending} className="btn-primary">
							{save.isPending ? "Saving…" : "Save"}
						</button>
						{field.saved && (
							<button type="button" className="btn-ghost" onClick={() => setEditing(false)}>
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

function TierLabels() {
	const meta = useQuery({ queryKey: ["libraryMeta"], queryFn: () => api.getLibraryMeta({}) });
	const tiers = [...(meta.data?.tiers ?? [])].sort((a, b) => b.rating - a.rating);
	return (
		<>
			<Heading hint="How each rating reads across the app. Editing them comes later.">Tier Labels</Heading>
			<Group>
				{tiers.map((t) => (
					<GroupRow key={t.rating} label={<span className="tracking-[0.03em] text-accent"><Stars rating={t.rating} /></span>}>
						<span className="serif text-[14px] italic text-text-2">{t.label}</span>
					</GroupRow>
				))}
			</Group>
		</>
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

function AboutSection() {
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

// --- System Settings-style pieces --------------------------------------------------------

function Heading({ children, hint, first }: { children: ReactNode; hint?: string; first?: boolean }) {
	return (
		<div className={first ? "mb-2 mt-5" : "mb-2 mt-7"}>
			<h3 className="text-[12px] font-semibold text-text-2">{children}</h3>
			{hint && <p className="mt-0.5 text-[12px] text-text-3">{hint}</p>}
		</div>
	);
}

/** A rounded box of rows with hairlines between them. Boxed groups belong only in Settings. */
function Group({ children }: { children: ReactNode }) {
	return <div className="overflow-hidden rounded-[10px] bg-fill shadow-[inset_0_0_0_0.5px_var(--color-line)]">{children}</div>;
}

function GroupRow({ label, children }: { label: ReactNode; children: ReactNode }) {
	return (
		<div className="flex min-h-[42px] items-center gap-4 border-line px-3.5 py-[7px] [&+&]:border-t">
			<span className="w-[110px] shrink-0 text-text-2">{label}</span>
			<span className="flex min-w-0 flex-1 items-center gap-2.5">{children}</span>
		</div>
	);
}

const Path = ({ children }: { children: ReactNode }) => (
	<span className="min-w-0 flex-1 truncate text-[12.5px] text-text-2 [user-select:text]" title={String(children)}>
		{children}
	</span>
);

const StatusDot = ({ on }: { on: boolean }) => (
	<span aria-label={on ? "on" : "off"} className={`inline-block h-2 w-2 shrink-0 rounded-full ${on ? "bg-accent" : "border border-text-3"}`} />
);

const ErrorText = ({ children }: { children: ReactNode }) => <p className="mt-1.5 text-[12px] text-danger">{children}</p>;
