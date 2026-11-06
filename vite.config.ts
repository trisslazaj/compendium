import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";
import { electrobunViteAliases } from "./.hutch/devkit/api/config/electrobun-vite";

// The strict CSP lives in src/ui/index.html. Vite's dev server needs inline scripts and its own
// websocket, and the browser preview talks to the core over ws://localhost:5174, so the policy
// is relaxed only when serving in development. Production builds keep it exactly as written.
function devCsp(): Plugin {
	return {
		name: "compendium-dev-csp",
		apply: "serve",
		transformIndexHtml(html) {
			return html
				.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
				.replace("connect-src 'self'", "connect-src 'self' ws://localhost:5173 ws://127.0.0.1:5174")
				.replace("img-src 'self'", "img-src 'self' http://127.0.0.1:5174");
		},
	};
}

export default defineConfig({
	plugins: [react(), tailwindcss(), devCsp()],
	resolve: {
		alias: electrobunViteAliases(resolve(__dirname, ".hutch/devkit")),
	},
	root: "src/ui",
	build: {
		outDir: "../../dist",
		emptyOutDir: true,
	},
	server: {
		port: 5173,
		strictPort: true,
	},
});
