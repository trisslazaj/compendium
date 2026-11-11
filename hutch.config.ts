// @hutch cli=0.29.0 cottontail=0.7.3
// Scripts run through the repo-local toolchain: ./hutch run <name>
export default {
	scripts: {
		install: ["hutch", "install", "--frozen-lockfile"],
		// Dev build (dev data folder), rebuilt on change.
		dev: "hutch electrobun prepare && hutch pm exec -- vite build && hutch electrobun dev --watch",
		// Dev build with Vite hot reload for the UI.
		"dev:hmr": ["hutch", "pm", "exec", "--", "concurrently", "hutch run hmr", "hutch run start"],
		hmr: "hutch electrobun prepare && hutch pm exec -- vite --port 5173",
		start: "hutch electrobun prepare && hutch pm exec -- vite build && hutch electrobun dev",
		// Release .app in build/stable-macos-arm64/.
		build: "hutch electrobun prepare && hutch pm exec -- vite build && hutch electrobun build --env=stable",
		// The release build, zipped for sharing: artifacts/Compendium-<version>-macos-arm64.zip, with its SHA-256.
		package: "sh scripts/package.sh",
		test: ["hutch", "test"],
		// Dev-only: fill the dev library from fixtures/private/compendium.txt (or the synthetic sample).
		seed: "hutch scripts/seed-dev.ts",
		typecheck: "hutch electrobun prepare && hutch pm exec -- tsc --noEmit -p .",
		// Dev-only: the UI in a normal browser, backed by the real core with a seeded in-memory DB.
		// Ports: PREVIEW_UI_PORT (5173) and PREVIEW_CORE_PORT (5174), read by vite.config.ts and the server.
		preview: [
			"hutch", "pm", "exec", "--", "concurrently", "--names", "core,ui",
			"hutch src/preview/server.ts",
			"hutch pm exec -- vite --mode preview",
		],
	},
	electrobun: {
		version: "2.0.6",
	},
};
