# Design reference

> **Historical.** This is the November 2026 mock the first version of the UI was built from. The app has moved on since: for how it looks now, see the screenshots in the [README](../../README.md) and the direction in [DESIGN.md](../../DESIGN.md).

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
  - Items: Home, Library, Tiers, Commonplace, Browse, Pick, Stats; Review, Import, Hotkeys and Settings pinned to the bottom. Commonplace and Pick are in the app, not in the mock (the map is a view inside the Commonplace since SPEC revision 11, not a sidebar item). Hotkeys (a keyboard icon) isn't a view: it opens the Hotkeys overlay over the current one and is never the highlighted item.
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
- **Note in the list** (Commonplace, app only): no card. The picture at its own shape (up to 340 px wide, 8 px corners, cropped from the top past 1.6:1 tall), then the words in the serif at 17 px, 1.5 line height, kept to a 600 px measure; a long note clamps at 14 lines with "More". Under them one 12 px line: each work as a tiny cover (14 px), title and stamp ("Ch. 249"), then "Your take" or "What it changed" in tertiary for an entry's text ("what it changed" is italic). Under that, the notes it's related to, one 13.5 px serif line each behind the relation mark. Pointing at a note tints its row (the list-row fill, 10 px corners) and shows three small buttons at its right: show on the map, relate, ×. The date isn't on the note: it's in the margin, 12 px tertiary, right-aligned, once per section.
- **Composer** (Commonplace, app only): borderless serif text over a hairline that warms to the accent while you type; 19 px over the list ("Something worth keeping…"), 14.5 px in the work page's line ("Add a note at Ch. 249…", with a quiet ↩ at the end once there's something to keep). Attached works are small fill chips (tiny cover, title, stamp, ×); a pasted picture shows as a 180 px thumbnail with a frosted ×. The @ list is a menu (frosted, 34 px rows: cover, title, "Manga · Ch. 249"), with the accent highlight. Editing a note in place turns it into the composer in a panel with a soft accent ring, the words where they were and at the same size, and Delete, Cancel and Save under them.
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
| Tiers | `#/tiers` | One section per tier, headed "★★★★★ *changed something in me*", one row per medium group, a "♥ Only" toggle, and Unrated at the end. In the app, covers can be dragged within their row. Since SPEC revision 15 the app's page is an index of your nine definitions in two columns beside a wave that follows the tier you're on, each opening inside its own column to one block of its works (small covers that fill the column, a hairline between media), with three columns under the scale (By Medium, In Your Words, Changed Your Mind); SPEC "Tiers" has it |
| Browse | `#/browse` | Medium group tabs, Sort / Genre / Year popups, 30 results, then "Show 30 More" |
| Stats | `#/stats` | In the app since SPEC revision 15: one page with nothing to open. A wave across the top that follows the chosen year, the years as bars (point at one for a small note about it) beside a list of odd facts, the chosen year's covers on a shelf, a grid of short lists in three columns (ratings, genres, creators, decades, countries, status) and a shelf of what you rate highest. No sentences, no hero and no boxed tiles. SPEC "Stats" has the parts and their rules. The mock's Stats page is the older year in covers |
| Commonplace | `#/commonplace` (app only) | One reading column, in the middle of a wide window: the composer over the words' measure (600 px), then the list, newest first, with each section's date in a 92 px margin to the left, staying in view as the section scrolls. Notes have no boxes; whitespace separates them. A new note rises into place (from 10 px above, 97%); more load as you scroll. List \| Map in the toolbar. "Search notes" in the toolbar; `?work=` adds a scope bar ("Notes on" and the work's chip). Empty states are the app's serif line and one plain sentence. A clicked picture opens over everything on a 72% black veil. On the work page, Notes is a section under the entry panel: the line field, then rows with the stamp right-aligned in a 58 px margin. *Built, not in the mock; not yet reviewed in a real window.* |
| Diary | `#/diary` (app only) | The whole diary as rows (day, tiny cover, title, what happened), newest day first, whole days per page with "Show Earlier", and an All Media popup. *Built, not in the mock; not yet reviewed in a real window.* |
| Commonplace map | `#/commonplace?view=map` (app only) | The Commonplace's second view (List \| Map in the toolbar): one cluster of notes on the plain window colour, each card as big as what it says (four widths; a few words set larger), joined only by the threads you tied. A thread hangs a little between the edges of its two cards, with a knot at each end; quiet grey, the accent for the note you're on, with a thin accent ring on the notes at the other ends. Threads sit in the middle, notes on their own packed around them. New Note top left, the selected note's card top right in the menus' frosted material, − / fit / + bottom right with a two-way switch beside it (full cards, or each collapsed to a one-line chip: tiny cover and first words). Dragging a note lets out a dotted accent thread that turns solid over another note; pointing at a thread shows a small frosted × halfway along it. In the list, a note's related notes are lines under it, and the relate button at a note's right lets out the same accent thread across the window. See SPEC, Commonplace. *Built, not in the mock; not yet reviewed in a real window.* |
| Roughly when? | `#/roughly-when` (app only) | One compact row per finished entry with no finish date. The current row shows year buttons that sit in the same spot on every row, a month menu and Skip; typing a date and ↩ works too. Reached from Stats' undated line and from Import. *Built, not in the mock; not yet reviewed in a real window.* |
| Settings | `#/settings` | System Settings-style groups: appearance, tier labels, data folder. In the app, also API keys, Media Kinds (with an add/edit dialog), Medium Groups (kind chips that move between groups), Palette Prefixes, Import Abbreviations, Start Again from a Preset, Export Everything and This Build. *The editors are built, not in the mock; not yet reviewed in a real window.* |

## Motion

All page changes go through same-document View Transitions (`document.startViewTransition`). WKWebView supports these from Safari 18, and macOS 26 ships Safari 26.

- **Covers morph between views.** Every cover carries `view-transition-name: cv-<key>`, so the same work animates from grid, Home, Tiers or Browse into its detail page and back, and into Quick Look. Names must be unique per page. The mock drops the grid cover's name while Quick Look is open.
- **Quick Look** (app): opening, 240 ms, the cover zooms out of its card into the panel, above everything, while the veil and the panel fade in (the panel from 97%); closing, 200 ms, the same backwards, the cover landing on its card while the panel fades to 97% and the veil lifts. One clock for all of it. The card's ring and coloured glow stay out of the zoom and ease back in after the landing. A card off screen has nothing to zoom from or to, so the panel just fades. ↩ morphs the panel's cover straight into the work page. A reflow waits for a Quick Look motion to finish instead of cutting it off.
- **Reflow:** changing a filter, a sort, the wall's size or a status moves cards to their new places (each card's cover and caption are named).
- **Named elements keep a layer** (app): anything that slides in a reflow (covers, captions, Tiers' lines; the elements marked `data-vt`) is positioned in CSS. In the app's web view an unpositioned one can be left blank when the transition ends. A browser preview doesn't show this.
- **Swap** (app, SPEC revision 15): a region whose content is replaced (a Library tab, sort or size; List \| Map; Pick's Another) cross-fades in place, and the page around it stays still. An action never looks like the screen reloaded.
- **The wave** (app, SPEC revision 15): the one piece of ambient motion, on Stats and Tiers. A few thin lines in the accent that drift slowly and settle into a new shape when the selection changes; still under Reduce Motion.
- **Navigation:** the old page fades out in 160 ms; the new one fades in and rises 8 px over 300 ms. The sidebar and the floating notice don't animate.
- **Overlays:** the palette scales in from 96–98%, and menus appear in 120 ms.
- **Progress:** the number rolls like an odometer (260 ms) and bars ease to the new width.
- **Small moments:** ♥ pops (scale 1.45 → 0.9 → 1, 420 ms), stars fill one after another (45 ms apart), and the + button bumps when pressed.

## Keys implemented in the mock

⌘1–⌘7 for the sidebar views · ⌘K palette · `/` filter · ⌘[ ⌘] back and forward · Esc (leave a field, then close an overlay, then go back) · arrows or h j k l to move · ↩ open (double-click too; single click selects) · Space Quick Look · = or + progress +1 · `.` +0.5 · − progress −1 · Shift+L ♥ in grids, `l` in the detail page · `p` provisional · b / s / c set status, or add from Browse and the palette · `r` rate (← → half-stars, 0 clears) · `e` note · ⌘⇧L toggle appearance (mock only).

The app doesn't port the letter keys, h j k l, `.`, − or `/` above: it has ten keys at most (SPEC "Keyboard"), and the ⌘K command bar does what the letters did. Status, rating and ♥ are commands or clicks on the work page; provisional and the note are clicks there.

## Changes the mock proposes to the spec

The proposals this mock made, and where each one landed in SPEC.md:

1. **A Home view** at the top of the sidebar: the Continue shelf, the Lately diary, and the Recently Finished and Up Next shelves (the app later dropped Recently Finished: finishes show in Lately). The view shortcuts become ⌘1–⌘7 (Home first) instead of ⌘1–⌘6.
2. **Space for Quick Look**, a preview that opens only when you ask, so it doesn't break the no-modals rule. *Adopted: SPEC "Quick Look", with an edit row (status, stars, ♥) the mock doesn't have.*
3. **No stars on Library grid cards.** Ratings show in the list view, Tiers, Home's Lately cards ("Finished · ★★★★½") and Quick Look. The spec lists "small stars and ♥" on cards. *Adopted: a grid card shows stars only when the Library is sorted by rating.*
4. **"All" is the first status tab**, not the last, and statuses with zero entries are hidden. *Adopted: SPEC "Library".*
5. **Medium chips become an "All Media" popup** in the scope bar. *Adopted: SPEC "Library".*
6. **Stats is a year in covers with a written summary,** instead of "one scrolling page of eight panels". The mock covers the Activity panel's idea. *Adopted in SPEC revision 7; the app has since grown it into a written portrait of the whole library, with the year in covers as its second part (see the Screens table and SPEC "Stats"). The mock still shows only the year.*
7. **Mouse:** single click selects and double-click opens (as in Photos and Finder). Shelves, strips, diary rows and links open on a single click. *Adopted: SPEC "Library".*

## Not designed yet

Import and its review queue, loading and error states, the offline badge, API keys in Settings, About and attribution (TMDB, Last.fm), and real covers. The real covers will change the feel more than anything else here.

Built in the app without a design pass, and not yet reviewed in a real window (see the Screens table): the first-run welcome with the preset choice, the Diary, Roughly when?, the Settings editors (tier labels, media kinds, medium groups, palette prefixes, abbreviations, start again from a preset), the key hint line ("Movies need a TMDB key and games an IGDB key.") in the palette, Browse and Find on Sources, drag to rank in Tiers, the work page's suggestion rows and Add to Series dialog, the Hotkeys overlay, the Commonplace (the wall, the composer and the work page's Notes), and the Commonplace's map (trackpad pan and pinch, dragging one note onto another, and how sharp WebKit keeps the scaled cards' text are untested in a real window: it was checked in headless Chromium only).
