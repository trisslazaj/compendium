import type { ElectrobunConfig } from "electrobun";

export default {
	app: {
		name: "Compendium",
		identifier: "io.github.trisslazaj.compendium",
		version: "0.1.0",
	},
	build: {
		mainProcess: "bun",
		bun: {
			entrypoint: "src/bun/index.ts",
		},
		// Vite builds the UI into dist/; it's copied into the app's views.
		copy: {
			"dist/index.html": "views/mainview/index.html",
			"dist/assets": "views/mainview/assets",
		},
		watchIgnore: ["dist/**"],
		mac: {
			bundleCEF: false,
			createDmg: false,
			// The doorway icon; rebuild the set with assets/icon/build.sh.
			icons: "assets/icon/AppIcon.iconset",
		},
		linux: {
			bundleCEF: false,
		},
		win: {
			bundleCEF: false,
		},
	},
} satisfies ElectrobunConfig;
