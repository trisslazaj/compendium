# App icon

<img src="icon-1024.png" width="160" alt="Compendium app icon: a tall pale slab with a small rust door at its base, on graphite">

**The doorway.** A tall slab with a small lit door at its base. The slab has a cover's proportions, so the idea is that every cover is a door into a world. The huge-structure-and-tiny-door scale is a quiet nod to BLAME!, with none of the ornament.

## Files

| File | What it is |
|---|---|
| `icon.svg` | The master: full icon on the macOS grid (an 824 px body inset 100 px on a 1024 canvas), with soft gradients and a drop shadow |
| `icon-small.svg` | Hand-tuned for 16 and 32 px: flat fills, no shadows, a wider side face and a much bigger door, so the door still reads at a few pixels |
| `mark.svg` | The mark on its own, no background. Switches colours for light and dark mode. The sidebar uses the same shapes inline (`src/ui/components/Shell.tsx`) |
| `layers/` | Background, slab and door as separate full-bleed 1024 SVGs, for Apple's Icon Composer |
| `AppIcon.iconset/` | Generated PNGs at every size macOS asks for. `electrobun.config.ts` points `build.mac.icons` here |
| `icon-1024.png` | Generated 1024 px render, for READMEs and previews |
| `build.sh` | Regenerates the PNGs from the SVGs |

## Changing it

Edit `icon.svg` (and `icon-small.svg` if the shapes move), then run:

```sh
assets/icon/build.sh
```

It renders with headless Google Chrome, resizes with ImageMagick (`magick`) and checks the set with `iconutil`. 16 and 32 px come from `icon-small.svg`; 64 px and up come from `icon.svg`. The next `./hutch run build` bundles the new set.

## Construction

All art is drawn on a full-bleed 1024 canvas. `icon.svg` then scales it by 0.8047 into the 824 px body.

| Shape | Full-bleed geometry | Colour |
|---|---|---|
| Background | the whole canvas; corner radius 230 (22.5%) | `#2E3133` at the top to `#1C1E1F` at the bottom |
| Slab front | x 288, y 144, 384 × 736 | `#F3F1EC` to `#DFDCD5` (flat: `#ECEAE5`) |
| Slab side | from the front's right edge, 76 wide, top edge sloping down 56 | `#9D9B96` to `#75746F` (flat: `#8E8D89`) |
| Door | centred on the front, 80 × 152, sitting on the base | `#E4804F` to `#C75C31` (flat: `#D2693E`, the app's accent) |

The colours are the app's own tokens (see `docs/design/README.md`). Light comes from the top; the only effects are the vertical gradients, a soft contact shadow under the slab and the macOS drop shadow. Don't add glow, texture, text or a second accent colour.

## Liquid Glass (optional, later)

macOS 26 can render icons in Default, Dark, Clear and Tinted looks. That needs an `.icon` file from Icon Composer, which needs Xcode. To make one, import the three SVGs in `layers/` as separate layers in Icon Composer, save as `AppIcon.icon` here, and point `build.mac.icons` at it instead. Electrobun compiles it with `actool` and still writes a `.icns` fallback.
