"""Normalize generated scenery; remove keyed backing offline, never during gameplay.
Requires Pillow and NumPy. Sources/prompts live in art/backgrounds; runtime WebP in public.

Backdrop plates (far, mid-key, near-key) become one WebP each. A theme folder
that also holds `kit.json` gets its platform art built: the long ground mass
(ground-key.png) and the small floating deck (deck-key.png) are cut into a left
end, a middle that repeats without a seam, and a right end, and packed into
`platforms.webp`; top.png becomes the seamless `top.webp`. The layout of every
kit is written to src/stages/paintKits.ts, which the game reads.
"""
from argparse import ArgumentParser
import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
sources = ROOT / 'art/backgrounds'
KIT_SOURCES = {'ground-key', 'deck-key', 'top'}
# Rows of repeated edge pixels between the ground and deck strips, so mipmaps never mix them.
GUTTER = 16
TOP_SIZE = 512
# World units one repeat of the top texture covers, on both axes.
TOP_PERIOD = 3
# How deep each strip's real slab is below its walking edge, in world units
# (SOLID_DEPTH and ONE_WAY_DEPTH in src/stages/platformArt.ts).
SLAB_DEPTH = {'ground': 1.0, 'deck': 0.38}
# Painted pixels at each end of a row that give the slab's end its colour.
EDGE_SAMPLE = 6


def prepare_plates(directory: Path, destination: Path) -> None:
    for path in sorted(directory.glob('*.png')):
        if path.stem in KIT_SOURCES:
            continue
        image = Image.open(path).convert('RGBA')
        keyed = path.stem.endswith('-key')
        if keyed:
            data = np.array(image).astype(np.float32)
            # Key only pixels close to the backing color. A general magenta
            # suppression would also damage the graveyard's purple material.
            distance = np.maximum.reduce([255 - data[:, :, 0], data[:, :, 1], 255 - data[:, :, 2]])
            backing = distance < 60
            if directory.name in {'ice', 'rooftop', 'cavern', 'ghostship', 'peak'}:
                # These cool-colored overlays contain no purple surfaces; also
                # remove darkened key color trapped in gaps between objects.
                spill = np.minimum(data[:, :, 0], data[:, :, 2]) - data[:, :, 1]
                backing |= spill > 25
            if directory.name == 'launch':
                # The sky above the stands includes darker pink between the flags.
                # Keep the painted seats, including purple, below the roof.
                roof = int(data.shape[0] * .78)
                red, green, blue = np.moveaxis(data[:roof, :, :3], 2, 0)
                backing[:roof] |= (blue > red * .56) & (blue - green > 40) & (red - green > 52)
            alpha = np.where(backing, 0, 255).astype('uint8')
            # Remove two source edge pixels, then downsample for clean antialiasing.
            if directory.name == 'launch':
                # The flag ropes and lamp posts are only a few pixels wide.
                mask = Image.fromarray(alpha).filter(ImageFilter.MinFilter(3))
                interior = mask.filter(ImageFilter.MinFilter(3))
            else:
                mask = Image.fromarray(alpha).filter(ImageFilter.MinFilter(5))
                interior = mask.filter(ImageFilter.MinFilter(13))
            data[:, :, 3] = np.minimum(data[:, :, 3], np.array(mask))
            # Reconstruct the narrow edge band from adjacent interior colors.
            # This removes pink light baked into antialiasing without suppressing
            # purple surfaces elsewhere in the image or adding a gray fringe.
            occupied = data[:, :, 3] > 0
            known = np.array(interior) > 0
            data[:, :, :3], known = grow_colors(data[:, :, :3], known, occupied, 12)
            data[:, :, 3][occupied & ~known] = 0
            data[data[:, :, 3] == 0, :3] = 0
            image = Image.fromarray(data.astype('uint8'))
        image = image.resize((1536, 864), Image.Resampling.LANCZOS)
        name = path.stem.removesuffix('-key')
        if name == 'far':
            image = image.convert('RGB')
        save_webp(image, destination / f'{name}.webp', quality=88, exact=False)


def grow_colors(rgb: np.ndarray, known: np.ndarray, target: np.ndarray, steps: int) -> tuple[np.ndarray, np.ndarray]:
    """Fill `target` pixels that are not `known` from their known neighbours, one ring per step.

    Returns the colours and the pixels known afterwards.
    """
    rgb = rgb.copy()
    known = known.copy()
    for _ in range(steps):
        totals = np.zeros_like(rgb)
        counts = np.zeros(known.shape, dtype=np.float32)
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            neighbor = np.roll(known, (dy, dx), (0, 1))
            if dy == -1: neighbor[-1, :] = False
            if dy == 1: neighbor[0, :] = False
            if dx == -1: neighbor[:, -1] = False
            if dx == 1: neighbor[:, 0] = False
            totals += np.roll(rgb, (dy, dx), (0, 1)) * neighbor[:, :, None]
            counts += neighbor
        fill = target & ~known & (counts > 0)
        if not fill.any():
            break
        rgb[fill] = totals[fill] / counts[fill, None]
        known |= fill
    return rgb, known


def save_webp(image: Image.Image, output: Path, quality: int = 90, exact: bool = True) -> None:
    # `exact` keeps the colour under transparent pixels, which mipmaps blend in.
    image.save(output, 'WEBP', quality=quality, method=6, exact=exact)
    print(f'{output.relative_to(ROOT)}: {output.stat().st_size // 1024} KiB, {image.mode}, {image.size[0]}x{image.size[1]}')


def key_sprite(path: Path) -> np.ndarray:
    """RGBA float array of a sprite painted on a flat magenta backing.

    The backing colour is measured from the border (generated images come back
    as JPEG, so it is rarely pure #FF00FF). Edge pixels mixed with the backing
    are dropped and their colour rebuilt from the object's interior, so no pink
    fringe survives.
    """
    data = np.array(Image.open(path).convert('RGB')).astype(np.float32)
    border = np.concatenate([data[:4].reshape(-1, 3), data[-4:].reshape(-1, 3), data[:, :4].reshape(-1, 3), data[:, -4:].reshape(-1, 3)])
    backing = np.median(border, axis=0)
    distance = np.abs(data - backing).max(axis=2)
    # How magenta a pixel is: red and blue above green, as the backing is.
    # Greys and every other hue are the object even when they sit close to a
    # dark backing; pinkish pixels near the backing are its edge or its glow.
    magenta = np.minimum(data[:, :, 0], data[:, :, 2]) - data[:, :, 1]
    solid = ((distance > 90) | (magenta < 40)) & ~((magenta > 70) & (distance < 150))
    # A bright highlight on a purple surface can read as backing: fill specks
    # the object closes around that are not the backing itself, but never a
    # gap open to the outside.
    hard = Image.fromarray(np.where(solid, 255, 0).astype('uint8'))
    closed = np.array(hard.filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(7))) > 0
    outside = Image.fromarray(np.where(solid, 0, 255).astype('uint8'))
    ImageDraw.floodfill(outside, (0, 0), 128)
    solid |= closed & (np.array(outside) != 128) & (distance > 60)
    mask = np.array(Image.fromarray(np.where(solid, 255, 0).astype('uint8')).filter(ImageFilter.MinFilter(3))) > 0
    interior = np.array(Image.fromarray(np.where(mask, 255, 0).astype('uint8')).filter(ImageFilter.MinFilter(7))) > 0
    rgb, _ = grow_colors(data, interior, mask, 6)
    # Soften the cut edge inward only, so no backing colour is ever let back in.
    hard = Image.fromarray(np.where(mask, 255, 0).astype('uint8'))
    soft = np.array(hard.filter(ImageFilter.GaussianBlur(1.2))).astype(np.float32)
    alpha = np.where(mask, np.clip((soft - 128) * 2, 0, 255), 0.0)
    return np.dstack([rgb, alpha])


def seam_blend(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Joins two overlapping bands along the vertical path where they differ least.

    Left of the path comes from `a`, right of it from `b`, with a two pixel
    feather, so the cut follows a gap between planks or stones.
    """
    height, width = a.shape[:2]
    err = ((a[:, :, :3] - b[:, :, :3]) ** 2).sum(axis=2) + ((a[:, :, 3] - b[:, :, 3]) ** 2) * 2
    cost = err.copy()
    for y in range(1, height):
        prev = cost[y - 1]
        left = np.concatenate([[np.inf], prev[:-1]])
        right = np.concatenate([prev[1:], [np.inf]])
        cost[y] += np.minimum(np.minimum(left, prev), right)
    # Keep the cut away from the band's own edges.
    margin = max(2, width // 8)
    seam = np.zeros(height, dtype=int)
    last = cost[-1].copy()
    last[:margin] = np.inf
    last[-margin:] = np.inf
    seam[-1] = int(np.argmin(last))
    for y in range(height - 2, -1, -1):
        x = seam[y + 1]
        lo, hi = max(margin, x - 1), min(width - margin, x + 2)
        seam[y] = lo + int(np.argmin(cost[y, lo:hi]))
    xs = np.arange(width)[None, :]
    weight = np.clip((xs - seam[:, None] + 1.5) / 3.0, 0, 1)[:, :, None]
    return a * (1 - weight) + b * weight


def cut_strip(sprite: np.ndarray, cut: dict) -> tuple[np.ndarray, list[int]]:
    """The left end, the repeating middle and the right end of a sprite, side by side.

    The middle runs from tile[0] to tile[1]. Its last `overlap` columns are
    joined into what comes before tile[0], so copies laid end to end continue
    each other; the right end's first `overlap` columns are joined the same way,
    so it follows the middle as well as the left end does.
    """
    left, right = cut['left'], cut['right']
    t0, t1 = cut['tile']
    overlap = cut['overlap']
    rows = sprite[cut['lip']:cut['bottom']]
    cap_left = rows[:, left:t0].copy()
    tile = rows[:, t0:t1].copy()
    cap_right = rows[:, t1:right].copy()
    # A strip with no middle (t0 == t1) is one piece, scaled to fit as a whole.
    if t1 > t0:
        tile[:, -overlap:] = seam_blend(rows[:, t1 - overlap:t1], rows[:, t0 - overlap:t0])
        cap_right[:, :overlap] = seam_blend(rows[:, t0:t0 + overlap], rows[:, t1:t1 + overlap])
    strip = np.concatenate([cap_left, tile, cap_right], axis=1)
    # The walking edge is drawn over its whole length: fill gaps in the top band
    # from the nearest painted pixel in the same row, so the lip ends square.
    band = cut['band']
    for y in range(band):
        row = strip[y]
        solid = np.nonzero(row[:, 3] > 128)[0]
        if solid.size == 0:
            continue
        nearest = solid[np.clip(np.searchsorted(solid, np.arange(row.shape[0])), 0, solid.size - 1)]
        before = solid[np.clip(np.searchsorted(solid, np.arange(row.shape[0])) - 1, 0, solid.size - 1)]
        pick = np.where(np.abs(before - np.arange(row.shape[0])) < np.abs(nearest - np.arange(row.shape[0])), before, nearest)
        empty = row[:, 3] <= 128
        row[empty, :3] = row[pick[empty], :3]
        row[empty, 3] = 255
    return strip, [t0 - left, t1 - t0, right - t1]


def resize(array: np.ndarray, width: int, height: int) -> np.ndarray:
    # Premultiply so transparent colour does not bleed into edges while scaling.
    alpha = array[:, :, 3:4] / 255
    premul = np.dstack([array[:, :, :3] * alpha, array[:, :, 3:4]])
    image = Image.fromarray(np.clip(premul, 0, 255).astype('uint8'))
    scaled = np.array(image.resize((width, height), Image.Resampling.LANCZOS)).astype(np.float32)
    a = scaled[:, :, 3:4]
    rgb = np.where(a > 0, scaled[:, :, :3] * 255 / np.maximum(a, 1), 0)
    return np.dstack([np.clip(rgb, 0, 255), a])


def strip_layout(cut: dict) -> dict:
    """Atlas pixel sizes of a strip, from its cuts and scale (source pixels times `scale`)."""
    scale = cut['scale']
    widths = [cut['tile'][0] - cut['left'], cut['tile'][1] - cut['tile'][0], cut['right'] - cut['tile'][1]]
    sizes = [round(w * scale) for w in widths]
    return {
        'capLeft': sizes[0], 'tile': sizes[1], 'capRight': sizes[2],
        'height': round((cut['bottom'] - cut['lip']) * scale),
        'pxPerUnit': round(cut['unit'] * scale, 3),
    }


def kit_layout(kit: dict) -> dict:
    ground = strip_layout(kit['ground'])
    deck = strip_layout(kit['deck'])
    ground['y'] = 0
    deck['y'] = ground['height'] + GUTTER
    width = max(ground['capLeft'] + ground['tile'] + ground['capRight'], deck['capLeft'] + deck['tile'] + deck['capRight'])
    height = deck['y'] + deck['height']
    return {
        'width': (width + 3) // 4 * 4, 'height': (height + 3) // 4 * 4,
        'mist': kit['mist'], 'ground': ground, 'deck': deck, 'topPeriod': TOP_PERIOD,
    }


def place(atlas: np.ndarray, strip: np.ndarray, sizes: list[int], layout: dict) -> None:
    x = 0
    pieces = np.split(strip, np.cumsum(sizes)[:-1], axis=1)
    for piece, width in zip(pieces, [layout['capLeft'], layout['tile'], layout['capRight']]):
        if width == 0:
            continue
        atlas[layout['y']:layout['y'] + layout['height'], x:x + width] = resize(piece, width, layout['height'])
        x += width


def edge_colors(atlas: np.ndarray, strip: dict, depth: float) -> list[str]:
    """The painting's colour at both ends of a strip, over the rows the slab's
    end face covers: one colour for the upper half and one for the lower."""
    rows = max(2, min(strip['height'], round(depth * strip['pxPerUnit'])))
    band = atlas[strip['y']:strip['y'] + rows].astype(np.float32)
    samples = []
    for row in band:
        solid = np.flatnonzero(row[:, 3] > 200)
        if len(solid) >= 2 * EDGE_SAMPLE:
            samples.append(np.concatenate([row[solid[:EDGE_SAMPLE], :3], row[solid[-EDGE_SAMPLE:], :3]]).mean(axis=0))
    if not samples:
        raise SystemExit(f'no painted pixels at the ends of the strip at atlas row {strip["y"]}')
    half = len(samples) // 2
    return [
        '0x' + ''.join(f'{round(v):02x}' for v in np.mean(part, axis=0))
        for part in (samples[:max(1, half)], samples[half:])
    ]


def wrap_columns(image: np.ndarray, overlap: int) -> np.ndarray:
    """Trims the overlap from both sides and blends the right edge into what lay left of the trim."""
    t0, t1 = overlap, image.shape[1] - overlap
    out = image[:, t0:t1].copy()
    out[:, -overlap:] = seam_blend(image[:, t1 - overlap:t1], image[:, t0 - overlap:t0])
    return out


def seamless(image: np.ndarray, overlap: int) -> np.ndarray:
    """Makes a texture wrap on both axes with a least-difference seam. A crop
    of exactly one repeat of a pattern, plus the overlap on each side, keeps
    the pattern whole."""
    return wrap_columns(wrap_columns(image, overlap).transpose(1, 0, 2), overlap).transpose(1, 0, 2)


def prepare_kit(directory: Path, destination: Path, kit: dict) -> None:
    layout = kit_layout(kit)
    atlas = np.zeros((layout['height'], layout['width'], 4), dtype=np.float32)
    for name in ('ground', 'deck'):
        strip, sizes = cut_strip(key_sprite(directory / f'{name}-key.png'), kit[name])
        place(atlas, strip, sizes, layout[name])
    # Gutter: the ground strip's last row repeated down to the deck strip.
    ground = layout['ground']
    atlas[ground['height']:layout['deck']['y']] = atlas[ground['height'] - 1]
    # Colour under transparent pixels comes from the nearest painted pixel, so
    # mipmaps fade edges to the object's colour and never to black.
    painted = atlas[:, :, 3] > 0
    atlas[:, :, :3], _ = grow_colors(atlas[:, :, :3], painted, np.ones(painted.shape, bool), 24)
    save_webp(Image.fromarray(np.clip(atlas, 0, 255).astype('uint8')), destination / 'platforms.webp')

    top = np.array(Image.open(directory / 'top.png').convert('RGB')).astype(np.float32)
    x0, y0, x1, y1 = kit['top']['crop']
    crop = np.dstack([top[y0:y1, x0:x1], np.full((y1 - y0, x1 - x0), 255.0)])
    tile = seamless(crop, kit['top']['overlap'])
    image = Image.fromarray(np.clip(tile[:, :, :3], 0, 255).astype('uint8')).resize((TOP_SIZE, TOP_SIZE), Image.Resampling.LANCZOS)
    save_webp(image, destination / 'top.webp')


def write_layouts(layouts: dict) -> None:
    lines = [
        '// Written by scripts/prepare-backgrounds.py from art/backgrounds/<theme>/kit.json. Do not edit by hand.',
        "import type { StageTheme } from '../data/types';",
        '',
        '/** One strip of a theme\'s platform atlas: a left end, a middle that repeats, a right end. */',
        'export interface PaintStrip {',
        '  /** Atlas row of the walking edge. */',
        '  y: number;',
        '  height: number;',
        '  capLeft: number;',
        '  tile: number;',
        '  capRight: number;',
        '  /** Atlas pixels per world unit at the strip\'s natural size. */',
        '  pxPerUnit: number;',
        '  /** The painting\'s colour at the strip\'s ends, upper and lower, for the slab\'s end faces. */',
        '  edge: readonly [number, number];',
        '}',
        '',
        'export interface PaintKit {',
        '  width: number;',
        '  height: number;',
        '  /** The backdrop\'s haze, which the bottom of each mass fades into. */',
        '  mist: number;',
        '  ground: PaintStrip;',
        '  deck: PaintStrip;',
        '  /** World units one repeat of the top texture covers. */',
        '  topPeriod: number;',
        '}',
        '',
        'export const PAINT_KITS: Partial<Record<StageTheme, PaintKit>> = {',
    ]
    for theme, layout in layouts.items():
        strip = lambda s: '{ ' + ', '.join(f'{k}: {s[k]}' for k in ('y', 'height', 'capLeft', 'tile', 'capRight', 'pxPerUnit')) + f", edge: [{', '.join(s['edge'])}] }}"
        lines.append(f'  {theme}: {{')
        lines.append(f"    width: {layout['width']}, height: {layout['height']}, mist: 0x{layout['mist'].lstrip('#').lower()}, topPeriod: {layout['topPeriod']},")
        lines.append(f"    ground: {strip(layout['ground'])},")
        lines.append(f"    deck: {strip(layout['deck'])},")
        lines.append('  },')
    lines.append('};')
    (ROOT / 'src/stages/paintKits.ts').write_text('\n'.join(lines) + '\n')
    print('src/stages/paintKits.ts')


def main() -> None:
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('themes', nargs='*', metavar='THEME', help='background folders to prepare (default: all)')
    parser.add_argument('--kits-only', action='store_true', help='build only the platform kits, not the backdrop plates')
    options = parser.parse_args()
    for theme in options.themes:
        if Path(theme).name != theme or not (sources / theme).is_dir():
            parser.error(f'unknown theme: {theme}')
    layouts = {}
    for directory in sorted(sources.iterdir()):
        if not directory.is_dir():
            continue
        kit_file = directory / 'kit.json'
        kit = json.loads(kit_file.read_text()) if kit_file.exists() else None
        destination = ROOT / 'public/backgrounds' / directory.name
        if not options.themes or directory.name in options.themes:
            destination.mkdir(parents=True, exist_ok=True)
            if not options.kits_only:
                prepare_plates(directory, destination)
            if kit:
                prepare_kit(directory, destination, kit)
        if kit:
            layout = kit_layout(kit)
            atlas = np.array(Image.open(destination / 'platforms.webp').convert('RGBA'))
            for name in ('ground', 'deck'):
                layout[name]['edge'] = edge_colors(atlas, layout[name], SLAB_DEPTH[name])
            layouts[directory.name] = layout
    write_layouts(layouts)


if __name__ == '__main__':
    main()
