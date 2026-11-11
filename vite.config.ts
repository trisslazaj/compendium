import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";
import { electrobunViteAliases } from "./.hutch/devkit/api/config/electrobun-vite";

// The browser preview's two ports: Vite serves the UI on one, the preview core (src/preview/server.ts)
// listens on the other. Defaults 5173 and 5174; set both to run several previews side by side:
//   PREVIEW_UI_PORT=5273 PREVIEW_CORE_PORT=5274 ./hutch run preview
const UI_PORT = Number(process.env.PREVIEW_UI_PORT || 5173);
const CORE_PORT = Number(process.env.PREVIEW_CORE_PORT || 5174);

// The strict CSP lives in src/ui/index.html. Vite's dev server needs inline scripts and its own
// websocket, and the browser preview talks to the core over ws://127.0.0.1:<core port> (and loads
// covers from it over http), so the policy is relaxed only when serving in development.
// Production builds keep it exactly as written.
function devCsp(): Plugin {
	return {
		name: "compendium-dev-csp",
		apply: "serve",
		transformIndexHtml(html) {
			return html
				.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
				.replace("connect-src 'self'", `connect-src 'self' ws://localhost:${UI_PORT} ws://127.0.0.1:${CORE_PORT}`)
				.replace("img-src 'self'", `img-src 'self' http://127.0.0.1:${CORE_PORT}`);
		},
	};
}

export default defineConfig({
	plugins: [react(), tailwindcss(), devCsp()],
	// The window finds the preview core here (src/ui/preview.ts).
	define: { __PREVIEW_CORE_PORT__: JSON.stringify(CORE_PORT) },
	resolve: {
		alias: electrobunViteAliases(resolve(__dirname, ".hutch/devkit")),
	},
	root: "src/ui",
	build: {
		outDir: "../../dist",
		emptyOutDir: true,
	},
	server: {
		port: UI_PORT,
		strictPort: true,
	},
});
