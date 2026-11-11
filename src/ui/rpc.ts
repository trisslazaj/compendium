// The UI's only door to the main process. Inside the app it uses Electrobun's typed RPC; in the
// dev-only browser preview it talks to src/preview/server.ts over a local WebSocket instead.
import Electrobun, { Electroview, type RPCSchema } from "electrobun/view";
import type { CoreApi, CoreRequests, MenuAction, UiMessages } from "../shared/rpc";
import { PREVIEW_CORE_HOST } from "./preview";

type AppRPC = {
	bun: RPCSchema<{ requests: CoreRequests; messages: {} }>;
	webview: RPCSchema<{ requests: {}; messages: UiMessages }>;
};

type MenuListener = (action: MenuAction) => void;
const menuListeners = new Set<MenuListener>();

/** Subscribe to menu bar shortcuts (⌘K, ⌘1–⌘9, ⌘,). Returns an unsubscribe function. */
export function onMenu(listener: MenuListener): () => void {
	menuListeners.add(listener);
	return () => menuListeners.delete(listener);
}
const emitMenu = (action: MenuAction) => menuListeners.forEach((l) => l(action));

type QueueListener = (status: UiMessages["queue"]) => void;
const queueListeners = new Set<QueueListener>();

/** Subscribe to rate-limit updates for the floating rate-limit line ("Kitsu is rate-limiting · 4 lookups queued"). */
export function onQueue(listener: QueueListener): () => void {
	queueListeners.add(listener);
	return () => queueListeners.delete(listener);
}
const emitQueue = (status: UiMessages["queue"]) => queueListeners.forEach((l) => l(status));

type InvalidateListener = (keys: string[]) => void;
const invalidateListeners = new Set<InvalidateListener>();

/** Subscribe to "something changed in the background, refetch these query keys". */
export function onInvalidate(listener: InvalidateListener): () => void {
	invalidateListeners.add(listener);
	return () => invalidateListeners.delete(listener);
}
const emitInvalidate = (keys: string[]) => invalidateListeners.forEach((l) => l(keys));

// The command bar (routes/Bar.tsx) opens pages in the main window: the main process passes them on.
type NavigateListener = (to: string) => void;
const navigateListeners = new Set<NavigateListener>();

/** Subscribe to "show this page" ("/work/…"), sent when the command bar opened something. */
export function onNavigate(listener: NavigateListener): () => void {
	navigateListeners.add(listener);
	return () => navigateListeners.delete(listener);
}
const emitNavigate = (to: string) => navigateListeners.forEach((l) => l(to));

/** True inside the real app; false in the browser preview. */
export const inApp = typeof window !== "undefined" && "__electrobun" in window;

type Call = (method: string, params: unknown) => Promise<unknown>;

function electrobunTransport(): Call {
	const rpc = Electroview.defineRPC<AppRPC>({
		maxRequestTime: 5 * 60_000,
		handlers: {
			requests: {},
			messages: {
				menu: ({ action }) => emitMenu(action),
				queue: (status) => emitQueue(status),
				invalidate: ({ keys }) => emitInvalidate(keys),
				navigate: ({ to }) => emitNavigate(to),
			},
		},
	});
	new Electrobun.Electroview({ rpc });
	const request = rpc.request as unknown as Record<string, (params: unknown) => Promise<unknown>>;
	return (method, params) => request[method]!(params);
}

function previewTransport(url: string): Call {
	let seq = 0;
	const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
	const ws = new WebSocket(url);
	const ready = new Promise<void>((resolve, reject) => {
		ws.onopen = () => resolve();
		ws.onerror = () => reject(new Error(`Preview core isn't running at ${url}. Start it with ./hutch run preview.`));
	});
	ws.onmessage = (ev) => {
		const msg = JSON.parse(String(ev.data)) as {
			id?: number;
			result?: unknown;
			error?: string;
			menu?: MenuAction;
			queue?: UiMessages["queue"];
			invalidate?: UiMessages["invalidate"];
		};
		if (msg.menu) return emitMenu(msg.menu);
		if (msg.queue) return emitQueue(msg.queue);
		if (msg.invalidate) return emitInvalidate(msg.invalidate.keys);
		const p = msg.id === undefined ? undefined : pending.get(msg.id);
		if (!p) return;
		pending.delete(msg.id!);
		if (msg.error) p.reject(new Error(msg.error));
		else p.resolve(msg.result);
	};
	return async (method, params) => {
		await ready;
		const id = ++seq;
		ws.send(JSON.stringify({ id, method, params }));
		return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
	};
}

const call: Call = inApp ? electrobunTransport() : previewTransport(`ws://${PREVIEW_CORE_HOST}`);

/** Typed client: api.getSources({}) etc. Every method mirrors CoreApi in src/shared/rpc.ts. */
export const api = new Proxy({} as CoreApi, {
	get: (_target, method: string) => (params: unknown = {}) => call(method, params),
});
