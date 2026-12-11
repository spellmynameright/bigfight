# Toon stage backgrounds

The default arena presentation uses generated scenery with the approved sculpted, low-detail toon direction. Platforms, collision, spawns, hazards, actors and simulation are independent of the images. `?look=classic` retains the original scenery.

| Environment | Where it appears | Layers |
| --- | --- | --- |
| Neon Rooftop | 1, 7 | far, near |
| Slime Cavern | 2 | far, near |
| Bone Graveyard | 3, 4 | far, near |
| Ghost Ship | 5, 6, 8 | far, near |
| Eagle Peak | 9, 10 | far, mid, near |
| Final Arena | 11, 12 | far, near |
| Lava Volcano | 13, 16 | far, near |
| Ice Kingdom | 14, 15 | far, near |
| Launch Field | Big Launch | far, world-space grandstands |

## Assets and rendering

- `art/backgrounds/<theme>/`: original generated PNG plates and exact prompts. Eagle Peak reuses the approved mockup. Built-in image generation produced the artwork; native alpha attempts failed earlier, so isolated overlays used a magenta backing.
- `scripts/prepare-backgrounds.py`: Pillow + NumPy normalization, narrow backing-color removal, two-source-pixel edge cleanup, and WebP encoding. Run with a Python environment containing those packages. Pass a theme name to prepare just that theme. No keying occurs in the game.
- `public/backgrounds/<theme>/`: 19 runtime WebP plates, all 1536 × 864, about 0.6 MB combined. Far plates are opaque; overlays contain alpha. Only the current stage's textures are requested, with normal browser caching; no runtime dependency or asset service was added.
- `src/stages/Scenery.ts`: camera-facing, non-repeating planes behind the stage; 20% overscan and bounded camera movement prevent uncovered edges across aspect ratios. Scroll factors are 0.08 far, 0.28 middle, 0.60 near. Launch Field uses the camera-facing far plate and repeats the grandstand as a world-space mesh along the runway. Decoded textures/mipmaps cost more GPU memory than compressed download sizes (roughly 7 MB per RGBA plate including mipmaps).
- Stage ownership disposes textures/materials/geometry. A fight start awaits `preloadStage`, so plates are on screen from the first frame. If they are late, a painted sky shows until they fade in, and it stays if they fail. Late loads cannot restore a disposed stage. The asset gallery requests a render when scenery readiness settles.

## Painted platforms

Every platform, ledge and ground mass is drawn from a painted kit in the same style as the plates. A kit lives beside its theme's plates:

- `art/backgrounds/<theme>/ground-*.png`: the ground, painted in pieces seen from the side on a magenta backing. `ground-0` is made from words on its own. Every other piece is the image tool's edit of `ground-0`, asked for another section of the same thing with different things on it: the middles (`ground-1`, `ground-2` and so on) are cut off by both sides of the image, and `ground-left` and `ground-right` end the ground. Being one step from the same base, no piece drifts from its look. Each piece keeps its exact prompt beside it. `deck-*.png` are the floating decks, `chain.png` the chain a deck may hang from, and `top.png` the walking surface seen from above.
- `kit.json` lists the ground's pieces in order, how deep the base piece's mass is from walking edge to underside in pixels (`depth`) and how far below that the painting may hang (`below`), how far under the walking edge, in world units, the painting is made solid so the edge ends square (`band`), and the ground's world width (`width`). Each deck lists its sprite's walking edge (`lip`), ends (`left`, `right`) and bottom in source pixels, its world width at its natural size and, for a hung deck, where its chains rise as shares of its length. `chain` says which part of `chain.png` is one repeat of its links and how wide they are in world units. `mist` is the haze the masses fade into, and `top.crop` the part of `top.png` that repeats (with `top.overlap` pixels on each side to join).
- `python scripts/prepare-backgrounds.py <theme> --kits-only` keys the sprites on their measured backing and levels any piece whose top edge bows. It scales every piece so its walking edge and underside lie the same distance apart, and joins each to the next on 192 columns they share: the new piece's rows of planks, stones or panels are moved, by at most 44 rows and fading out into the piece, to meet the rows they join, and the two are cut along the path where they differ least, so the ground reads as one painting in which nothing repeats. It writes two atlases per theme: `platforms-hd.webp` at the paintings' own size but never past 192 pixels per world unit, and never under 156.3 (one texel per screen pixel at the nearest camera on a 1080 pixel tall screen; it stops with an error below that), and `platforms.webp` for phones at 56 pixels per unit for the ground and at most 92 for decks, each at its own width. A ground longer than one atlas row carries on in the rows below. It makes `top.webp` seamless and writes every kit's layout to `src/stages/paintKits.ts`. Without `--kits-only` it also prepares the theme's plates.
- A device loads one of the two sets, chosen once from its screen: the sharp set when the screen's shorter side is at least 600 CSS pixels, the phone set otherwise (`src/stages/plates.ts`).
- `src/stages/paintedPlatforms.ts` draws every painting of a stage in one draw call. A painting's walking edge and ends are its collider's top and ends; it is scaled evenly to its platform's width and is never stretched on one axis. Floating decks take the kit's deck paintings in turn, so no deck painting shows more than twice. Only the band down to the collider's bottom is drawn in the platforms' front plane. Everything lower, and the chains above a hung deck, are drawn on a card behind every fighter, so a fighter under a ledge is always drawn in front of it. Both ends of each slab show the painting's own end column, front to back. The 3D top slab stays and carries the painted top.
- The kit loads with the plates in `preloadStage`. A stage built before its kit is decoded, or whose kit failed, keeps the built platforms for the whole fight (the art never swaps in mid-fight), and the next fight tries again. `?look=classic` keeps the original platforms.

## Review and checks

Run `npm run dev` and visit `/bigfight/assets.html?family=stages&asset=rooftop` to browse all stages, or play the campaign normally.

`npm run check` and `npm run build` validate the source/build. `node scripts/check-backgrounds.mjs http://localhost:5192/bigfight/` uses an isolated Playwright context to check all 16 campaign levels, stage replacement, failed/late image loads, camera extremes at portrait/landscape/ultrawide sizes, and both quality tiers. It writes screenshots/results under the local `background-lab/campaign-captures/` review directory. Physical-device performance and online play are not measured by this art check.
