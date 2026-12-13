import { describe, expect, test } from "bun:test";
import { numberedChapters } from "../src/shared/contents";
import { createTmdb } from "../src/core/sources/tmdb";
import { createTvmaze } from "../src/core/sources/tvmaze";
import { createOpenlibrary } from "../src/core/sources/openlibrary";
import type { SourceContext, SourceRequest } from "../src/core/sources/types";

function adapterContext(respond: (url: string) => unknown): SourceContext {
	return {
		secret: async () => "test",
		http: {
			async json<T>(r: SourceRequest) {
				return respond(r.url) as T;
			},
			async text() {
				return "";
			},
		},
	};
}

describe("contents", () => {
	test("explicit numbering survives gaps, front matter and ordering", () => {
		expect(numberedChapters(["Part I", "Prologue", "Ch. 3 — End", "Chapter 1: Opening", "2."])).toEqual([
			{ n: 1, title: "Opening" },
			{ n: 3, title: "End" },
		]);
		expect(numberedChapters(["1. Start", "1. Another part"])).toEqual([]);
	});
	test("Open Library ignores unnumbered sections", async () => {
		const adapter = createOpenlibrary(adapterContext(() => ({ table_of_contents: [{ title: "Preface" }, { label: "1.", title: "Intro" }] })));
		expect(await adapter.contents!("OL100W", 1)).toEqual([{ n: 1, title: "Intro" }]);
	});
	test("TVmaze resolves an exact linked id and excludes other seasons and specials", async () => {
		const adapter = createTvmaze(
			adapterContext((url) =>
				url.endsWith("lookup/shows?imdb=tt123")
					? { id: 19 }
					: url.endsWith("/shows/19/episodes")
						? [
								{ season: 1, number: 1, name: "First" },
								{ season: 2, number: null, name: "Special" },
								{ season: 2, number: 1, name: "Second" },
							]
						: [],
			),
		);
		expect(await adapter.contents!("tt123", 2)).toEqual([{ n: 1, title: "Second" }]);
	});
	test("TMDB requests only the selected season and retains actual episode numbers", async () => {
		const adapter = createTmdb(
			adapterContext((url) => {
				expect(url).toEndWith("/tv/47/season/3");
				return {
					episodes: [
						{ episode_number: 4, name: "Return" },
						{ episode_number: 5, name: "TBA" },
					],
				};
			}),
		);
		expect(await adapter.contents!("tv:47", 3)).toEqual([{ n: 4, title: "Return" }]);
	});
});
