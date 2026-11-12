# Design reference

This folder is the visual reference for building Compendium's UI (decision 7, needed by M1). It contains a clickable mock of the whole app plus the notes below. The mock is **not app code**. It's plain HTML, CSS and JS with fake data and generated placeholder covers. Port the look and the motion, not the code.

Where this reference and [SPEC.md](../SPEC.md) disagree on behaviour, the spec wins, except for the proposed changes listed in [Changes the mock proposes to the spec](#changes-the-mock-proposes-to-the-spec).

## Opening the mock

From the repo root:

```bash
python3 docs/design/serve.py docs/design
```

Then open <http://localhost:4517/app/>. In Claude Code's desktop app, the `design-mocks` entry in `.claude/launch.json` starts the same server.

`serve.py` sends `Cache-Control: no-store`, so edits show on a normal reload. Changes you make inside the mock live in memory only and reset on reload.

| File | What it holds |
|---|---|
| `app/index.html` | The shell: sidebar, toolbar, scope bar, content, status bar, plus the menu, Quick Look and palette overlays |
| `app/app.css` | Every token and component style, both themes, and the view-transition rules |
| `app/app.js` | Routing, one `render…()` function per screen, selection, keys, motion, Quick Look and the ⌘K palette |
| `app/data.js` | Mock library (32 works with entries and history), the Browse catalogue, series, "more from" and adaptations |
| `app/covers.js` | Placeholder cover art and `coverBox()`, the one cover component used at every size |

## Direction

Clean and Mac-native. It should look like it belongs next to Music, Books and Photos. The covers carry all the colour; the chrome is quiet graphite with one warm accent. It feels like a personal media log, not a dashboard:

- cover shelves
- a diary of what you read, watched and played
- stats written as sentences, with covers as the evidence
- notes that read like a journal

Rejected along the way, so don't drift back:

- **Themed ornament:** a BLAME!-style megastructure look with pipes, concrete textures, stains, blinking lamps and HUD readouts. It was far too busy.
- **Dashboard furniture:** KPI tiles, boxed summary cards, and settings-form panels on content pages. Boxed groups belong only in Settings.
- **Pure black backgrounds, or a bright mid slate grey.**

## Tokens

These map one to one onto the `@theme` block in `src/ui/theme.css`. Dark is the default; light is a Settings choice (spec).

| Token | Dark | Light | Use |
|---|---|---|---|
| `win` | `#1C1E1F` | `#F5F4F1` | window and content background |
| `side` | `#232628` | `#EBE9E5` | sidebar |
| `text` | `#ECEAE5` | `#1E1F20` | primary text |
| `text-2` | `#9B9E9D` | `#6A6D6C` | secondary text |
| `text-3` | `#6A6E6E` | `#9C9E9D` | tertiary text, hints |
| `accent` | `#D2693E` | `#C45A2F` | selection, ♥, stars, progress, primary buttons |
| `danger` | `#FF6B5E` | `#C8372A` | errors, destructive menu items, the command bar's `delete` |
| `line` | white 7.5% | black 9% | hairlines |
| `fill` / `fill-2` | white 5.5% / 10% | black 5% / 8.5% | hover and selected fills, chips, controls |
| `menu` | `#2C2F31` at 92% + blur 20–30 px | `#F8F7F4` at 92% + blur | menus, Quick Look, palette |
| `cover-edge` | white 14% | black 10% | 0.5 px inner edge on covers |
| `shadow` | black 70% | black 30% | cover drop shadows |

- **Type:** the system font, SF Pro, at 13 px with tabular numbers. Page and section headings, the work title, tier labels and Stats' sentences (the opening, each section's statement, the year and its lede) use the system serif, New York (`ui-serif`). WKWebView resolves `ui-serif` to New York. Chromium previews fall back to Iowan Old Style.
- **Sizes:** work title 36 px; section headings 21 px; Stats opening 34 px, statements 24 px, year 44 px. Body 13 px; secondary 11.5–12.5 px.
- **Covers:**
  - Library wall (app): justified rows, every cover in a row the same height and keeping its shape (posters 2:3, albums 1:1), each full row stretched a little to run edge to edge. Row heights aimed at 144 px (Wall, 10 px apart), 204 px (Medium, 16 px) and 255 px (Big, with titles). The mock's grid was 150 px cards at 2:3 with albums bottom-aligned.
  - Other sizes: Tiers 100, Stats 84 (54 in its creator blocks), strips 96, detail 260 (albums 300), Quick Look 220, list thumbnails 26, diary 22.
  - Corner radius: 4% of the width, never under 3 px.
- **Motion:** one easing everywhere, `cubic-bezier(.2,.8,.2,1)`. Durations run 150–420 ms. All motion is turned off under Reduce Motion.

## Shell

- **Sidebar:** full height, traffic lights over it, and the mark (the doorway, see [assets/icon/](../../assets/icon/README.md)) plus "Compendium".
  - Items: Home, Library, Tiers, Commonplace, Map, Browse, Stats; Review, Import, Hotkeys and Settings pinned to the bottom. Commonplace and Map are in the app (SPEC revision 8), not in the mock. Hotkeys (a keyboard icon) isn't a view: it opens the Hotkeys overlay over the current one and is never the highlighted item.
  - Selection is a rounded fill with an accent icon.
- **Toolbar:**
  - Back and forward (⌘[ ⌘]), then the view title with an optional subtitle.
  - View-specific tools, such as the grid/list switch.
  - The `/` filter field, and a + button that opens the palette.
- **Scope bar:** only where a view has filters. Text tabs with counts on the left; popup menus (Sort, media group, genre, year) on the right. It's hidden when empty.
- **Floating notice** (the app has no status bar): a small frosted pill at the bottom of the content area, there only while there's something to say: a short confirmation for about 2 s (with an inline button when there's a follow-up, such as "Mark Completed"), or the rate-limit line while lookups wait. It sits above Quick Look and below the palette, and never covers the sidebar.

## Components

- **Cover** (`coverBox`):
  - Soft drop shadow and a 0.5 px inner edge.
  - Selection lifts it 4 px and adds a 2.5 px accent ring with a window-coloured gap, plus a glow tinted with the work's `cover_color`. In grids and shelves the mouse moves the same selection as the keys: moving the pointer onto a card selects it (without scrolling), so the ring is the hover look there. Covers outside a selection (the work page's strips) lift 3 px on hover.
  - Provisional ratings get a dashed outline 3 px outside the cover.
  - Frosted pills: the progress chip ("Ch. 42", "S2 E4", "Vol. 8.5", with ✓ at the total) bottom-left; Reread, ×2 and Why? top-left; "✓ In Library" top-right on Browse hits.
  - In-progress and caught-up cards show a round + on hover (+1 progress).
- **Cards:** the cover, then a title of at most 2 lines, then "Kind · Year". On Home the second line is context instead: progress, the finish date with stars, or "Added …".
- **Wall cover** (Library, app only): the cover alone. The selected one shows a caption plate floating 8 px under it, over the row below: the menus' frosted material, 8 px corners, at most 220 px wide, the title in 12 px semibold (♥ after it when loved) and one fact in 11 px secondary text (stars in the accent when sorted by rating, the progress chip's words for something you're following, else kind and year). Near the wall's edges it lines up with the cover; it fades in over 140 ms and hides while Quick Look is up. Covers at Wall size carry no pills; at Medium they do; Big is the card above.
- **Shelf:** one horizontally scrolling row of cards (Home).
- **Diary row:** day label column, tiny cover, title, then what happened ("Read Ch. 42 · Loved · Rated ~★★★★½"). Same-day events merge into one line. Verbs follow the kind: Read, Watched, Played, Listened.
- **List view:** a Finder-style table with alternating rows, sortable headers with a chevron, and a solid accent selection with white text. In the Library the headers that choose a sort (Title, Year, Rating, Updated) share it with the wall; the others are plain headings with no hover.
- **Entry row** (work page): status popup, progress stepper with a progress bar, half-star rating with the tier label in italic serif, and the ♥ button. All of it sits between two hairlines. Under it are the dates in small text, chip toggles for Provisional and Owned, and Start Reread and ⋯ when they apply.
- **Journal fields:** borderless text. "What did it change?" is italic serif behind a 2 px accent rule; "Your take" (the entry's one-line note, called Notes in the mock) is plain.
- **Note card** (Commonplace, app only): a quiet surface in the window's material (white 4% in the dark, 70% in the light, a 0.5 px hairline, 10 px corners), no border otherwise. The picture runs edge to edge on top at its own shape (cropped from the top past 1.6:1 tall); the words are in the serif, 15 px, or 18 px for a short line; a long note clamps at 14 lines with "More". The footer is 11.5 px: each work as a tiny cover (14 px), title and stamp ("Ch. 249") in tertiary, the date on the right. An entry's text looks the same, says "Your take" or "What it changed" where the date would be, and "what it changed" is italic. Pointing at a card lightens it a breath and shows a small frosted × (delete) in its corner. Links are accent, shortened ("example.com/interviews/2024/the-beginni…").
- **Composer** (Commonplace, app only): borderless serif text over a hairline that warms to the accent while you type; 19 px on the wall ("Something worth keeping…"), 14.5 px in the work page's line ("Add a note at Ch. 249…", with a quiet ↩ at the end once there's something to keep). Attached works are small fill chips (tiny cover, title, stamp, ×); a pasted picture shows as a 180 px thumbnail with a frosted ×. The @ list is a menu (frosted, 34 px rows: cover, title, "Manga · Ch. 249"), with the accent highlight. Editing a note in place turns its card into the composer with a soft accent ring, the picture still on top, and Delete, Cancel and Save under it.
- **Menus:** native-style, with a check on the current item, an accent highlight on hover, and red for destructive items.
- **Quick Look (Space):** a frosted panel with a big cover and key facts. ← → flip through works, ↩ opens, and Space or Esc closes. In the app, a work in your library gets one row between two hairlines under the creator, like the work page's entry row: the status popup, the stars with the tier label in italic serif (cut short before it crowds the ♥), and the ♥ button on the right. The panel's top sits a little above the middle and stays there, so it grows downwards.
- **Command palette (⌘K):** Spotlight-style, near the top of the window. Two jobs, kept visibly apart: plain text searches, and anything that changes the library starts with an action word (the grammar is in SPEC "Command palette").
  - Empty, it's only the field ("Type an action, or search…"): no rows, no examples, no footer. ↓ lists every action.
  - Typing shows the actions the first word could be, one row each: the word, a few plain words, a greyed example in mono ("read · log where you're up to · read tbate 250"), `delete` in red. The best match's rest is grey after the caret; Tab takes it.
  - Search is its own quiet mode: a "Search" chip on the right of the field, "In Your Library" first, then each source; ↩ opens. A search never adds; ✓ marks works you have.
  - A command shows as chips in the field, left to right, all one height so the field never moves: the action (an accent-tinted pill), the title (a fill pill with its tiny cover, and its kind when two titles collide), then the segment being typed, whose placeholder says what goes there ("title", "250, +3 or s2e4", "stars, and when", "1 to 5"). Backspace in an empty segment puts the last chip back.
  - Under the field, the effect line is what the eye lands on: cover, title, then before → after in the primary text with the new value in the accent ("Ch. 249 → Ch. 250"), and an accent ↩ cap when ↩ runs it. When it can't run, the same line says why, in secondary text, with no ↩. `delete` is the same line in red. The title gives way before the change when the line is long.
  - Under that, the rows: the titles it could mean (cover, kind, where each stands; the picked one has a small Tab cap), or the amount's values to take with Tab ("250 · Ch. 250, the next one", stars in the accent).
  - After ↩ the bar clears to empty and stays open; the pill offers Undo (⌘Z too). In the floating bar's window, which has no pill, a ✓ line under the field says the same.
- **Hotkeys overlay (`?`, or Hotkeys in the sidebar):** a small card you glance at, about 380 px wide, centred, in the palette's material, radius and scale-in, with no scrolling at the default window size. The app's keys (ten at most; see SPEC "Keyboard"), each a key cap on the left and a few plain words on the right; then, under a hairline, "In the command bar": the shape `action media quantifier` and six commands to copy, in mono. Esc, `?` again or a click outside closes it, and no page key fires behind it. It sits above Quick Look and the notices, level with the palette (opening one closes the other). The list lives in `src/ui/lib/shortcuts.ts`.

## Screens

| Screen | Route | What it is |
|---|---|---|
| Home | `#/home` | "Continue" shelf with progress, a "Waiting on new releases" line (dropped in the app: Caught Up and Hiatus live in the Library), the "Lately" diary (8 lines), then Recently Finished and Up Next shelves. In the app there's no Recently Finished shelf (finishes are in Lately). Above the shelves, the most recently touched work in progress is a banner: edge to edge under the toolbar, unboxed, about 280 px tall, its background the work's own thumbnail blurred and faint over the window colour (a soft wash of the cover colour without one), with a scrim toward the window colour on the left and a fade into it at the bottom. On it: the 150 px cover, the kind and year, the title in the work page's serif at 29 px (two lines at most), the creator and where you are ("Ch. 29 of 194" with the thin progress bar), two lines of synopsis, then one primary button that says what it records ("Log Ch. 30", "Log S4 E2"; "Mark Finished" for kinds that don't count units, progress kept as a note, or at the known end) and a quiet "Open". It isn't part of the arrow-key selection; the Continue shelf under it has the rest (no heading when there's nothing else), and when another work becomes the most recent the banner cross-fades while the two covers trade places. Lately is a shelf of covers for the last 7 days, grouped under day labels, each card saying what happened that day ("Watched 3 episodes", "Finished · ★★★★½"); "Show All" opens the Diary, and a quiet week keeps the heading and link with "Nothing in the last week." |
| First-run welcome | `#/home` on an empty library (app only) | "Welcome to Compendium" with Search or Add, Import and Restore from a File…, then "Pick a starting point": a Plain / The original segmented control that previews three tier labels on hover. *Built, not in the mock; not yet reviewed in a real window.* |
| Library | `#/library` | Status tabs with counts, Sort and media popups. In the app, a wall of uncaptioned covers per tab (a small heading per status where a tab holds several) in three sizes, with the selected cover's title on a small plate under it; the biggest size has titles under every cover. Or the list view. A view switch in the toolbar: Wall, Medium, Big, List. *Built; not yet reviewed in a real window.* |
| Work | `#/work/:id` | Big cover on the left (sticky) and the work's colour tinting the top of the page. Right side: title, creator, alt title, genres, synopsis, source link, entry row, journal fields, then the series strip, "More from", adaptations and history. In the app, also: tags as one quiet line under the genres, "Prequels & Sequels", the source's suggestions (26 px rows with Dismiss and Confirm, a few then "Show More"), and an "Add to Series…" dialog from the ⋯ menu. *Those additions are built, not in the mock; not yet reviewed in a real window.* |
| Catalogue work | `#/c/:slug` | Same page for a Browse or palette hit, with Add to Backlog / Start Now / Mark Completed in place of the entry row |
| Tiers | `#/tiers` | One section per tier, headed "★★★★★ *changed something in me*", one row per medium group, a "♥ Only" toggle, and Unrated at the end. In the app, covers can be dragged within their row |
| Browse | `#/browse` | Medium group tabs, Sort / Genre / Year popups, 30 results, then "Show 30 More" |
| Stats | `#/stats` | A written portrait of the library, then the years (SPEC "Stats" has the sections and their rules). The opening is edge to edge under the toolbar like Home's banner: the library's sentences in the 34 px serif ("237 things, mostly movies, games and manga.") over a wash of your favourite covers side by side, blurred, with the banner's scrim. Then each section: a small uppercase eyebrow in tertiary text ("Highest Rated"), one sentence in the 24 px serif ("You've loved 14 things, all of them movies."), one to three plain sentences at 13.5 px in secondary text, and covers as the evidence: 84 px covers with a one-line title and stars (or the year, or kind and year) in single-line shelves that scroll sideways like Home's; named rows use the Tiers pattern (name and a short line on the left, hairlines between); creators are blocks two to a line with 54 px covers and stars only; countries are one shelf grouped under each country's name. The only shape is the rating spread: nine thin bars, no axis or box, the common run in the accent. Sections that scroll into view have their covers rise in one after another (28 ms apart) and the bars grow (45 ms apart); what's on screen when the page opens doesn't move, and nothing moves under Reduce Motion. No tiles, cards, pies or chart grids. Then "By Year": the undated line linking to Roughly when?, the year in 44 px serif with the other years beside it, the lede, and covers finished each month, newest first, runs of empty months folded into one row, "Sometime in <year>" last. *Built; not yet reviewed in a real window.* |
| Commonplace | `#/commonplace` (app only) | The composer at the top (760 px at most), then the wall: columns of note cards at least 250 px wide (four in a 1440 px window), 18 px apart, newest along the top, each card in the shortest column. A new note rises into place (from 10 px above, 97%) while the others slide aside (380 ms); more load as you scroll. "Search notes" in the toolbar; `?work=` adds a scope bar ("Notes on" and the work's chip). Empty states are the app's serif line and one plain sentence. A clicked picture opens over everything on a 72% black veil. On the work page, Notes is a section under the entry panel: the line field, then rows with the stamp right-aligned in a 58 px margin. *Built, not in the mock; not yet reviewed in a real window.* |
| Diary | `#/diary` (app only) | The whole diary as rows (day, tiny cover, title, what happened), newest day first, whole days per page with "Show Earlier", and an All Media popup. *Built, not in the mock; not yet reviewed in a real window.* |
| Map | `#/map` (app only) | The library as a node graph on the plain window colour: no grid, no glow, no backdrop. The canvas has the whole page; nothing docks beside it. Only what you've started, finished or rated is on it; the backlog stays off. Clusters stand apart, each named above itself in the 14 px serif with what's in it under it in tertiary text ("18 games, 1 movie"); the names fade out as you zoom in. The scope bar holds only the medium-group chips. Far out works are dots in their cover colour; then small covers (rounded at 4%, a 0.5 px edge), bigger for higher ratings, unrated ones (in progress, on hold) smaller and at 60%; then 11 px titles under them with a halo in the window colour. ♥ is a small accent dot on a cover's corner; the selection is the covers' accent ring with a gap. Hubs (a creator, a series, a note on many works) are 7 px dots with a 10.5 px name. A line is a claim, so lines are few: same story firmest, same people lighter, shared rare themes faintest, a publisher's dashed; a note's tie is the accent and bows slightly. Genres never make a line; they only place works in regions. Hovering lights a neighbourhood and dims the rest to 20%; reasons sit on the lines in small frosted pills. Everything else floats in the menus' frosted material, one corner each: top right, Worth a Look folded to a 28 px control ("Worth a Look 6" and a chevron) that opens into a 320 px card (15 px serif heading, sentences with titles in the primary text) and folds again; a selection's compact card takes the same corner (48 px cover, title in the 16 px serif, kind · year · status, stars and tier label, Open and Focus, ties under small headings each led by a sample of its line, a × to close), and the map pans so the selected work stays clear of it. Bottom left the legend, folding to "Ties", doubles as switches (a line sample, the name, a count); bottom right − / fit / +; top left the "Focused on …" pill with Show Everything. Cards scroll inside and never reach the zoom control; at about 1000 × 700 nothing overlaps. Focus moves the neighbourhood into a ring in 420 ms with the app's easing. *Built, not in the mock; not yet reviewed in a real window.* |
| Roughly when? | `#/roughly-when` (app only) | One compact row per finished entry with no finish date. The current row shows year buttons that sit in the same spot on every row, a month menu and Skip; typing a date and ↩ works too. Reached from Stats' undated line and from Import. *Built, not in the mock; not yet reviewed in a real window.* |
| Settings | `#/settings` | System Settings-style groups: appearance, tier labels, data folder. In the app, also API keys, Media Kinds (with an add/edit dialog), Medium Groups (kind chips that move between groups), Palette Prefixes, Import Abbreviations, Start Again from a Preset, Export Everything and This Build. *The editors are built, not in the mock; not yet reviewed in a real window.* |

## Motion

All page changes go through same-document View Transitions (`document.startViewTransition`). WKWebView supports these from Safari 18, and macOS 26 ships Safari 26.

- **Covers morph between views.** Every cover carries `view-transition-name: cv-<key>`, so the same work animates from grid, Home, Tiers or Browse into its detail page and back, and into Quick Look. Names must be unique per page. The mock drops the grid cover's name while Quick Look is open.
- **Quick Look** (app): opening, 240 ms, the cover zooms out of its card into the panel, above everything, while the veil and the panel fade in (the panel from 97%); closing, 200 ms, the same backwards, the cover landing on its card while the panel fades to 97% and the veil lifts. One clock for all of it. The card's ring and coloured glow stay out of the zoom and ease back in after the landing. A card off screen has nothing to zoom from or to, so the panel just fades. ↩ morphs the panel's cover straight into the work page. A reflow waits for a Quick Look motion to finish instead of cutting it off.
- **Reflow:** changing a filter, a sort, the wall's size or a status moves cards to their new places (each card's cover and caption are named).
- **Navigation:** the old page fades out in 160 ms; the new one fades in and rises 8 px over 300 ms. The sidebar and the floating notice don't animate.
- **Overlays:** the palette scales in from 96–98%, and menus appear in 120 ms.
- **Progress:** the number rolls like an odometer (260 ms) and bars ease to the new width.
- **Small moments:** ♥ pops (scale 1.45 → 0.9 → 1, 420 ms), stars fill one after another (45 ms apart), and the + button bumps when pressed.

## Keys implemented in the mock

⌘1–⌘7 for the sidebar views · ⌘K palette · `/` filter · ⌘[ ⌘] back and forward · Esc (leave a field, then close an overlay, then go back) · arrows or h j k l to move · ↩ open (double-click too; single click selects) · Space Quick Look · = or + progress +1 · `.` +0.5 · − progress −1 · Shift+L ♥ in grids, `l` in the detail page · `p` provisional · b / s / c set status, or add from Browse and the palette · `r` rate (← → half-stars, 0 clears) · `e` note · ⌘⇧L toggle appearance (mock only).

The app doesn't port the letter keys, h j k l, `.`, − or `/` above: it has ten keys at most (SPEC "Keyboard"), and the ⌘K command bar does what the letters did. Status, rating and ♥ are commands or clicks on the work page; provisional and the note are clicks there.

## Changes the mock proposes to the spec

These aren't in SPEC.md yet. Fold them in, or drop them, when M1 starts:

1. **A Home view** at the top of the sidebar: the Continue shelf, the Lately diary, and the Recently Finished and Up Next shelves (the app later dropped Recently Finished: finishes show in Lately). The view shortcuts become ⌘1–⌘7 (Home first) instead of ⌘1–⌘6.
2. **Space for Quick Look**, a preview that opens only when you ask, so it doesn't break the no-modals rule. *Adopted: SPEC "Quick Look", with an edit row (status, stars, ♥) the mock doesn't have.*
3. **No stars on Library grid cards.** Ratings show in the list view, Tiers, Home's Lately cards ("Finished · ★★★★½") and Quick Look. The spec lists "small stars and ♥" on cards.
4. **"All" is the first status tab**, not the last, and statuses with zero entries are hidden. *Adopted: SPEC "Library".*
5. **Medium chips become an "All Media" popup** in the scope bar. *Adopted: SPEC "Library".*
6. **Stats is a year in covers with a written summary,** instead of "one scrolling page of eight panels". The mock covers the Activity panel's idea. *Adopted in SPEC revision 7; the app has since grown it into a written portrait of the whole library, with the year in covers as its second part (see the Screens table and SPEC "Stats"). The mock still shows only the year.*
7. **Mouse:** single click selects and double-click opens (as in Photos and Finder). Shelves, strips, diary rows and links open on a single click.

## Not designed yet

Import and its review queue, loading and error states, the offline badge, API keys in Settings, About and attribution (TMDB, Last.fm), and real covers. The real covers will change the feel more than anything else here.

Built in the app without a design pass, and not yet reviewed in a real window (see the Screens table): the first-run welcome with the preset choice, the Diary, Roughly when?, the Settings editors (tier labels, media kinds, medium groups, palette prefixes, abbreviations, start again from a preset), the key hint line ("Movies need a TMDB key and games an IGDB key.") in the palette, Browse and Find on Sources, drag to rank in Tiers, the work page's suggestion rows and Add to Series dialog, the Hotkeys overlay, the Commonplace (the wall, the composer and the work page's Notes), and the Map (trackpad pan and pinch, and WebKit's canvas drawing, are untested in a real window).
