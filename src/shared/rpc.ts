// The one list of calls the UI can make into the main process, typed on both sides.
// src/core/app.ts implements CoreApi; src/bun/index.ts registers it with Electrobun's RPC;
// src/ui/rpc.ts calls it. Plain data only: everything here must survive JSON.

import type { BoardChange, BoardView, PlanPlace } from "./board";

// --- vocabulary ------------------------------------------------------------------

/** The 12 kinds Compendium ships with. The source adapters only ever produce these. */
export type BuiltinKind =
	| "movie"
	| "show"
	| "anime"
	| "manga"
	| "manhwa"
	| "manhua"
	| "light_novel"
	| "web_novel"
	| "book"
	| "comic"
	| "game"
	| "album";

/**
 * A kind id: a built-in one, or a custom kind you added (settings key custom_kinds), like "podcast".
 * Deliberately open: whatever needs to know about a kind asks the registry in src/shared/kinds.ts,
 * which answers for any id, even one that's since been removed.
 */
export type Kind = string;

export type CoverShape = "portrait" | "square";

/** A kind you added yourself (settings key custom_kinds). Manual-only: no source searches it. */
export interface CustomKind {
	/** a-z, 0-9 and _, starting with a letter, never a built-in id. Stored in works.kind, so it never changes. */
	id: string;
	/** As menus show it: "Podcast", "Board Game". */
	name: string;
	/** "Podcasts", "Board Games". */
	plural: string;
	/** What a new work of this kind counts progress in. */
	unit: Unit;
	/** The diary verb: "Listened to", "Played". */
	verb: string;
	/** What finishing one is called in the diary. "Finished" when left out. */
	finishVerb?: string;
	coverShape: CoverShape;
}

/** Everything the app knows about one kind. Built by the registry in src/shared/kinds.ts. */
export interface KindInfo {
	id: Kind;
	/** Title Case, for menus, badges and headings: "Light Novel". */
	label: string;
	/** "Light Novels" */
	pluralLabel: string;
	/** Lowercase, for sentences: "1 light novel", "3 light novels". */
	noun: string;
	nounPlural: string;
	/** Progress in the diary: "Read Ch. 42", "Watched Ep. 3", "Listened to Track 4". */
	verb: string;
	/** Finishing one in the diary: "Finished", "Watched", "Listened". */
	finishVerb: string;
	/** A second pass, for "Start Reread" and the tag on a card: "Reread", "Rewatch", "Replay". */
	again: string;
	/** Starting a second pass in the diary: "Started a reread", "Listening again". */
	rereadPhrase: string;
	/** What a new work of this kind counts progress in. */
	unit: Unit;
	coverShape: CoverShape;
	/** The role a hand-made work's first creator starts with: author, director, developer… */
	role: string;
	builtin: boolean;
}

export type Status = "in_progress" | "caught_up" | "on_hold" | "revisit" | "hiatus" | "dropped" | "backlog" | "completed";
export type Unit = "episode" | "chapter" | "volume" | "page" | "track" | "none";
export type ReleaseStatus = "releasing" | "finished" | "hiatus" | "cancelled" | "upcoming";
/** The Library's sorts, each in its natural direction: newest touched, A to Z, best rated, newest release. */
export type Sort = "updated" | "title" | "rating" | "year";

export interface Creator {
	name: string;
	role: string;
}

export interface WorkDetails {
	chapters?: import("./contents").Part[];
	cast?: { name: string; character?: string }[];
	runtime_minutes?: number;
	network?: string;
	platforms?: string[];
	tracks?: { n: number; title: string; seconds?: number }[];
	pages?: number;
	magazine?: string;
}

export interface MediumGroup {
	id: string;
	name: string;
	kinds: Kind[];
}

export interface TierHeaderSettings {
	title: string;
	italic: string;
	showCount: boolean;
	showEngraving: boolean;
}

export const DEFAULT_TIER_HEADER: TierHeaderSettings = {
	title: "How I",
	italic: "rate things",
	showCount: true,
	showEngraving: true,
};

export interface Tier {
	rating: number;
	label: string;
}

// --- views -------------------------------------------------------------------------

export interface Progress {
	season: number | null;
	value: number | null;
	unit: Unit | null;
	text: string | null;
}

/** The series a card is drawn with, when several of its titles are together. */
export interface CardSeries {
	id: string;
	name: string;
	/** Its place in the order. */
	position: number | null;
	/** The part of the series it's in, for a long one that comes in parts: "The Farseer Trilogy". */
	set: string | null;
	/** Drawn as one pile. Off once you've taken it apart. */
	stacked: boolean;
}

/** Everything a cover card, the list view and Quick Look need. */
export interface EntryCard {
	/** Where it stands on the Backlog's board; null when it isn't on it. */
	plan?: PlanPlace | null;
	series?: CardSeries | null;
	/** The title as its source knows it. Null for something you made by hand. */
	ref?: HitRef | null;
	reasonId?: string | null;
	reason?: string | null;
	entryId: string;
	workId: string;
	kind: Kind;
	groupId: string;
	title: string;
	year: number | null;
	creator: string | null;
	thumb: string | null; // appdata:// URL, or null for a placeholder
	full: string | null; // the full-size image, for a cover drawn larger than the thumbnail (see coverSrc in Cover.tsx)
	coverColor: string | null;
	status: Status;
	progressLabel: string | null;
	rating: number | null;
	provisional: boolean;
	loved: boolean;
	needsWhy: boolean;
	rereading: boolean;
	timesCompleted: number;
	updatedAt: string;
	createdAt: string;
	finishedOn: string | null;
	totalUnits: number | null;
}

export interface WorkView {
	id: string;
	kind: Kind;
	title: string;
	altTitles: string[];
	year: number | null;
	releaseDate: string | null;
	releaseStatus: ReleaseStatus | null;
	creators: Creator[];
	genres: string[];
	tags: string[];
	synopsis: string | null;
	country: string | null;
	totalUnits: number | null;
	unit: Unit;
	seasonEpisodes: number[] | null;
	details: WorkDetails;
	cover: { thumb: string | null; full: string | null };
	coverColor: string | null;
	source: string;
	sourceUrl: string | null;
	editable: boolean; // manual works: every field; sourced works: per-field overrides (M2)
	createdAt: string;
	updatedAt: string;
}

export interface EntryView {
	id: string;
	workId: string;
	status: Status;
	progress: Progress;
	progressLabel: string | null;
	rating: number | null;
	provisional: boolean;
	loved: boolean;
	why: string | null;
	note: string | null;
	owned: boolean;
	startedOn: string | null;
	finishedOn: string | null;
	timesCompleted: number;
	statusChangedAt: string;
	createdAt: string;
	updatedAt: string;
}

export interface HistoryEvent {
	id: string;
	type: string;
	from: unknown;
	to: unknown;
	at: string;
	origin: string;
}

export interface TierCard extends EntryCard {
	ratedAt: string | null;
	why: string | null;
	/** What you wrote about it: the "why" of a five-star rating, else your note; null when you wrote neither. */
	said: string | null;
}

/** A rating you changed: the work as it stands now, and what you'd given it before. */
export interface TierChange {
	card: EntryCard;
	from: number;
	to: number;
}

export interface TierGroup {
	id: string;
	name: string;
	cards: TierCard[];
}

export interface TierSection {
	rating: number;
	label: string;
	groups: TierGroup[];
}

// --- inputs ------------------------------------------------------------------------

export interface EntryPatch {
	status?: Status;
	progress?: Partial<Progress> | null;
	rating?: number | null;
	provisional?: boolean;
	loved?: boolean;
	why?: string | null;
	note?: string | null;
	owned?: boolean;
	startedOn?: string | null;
	finishedOn?: string | null;
}

export interface WorkInput {
	title: string;
	kind: Kind;
	altTitles?: string[];
	releaseDate?: string | null; // YYYY, YYYY-MM or YYYY-MM-DD
	releaseStatus?: ReleaseStatus | null;
	creators?: Creator[];
	unit?: Unit | null;
	totalUnits?: number | null;
	seasonEpisodes?: number[] | null;
	synopsis?: string | null;
	genres?: string[];
	details?: WorkDetails;
}

export type CoverInput = { path: string } | { url: string };

// --- sources, search and browse (M2+) ---------------------------------------------

export type SourceId =
	| "kitsu"
	| "tvmaze"
	| "tmdb"
	| "igdb"
	| "hardcover"
	| "openlibrary"
	| "mangaupdates"
	| "musicbrainz"
	| "lastfm"
	| "manual";

/** A title from a source, before (or regardless of) being in your library. */
export interface CatalogHit {
	source: SourceId;
	sourceId: string;
	kind: BuiltinKind;
	/** "heuristic" when the kind was guessed (e.g. MangaUpdates "Novel" → light or web novel). */
	kindFrom: "source" | "heuristic";
	title: string;
	altTitles: string[];
	year: number | null;
	/** Remote cover URLs. The UI never loads these directly: it asks cacheImage() for a local copy. */
	coverUrl: string | null;
	thumbUrl: string | null;
	creators: Creator[];
	/** One short line for cards and rows: "TV series · 2008", "12 volumes", "Album". */
	subtitle: string | null;
	/** Filled in by the core: is this already in your library? */
	inLibrary: { workId: string; entryId: string | null } | null;
}

export interface HitRef {
	source: SourceId;
	sourceId: string;
	kind: BuiltinKind;
}

export type BrowseSort = "trending" | "popular" | "top_rated" | "new";

export interface BrowseQuery {
	group: string; // medium group id from medium_groups
	sort: BrowseSort;
	genre?: string | null;
	yearFrom?: number | null;
	yearTo?: number | null;
	/** Music only: a Last.fm tag such as "hip-hop". */
	tag?: string | null;
	/** Opaque; from the previous page's response. */
	cursor?: string | null;
}

export interface BrowseOptions {
	group: string;
	/** Sources that can browse this group right now. Empty when every one needs a key you haven't added. */
	sources: { id: SourceId; name: string }[];
	sorts: BrowseSort[];
	genres: string[];
	/** Keyed sources that would add browsing here, for the "add a key in Settings" hint. */
	missingKeys: { id: SourceId; name: string }[];
	note: string | null;
}

export interface SearchPlanItem {
	source: SourceId;
	name: string;
	kinds: BuiltinKind[];
}

// --- home, stats, import, backup ---------------------------------------------------

export interface DiaryLine {
	entryId: string;
	workId: string;
	title: string;
	kind: Kind;
	thumb: string | null;
	coverColor: string | null;
	/** Everything that happened that day, in order: "Read 2 chapters, up to Ch. 42 · Loved · Rated ~★★★★½" */
	text: string;
	/** The same day, short enough for a cover card: what mattered most. "Rated ~★★★★½", "Finished · ★★★★½" */
	short: string;
}

export interface DiaryDay {
	day: string; // YYYY-MM-DD local
	label: string; // "Today", "Yesterday", "Tue 4 Nov"
	lines: DiaryLine[];
}

/** A card on Home's Lately shelf: the entry as it is now (cover, pills), and what you did with it that day. */
export interface LatelyCard extends EntryCard {
	/** The day in a few words: "Finished · ★★★★½" */
	short: string;
	/** The whole day, as the Diary says it (the card's tooltip). */
	text: string;
}

/**
 * What the banner at the top of Home needs beyond the first Continue card: exactly where you are
 * (for the progress line and the button that logs the next step) and a little about the work.
 */
export interface HomeBanner {
	/** The first Continue card's entry. */
	entryId: string;
	progress: Progress;
	/** What the work counts progress in: its own unit, else its kind's ("none": it doesn't count). */
	unit: Unit;
	seasonEpisodes: number[] | null;
	synopsis: string | null;
}

export interface HomeView {
	/** No entries at all: Home shows the welcome instead. */
	empty: boolean;
	continue: EntryCard[]; // in progress, most recently updated first: the banner's, then at most seven
	/** How many are in progress in all. */
	inProgress: number;
	/** The first Continue card's details, for the banner; null when nothing is in progress. */
	banner: HomeBanner | null;
	lately: LatelyCard[]; // the last three works you did something with, neither in progress nor in the backlog
	/** The Diary has any days at all, so a quiet month still shows Lately's heading, which links to it. */
	hasDiary: boolean;
	upNext: EntryCard[]; // three from the board: what you could start, then what's closest behind
	/** The rating of everything finished (null: not rated), first to latest: the hills behind the page are drawn from it. */
	finished: (number | null)[];
}

// --- the picture behind Home (src/core/backdrop.ts) ---

/** The horizon, the cover of what you're on, or a picture of your own. */
export type BackdropChoice = "horizon" | "cover" | "picture";

export interface Backdrop {
	show: BackdropChoice;
	/** Your picture's appdata:// URL (pass it through previewSrc like a cover), kept while something else is showing. Null until you choose one. */
	picture: string | null;
}

// --- the full diary (src/core/home.ts, getDiary) ---

/** One page of the Diary: whole days, newest first (a day is never split across pages). */
export interface DiaryPage {
	days: DiaryDay[];
	/** Pass back as `before` for the days before these; null when there's nothing older. */
	next: string | null;
}

// --- Stats (src/core/stats.ts, statsSections.ts, statsOdds.ts) ---

export interface StatsMonth {
	month: string; // YYYY-MM, or YYYY for the "Sometime in 2019" row
	label: string; // "November"
	cards: EntryCard[];
}

/** A part of Stats about the whole library: Highest Rated, Ratings, and the lists of the grid. */
export type StatsSectionId = "top" | "ratings" | "creators" | "genres" | "decades" | "countries";

/** One bar of the rating spread: how many entries have this rating (2–10, half-stars × 2). */
export interface StatsSpreadBar {
	rating: number;
	n: number;
	/** Your tier label for the rating ("excellent at what it's trying to be"). */
	label: string;
	/** Inside the narrowest run of ratings that holds most of them (one to three bars). */
	common: boolean;
}

export interface StatsSection {
	id: StatsSectionId;
	/** "top" and "ratings": the section as one number and what it counts, "15" + "with five stars", "4.0" + "average of 134 ratings". */
	figure: { value: string; label: string } | null;
	/** "ratings" only, with ten or more ratings: one bar per rating from ★ to ★★★★★. */
	spread: StatsSpreadBar[] | null;
	/** "top" only: the Highest Rated shelf, everything at your top rating filled up with four stars and more. */
	cards: EntryCard[];
	/**
	 * The section as a short list of counts, at most six rows: creators, genres, decades (newest
	 * first), countries. A longer list ends in one row for the rest ("Earlier", "Elsewhere"), except
	 * where a work can be in several rows (creators, genres). Empty when it isn't a list.
	 */
	list: StatsCount[];
}

/** One row of a section's list: "Movies" 56. */
export interface StatsCount {
	key: string;
	label: string;
	n: number;
}

/** One row of Odds and Ends: "Longest wait" "Home Alone" "31 years". */
export interface StatsFact {
	key: string;
	label: string;
	value: string;
	/** A few quieter words after the value, or null. */
	detail: string | null;
}

/** One year of the chart on Stats: what you finished in it, for its bar and the note that shows when you point at the bar. */
export interface StatsYear {
	year: number;
	/** Dated finishes in the year; 0 for a year between two others with nothing in it. */
	n: number;
	/** Those finishes by kind, largest first. */
	kinds: { kind: Kind; n: number }[];
	/** The genres most of them share, at most three, largest first. */
	genres: string[];
	/** The average of the ones you rated, "4.2", or null when you rated none. */
	average: string | null;
	/** How many of them have five stars. */
	fives: number;
}

export interface StatsView {
	/** Nothing in the library at all. */
	empty: boolean;
	/** How many things are only waiting in the backlog: nothing else on the page counts them. */
	backlog: number;
	/** Where what you've spent time on stands, the empty ones left out. In progress includes caught up and on hiatus; on hold includes "revisit". */
	standing: { key: "completed" | "in_progress" | "on_hold" | "dropped"; n: number }[];
	/** Dated finishes per year, oldest first, every year from the first to the last: the bars of Finished by Year. */
	yearCounts: StatsYear[];
	/** Odds and Ends: facts nothing else on the page says, in the order of preference (src/core/statsOdds.ts). The backlog isn't counted. */
	odds: StatsFact[];
	/** All time, needing no dates: the sections with enough to go on, found by id. */
	sections: StatsSection[];
	/** Provisional ratings in the library; the page offers to count them only when there are any. */
	provisional: number;

	/** By year: the chosen year, or null when nothing finished has a date. */
	year: number | null;
	years: number[]; // years with a dated finish, newest first
	months: StatsMonth[]; // newest first; empty months included (the page puts them all on one shelf)
	undated: number; // completed entries with no finish date (the same rule as Roughly when?)
	/** "128 finished things have no date, so the year is incomplete."; null when none are undated. */
	undatedLine: string | null;
}

export type ImportOrigin = "compendium" | "letterboxd" | "backloggd";

export interface ImportSessionView {
	id: string;
	origin: ImportOrigin;
	createdAt: string;
	committedAt: string | null;
	total: number;
	autoMatched: number;
	needsReview: number;
	resolved: number;
	skipped: number;
	/** Matching runs in the background; poll getImportSession while this is true. */
	matching: boolean;
	matchedSoFar: number;
}

export interface ImportItemView {
	id: string;
	lineNo: number;
	raw: string;
	title: string;
	kind: Kind;
	status: Status;
	rating: number | null;
	progressLabel: string | null;
	note: string | null;
	warnings: string[];
	state: "auto_matched" | "needs_review" | "resolved" | "skipped";
	candidates: CatalogHit[];
	/** What will be committed: a chosen hit, a hand-made work, or nothing. */
	choice: { hit: HitRef } | { manual: true } | { skip: true } | null;
	alreadyInLibrary: { workId: string } | null;
	/** Already written to the library by an earlier commit of this session. */
	committed: boolean;
}

/** An item on the Review screen: an import line Compendium wasn't sure about, from any import. */
export interface ReviewItemView extends ImportItemView {
	sessionId: string;
	origin: ImportOrigin;
	/** Sources are being searched for it right now (a re-match or an import still matching). */
	searching: boolean;
}

export type ImportChoice = { hit: HitRef } | { manual: true } | { skip: true };

export interface BackupInfo {
	path: string;
	at: string;
	bytes: number;
}

export interface AppInfo {
	name: string;
	version: string;
	channel: string;
	dataDir: string;
	dbPath: string;
	sqliteVersion: string;
	schemaVersion: number;
	/** Snapshot taken before this launch's migrations, if any. */
	snapshot: string | null;
}

export interface KeyFieldStatus {
	account: string;
	label: string;
	saved: boolean;
}

export interface SourceStatus {
	id: string;
	name: string;
	covers: string[];
	keyless: boolean;
	/** Keyless, or every key saved. */
	enabled: boolean;
	keys: KeyFieldStatus[];
	getKeyUrl?: string;
	note?: string;
	/** The source's home page (About links to it). */
	site: string;
	/** What its terms ask the app to say, if anything. */
	credit?: string;
}

export interface SettingsView {
	backupDir: string | null;
	theme: "dark" | "light";
}

// --- settings editors, presets and key needs (src/core/settings.ts, presets.ts, keyNeeds.ts) ---

/** A named starting point (src/core/presets.ts). Applying it overwrites exactly these three settings. */
export interface Preset {
	id: string;
	name: string;
	/** One line, for the chooser. */
	description: string;
	values: { tiers: Tier[]; medium_groups: MediumGroup[]; aliases: Record<string, string> };
}

/** One import abbreviation: "JJK" expands to "Jujutsu Kaisen" before searching. */
export interface AliasRow {
	short: string;
	full: string;
}

/** A built-in kind only keyed sources can search (movies: TMDB). */
export interface KeyNeed {
	kind: BuiltinKind;
	sources: { id: string; name: string }[];
	/** None of those sources has its key saved, so a search for this kind finds nothing. */
	missing: boolean;
}

export type Result = { ok: true } | { ok: false; error: string };

export interface LibraryQuery {
	status: Status | "all";
	group?: string | null;
	kind?: Kind | null;
	q?: string;
	sort: Sort;
	/** The sort's other direction. Works with nothing to sort by (unrated, no year) stay last either way. */
	reverse?: boolean;
}

// --- work relations: series, links, link suggestions, "more from" ------------------------
// What the work page shows around a work. Queries live in src/core/relations.ts.

/** adaptation_of: same story, another format. sequel_of: comes after. Both read "from_work is <relation> to_work". */
export type Relation = "adaptation_of" | "sequel_of";

/** Another work shown on a work page (a series member, a linked work, "more from"), with your entry if it has one. */
export interface RelatedWork {
	workId: string;
	kind: Kind;
	title: string;
	year: number | null;
	creator: string | null;
	thumb: string | null; // appdata:// URL, or null for a placeholder
	coverColor: string | null;
	/** Null when the work is stored but not in your library. */
	status: Status | null;
	rating: number | null;
	provisional: boolean;
}

export interface SeriesView {
	id: string;
	name: string;
	/** Made by you (no source), so it can be edited here. */
	mine: boolean;
	/** Reading order, the work itself included. Positions can be fractional (1.5) or missing. */
	members: (RelatedWork & { position: number | null })[];
}

export interface WorkLinkView {
	relation: Relation;
	/** "out": this work is the adaptation / sequel of `work`. "in": `work` is the adaptation / sequel of this one. */
	direction: "out" | "in";
	work: RelatedWork;
}

/** Identifies one link_suggestions row: what confirm and dismiss send back. */
export interface SuggestionKey {
	workId: string;
	relation: Relation;
	source: string;
	sourceId: string;
}

export interface LinkSuggestionView {
	relation: Relation;
	/** The suggested title as a hit, so the catalogue page can preview it. The kind is a best guess until it's fetched. */
	target: HitRef;
	title: string | null;
	/** The target, when it's already stored (in your library or not). */
	known: RelatedWork | null;
}

export interface MoreFromView {
	creator: string;
	works: RelatedWork[];
}

export interface WorkRelations {
	series: SeriesView[];
	moreFrom: MoreFromView[];
	links: WorkLinkView[];
	suggestions: LinkSuggestionView[];
}

/** A title in the list a series opens as in Search or Add. */
export interface SeriesPickTitle extends CatalogHit {
	/** The smaller series it's in within this one. */
	set: string | null;
	/** Your entry's status, when you have it. */
	status: Status | null;
}

export interface SeriesPick {
	name: string;
	titles: SeriesPickTitle[];
}

/** Changes to the piles in Saved. `into` null makes a new one. `undo` is what an earlier change answered. */
export type StackChange =
	| { action: "stack"; workIds: string[]; into: string | null }
	| { action: "rename"; seriesId: string; name: string }
	| { action: "apart"; seriesId: string }
	/** One pile for each part of the series instead. */
	| { action: "sets"; seriesId: string }
	| { action: "leave"; seriesId: string; workId: string }
	| { action: "undo"; undo: string };

export interface SeriesSummary {
	id: string;
	name: string;
	mine: boolean;
	size: number;
}

// --- commands in the ⌘K bar: "read tbate 250" (src/shared/command.ts, src/core/command.ts) ------

/**
 * What a command does: log progress (read, watched, played…), finish, start, rate, ♥, set a status,
 * open, take it out of the library, or keep a note in the Commonplace.
 */
export type CommandAction =
	"log" | "finish" | "start" | "rate" | "love" | "unlove" | "add" | "queue" | "save" | "hold" | "drop" | "caught" | "open" | "delete" | "note";

/** A source hit the bar can add: its ref, and its titles to match the typed words against. */
export interface CommandHit extends HitRef {
	title: string;
	altTitles?: string[];
}

/** The row you picked under the bar, when it isn't the best match: a library entry or a source hit. */
export type CommandPick = { entryId: string } | { hit: CommandHit };

export interface CommandRequest {
	/** Everything in the bar, kind prefix included. */
	text: string;
	/** The kinds to look in (null: all). A prefix in the text beats it. */
	kinds: Kind[] | null;
	pick?: CommandPick | null;
	/**
	 * Where the title ends in `text`, when the bar has already settled it (its title chip): the words
	 * before are the title, the words after are the arguments, whatever they look like.
	 */
	titleEnd?: number | null;
	/**
	 * The bar's note, once its `note` chip is settled: it's planned from this, never from `text`
	 * (which is then just the word, "note"). Without it, "note …" in `text` is a note with no works.
	 */
	note?: CommandNote | null;
}

/** A note as the bar holds it: free words, the works attached, and whether a picture comes with it. */
export interface CommandNote {
	/** Exactly as typed or pasted, line breaks and all. */
	body: string;
	/** The works attached with @ (or the page the bar was opened on), in order. */
	workIds: string[];
	/** A picture is attached. Its bytes go only with runCommand (`image`), never with each plan. */
	picture: boolean;
	/** The letters after an @ being typed: the plan's `candidates` are the library titles it could mean. */
	mention?: string | null;
}

/**
 * One change in a command's effect, for the bar's effect line: "In Progress → Completed" is
 * { from, to }, "finished Mar 2019" is { text: "finished", to: "Mar 2019" }. `to` is the new value.
 */
export interface CommandChange {
	text?: string;
	from?: string;
	to?: string;
}

/** What ↩ does, in parts: the same words as the plan's `preview`, split so the bar can set them. */
export interface CommandEffect {
	title: string;
	/** The kind's label, when two entries share the title. */
	kind: string | null;
	changes: CommandChange[];
	/** It takes something out of your library: the line is a warning. */
	danger: boolean;
}

export interface CommandPlan {
	/** The text this plan is for, so the window can tell an answer that's out of date. */
	text: string;
	action: CommandAction;
	/** Library matches for the title, best first: the rows under the bar. */
	candidates: EntryCard[];
	/** Nothing in the library matches and the action can add: search the sources for this, then plan again with a hit. */
	search: { query: string; kinds: Kind[] | null } | null;
	/** The entry or hit ↩ acts on; null when there's none yet. */
	target: { entryId: string; workId: string } | { hit: HitRef } | null;
	/** Exactly what ↩ records, in one line: "Dune · In Progress → Completed · ★★★★½ · finished 2019". Null when it can't run. */
	preview: string | null;
	/** The preview in parts, for the effect line. Null exactly when `preview` is. */
	effect: CommandEffect | null;
	/** Where the title it read ends in `text` (the words after are arguments); null before there's a title. */
	titleEnd: number | null;
	/** For logging: how the next unit is typed and what it is ({ text: "250", label: "Ch. 250" }). */
	next: { text: string; label: string } | null;
	/** Why ↩ can't run yet, in plain words: what to type next, or what's wrong ("That's in the future."). */
	problem: string | null;
	/** Tab's completion: the whole text after accepting it, and the grey text shown after what was typed. */
	ghost: { accept: string; hint: string } | null;
}

/** ↩: the request again, the preview it showed, and for a note with a picture, the picture itself. */
export interface CommandRunRequest extends CommandRequest {
	expect: string;
	/** The note's picture (`note.picture`), as createClip takes it. Sent once, with the run. */
	image?: ClipImageInput | null;
}

export type CommandRun =
	/** `undo` is the token undoCommand takes (null: nothing to undo, e.g. open); `open` is a work to show. */
	| { ok: true; message: string; undo: string | null; open: string | null }
	| { ok: false; error: string };

// --- the system-wide command bar (src/bun/globalBar.ts, src/shared/shortcut.ts) -----------------
// A small floating window with only the palette, opened by a shortcut from any app. Off by default.

export type ShortcutModifier = "control" | "option" | "shift" | "command";

/** A system-wide shortcut: modifiers and one key ("K", "7" or "Space"). */
export interface Shortcut {
	modifiers: ShortcutModifier[];
	key: string;
}

/** Settings key global_bar. */
export interface GlobalBarSetting {
	enabled: boolean;
	shortcut: Shortcut;
}

export interface GlobalBarView extends GlobalBarSetting {
	/** False where there's no system-wide bar at all: the browser preview. */
	available: boolean;
	/** Why the shortcut isn't working right now (it couldn't be set up at launch); null when it is, or it's off. */
	error: string | null;
	/** Whether macOS lets Compendium see keys pressed in other apps (Privacy & Security › Accessibility). Null: can't tell. */
	trusted: boolean | null;
}

// --- clips (commonplace) ------------------------------------------------------------------------
// The Commonplace: anything worth keeping (a quote, a thought, a pasted image, a link), attached to
// no work, one or several. The app calls each one a note; the code calls it a clip, because
// entries.note (a one-line remark on an entry) already exists. Logic: src/core/clips.ts.

/**
 * Where a wall item comes from. "clip" is a note you made in the Commonplace. The other two are read
 * live from your entries, never copied: an entry's note, and its "what it changed". They're read-only
 * here (edited on the work page), and always have exactly one work: the entry's.
 */
export type ClipSource = "clip" | "entry_note" | "entry_why";

/** A work a clip is attached to, as a note shows it. */
export interface ClipWork {
	workId: string;
	title: string;
	kind: Kind;
	thumb: string | null; // appdata:// URL, or null for a placeholder (see previewSrc in Cover.tsx)
	coverColor: string | null;
	/** Where you were in the work when the note was attached to it: "Ch. 249", "S2 E4". Null when unknown, and always for entry notes. */
	positionText: string | null;
}

/**
 * A note another note is related to, as a chip or a row shows it. Relations have no direction: if A
 * lists B, B lists A.
 */
export interface ClipRelated {
	/** The other note's id, as ClipView.id. */
	id: string;
	source: ClipSource;
	/** Its first words on one line, shortened; empty for a picture-only note. */
	excerpt: string;
	/** Its picture's appdata:// URL, or null. */
	image: string | null;
	/** The first work it's attached to, to tell notes apart; null when it has none. */
	workTitle: string | null;
}

export interface ClipView {
	/** A clip's own id; for entry items "entry_note:<entryId>" or "entry_why:<entryId>". Unique on the wall. */
	id: string;
	source: ClipSource;
	/** Plain text. URLs in it are plain text too: there are no link previews. Empty for a picture-only note. */
	body: string;
	/** An appdata:// URL (pass it through previewSrc like a cover) and the picture's size in pixels, as shown. */
	image: { url: string; width: number; height: number } | null;
	/** In the order they were attached. Entry items have exactly one. */
	works: ClipWork[];
	/** The entry behind an entry_note or entry_why item; null for a clip. */
	entryId: string | null;
	/** The notes this one is related to, in the order you related them. Only ones still on the wall. */
	related: ClipRelated[];
	/** For entry items both are the time of the entry's latest note or why change (else the entry's updated_at). */
	createdAt: string;
	updatedAt: string;
}

/** One page of the wall, newest first. */
export interface ClipPage {
	items: ClipView[];
	/** Pass back as `before` for the next page; null when there's nothing older. */
	next: string | null;
}

/**
 * A picture for a note: its bytes as base64, or a data: URL (what FileReader.readAsDataURL gives).
 * PNG, JPEG, WebP or GIF, at most 15 MB; the type is read from the bytes, never from a name.
 */
export interface ClipImageInput {
	data: string;
}

export interface ClipInput {
	body: string;
	image?: ClipImageInput | null;
	/** The works to attach it to, in order. May be empty. */
	workIds: string[];
	/** Notes to relate it to (ClipView.id of each). Optional: a note can stand on its own. */
	relatedIds?: string[];
}

export interface ClipPatch {
	id: string;
	body?: string;
	/** The whole new list. Works already attached keep where you were when they were attached. */
	workIds?: string[];
	/** A new picture in place of the old one. */
	image?: ClipImageInput | null;
	removeImage?: boolean;
	/** The whole new list of related notes. Leave it out to keep them as they are. */
	relatedIds?: string[];
}

/**
 * The Commonplace's map: every note on the wall (newest first, not paged) and every relation between
 * two of them, each pair once. The window lays it out (src/ui/components/clips/map/).
 */
export interface ClipMap {
	/** Explicit source, destination pairs. Old associations stay undirected. */
	trails?: [string, string][];
	reasonIds?: string[];
	notes: ClipView[];
	relations: [string, string][];
}

export type ClipResult = { ok: true; clip: ClipView } | { ok: false; error: string };

export type IntentChange =
	| { action: "plan"; workId: string; on: boolean }
	| { action: "reason"; workId: string; body: string }
	| { action: "lead"; from: string; workId: string; body: string }
	| { action: "reply"; from: string; body: string; workId?: string };

export interface CoreApi {
	/** `undo` puts the board back as it was (changeBoard takes it). */
	changeIntent(p: IntentChange): Promise<{ ok: true; noteId?: string; undo?: BoardChange } | { ok: false; error: string }>;
	// the Backlog's board (src/core/board.ts)
	getBoard(p: Record<string, never>): Promise<BoardView>;
	changeBoard(p: BoardChange): Promise<Result>;
	// app and settings (M0)
	getAppInfo(p: Record<string, never>): Promise<AppInfo>;
	getSources(p: Record<string, never>): Promise<SourceStatus[]>;
	/** Saves an API key to the Keychain. The key is never sent back to the UI. */
	saveKey(p: { account: string; value: string }): Promise<Result>;
	removeKey(p: { account: string }): Promise<Result>;
	getSettings(p: Record<string, never>): Promise<SettingsView>;
	/** Opens the system folder picker and stores the choice as the backup folder. */
	chooseBackupFolder(p: Record<string, never>): Promise<{ backupDir: string | null }>;
	revealInFinder(p: { target: "dataFolder" | "backupFolder" }): Promise<Result>;
	/** Opens a source's "get an API key" page in the default browser. */
	openKeyPage(p: { sourceId: string }): Promise<Result>;
	/** Opens a source's home page (Settings → About). Only URLs from the source catalog, never one from the UI. */
	openSourceSite(p: { sourceId: string }): Promise<Result>;
	/** Opens the work's page on its source (TVmaze, Kitsu…) in the default browser. Only the stored URL, never one from the UI. */
	openSourcePage(p: { workId: string }): Promise<Result>;

	// kinds
	/** Every kind (built-in, then custom) with its registry info; your custom kinds as stored; how many library works use each kind. */
	listKinds(p: Record<string, never>): Promise<{ kinds: KindInfo[]; custom: CustomKind[]; works: Record<Kind, number> }>;
	/** Replaces the custom kinds list. Refuses to remove a kind that works in your library still use. */
	saveCustomKinds(p: { kinds: CustomKind[] }): Promise<Result>;

	// settings editors and presets. Tiers, groups and prefixes are read through getLibraryMeta.
	/** The presets, the one applied last (null if none yet), and whether Home should offer them (a new, empty library). */
	getPresets(p: Record<string, never>): Promise<{ presets: Preset[]; chosen: string | null; offer: boolean }>;
	/** Overwrites tier labels, medium groups and aliases with the preset's. Your custom kinds keep their groups. */
	applyPreset(p: { presetId: string }): Promise<Result>;
	/** All nine tier labels, one per rating from 2 to 10. */
	getTierHeader(p: Record<string, never>): Promise<TierHeaderSettings>;
	saveTierHeader(p: TierHeaderSettings): Promise<Result>;
	saveTiers(p: { tiers: Tier[] }): Promise<Result>;
	/** The whole medium_groups list, in order. Never includes the trailing "Other" group. A kind may be in one group at most. */
	saveMediumGroups(p: { groups: MediumGroup[] }): Promise<Result>;
	getAliases(p: Record<string, never>): Promise<AliasRow[]>;
	/** The whole list, in order. Abbreviations must be unique. */
	saveAliases(p: { aliases: AliasRow[] }): Promise<Result>;
	/** Every prefix (1 to 3 letters) and its kind. A prefix can mean only one kind. */
	savePalettePrefixes(p: { prefixes: { prefix: string; kind: Kind }[] }): Promise<Result>;
	/** Kinds no keyless source searches, and whether their key is still missing. */
	keyNeeds(p: Record<string, never>): Promise<KeyNeed[]>;

	// library (M1)
	/**
	 * Medium groups (with a trailing "Other" group for kinds no group lists), tier labels, every kind
	 * with its registry info, and the palette's kind prefixes ("mg" → manga).
	 */
	getLibraryMeta(p: Record<string, never>): Promise<{ groups: MediumGroup[]; tiers: Tier[]; kinds: KindInfo[]; prefixes: Record<string, Kind> }>;
	listLibrary(p: LibraryQuery): Promise<{ cards: EntryCard[]; counts: Record<Status | "all", number> }>;
	getWork(p: { workId: string }): Promise<{ work: WorkView; entry: EntryView | null; history: HistoryEvent[] } | null>;
	addManual(p: {
		work: WorkInput;
		status: Status;
		cover?: CoverInput;
	}): Promise<{ ok: true; workId: string; coverError?: string } | { ok: false; error: string }>;
	updateWork(p: { workId: string; patch: Partial<WorkInput>; cover?: CoverInput | { remove: true } }): Promise<Result>;
	updateEntry(p: { entryId: string; patch: EntryPatch }): Promise<{ ok: true; entry: EntryView; confirmRating?: boolean } | { ok: false; error: string }>;
	bumpProgress(p: { entryId: string; delta: 1 | 0.5 }): Promise<{ ok: true; entry: EntryView; reachedEnd: boolean } | { ok: false; error: string }>;
	startReread(p: { entryId: string }): Promise<{ ok: true; entry: EntryView } | { ok: false; error: string }>;
	deleteEntry(p: { entryId: string }): Promise<Result>;
	tiers(p: { lovedOnly: boolean }): Promise<{ tiers: TierSection[]; unrated: TierGroup[]; changes: TierChange[] }>;
	/** Opens the system file picker for a cover image. */
	pickImageFile(p: Record<string, never>): Promise<{ path: string | null }>;
	// home (M1+)
	getContents(p: { workId: string; season: number }): Promise<import("./contents").Part[]>;
	getHome(p: Record<string, never>): Promise<HomeView>;
	getBackdrop(p: Record<string, never>): Promise<Backdrop>;
	setBackdrop(p: { show: BackdropChoice }): Promise<Result>;
	/** Opens the system file picker, keeps a copy of the picture and shows it. Closing the picker changes nothing. */
	pickBackdrop(p: Record<string, never>): Promise<Result>;

	// sources, search and browse (M2, M6)
	/** Which sources a search for this scope fans out to. */
	searchPlan(p: { scope: Kind[] | "all" }): Promise<SearchPlanItem[]>;
	/** Instant local search over your library (titles, alt titles, creators). */
	searchLibrary(p: { q: string }): Promise<EntryCard[]>;
	searchSource(p: { source: SourceId; q: string; kinds: Kind[]; requestId: string }): Promise<{ hits: CatalogHit[]; error: string | null }>;
	/** Aborts a search or browse request and drops its queued work. */
	cancel(p: { requestId: string }): Promise<Result>;
	/** Downloads a remote cover into the image cache and returns an appdata:// URL (null if it can't). */
	cacheImage(p: { url: string }): Promise<{ src: string | null }>;
	/** Full details for a hit, as a WorkView, without adding it. */
	previewHit(p: HitRef): Promise<{ work: WorkView; inLibrary: { workId: string } | null } | { error: string }>;
	addFromHit(p: HitRef & { status: Status; rating?: number | null }): Promise<{ ok: true; workId: string; entryId: string } | { ok: false; error: string }>;
	/** How many titles are in each hit's series, by "source:id". 0 is none; one whose source didn't answer is left out. */
	seriesCounts(p: { hits: HitRef[]; requestId: string }): Promise<Record<string, number>>;
	/** Everything in a hit's series, in order. */
	openSeries(p: HitRef): Promise<{ ok: true; series: SeriesPick } | { ok: false; error: string }>;
	/** Adds some of a hit's series to the Backlog. Answers the entries it made, and how many it couldn't. */
	addFromSeries(p: { of: HitRef; sourceIds: string[] }): Promise<{ ok: true; entryIds: string[]; failed: number } | { ok: false; error: string }>;
	/** Points a work (usually hand-made) at a source title: metadata and cover come from it, your entry stays. */
	rematchWork(p: { workId: string } & HitRef): Promise<Result>;
	browseOptions(p: { group: string }): Promise<BrowseOptions>;
	browse(p: BrowseQuery & { requestId: string }): Promise<{ hits: CatalogHit[]; cursor: string | null; error: string | null }>;
	/** The Settings "Test" button. */
	testSource(p: { sourceId: string }): Promise<Result>;

	// work relations: series, links, link suggestions, "more from" (src/core/relations.ts)
	/** Everything the work page shows around a work: its series, more from its creators, confirmed links both ways, the source's suggestions. */
	getWorkRelations(p: { workId: string }): Promise<WorkRelations>;
	/** Library works by any of these creators (a catalogue page, where the work isn't stored yet). */
	getMoreFrom(p: { creators: string[]; excludeWorkId?: string | null }): Promise<MoreFromView[]>;
	/** Confirms a suggested link: fetches and stores the target work if it isn't stored yet, then links the two. */
	confirmLinkSuggestion(p: SuggestionKey): Promise<{ ok: true; workId: string } | { ok: false; error: string }>;
	/** Dismisses a suggestion. The row stays, marked dismissed, so a metadata refresh never brings it back. */
	dismissLinkSuggestion(p: SuggestionKey): Promise<Result>;
	/** Removes a confirmed link between two works, whichever way it points. */
	unlinkWorks(p: { workId: string; otherWorkId: string; relation: Relation }): Promise<Result>;
	/** Every series, for the "Add to Series" picker. */
	listSeries(p: Record<string, never>): Promise<SeriesSummary[]>;
	/** Puts a work in a series at a position, or moves it there. A name that matches no series of yours makes a new one. */
	addToSeries(p: {
		workId: string;
		series: { id: string } | { name: string };
		position: number | null;
	}): Promise<{ ok: true; seriesId: string } | { ok: false; error: string }>;
	/** Stacks, names and takes apart the piles in Saved. */
	changeStack(p: StackChange): Promise<{ ok: true; seriesId: string; undo?: string } | { ok: false; error: string }>;
	/** Takes a work out of a series. A series you made that ends up empty is deleted. */
	removeFromSeries(p: { workId: string; seriesId: string }): Promise<Result>;
	/** Adds a stored work (a linked work you opened) to the library, or changes its status if it's already there. */
	addWorkToLibrary(p: { workId: string; status: Status }): Promise<{ ok: true; entryId: string } | { ok: false; error: string }>;

	// import (M3, M4)
	pickImportFile(p: { origin: ImportOrigin }): Promise<{ path: string | null }>;
	startImport(p: { origin: ImportOrigin; text?: string; path?: string }): Promise<{ ok: true; sessionId: string } | { ok: false; error: string }>;
	getImportSession(p: { sessionId: string }): Promise<{ session: ImportSessionView; items: ImportItemView[] } | null>;
	listImportSessions(p: Record<string, never>): Promise<ImportSessionView[]>;
	resolveImportItem(p: { itemId: string; choice: { hit: HitRef } | { manual: true } | { skip: true } }): Promise<Result>;
	/** Every import line still waiting for a decision, across all imports. */
	listReview(p: Record<string, never>): Promise<{ items: ReviewItemView[] }>;
	/** Decides one review item and adds it to the library straight away (skip just drops it). */
	decideReviewItem(p: { itemId: string; choice: ImportChoice }): Promise<{ ok: true; workId: string | null } | { ok: false; error: string }>;
	/** Searches the sources again for undecided items (all of them, or the ones given). Clear matches are added. */
	rematchReview(p: { itemIds?: string[] }): Promise<{ ok: true; count: number } | { ok: false; error: string }>;
	commitImport(p: {
		sessionId: string;
	}): Promise<{ ok: true; created: number; updated: number; skipped: number; pending: number } | { ok: false; error: string }>;

	// export and backup (M3, M7)
	exportCompendium(p: Record<string, never>): Promise<{ ok: true; path: string } | { ok: false; error: string }>;
	backupNow(p: Record<string, never>): Promise<{ ok: true; path: string } | { ok: false; error: string }>;
	listBackups(p: Record<string, never>): Promise<BackupInfo[]>;
	/**
	 * Replaces the library with a .json backup or an "Export everything" .zip, after keeping the current
	 * one. After a JSON backup, `coversDownloading` covers come back in the background.
	 */
	restoreBackup(p: { path: string }): Promise<{ ok: true; coversDownloading?: number } | { ok: false; error: string }>;

	// export everything and restore from a file (src/core/backup.ts)
	/** The folder picker for "Export Everything…", starting in the backup folder. */
	pickExportFolder(p: Record<string, never>): Promise<{ path: string | null }>;
	/**
	 * Writes compendium-export-YYYY-MM-DD.zip into the folder: the full JSON backup, every cover file
	 * and every picture in a note. `missing` counts covers and pictures that weren't on disk.
	 */
	exportEverything(p: { folder: string }): Promise<{ ok: true; path: string; covers: number; images: number; missing: number } | { ok: false; error: string }>;
	/** The file picker for a .json backup or an export .zip, starting in the backup folder. */
	pickRestoreFile(p: Record<string, never>): Promise<{ path: string | null }>;

	// stats (M5)
	getStats(p: { year: number | null; includeProvisional: boolean }): Promise<StatsView>;

	// the full diary and the order inside a tier
	/** A page of in-app history, before the local day `before` (null: from the newest), optionally one medium group. */
	getDiary(p: { before: string | null; group: string | null }): Promise<DiaryPage>;
	/** Moves a rated entry within its tier row (same rating, same medium group): just before `beforeId`, or to the end when null. */
	moveInTier(p: { entryId: string; beforeId: string | null }): Promise<Result>;

	// "Roughly when?": rough finish dates for completed entries that have none (src/core/roughlyWhen.ts)
	/** Completed entries with no finish date, newest release first. A card's `year` is the work's release year. */
	listRoughlyWhen(p: Record<string, never>): Promise<{ items: EntryCard[] }>;
	/**
	 * Sets an entry's finish date to a year, month or day ("2019", "2019-03", "2019-03-04"), or clears
	 * it with null. Never before the work's release year, never in the future. Recorded in its history.
	 */
	setRoughDate(p: { entryId: string; finishedOn: string | null }): Promise<{ ok: true; finishedOn: string | null } | { ok: false; error: string }>;

	// commands in the ⌘K bar (src/core/command.ts). The preview and the run come from the same plan.
	/** What ↩ would do with this text, without doing it: the match, the preview line, Tab's completion. */
	planCommand(p: CommandRequest): Promise<CommandPlan>;
	/** Plans the text again and runs it, unless its preview is no longer `expect` (something changed since). */
	runCommand(p: CommandRunRequest): Promise<CommandRun>;
	/** Puts back exactly what the last command changed and drops the history it wrote (a note is deleted again). Only the last command. */
	undoCommand(p: { token: string }): Promise<Result>;

	// the system-wide command bar (src/bun/globalBar.ts). Off by default.
	getGlobalBar(p: Record<string, never>): Promise<GlobalBarView>;
	/**
	 * Turns the bar on or off, or changes its shortcut, and applies it at once. A shortcut Compendium
	 * can't use, or macOS won't let it set up, is refused and the previous setting stays.
	 */
	setGlobalBar(p: Partial<GlobalBarSetting>): Promise<{ ok: true; view: GlobalBarView } | { ok: false; error: string; view: GlobalBarView }>;
	/** While Settings records a new shortcut, the current one is let go (hold: true), so pressing it records it. */
	holdGlobalShortcut(p: { hold: boolean }): Promise<Result>;
	/** Opens System Settings at Privacy & Security › Accessibility. */
	openAccessibilitySettings(p: Record<string, never>): Promise<Result>;
	/** From the bar's window: hide it and give focus back to the app you were in. */
	hideBar(p: Record<string, never>): Promise<Result>;
	/** From the bar's window: hide it, bring the main window forward and show this page there ("/work/…"). */
	openInMainWindow(p: { to: string }): Promise<Result>;

	// --- clips (commonplace) (src/core/clips.ts) ---
	/**
	 * The Commonplace wall, newest first: your notes, plus every entry's note and "what it changed" as
	 * read-only items. `before` is the previous page's `next`. `workId` keeps the items attached to one
	 * work; `query` searches the words (clips through full-text search, entry texts with LIKE).
	 */
	listClips(p: { before?: string | null; limit?: number; workId?: string | null; query?: string | null }): Promise<ClipPage>;
	/** A work's own notes (clips only), in reading order: where you were when each was attached, then the date. */
	clipsForWork(p: { workId: string }): Promise<ClipView[]>;
	/** A new note. Each attached work is stamped with where its entry is right now. */
	createClip(p: ClipInput): Promise<ClipResult>;
	/** Changes a note. Works that stay attached keep their stamp; newly attached ones get today's. */
	updateClip(p: ClipPatch): Promise<ClipResult>;
	/**
	 * Relates two notes (ClipView.id of each: your notes, or an entry's note or "what it changed").
	 * It has no direction, and relating a pair twice changes nothing.
	 */
	relateClips(p: { a: string; b: string }): Promise<Result>;
	/** Takes a relation away. The notes stay. */
	unrelateClips(p: { a: string; b: string }): Promise<Result>;
	/** Everything the Commonplace's map draws. */
	getClipMap(p: Record<string, never>): Promise<ClipMap>;
	/** Deletes a note and its picture. `undo` is the token undoDeleteClip takes (the last delete only). */
	deleteClip(p: { id: string }): Promise<{ ok: true; undo: string } | { ok: false; error: string }>;
	/** Puts the last deleted note back exactly: same id, times, works, stamps and picture. */
	undoDeleteClip(p: { token: string }): Promise<ClipResult>;
	/** Opens a link from a wall item's words (`id` as ClipView.id) in the default browser, only if it's really in them (src/shared/links.ts). */
	openClipLink(p: { id: string; url: string }): Promise<Result>;
}

export type CoreMethod = keyof CoreApi;
export type ParamsOf<M extends CoreMethod> = Parameters<CoreApi[M]>[0];
export type ResultOf<M extends CoreMethod> = Awaited<ReturnType<CoreApi[M]>>;

/** CoreApi reshaped into Electrobun's { params, response } request schema. */
export type CoreRequests = { [M in CoreMethod]: { params: ParamsOf<M>; response: ResultOf<M> } };

/** Menu bar shortcuts, sent from the main process to the UI. */
export const MENU_ACTIONS = ["palette", "home", "library", "tiers", "commonplace", "browse", "pick", "stats", "review", "import", "settings", "add", "back", "forward", "sidebar"] as const;
export type MenuAction = (typeof MENU_ACTIONS)[number];

export interface UiMessages {
	menu: { action: MenuAction };
	/** A source's queue backed up or recovered: "Kitsu is rate-limiting, 4 lookups queued". */
	queue: { source: string; name: string; queued: number; throttled: boolean };
	/** Something changed in the background (import matching progress, a refresh): refetch these query keys. */
	invalidate: { keys: string[] };
	/** The command bar opened a page: show it in the main window ("/work/…"). */
	navigate: { to: string };
}

// --- pick --- (docs/SPEC.md, "Pick"): one work to start tonight, chosen by src/core/pick.ts.

/** Where the pick comes from: the backlog, what you paused (on hold, to revisit), or a finished favourite. */
export type PickFrom = "backlog" | "paused" | "again";
export type PickLength = "short" | "medium" | "long";

export interface PickQuery {
	prefer?: string;
	pool?: "queue" | "saved" | "all";
	from: PickFrom;
	/** A medium group id; null for anything. */
	group?: string | null;
	genre?: string | null;
	/** Works that don't say how long they are never fit a length. */
	length?: PickLength | null;
	yearFrom?: number | null;
	yearTo?: number | null;
	/** Entry ids already handed out, oldest first, so "Another" doesn't repeat until it has to. */
	seen?: string[];
}

export interface PickView {
	mix?: {name:string; count:number; next:string}[];
	queued?: boolean;
	pick: {
		card: EntryCard;
		/** One or two sentences on why this one: "From Kentaro Miura, who made Berserk (★★★★★)." */
		reasons: string[];
		genres: string[];
		synopsis: string | null;
		/** "1h 52m", "139 chapters", or null when the work doesn't say. */
		length: string | null;
	} | null;
	/** The next best that fit and haven't been handed out, best first: the shelf under the pick. */
	others: EntryCard[];
	/** How many works are there to choose from before the genre, length and year narrow it. */
	pool: number;
	/** How many fit everything you asked for. */
	fits: number;
	/** The genres the pool has, most common first, for the menu. */
	genres: string[];
	/** Every fit had been seen, so it started over. */
	wrapped: boolean;
}

// --- where to find --- (src/shared/find.ts): search links by kind, opened in your browser.

import type { FindPlace } from "./find";
export type { FindPlace };

// Merges into CoreApi above.
export interface CoreApi {
	/** One work to start, and why. See src/core/pick.ts. */
	pick(p: PickQuery): Promise<PickView>;

	/** The "Where to Find" places, in order, and whether they're still the built-in list. */
	getFindPlaces(p: Record<string, never>): Promise<{ places: FindPlace[]; isDefault: boolean }>;
	saveFindPlaces(p: { places: FindPlace[] }): Promise<Result>;
	/** Back to the built-in list. */
	resetFindPlaces(p: Record<string, never>): Promise<Result>;
	/**
	 * Opens one place's search for a work in your browser. The link is made here from the stored
	 * place, never sent by the window; the window only says which place and which title.
	 */
	openFindPlace(p: { place: string; title: string; creator?: string | null; year?: number | null }): Promise<Result>;
}
