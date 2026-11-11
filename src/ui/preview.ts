// Where the browser preview's core listens (src/preview/server.ts, dev only): calls go over
// ws://127.0.0.1:<port>, and covers and note pictures come over http on the same port. The port is
// PREVIEW_CORE_PORT (5174 unless set), passed in by Vite (vite.config.ts), so several previews can
// run side by side. Inside the app none of this is used.

declare const __PREVIEW_CORE_PORT__: number | undefined;

export const PREVIEW_CORE_PORT = typeof __PREVIEW_CORE_PORT__ === "number" ? __PREVIEW_CORE_PORT__ : 5174;
export const PREVIEW_CORE_HOST = `127.0.0.1:${PREVIEW_CORE_PORT}`;
