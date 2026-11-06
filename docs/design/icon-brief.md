# App icon brief

A brief for generating Compendium's macOS app icon, for example with Codex. The prompt at the bottom is ready to paste.

## What the app is

Compendium is a personal library for everything you read, watch, play and listen to: manga, anime, books, films, shows, games and albums. It's a native Mac app that feels like it belongs next to Music, Books and Photos. It's calm, minimal and dark by default, and the covers carry all the colour.

## The mark

The sidebar already uses a simple mark: **three stacked slabs**, getting wider toward the bottom, like a stack of books or volumes seen from the side. The icon should grow out of that shape so the app and its icon feel like one thing.

Directions to explore, in order of preference:

1. **Stacked slabs.** Three rounded slabs, stacked and centred, each slightly wider than the one above. The bottom slab is the warm accent; the top two are off-white at two strengths. The idea is a collection piling up.
2. **A shelf of spines.** Four or five vertical spines of different heights and widths, standing on one baseline, with one spine in the accent colour.
3. **One cover with a ribbon.** A single portrait cover, slightly lifted, with a thin accent bookmark ribbon hanging from the top edge.

## Colour

| Role | Hex |
|---|---|
| Background (dark graphite, never pure black) | `#1C1E1F`, with a gentle lift to `#2A2D2F` at the top |
| Off-white | `#ECEAE5` |
| Accent (warm rust) | `#D2693E` |

Only one accent colour. No rainbow, no neon, no photo textures.

## Shape and format

- 1024 × 1024 px master.
- Follow Apple's macOS icon shape: a rounded square (squircle) with soft, real-feeling depth. Light comes from the top, the mark casts a small soft shadow, and the edge highlight is subtle. Don't make it flat clip-art, and don't make it a glossy 2010 skeuomorphic icon either.
- If it's built in Apple's Icon Composer (macOS 26), deliver it as separate layers so the system can render the Default, Dark, Clear and Tinted looks:
  - background
  - the back two slabs (or spines)
  - the accent slab
- It has to read at 16 px and 32 px in Finder and the menu bar, so keep the silhouette bold and simple: two or three shapes, no fine detail.
- No text, no letters, no logo type.

## Don'ts

- No artwork, characters or logos from any existing manga, film or game.
- No literal book photo, stack of DVDs, game controller, film reel or music note. It's for every medium at once, so it shouldn't pick one.
- No gradients across the mark itself beyond a soft light-to-shadow falloff.
- No outer glow, no lens flare, no sparkles.

## Deliverables

- `icon-1024.png`: the master, with the squircle and its shadow applied.
- `icon-layers/`: background, back shapes and accent shape as separate transparent PNGs or SVGs at 1024 px.
- A 16 px and 32 px preview, to check legibility.
- Light and dark variants, if the generator can't produce layers.

## Prompt

> Design a macOS app icon for "Compendium", a minimal personal media library app (books, manga, films, games, music). 1024×1024, Apple macOS rounded-square icon shape with soft realistic depth, light from the top. Dark graphite background (#1C1E1F lifting slightly to #2A2D2F at the top, never pure black). Centred mark: three stacked rounded slabs, each a little wider than the one above, like a stack of volumes seen from the side. The top two slabs are warm off-white (#ECEAE5) at full and 70% strength; the bottom slab is warm rust (#D2693E). Each slab casts a small soft shadow on the one below. Calm, premium and native-looking, like Apple's own Music or Books icons. Bold, simple silhouette that still reads at 16 px. No text, no letters, no photos, no characters, no glow, no sparkles, no extra colours. Also export the background, the two off-white slabs and the rust slab as separate transparent layers.
