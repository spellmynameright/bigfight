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

- `art/backgrounds/<theme>/ground-key.png`, `deck-key.png` and `top.png`: the solid ground mass and the small floating deck, each seen from the side on a magenta backing, and the walking surface seen from above, with their prompts. `kit.json` says where each sprite's walking edge (`lip`), ends (`left`, `right`) and bottom are in source pixels, which part repeats (`tile`, equal ends for a sprite drawn whole), how many rows under the lip are made solid so the edge ends square (`band`), source pixels per world unit at its natural size (`unit`), the haze the masses fade into (`mist`), and the part of `top.png` that repeats (`top.crop`, with `top.overlap` pixels on each side to join; for a regular pattern, crop exactly one repeat plus the overlap).
- `python scripts/prepare-backgrounds.py <theme> --kits-only` keys the sprites on their measured backing, joins each repeating middle to itself along the seam where the two copies differ least, packs both strips into `public/backgrounds/<theme>/platforms.webp`, makes `top.webp` seamless, and writes every kit's layout to `src/stages/paintKits.ts`, with the painting's colours at each strip's ends. Without `--kits-only` it also prepares the theme's plates.
- `src/stages/paintedPlatforms.ts` draws every painting of a stage in one draw call. A painting's walking edge and ends are its collider's top and ends; it is scaled evenly to its platform's width, with a whole number of repeated middles, and is never stretched on one axis. Only the band down to the collider's bottom is drawn in the platforms' front plane. Everything lower is drawn on a card behind every fighter, so a fighter under a ledge is always drawn in front of it. The 3D top slab stays and carries the painted top. Its ends take the painting's own end colours, and nothing of it behind the painted front faces down or inward, so from any camera it never crosses the painting.
- The kit loads with the plates in `preloadStage`. A stage built before its kit is decoded, or whose kit failed, keeps the built platforms for the whole fight (the art never swaps in mid-fight), and the next fight tries again. `?look=classic` keeps the original platforms.

## Review and checks

Run `npm run dev` and visit `/bigfight/assets.html?family=stages&asset=rooftop` to browse all stages, or play the campaign normally.

`npm run check` and `npm run build` validate the source/build. `node scripts/check-backgrounds.mjs http://localhost:5192/bigfight/` uses an isolated Playwright context to check all 16 campaign levels, stage replacement, failed/late image loads, camera extremes at portrait/landscape/ultrawide sizes, and both quality tiers. It writes screenshots/results under the local `background-lab/campaign-captures/` review directory. Physical-device performance and online play are not measured by this art check.
