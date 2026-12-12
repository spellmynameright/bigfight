"""Normalize generated scenery; remove keyed backing offline, never during gameplay.
Requires Pillow and NumPy. Sources/prompts live in art/backgrounds; runtime WebP in public.

Backdrop plates (far, mid-key, near-key) become one WebP each. Where the kit
names a haze for a plate, the part of it behind the fighters is softened toward
the haze colour before saving (see `haze`); where it names a deepen, that part
is deepened and saturated instead (see `deepen`). A theme folder that also holds
`kit.json` gets its platform art built. The ground is one long
painting joined from several different paintings laid in the kit's order (a
left end, the middle pieces, a right end), each keyed off its magenta backing,
lined up on its walking edge and joined to the next along the path where the
two differ least. Each floating deck is one painting. A deck may hang from
chains, cut from `chain.png` into one repeat of its links.

Every kit is packed twice: `platforms-hd.webp` holds the strips at their own
density, sharp at the nearest camera on a large screen, and `platforms.webp`
the smaller set phones load. A strip longer than an atlas row wraps onto the
next row. top.png becomes the seamless `top.webp`. The layout of every kit is
written to src/stages/paintKits.ts, which the game reads.
"""
from __future__ import annotations

from argparse import ArgumentParser
import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
sources = ROOT / 'art/backgrounds'
PLATE_SOURCES = {'far', 'mid-key', 'near-key'}
# Rows of repeated edge pixels between atlas rows, so mipmaps never mix them.
GUTTER = 16
TOP_SIZE = 512
# World units one repeat of the top texture covers, on both axes.
TOP_PERIOD = 3
# One texel per screen pixel at 1920x1080 at the nearest fight camera: the
# platforms' front plane is 9 units from it, under a 42 degree view
# (CAM_NEAR and PAINT_Z in src/stages). The desktop set never falls below it.
SHARP_UNIT = 156.3
# Only within SHARP_REACH units under a walking edge: deeper rock, seen only
# from the wider views, may be as coarse as DEEP_UNIT (six tenths of it).
SHARP_REACH = 1.5
DEEP_UNIT = 93.8
# The desktop set is brought down to this density where a painting is denser:
# more is not seen at 1920x1080 and only costs memory and atlas room. A kit's
# ground may ask for less (`desktopUnit`), never under SHARP_UNIT.
DESKTOP_UNIT = 192
# The phone set: the ground at this density, a deck at most at PHONE_DECK_UNIT
# of its own width. A 390 pixel tall phone screen at the game's 1.5 pixel ratio
# needs 85; a deck painting drawn on a narrower deck (7 units on 5) stays near 130.
PHONE_GROUND_UNIT = 56
PHONE_DECK_UNIT = 92
# The ground's underside, repainted sharp in close-ups of one guide painting of
# the whole mass: how far each close-up may have drifted from its place in the
# guide (guide pixels, and share of its size), the shadow the ground's own
# painting casts on it (how dark, how far down and how soft, in world units),
# and the phone and desktop sets' densities for it. The desktop's is a little
# over SHARP_UNIT: an underside hangs at least a unit under the walking edge,
# and the widest at 192 would pass the atlas size and a stage's 64 MiB.
UNDER_SHIFT = 8
UNDER_SCALES = (0.97, 0.985, 1.0, 1.015, 1.03)
UNDER_SHADOW = (0.45, 0.1, 0.12)
PHONE_UNDER_UNIT = 48
DESKTOP_UNDER_UNIT = 160
# Painted iron (rings, chains) is greyer than this; wood and lit details are not.
IRON_SATURATION = 0.3
# Rows a grey run must hold for cut_grey() to end the ground there, and the units its cut line is smoothed over.
GREY_RUN = 4
GREY_SMOOTH = 0.12
# The least share of the guide's outline the joined underside must keep (overlap over union).
UNDER_MATCH = 0.9
# The most of the guide's inside the joined underside may leave unpainted: a hole there shows the sky through rock.
UNDER_HOLES = 0.002
# The share of the ground's middle its depth is read over, and the share its
# underside's outline is read over: the middle three quarters, as an island's
# ends taper away.
DEPTH_SPAN = 0.02
OUTLINE_SPAN = 0.75
# Widest atlas row; a longer strip wraps onto the rows below. No atlas is
# taller than ATLAS_HEIGHT, the largest texture every device takes.
ATLAS_WIDTH = 4096
ATLAS_HEIGHT = 4096
# How many row counts the platforms atlas tries for its ground, from the fewest that fit.
PACK_TRIES = 4
# Columns of the strip repeated on each side of a wrapped row, so filtering
# and mipmaps never reach past it.
WRAP_PAD = 32
# Columns two neighbouring ground pieces share, and the width of the soft
# join along the path through them.
PIECE_OVERLAP = 192
JOIN_FEATHER = 10
# How far either side of a join its colours are evened out, and over how many
# rows each row's difference is averaged.
JOIN_REACH = 300
EVEN_ROWS = 15
# At a join the piece's rows are moved, at most ROW_SHIFT rows, to meet the
# strip's rows of planks, stones or panels; the move fades out over ROW_FADE
# columns into the piece. Each row it moves off the diagonal costs ROW_STEP.
ROW_SHIFT = 44
ROW_FADE = 320
ROW_STEP = 0.5
# Trailing rows over which a piece's row moves are smoothed.
ROW_SMOOTH = 13
# Columns over which the trim band fades in at each end, and rows at its foot.
TRIM_FADE = 64
TRIM_FADE_ROWS = 10
# How far each piece's colours move toward the ground's shared average.
COLOR_MATCH = 0.6
# How far, in rows, a piece's top edge may wander before it is refused.
LIP_SPREAD = 8
# Columns whose top edge lies further than this from the median are left out of
# the curve a bowed piece is levelled by.
STRAIGHT_REACH = 15


def prepare_plates(directory: Path, destination: Path, kit: dict | None = None) -> None:
    for path in sorted(directory.glob('*.png')):
        if path.stem not in PLATE_SOURCES:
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
        if kit and name in kit.get('haze', {}).get('plates', {}):
            image = Image.fromarray(haze(np.array(image.convert('RGBA')), kit['haze'], kit['haze']['plates'][name]))
        if kit and name in kit.get('deepen', {}).get('plates', {}):
            image = Image.fromarray(deepen(np.array(image.convert('RGBA')), kit['deepen'], kit['deepen']['plates'][name]))
        if name == 'far':
            image = image.convert('RGB')
        save_webp(image, destination / f'{name}.webp', quality=88, exact=False)


def to_linear(srgb: np.ndarray) -> np.ndarray:
    return np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)


def to_srgb(linear: np.ndarray) -> np.ndarray:
    linear = np.clip(linear, 0, 1)
    return np.where(linear <= 0.0031308, linear * 12.92, 1.055 * np.power(linear, 1 / 2.4) - 0.055)


def haze(rgba: np.ndarray, settings: dict, strength: float) -> np.ndarray:
    """Lays a thin haze of settings['colour'] over a plate from settings['top']
    (a share of its height, where the highest jump reaches) down, faded in over
    settings['fade'] above it: each pixel moves `strength` of the way to the
    haze colour, in linear light, as distant air does. Dark shapes behind the
    fighters lift and every shape there loses some contrast, while the plate
    keeps its drawing and, with a colour taken from the place, its mood."""
    height = rgba.shape[0]
    rows = (np.arange(height) + 0.5) / height
    top, fade = settings['top'], settings['fade']
    t = np.clip((rows - (top - fade)) / fade, 0, 1)
    weight = (t * t * (3 - 2 * t) * strength)[:, None, None]
    colour = to_linear(np.array([int(settings['colour'][i:i + 2], 16) for i in (1, 3, 5)]) / 255.0)
    rgb = to_linear(rgba[..., :3] / 255.0)
    out = rgba.astype(np.float64)
    out[..., :3] = to_srgb(rgb + (colour - rgb) * weight) * 255
    return np.clip(np.round(out), 0, 255).astype(np.uint8)


def deepen(rgba: np.ndarray, settings: dict, strength: float) -> np.ndarray:
    """Deepens a pale plate behind the fight, from settings['top'] (a share of
    its height) down, faded in over settings['fade'] above it: in linear light
    each colour's distance from its own grey grows by settings['saturation'] and
    the whole is scaled by settings['gain'], moved `strength` of the way there.
    The drawing keeps its shapes and hues and lit details (settings['keep'], as
    in grade_body) keep their glow, so the city reads lit and coloured, not
    washed: the pale bodies of the cast stand off it."""
    height = rgba.shape[0]
    rows = (np.arange(height) + 0.5) / height
    top, fade = settings['top'], settings['fade']
    t = np.clip((rows - (top - fade)) / fade, 0, 1)
    weight = np.broadcast_to((t * t * (3 - 2 * t) * strength)[:, None], rgba.shape[:2]).astype(np.float64)
    if 'keep' in settings:
        weight = weight * (1 - lit_details(rgba[..., :3].astype(np.float32), settings['keep']))
    rgb = to_linear(rgba[..., :3] / 255.0)
    grey = (0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2])[..., None]
    graded = (grey + (rgb - grey) * settings['saturation']) * settings['gain']
    out = rgba.astype(np.float64)
    out[..., :3] = to_srgb(rgb + (graded - rgb) * weight[..., None]) * 255
    return np.clip(np.round(out), 0, 255).astype(np.uint8)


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
    as JPEG, so it is rarely pure #FF00FF); where the object covers most of the
    border (a close-up from the middle of a mass), from the border's pure
    backing pixels alone, or, with almost none, it is the #FF00FF every
    prompt asks for. Edge pixels mixed with the backing are dropped and their
    colour rebuilt from the object's interior, so no pink fringe survives.
    """
    data = np.array(Image.open(path).convert('RGB')).astype(np.float32)
    border = np.concatenate([data[:4].reshape(-1, 3), data[-4:].reshape(-1, 3), data[:, :4].reshape(-1, 3), data[:, -4:].reshape(-1, 3)])
    backing = np.median(border, axis=0)
    pure = (border[:, 0] - border[:, 1] > 120) & (border[:, 2] - border[:, 1] > 60) & (border[:, 1] < 80)
    if not (backing[0] - backing[1] > 90 and backing[2] - backing[1] > 50):
        backing = np.median(border[pure], axis=0) if pure.mean() > 0.02 else np.array([255.0, 0.0, 255.0], np.float32)
    distance = np.abs(data - backing).max(axis=2)
    # How magenta a pixel is: red and blue above green, as the backing is.
    # Greys and every other hue are the object even when they sit close to a
    # dark backing; pinkish pixels near the backing are its edge or its glow.
    magenta = np.minimum(data[:, :, 0], data[:, :, 2]) - data[:, :, 1]
    solid = ((distance > 90) | (magenta < 40)) & ~((magenta > 70) & (distance < 150))
    # Lilac and violet stone can sit near the backing in distance, but its
    # magenta is a small share of its brightness, where the backing's is most.
    solid |= (magenta < 0.35 * np.maximum(data[:, :, 0], data[:, :, 2])) & (distance > 50)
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


def seam_blend(a: np.ndarray, b: np.ndarray, feather: float = 3.0) -> np.ndarray:
    """Joins two overlapping bands along the vertical path where they differ least.

    Left of the path comes from `a`, right of it from `b`, blended over
    `feather` pixels, so the cut follows a gap between planks or stones.
    """
    height, width = a.shape[:2]
    err = ((a[:, :, :3] - b[:, :, :3]) ** 2).sum(axis=2) + ((a[:, :, 3] - b[:, :, 3]) ** 2) * 2
    cost = err.copy()
    for y in range(1, height):
        prev = cost[y - 1]
        left = np.concatenate([[np.inf], prev[:-1]])
        right = np.concatenate([prev[1:], [np.inf]])
        cost[y] += np.minimum(np.minimum(left, prev), right)
    # Keep the cut, and its feather, away from the band's own edges.
    margin = max(2, width // 8, int(feather))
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
    weight = np.clip((xs - seam[:, None] + feather / 2) / feather, 0, 1)[:, :, None]
    return a * (1 - weight) + b * weight


def fill_band(strip: np.ndarray, band: int) -> None:
    """Draws the walking edge over the strip's whole length: gaps in its top
    `band` rows take the nearest painted pixel in the same row, so the lip ends
    square at both ends."""
    for y in range(band):
        row = strip[y]
        solid = np.nonzero(row[:, 3] > 128)[0]
        if solid.size == 0:
            continue
        columns = np.arange(row.shape[0])
        after = solid[np.clip(np.searchsorted(solid, columns), 0, solid.size - 1)]
        before = solid[np.clip(np.searchsorted(solid, columns) - 1, 0, solid.size - 1)]
        pick = np.where(np.abs(before - columns) < np.abs(after - columns), before, after)
        empty = row[:, 3] <= 128
        row[empty, :3] = row[pick[empty], :3]
        row[empty, 3] = 255


def find_edges(sprite: np.ndarray) -> tuple[int, int, float]:
    """A piece's walking edge and keel rows, and how far its top edge strays.

    The walking edge is the median first painted row over the middle columns
    (an eighth of the image in from each end of the painting, so a rounded end
    is left out); the keel is the last row painted across most of them. The
    spread is the range of first painted rows over those columns, 5th to 95th
    percentile.
    """
    margin = sprite.shape[1] // 8
    painted = np.nonzero((sprite[:, :, 3] > 128).any(axis=0))[0]
    start, end = (painted.min(), painted.max() + 1) if painted.size else (0, sprite.shape[1])
    columns = sprite[:, start + margin:max(start + margin + 1, end - margin), 3] > 128
    painted = columns.any(axis=0)
    first = np.argmax(columns, axis=0)[painted]
    lip = int(np.median(first))
    keel = int(np.nonzero(columns.mean(axis=1) > 0.6)[0].max())
    return lip, keel, float(np.percentile(first, 95) - np.percentile(first, 5))


def straighten(sprite: np.ndarray) -> np.ndarray:
    """Levels a piece whose top edge bows (as a wide lens draws a long object):
    each column moves up or down by a curve fitted to the top edge, so the
    walking edge and everything under it lie level. Columns where the edge
    turns away (a rounded end) neither shape the curve nor stretch it."""
    solid = sprite[:, :, 3] > 128
    first = np.argmax(solid, axis=0).astype(np.float64)
    painted = np.nonzero(solid.any(axis=0))[0]
    if painted.size == 0:
        return sprite
    median = np.median(first[painted])
    near = painted[np.abs(first[painted] - median) < STRAIGHT_REACH]
    if near.size < sprite.shape[1] // 4:
        return sprite
    columns = np.clip(np.arange(sprite.shape[1]), near.min(), near.max())
    fit = np.polyval(np.polyfit(near, first[near], 2), columns)
    shift = np.round(fit - np.median(fit[near])).astype(int)
    if np.abs(shift).max() < 2:
        return sprite
    rows = np.arange(sprite.shape[0])[:, None] + shift[None, :]
    inside = (rows >= 0) & (rows < sprite.shape[0])
    out = sprite[np.clip(rows, 0, sprite.shape[0] - 1), np.arange(sprite.shape[1])[None, :]]
    out[~inside] = 0
    return out


def even_out(left: np.ndarray, right: np.ndarray, reach: int, overlap: int) -> None:
    """Moves the colours of two paintings that share `overlap` columns (the
    left's last, the right's first) toward each other, row by row (two
    paintings may shade their rows differently): halfway across the shared
    columns, fading to nothing `reach` columns beyond them, so no step in tone
    shows wherever the join is cut."""
    def rows(part: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        solid = (part[:, :, 3] > 200)[:, :, None]
        count = solid.sum(axis=1)
        return (part[:, :, :3] * solid).sum(axis=1) / np.maximum(count, 1), count[:, 0] > 16
    a, a_ok = rows(left[:, -overlap:])
    b, b_ok = rows(right[:, :overlap])
    both = a_ok & b_ok
    if not both.any():
        return
    delta = np.where(both[:, None], a - b, 0.0)
    kernel = np.ones(EVEN_ROWS) / EVEN_ROWS
    smooth = lambda v: np.convolve(np.pad(v, EVEN_ROWS // 2, mode='edge'), kernel, mode='valid')
    delta = np.stack([smooth(delta[:, c]) for c in range(3)], axis=1) / np.maximum(smooth(both.astype(np.float64)), 1e-3)[:, None]
    ramp = np.concatenate([np.linspace(0, 0.5, reach), np.full(overlap, 0.5)])[-left.shape[1]:]
    left[:, -ramp.size:, :3] -= ramp[None, :, None] * delta[:, None, :]
    ramp = np.concatenate([np.full(overlap, 0.5), np.linspace(0.5, 0, reach)])[:right.shape[1]]
    right[:, :ramp.size, :3] += ramp[None, :, None] * delta[:, None, :]


def row_profile(region: np.ndarray) -> np.ndarray:
    """How strongly each row of a band changes from the row above it: over its painted pixels, where
    the seams between rows of planks, stones or panels stand out as peaks, and in how much of the row
    is painted, so the painting's own underside (a keel, a rock's foot) lines up too."""
    lum = region[:, :, :3] @ np.array([0.3, 0.59, 0.11], np.float32)
    step = np.abs(np.diff(lum, axis=0))
    solid = region[1:, :, 3] > 200
    rows = (step * solid).sum(axis=1) / np.maximum(solid.sum(axis=1), 1)
    cover = (region[:, :, 3] > 128).mean(axis=1)
    rows = rows + 255 * np.abs(np.diff(cover))
    rows = np.concatenate([[0.0], rows])
    return (rows - rows.mean()) / (rows.std() + 1e-6)


def row_moves(strip_end: np.ndarray, piece_start: np.ndarray) -> np.ndarray:
    """For each row of the strip, how many rows further down the piece holds the row that meets it: the two
    bands' row profiles matched row by row (dynamic time warping) within ROW_SHIFT rows, the walking edge fixed."""
    a, b = row_profile(strip_end), row_profile(piece_start)
    height = a.size
    band = ROW_SHIFT
    cost = np.full((height, 2 * band + 1), np.inf)
    move = np.zeros((height, 2 * band + 1), np.int8)
    # cost[i, k]: strip row i met by piece row i + k - band.
    cost[0, band] = (a[0] - b[0]) ** 2
    offsets = np.arange(-band, band + 1)
    for i in range(1, height):
        j = i + offsets
        inside = (j >= 0) & (j < height)
        local = np.where(inside, (a[i] - b[np.clip(j, 0, height - 1)]) ** 2, np.inf)
        prev = cost[i - 1]
        choice = np.stack([prev,
                           np.concatenate([prev[1:], [np.inf]]) + ROW_STEP,
                           np.concatenate([[np.inf], prev[:-1]]) + ROW_STEP])
        move[i] = np.argmin(choice, axis=0)
        cost[i] = local + choice.min(axis=0)
    k = int(np.argmin(cost[-1]))
    path = np.zeros(height)
    for i in range(height - 1, -1, -1):
        path[i] = k - band
        # The step into this cell came from the same offset, from one more, or from one less.
        k = int(np.clip(k + (0, 1, -1)[move[i, k]], 0, 2 * band))
    half = ROW_SMOOTH // 2
    path = np.convolve(np.pad(path, half, mode='edge'), np.ones(ROW_SMOOTH) / ROW_SMOOTH, mode='valid')
    # Rows never fold over one another.
    source = np.maximum.accumulate(np.arange(height) + path)
    return source - np.arange(height)


def move_rows(piece: np.ndarray, moves: np.ndarray) -> np.ndarray:
    """Moves the piece's rows by `moves` at its left edge, fading to no move ROW_FADE columns in."""
    height, width = piece.shape[:2]
    out = piece.copy()
    rows = np.arange(height)
    for x in range(min(width, ROW_FADE)):
        source = np.clip(rows + moves * (1 - x / ROW_FADE), 0, height - 1)
        top = np.floor(source).astype(int)
        below = np.minimum(top + 1, height - 1)
        t = (source - top)[:, None]
        out[:, x] = piece[top, x] * (1 - t) + piece[below, x] * t
    return out


def ground_strip(directory: Path, cut: dict) -> tuple[np.ndarray, list[dict]]:
    """The ground: every piece levelled, scaled so that its walking edge and keel
    lie `depth` apart, cut on its walking edge, its colours drawn toward the
    pieces' shared average, and each joined to the next: the piece's rows are
    moved to meet the strip's at the join, and the two are cut where they agree
    best. A trim band, one repeat of one piece's top rows made seamless, may then
    run along the whole length between the two ends, so the walking edge reads
    as one piece.

    Returns the strip and where each piece lies in it (columns from the left end).
    """
    depth = cut['depth']
    height = round(depth * (1 + cut['below']))
    sprites, lips = [], []
    for spec in cut['pieces']:
        sprite = straighten(key_sprite(directory / f"{spec['file']}.png")[:, spec.get('from', 0):spec.get('to')])
        lip, keel, spread = find_edges(sprite)
        if spread > LIP_SPREAD and 'lip' not in spec:
            raise SystemExit(f"{directory.name}/{spec['file']}: its top edge is not straight (rows spread {spread:.0f} pixels)")
        sprites.append(sprite)
        lips.append((spec.get('lip', lip), spec.get('keel', keel)))
    pieces = []
    for sprite, (lip, keel) in zip(sprites, lips):
        factor = depth / (keel - lip)
        rows = sprite[lip:min(sprite.shape[0], lip + round(height / factor) + 1)]
        rows = resize(rows, round(rows.shape[1] * factor), round(rows.shape[0] * factor))[:height]
        if rows.shape[0] < height:
            rows = np.concatenate([rows, np.zeros((height - rows.shape[0], rows.shape[1], 4), np.float32)])
        pieces.append(rows)
    solid = [piece[:, :, 3] > 200 for piece in pieces]
    shared = np.median(np.concatenate([piece[mask, :3] for piece, mask in zip(pieces, solid)]), axis=0)
    for piece, mask in zip(pieces, solid):
        piece[:, :, :3] += COLOR_MATCH * (shared - np.median(piece[mask, :3], axis=0))
    strip = pieces[0]
    spans = [{'file': cut['pieces'][0]['file'], 'from': 0, 'to': strip.shape[1]}]
    half = PIECE_OVERLAP // 2
    for spec, piece in zip(cut['pieces'][1:], pieces[1:]):
        piece = move_rows(piece, row_moves(strip[:, -PIECE_OVERLAP:], piece[:, :PIECE_OVERLAP]))
        even_out(strip, piece, JOIN_REACH, PIECE_OVERLAP)
        joined = seam_blend(strip[:, -PIECE_OVERLAP:], piece[:, :PIECE_OVERLAP], JOIN_FEATHER)
        start = strip.shape[1] - PIECE_OVERLAP
        strip = np.concatenate([strip[:, :-PIECE_OVERLAP], joined, piece[:, PIECE_OVERLAP:]], axis=1)
        spans[-1]['to'] = start + half
        spans.append({'file': spec['file'], 'from': start + half, 'to': strip.shape[1]})
    trim = cut.get('trim')
    if trim:
        source = pieces[trim['piece']][:trim['rows'], trim['from']:trim['to']]
        repeat = wrap_columns(source, trim['overlap'])
        first, last = trim['ends'][0], strip.shape[1] - trim['ends'][1]
        band = np.tile(repeat, (1, -(-(last - first) // repeat.shape[1]), 1))[:, :last - first]
        # Faded in over TRIM_FADE columns at each end and over its lowest rows, so it
        # settles onto the ends' own carving and the body below.
        across = np.clip(np.minimum(np.arange(band.shape[1]), np.arange(band.shape[1])[::-1]) / TRIM_FADE, 0, 1)
        down = np.clip((trim['rows'] - np.arange(trim['rows'])) / TRIM_FADE_ROWS, 0, 1)
        weight = (across[None, :] * down[:, None])[:, :, None]
        region = strip[:trim['rows'], first:last]
        strip[:trim['rows'], first:last] = region * (1 - weight) + band * weight
    np.clip(strip, 0, 255, out=strip)
    # The strip runs from the first to the last column its walking edge is painted
    # in, so the painting's ends are the ground's ends.
    band = round(cut['band'] * strip.shape[1] / cut['width'])
    edge = np.nonzero(strip[band // 2, :, 3] > 128)[0]
    strip = strip[:, edge.min():edge.max() + 1]
    for span in spans:
        span['from'] = int(np.clip(span['from'] - edge.min(), 0, strip.shape[1]))
        span['to'] = int(np.clip(span['to'] - edge.min(), 0, strip.shape[1]))
    fill_band(strip, band)
    return strip, spans


def register(piece: np.ndarray, guide: np.ndarray, rect: dict) -> tuple[int, int, float]:
    """Where a repainted close-up lies in its guide: the top left corner (guide
    pixels) and scale that best lay it over the guide's own pixels, as the
    repaint may have drifted a little from the rectangle it was cut from."""
    x, y, w, h = rect['x'], rect['y'], rect['w'], rect['h']
    pad = UNDER_SHIFT + int(max(w, h) * (max(UNDER_SCALES) - 1)) + 1
    reach = np.zeros((h + 2 * pad, w + 2 * pad, 4), np.float32)
    y0, x0 = max(0, y - pad), max(0, x - pad)
    region = guide[y0:y + h + pad, x0:x + w + pad]
    reach[y0 - (y - pad):y0 - (y - pad) + region.shape[0], x0 - (x - pad):x0 - (x - pad) + region.shape[1]] = region
    def premul(image: np.ndarray) -> np.ndarray:
        return np.dstack([image[:, :, :3] * image[:, :, 3:4] / 255, image[:, :, 3:4]])
    target = premul(reach)
    best = (np.inf, x, y, 1.0)
    for scale in UNDER_SCALES:
        pw, ph = round(w * scale), round(h * scale)
        small = premul(resize(piece, pw, ph))
        for dy in range(-UNDER_SHIFT, UNDER_SHIFT + 1):
            for dx in range(-UNDER_SHIFT, UNDER_SHIFT + 1):
                # The close-up grows from its middle, then shifts.
                left = dx - (pw - w) // 2
                top = dy - (ph - h) // 2
                err = float(((target[pad + top:pad + top + ph, pad + left:pad + left + pw] - small) ** 2).mean())
                if err < best[0]:
                    best = (err, x + left, y + top, scale)
    return best[1], best[2], best[3]


def underside_strip(directory: Path, cut: dict, width: float) -> tuple[np.ndarray, float, list[dict]]:
    """The ground's underside: the close-ups of its guide painting, each laid
    where it lies in the guide and its colours drawn to the guide's there. The
    close-ups of one row are joined left to right, then the rows top to
    bottom, each where the two agree best. It covers the ground's whole width
    and starts `drop` units under the walking edge.

    Returns the strip, its pixels per world unit, and the columns each close-up
    covers in it."""
    guide = key_sprite(directory / f"{cut['guide']}.png")
    g = (cut['right'] - cut['left']) / width
    rects = cut['pieces']
    painted = {rect['file']: key_sprite(directory / f"{rect['file']}.png") for rect in rects if not rect.get('empty')}
    k = min(min(painted[rect['file']].shape[1] / rect['w'], painted[rect['file']].shape[0] / rect['h']) for rect in rects if rect['file'] in painted)
    # A close-up marked empty holds nothing of its own: its crop of the guide
    # shows only what its painted neighbours already draw, sharper.
    pieces = [painted.get(rect['file'], np.zeros((round(rect['h'] * k), round(rect['w'] * k), 4), np.float32)) for rect in rects]
    top = cut['edge'] + cut['drop'] * g
    height = round((max(rect['y'] + rect['h'] for rect in rects) - top) * k)
    columns = round((cut['right'] - cut['left']) * k)
    rows: dict[int, list] = {}
    spans = []
    for piece, rect in zip(pieces, rects):
        x0, y0, scale = (rect['x'], rect['y'], 1.0) if rect.get('empty') else register(piece, guide, rect)
        w, h = round(rect['w'] * scale * k), round(rect['h'] * scale * k)
        image = resize(piece, w, h)
        solid = image[:, :, 3] > 200
        model = guide[max(0, y0):y0 + round(rect['h'] * scale), max(0, x0):x0 + round(rect['w'] * scale)]
        model_solid = model[:, :, 3] > 200
        if solid.any() and model_solid.any():
            image[:, :, :3] += np.median(model[model_solid, :3], axis=0) - np.median(image[solid, :3], axis=0)
        layer = np.zeros((height, columns, 4), np.float32)
        left, row = round((x0 - cut['left']) * k), round((y0 - top) * k)
        a0, b0 = max(0, -left), max(0, -row)
        a1, b1 = min(w, columns - left), min(h, height - row)
        layer[row + b0:row + b1, left + a0:left + a1] = image[b0:b1, a0:a1]
        rows.setdefault(rect['y'], []).append((layer, left + a0, left + a1, row + b0, row + b1))
        spans.append({'file': rect['file'], 'from': left + a0, 'to': left + a1})
    bands = []
    for y in sorted(rows):
        strip, _, end, first_row, last_row = rows[y][0]
        for layer, first, last, row0, row1 in rows[y][1:]:
            overlap = end - first
            even_out(strip[:, :end], layer[:, first:], JOIN_REACH, overlap)
            joined = seam_blend(strip[:, first:end], layer[:, first:end], JOIN_FEATHER)
            strip = np.concatenate([strip[:, :first], joined, layer[:, end:]], axis=1)
            end = last
            first_row, last_row = max(first_row, row0), min(last_row, row1)
        bands.append((strip, first_row, last_row))
    # Each row of close-ups meets the one below on the rows they share, cut along the path where they differ least.
    strip, _, end = bands[0]
    for band, first, last in bands[1:]:
        upper, lower = strip.transpose(1, 0, 2), band.transpose(1, 0, 2)
        even_out(upper[:, :end], lower[:, first:], JOIN_REACH, end - first)
        joined = seam_blend(upper[:, first:end], lower[:, first:end], JOIN_FEATHER).transpose(1, 0, 2)
        strip = np.concatenate([strip[:first], joined, band[end:]], axis=0)
        end = last
    # The joined underside keeps the guide's outline: a close-up keyed wrong leaves a hole or a block.
    model = guide[round(top):round(top) + round(height / k), cut['left']:cut['right'], 3] > 128
    shape = np.array(Image.fromarray(np.where(model, 255, 0).astype('uint8')).resize((columns, height), Image.Resampling.NEAREST)) > 0
    solid = strip[:, :, 3] > 128
    match = (shape & solid).sum() / max(1, (shape | solid).sum())
    if match < UNDER_MATCH:
        raise SystemExit(f'{directory.name}: the underside keeps {match:.3f} of its guide\'s outline, under {UNDER_MATCH}')
    # A small hole keeps most of the outline: the guide's inside, drawn in from its edges and from its top rows
    # (which the ground's own painting covers), must stay painted.
    margin = max(3, round(0.02 * height)) | 1
    inside = np.array(Image.fromarray(np.where(shape, 255, 0).astype('uint8')).filter(ImageFilter.MinFilter(margin))) > 0
    inside[:margin] = False
    holes = (inside & ~solid).sum() / max(1, inside.sum())
    if holes > UNDER_HOLES:
        raise SystemExit(f'{directory.name}: {holes:.4f} of the underside\'s inside is left unpainted, over {UNDER_HOLES}')
    return np.clip(strip, 0, 255), k * g, spans


def bottoms(strip: np.ndarray) -> np.ndarray:
    """Each column's lowest painted row plus one (0 where nothing is painted)."""
    solid = strip[:, :, 3] > 128
    last = solid.shape[0] - np.argmax(solid[::-1], axis=0)
    return np.where(solid.any(axis=0), last, 0)


def columns_of(values: np.ndarray, count: int) -> np.ndarray:
    """Per-column values read at `count` evenly spaced columns."""
    return values[np.minimum((np.arange(count) + 0.5) * values.size / count, values.size - 1).astype(int)]


def cast_shadow(under: np.ndarray, under_unit: float, ground: np.ndarray, ground_unit: float, drop: float) -> None:
    """Darkens the underside just below the ground's own painting, which hangs
    in front of it, so the join between the two reads as a ledge's shadow."""
    strength, offset, soft = UNDER_SHADOW
    rows, columns = under.shape[:2]
    alpha = np.array(Image.fromarray(ground[:, :, 3].astype(np.uint8)).resize((columns, ground.shape[0]), Image.Resampling.BILINEAR)).astype(np.float32)
    depth = drop + np.arange(rows) / under_unit - offset
    source = np.clip(np.round(depth * ground_unit).astype(int), 0, ground.shape[0] - 1)
    cover = np.where((depth >= 0)[:, None] & (depth * ground_unit < ground.shape[0])[:, None], alpha[source], 0)
    blurred = np.array(Image.fromarray(cover.astype(np.uint8)).filter(ImageFilter.GaussianBlur(soft * under_unit))).astype(np.float32) / 255
    under[:, :, :3] *= 1 - strength * np.maximum(cover / 255, blurred)[:, :, None]


def body_range(strips: list[tuple[np.ndarray, float, float]], body: dict) -> tuple[float, float]:
    """The lightness range the body's grade spreads over its colours: the 2nd and
    98th percentile of every strip's body together, so the ground, its underside
    and the decks are graded alike and meet without a step."""
    values = [lightness(strip[:, :, :3])[(strip[:, :, 3] > 128) & (depths(strip, unit, start) >= body['from'])] for strip, unit, start in strips]
    joined = np.concatenate(values)
    return float(np.percentile(joined, 2)), float(np.percentile(joined, 98))


def lightness(rgb: np.ndarray) -> np.ndarray:
    return (0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]) / 255


def depths(strip: np.ndarray, unit: float, start: float) -> np.ndarray:
    """World units under the walking edge of every pixel row of a strip whose first row lies `start` under it."""
    return np.broadcast_to((start + np.arange(strip.shape[0], dtype=np.float32) / unit)[:, None], strip.shape[:2])


def grade_body(strip: np.ndarray, unit: float, start: float, body: dict, span: tuple[float, float]) -> None:
    """Darkens and deepens the body of a pale painting, everything from
    body['from'] world units under its walking edge down, so the ground stands
    off a backdrop of the same lightness. Each colour's lightness, spread over
    `span`, picks a colour on the kit's ramp (dark to light), mixed in by
    body['mix']; the walking edge above keeps its own colours, faded into the
    grade over body['fade'] units. Lit details (body['keep']: a hue range and the
    least saturation and brightness, or a list of such) keep their colours and
    glow off the dark. With body['deepen'] ({from, to, amount}), the grade
    darkens with depth, by up to `amount` between `from` and `to` units under
    the walking edge, so a hull darkens and rounds away toward its keel."""
    stops = np.array([[int(c[i:i + 2], 16) for i in (1, 3, 5)] for c in body['ramp']], dtype=np.float32)
    rgb = strip[:, :, :3]
    t = np.clip((lightness(rgb) - span[0]) / max(span[1] - span[0], 1e-3), 0, 1) * (len(stops) - 1)
    low = np.minimum(t.astype(int), len(stops) - 2)
    mapped = stops[low] + (stops[low + 1] - stops[low]) * (t - low)[:, :, None]
    weight = np.clip((depths(strip, unit, start) - body['from'] + body['fade']) / body['fade'], 0, 1) * body['mix']
    if 'deepen' in body:
        deepen = body['deepen']
        fall = np.clip((depths(strip, unit, start) - deepen['from']) / (deepen['to'] - deepen['from']), 0, 1)
        mapped = mapped * (1 - deepen['amount'] * fall * fall * (3 - 2 * fall))[:, :, None]
    if 'keep' in body:
        weight = weight * (1 - lit_details(rgb, body['keep']))
    strip[:, :, :3] = rgb + (mapped - rgb) * weight[:, :, None]


def lit_details(rgb: np.ndarray, keeps: dict | list) -> np.ndarray:
    """How much each pixel is a lit detail (0 to 1, softened by a pixel and a
    half): a hue in one keep's range with at least its saturation and brightness."""
    top, bottom = rgb.max(axis=2), rgb.min(axis=2)
    saturation = (top - bottom) / np.maximum(top, 1)
    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    hue = np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b)) % 360
    lit = np.zeros(hue.shape, bool)
    for keep in keeps if isinstance(keeps, list) else [keeps]:
        hue_from, hue_to = keep['hue']
        lit |= (hue >= hue_from) & (hue <= hue_to) & (saturation >= keep['saturation']) & (top >= keep['value'] * 255)
    return np.array(Image.fromarray(np.where(lit, 255, 0).astype('uint8')).filter(ImageFilter.GaussianBlur(1.5))).astype(np.float32) / 255


def grade_top(tile: np.ndarray, top: dict) -> None:
    """Maps the walking surface's lightness (its 2nd to 98th percentile) onto
    top['ramp'], dark to light, mixed in by top['mix'], so its grain stays and
    its value sits where the feet read against it."""
    stops = np.array([[int(c[i:i + 2], 16) for i in (1, 3, 5)] for c in top['ramp']], dtype=np.float32)
    values = lightness(tile[:, :, :3])
    low, high = np.percentile(values, [2, 98])
    t = np.clip((values - low) / max(high - low, 1e-3), 0, 1) * (len(stops) - 1)
    index = np.minimum(t.astype(int), len(stops) - 2)
    mapped = stops[index] + (stops[index + 1] - stops[index]) * (t - index)[:, :, None]
    tile[:, :, :3] += (mapped - tile[:, :, :3]) * top['mix']


def lay_rail(ground: np.ndarray, unit: float, directory: Path, rail: dict) -> None:
    """Lays a painted rail along the side of the ground, rail['from'] to
    rail['from'] + rail['height'] units under its walking edge: the rows
    rail['rows'] of rail['file'] (keyed off its backing), scaled to that height
    and repeated along the whole ground, one repeat being the image's columns
    rail['columns'] joined end to end. It stays under the walking edge, so it
    never stands where a fighter would expect to walk."""
    sprite = key_sprite(directory / f"{rail['file']}.png")
    x0, x1 = rail['columns']
    y0, y1 = rail['rows']
    overlap = rail['overlap']
    tile = wrap_columns(sprite[y0:y1, x0 - overlap:x1 + overlap].copy(), overlap)
    height = max(2, round(rail['height'] * unit))
    tile = resize(tile, max(2, round(tile.shape[1] * height / tile.shape[0])), height)
    top = round(rail['from'] * unit)
    repeats = int(np.ceil(ground.shape[1] / tile.shape[1]))
    band = np.concatenate([tile] * repeats, axis=1)[:, :ground.shape[1]]
    region = ground[top:top + height]
    alpha = band[:, :, 3:4] / 255 * (region[:, :, 3:4] > 128)
    region[:, :, :3] = region[:, :, :3] * (1 - alpha) + band[:, :, :3] * alpha


def cut_grey(ground: np.ndarray, unit: float, settings: dict) -> None:
    """Ends each column of the ground's painting, from settings['from'] units
    under the walking edge down, where its first grey run starts (less
    saturated than settings['saturation'] over GREY_RUN rows): a row of grey
    rock teeth hung under a coloured mass goes and the mass keeps its own lower
    outline, smoothed over GREY_SMOOTH units so no tooth leaves a stub."""
    rgb, alpha = ground[:, :, :3], ground[:, :, 3]
    top = round(settings['from'] * unit)
    high, low = rgb.max(axis=2), rgb.min(axis=2)
    grey = ((high - low) / np.maximum(high, 1) < settings['saturation']) | (alpha <= 128)
    grey[:top] = False
    run = np.ones_like(grey)
    for shift in range(GREY_RUN):
        run[:grey.shape[0] - shift] &= grey[shift:]
    run[grey.shape[0] - GREY_RUN:] |= grey[grey.shape[0] - GREY_RUN:]
    end = np.where(run.any(axis=0), np.argmax(run, axis=0), grey.shape[0]).astype(np.float32)
    width = max(1, round(GREY_SMOOTH * unit))
    padded = np.pad(end, width, mode='edge')
    lowest = np.lib.stride_tricks.sliding_window_view(padded, 2 * width + 1).min(axis=1)
    kernel = np.hanning(2 * width + 1)
    end = np.convolve(np.pad(lowest, width, mode='edge'), kernel / kernel.sum(), mode='valid')
    rows = np.arange(ground.shape[0], dtype=np.float32)[:, None]
    ground[:, :, 3] = alpha * np.clip(end[None, :] - rows, 0, 1)


def round_filter(alpha: np.ndarray, radius: int, pick) -> np.ndarray:
    """Erodes (pick=np.minimum) or grows (np.maximum) alpha by radius pixels
    with a round brush: square and cross steps in turn make an octagon, so
    nothing cut is left with square corners."""
    for step in range(radius):
        padded = np.pad(alpha, 1, mode='edge')
        shifts = [padded[1:-1, :-2], padded[1:-1, 2:], padded[:-2, 1:-1], padded[2:, 1:-1]]
        if step % 2 == 0:
            shifts += [padded[:-2, :-2], padded[:-2, 2:], padded[2:, :-2], padded[2:, 2:]]
        for shifted in shifts:
            alpha = pick(alpha, shifted)
    return alpha


def prune(strip: np.ndarray, unit: float, start: float, cut: dict) -> None:
    """Cuts thin hanging things (cables) out of cut['area'] ([left, top, right,
    bottom]: units from the strip's left end and under the walking edge),
    keeping everything thicker than cut['thickness'] units there that still
    hangs from the painting: a thick piece left floating (a hook) goes too."""
    x0, y0, x1, y1 = cut['area']
    top, bottom = max(0, round((y0 - start) * unit)), max(0, round((y1 - start) * unit))
    left, right = round(x0 * unit), round(x1 * unit)
    alpha = strip[top:bottom, left:right, 3].astype(np.float32)
    radius = max(1, round(cut['thickness'] * unit / 2))
    opened = round_filter(round_filter(alpha, radius, np.minimum), radius, np.maximum)
    # What still hangs: solid pixels joined, step by step, to the painting just outside the area.
    solid = np.pad(opened > 128, 1)
    outside = np.zeros_like(solid)
    if top > 0:
        outside[0, 1:-1] = strip[top - 1, left:right, 3] > 128
    if left > 0:
        outside[1:-1, 0] = strip[top:bottom, left - 1, 3] > 128
    if right < strip.shape[1]:
        outside[1:-1, -1] = strip[top:bottom, right, 3] > 128
    reached = outside
    while True:
        grown = round_filter(reached.astype(np.uint8), 1, np.maximum).astype(bool) & (solid | outside)
        if (grown == reached).all():
            break
        reached = grown
    hanging = reached[1:-1, 1:-1].astype(np.uint8) * 255
    hanging = np.array(Image.fromarray(hanging).filter(ImageFilter.GaussianBlur(1))).astype(np.float32) / 255
    strip[top:bottom, left:right, 3] = np.minimum(strip[top:bottom, left:right, 3], opened * hanging)


def calm(strip: np.ndarray, unit: float, start: float, settings: dict) -> None:
    """Calms small bright highlights from settings['from'] units under the
    walking edge down: a pixel lighter than its surroundings (blurred over
    settings['radius'] units) is drawn settings['amount'] of the way to them,
    so speckled lights stop glittering at the far view and shadows keep their
    shape."""
    rgb = strip[:, :, :3]
    weight = strip[:, :, 3] / 255
    radius = settings['radius'] * unit
    def blur(channel: np.ndarray) -> np.ndarray:
        image = Image.fromarray(np.clip(channel, 0, 255).astype('uint8'))
        return np.array(image.filter(ImageFilter.GaussianBlur(radius))).astype(np.float32)
    cover = np.maximum(blur(weight * 255), 1)
    around = np.dstack([blur(rgb[:, :, i] * weight) * 255 / cover for i in range(3)])
    brighter = np.clip((lightness(rgb) - lightness(around)) * 8, 0, 1)
    below = (depths(strip, unit, start) >= settings['from'])
    strip[:, :, :3] = rgb + (around - rgb) * (settings['amount'] * brighter * below)[:, :, None]


def ground_bottom(ground: np.ndarray, ground_unit: float, under: np.ndarray | None, under_unit: float, drop: float) -> np.ndarray:
    """The lowest painted point under each column of the ground, in world units
    below its walking edge, at the underside's columns when it has one."""
    if under is None:
        return bottoms(ground) / ground_unit
    count = under.shape[1]
    lowest = columns_of(bottoms(ground) / ground_unit, count)
    hanging = bottoms(under)
    return np.where(hanging > 0, np.maximum(lowest, drop + hanging / under_unit), lowest)


def exposed(ground: np.ndarray, ground_unit: float, under: np.ndarray, under_unit: float, drop: float) -> bool:
    """Whether any of the underside is seen within SHARP_REACH of the walking
    edge: painted there, below where the ground's own painting ends."""
    rows = max(0, min(under.shape[0], round((SHARP_REACH - drop) * under_unit)))
    lowest = columns_of(bottoms(ground) / ground_unit, under.shape[1])
    depth = drop + np.arange(rows)[:, None] / under_unit
    return bool(((under[:rows, :, 3] > 128) & (depth >= lowest[None, :])).any())


def depth_and_outline(bottom: np.ndarray) -> tuple[float, float]:
    """The depth at the ground's middle, and how far the lowest and highest
    points of its bottom outline lie apart over its middle OUTLINE_SPAN."""
    n = bottom.size
    middle = bottom[round(n * (1 - DEPTH_SPAN) / 2):round(n * (1 + DEPTH_SPAN) / 2)]
    inner = bottom[round(n * (1 - OUTLINE_SPAN) / 2):round(n * (1 + OUTLINE_SPAN) / 2)]
    return float(middle.mean()), float(inner.max() - inner.min())


def deck_strip(directory: Path, cut: dict) -> np.ndarray:
    """A deck's painting from its walking edge down. Iron the painter hung off
    its ends (cut['clear']: rectangles [x0, y0, x1, y1] of the painting) is
    cleared there, keeping the wood: the art ends where the deck does."""
    sprite = key_sprite(directory / f"{cut['file']}.png")
    for x0, y0, x1, y1 in cut.get('clear', []):
        region = sprite[y0:y1, x0:x1]
        top, bottom = region[:, :, :3].max(axis=2), region[:, :, :3].min(axis=2)
        region[(top - bottom) / np.maximum(top, 1) < IRON_SATURATION, 3] = 0
    strip = sprite[cut['lip']:cut['bottom'], cut['left']:cut['right']].copy()
    fill_band(strip, cut['band'])
    return strip


def chain_tile(directory: Path, cut: dict) -> np.ndarray:
    """One repeat of the chain's links, joined top to bottom so it repeats without a seam."""
    sprite = key_sprite(directory / 'chain.png')
    x0, x1 = cut['columns']
    y0, y1 = cut['rows']
    overlap = cut['overlap']
    tile = sprite[y0 - overlap:y1 + overlap, x0:x1].copy()
    return wrap_columns(tile.transpose(1, 0, 2), overlap).transpose(1, 0, 2)


def resize(array: np.ndarray, width: int, height: int) -> np.ndarray:
    # Premultiply so transparent colour does not bleed into edges while scaling.
    alpha = array[:, :, 3:4] / 255
    premul = np.dstack([array[:, :, :3] * alpha, array[:, :, 3:4]])
    image = Image.fromarray(np.clip(premul, 0, 255).astype('uint8'))
    scaled = np.array(image.resize((width, height), Image.Resampling.LANCZOS)).astype(np.float32)
    a = scaled[:, :, 3:4]
    rgb = np.where(a > 0, scaled[:, :, :3] * 255 / np.maximum(a, 1), 0)
    return np.dstack([np.clip(rgb, 0, 255), a])


def pack(strips: dict, chain: np.ndarray | None, extra: int = 0) -> tuple[np.ndarray, dict]:
    """Packs strips into one atlas. The ground, or the underside in an atlas
    of its own, fills whole rows and wraps onto the next when longer than one
    (onto `extra` more rows than it needs, which can make a smaller atlas);
    decks and the chain share rows after it. Each strip's layout says where
    every part of it lies."""
    placed = []
    layout = {}
    y = 0

    def shelf(items: list[tuple[str, np.ndarray]]) -> None:
        nonlocal y
        x = 0
        height = 0
        for name, image in items:
            if x and x + image.shape[1] + 2 * WRAP_PAD > ATLAS_WIDTH:
                y += height + GUTTER
                x, height = 0, 0
            placed.append((image, x + WRAP_PAD, y))
            layout[name] = {'x': x + WRAP_PAD, 'y': y, 'height': image.shape[0], 'span': image.shape[1]}
            x += image.shape[1] + 2 * WRAP_PAD
            height = max(height, image.shape[0])
        y += height + GUTTER

    long = [name for name in ('ground', 'under') if name in strips]
    for name in long:
        image = strips[name]
        rows = -(-image.shape[1] // (ATLAS_WIDTH - 2 * WRAP_PAD)) + extra
        chunk = -(-image.shape[1] // rows)
        padded = np.zeros((image.shape[0], image.shape[1] + 2 * WRAP_PAD, 4), np.float32)
        padded[:, WRAP_PAD:-WRAP_PAD] = image
        for i in range(rows):
            placed.append((padded[:, i * chunk:min((i + 1) * chunk + 2 * WRAP_PAD, padded.shape[1])], 0, y))
            if i == 0:
                layout[name] = {'x': WRAP_PAD, 'y': y, 'height': image.shape[0], 'span': image.shape[1]}
            y += image.shape[0] + GUTTER
        layout[name].update(chunk=chunk, stride=image.shape[0] + GUTTER)
    shelf([(name, image) for name, image in strips.items() if name not in long] + ([('chain', chain)] if chain is not None else []))
    for name, image in strips.items():
        if name not in long:
            layout[name].update(chunk=image.shape[1], stride=0)
    width = max(x + image.shape[1] for image, x, _ in placed)
    atlas = np.zeros(((y - GUTTER + 3) // 4 * 4, (width + 3) // 4 * 4, 4), np.float32)
    for image, x, top in placed:
        atlas[top:top + image.shape[0], x:x + image.shape[1]] = image
    # Colour under transparent pixels comes from the nearest painted pixel, so
    # mipmaps fade edges to the object's colour and never to black.
    painted = atlas[:, :, 3] > 0
    atlas[:, :, :3], _ = grow_colors(atlas[:, :, :3], painted, np.ones(painted.shape, bool), 24)
    return atlas, layout


def prepare_kit(directory: Path, destination: Path | None, kit: dict) -> dict:
    """Builds both sets of a kit (written to `destination` when given) and returns its layout."""
    ground, spans = ground_strip(directory, kit['ground'])
    ground_unit = ground.shape[1] / kit['ground']['width']
    if 'rail' in kit['ground']:
        lay_rail(ground, ground_unit, directory, kit['ground']['rail'])
    if 'grey' in kit['ground']:
        cut_grey(ground, ground_unit, kit['ground']['grey'])
    under, under_unit, under_spans = None, 0.0, []
    if 'under' in kit:
        under, under_unit, under_spans = underside_strip(directory, kit['under'], kit['ground']['width'])
        # Backing left in a close-up shows as a bright pink block: one painted pixel in a thousand is the most allowed.
        rgb, solid = under[:, :, :3], under[:, :, 3] > 128
        pink = solid & (rgb[:, :, 0] - rgb[:, :, 1] > 90) & (rgb[:, :, 2] - rgb[:, :, 1] > 50) & (rgb[:, :, 1] < 110)
        if pink.sum() > 0.001 * solid.sum():
            raise SystemExit(f'{directory.name}: {pink.sum()} pixels of magenta backing left in the underside')
        # An underside whose top rows hold something the ground no longer covers (a row of teeth) starts
        # kit['under']['crop'] units lower in its painting; its first row still hangs at `drop`.
        under = under[round(kit['under'].get('crop', 0.0) * under_unit):]
        # The underside hangs below: the ground's painting keeps no empty rows under its lowest point.
        ground = ground[:int(bottoms(ground).max())]
    drop = kit['under']['drop'] if under is not None else 0.0
    for cut in kit.get('under', {}).get('prune', []):
        prune(under, under_unit, drop, cut)
    decks = [deck_strip(directory, cut) for cut in kit['decks']]
    deck_units = [(cut['right'] - cut['left']) / cut['width'] for cut in kit['decks']]
    if 'calm' in kit:
        for strip, unit, start in [(ground, ground_unit, 0.0), (under, under_unit, drop)] + list(zip(decks, deck_units, [0.0] * len(decks))):
            if strip is not None:
                calm(strip, unit, start, kit['calm'])
    if 'body' in kit:
        bodies = [(ground, ground_unit, 0.0)] + list(zip(decks, deck_units, [0.0] * len(decks)))
        if under is not None:
            bodies.append((under, under_unit, drop))
        span = body_range(bodies, kit['body'])
        for strip, unit, start in bodies:
            grade_body(strip, unit, start, kit['body'], span)
    if under is not None:
        cast_shadow(under, under_unit, ground, ground_unit, drop)
    bottom = ground_bottom(ground, ground_unit, under, under_unit, drop)
    depth, outline = depth_and_outline(bottom)
    chained = [i for i, cut in enumerate(kit['decks']) if cut.get('chains')]
    chain = chain_tile(directory, kit['chain']) if chained else None
    desktop_ground = kit['ground'].get('desktopUnit', DESKTOP_UNIT)
    if desktop_ground < SHARP_UNIT:
        raise SystemExit(f'{directory.name}: desktopUnit {desktop_ground} is under {SHARP_UNIT}')
    sets = {}
    for name, ground_scale, under_scale, deck_scales in (
        ('desktop', min(1.0, desktop_ground / ground_unit), min(1.0, DESKTOP_UNDER_UNIT / max(under_unit, 1)), [min(1.0, DESKTOP_UNIT / unit) for unit in deck_units]),
        ('phone', PHONE_GROUND_UNIT / ground_unit, min(1.0, PHONE_UNDER_UNIT / max(under_unit, 1)), [min(1.0, PHONE_DECK_UNIT / unit) for unit in deck_units]),
    ):
        def scaled(image: np.ndarray, factor: float) -> np.ndarray:
            if factor == 1.0:
                return image
            return resize(image, max(1, round(image.shape[1] * factor)), max(1, round(image.shape[0] * factor)))
        strips = {'ground': scaled(ground, ground_scale)}
        for i, (deck, factor) in enumerate(zip(decks, deck_scales)):
            strips[f'deck{i}'] = scaled(deck, factor)
        chain_image = None
        if chain is not None:
            # The chain is drawn at the density of the deck it hangs from, its links kit['chain']['width'] units wide.
            unit = deck_units[chained[0]] * deck_scales[chained[0]]
            width = kit['chain']['width'] * unit
            chain_image = resize(chain, max(2, round(width)), max(2, round(chain.shape[0] * width / chain.shape[1])))
        # The ground wraps onto as many rows as make the smallest atlas.
        atlas, layout = min((pack(strips, chain_image, extra) for extra in range(PACK_TRIES)), key=lambda packed: packed[0].shape[0] * packed[0].shape[1])
        layout['ground']['pxPerUnit'] = round(ground_unit * ground_scale, 3)
        if under is not None:
            # The underside has an atlas of its own: as deep as it is, it would not fit beside the rest.
            under_atlas, under_layout = pack({'under': scaled(under, under_scale)}, None)
            under_file = 'under-hd' if name == 'desktop' else 'under'
            layout['under'] = dict(under_layout['under'], pxPerUnit=round(under_unit * under_scale, 3), drop=drop,
                                   file=under_file, atlasWidth=under_atlas.shape[1], atlasHeight=under_atlas.shape[0])
            if under_atlas.shape[0] > ATLAS_HEIGHT:
                raise SystemExit(f'{directory.name}: the {name} underside atlas is {under_atlas.shape[0]} rows, over {ATLAS_HEIGHT}')
            if destination is not None:
                save_webp(Image.fromarray(np.clip(under_atlas, 0, 255).astype('uint8')), destination / f'{under_file}.webp')
        for i, (unit, factor) in enumerate(zip(deck_units, deck_scales)):
            layout[f'deck{i}']['pxPerUnit'] = round(unit * factor, 3)
        if atlas.shape[0] > ATLAS_HEIGHT:
            raise SystemExit(f'{directory.name}: the {name} atlas is {atlas.shape[0]} rows, over {ATLAS_HEIGHT}')
        layout['width'], layout['height'] = atlas.shape[1], atlas.shape[0]
        sets[name] = layout
        if destination is not None:
            file = 'platforms-hd.webp' if name == 'desktop' else 'platforms.webp'
            save_webp(Image.fromarray(np.clip(atlas, 0, 255).astype('uint8')), destination / file)
    if ground_unit < SHARP_UNIT:
        raise SystemExit(f'{directory.name}: the ground is {ground_unit:.1f} pixels per unit, under {SHARP_UNIT}')
    if under is not None:
        # Where the underside shows less than SHARP_REACH under the walking
        # edge (the ground's own painting ends higher), it must be as sharp.
        floor = SHARP_UNIT if exposed(ground, ground_unit, under, under_unit, drop) else DEEP_UNIT
        shown = sets['desktop']['under']['pxPerUnit']
        if shown < floor:
            raise SystemExit(f'{directory.name}: the desktop underside is {shown:.1f} pixels per unit, under {floor}')
        print(f'{directory.name}: desktop underside {shown:.1f} pixels per unit (painted at {under_unit:.1f}), depth {depth:.2f}, outline {outline:.2f}')
    for cut, unit in zip(kit['decks'], deck_units):
        if unit < SHARP_UNIT:
            raise SystemExit(f"{directory.name}/{cut['file']}: {unit:.1f} pixels per unit at its own width, under {SHARP_UNIT}")
    if destination is not None:
        top = np.array(Image.open(directory / 'top.png').convert('RGB')).astype(np.float32)
        x0, y0, x1, y1 = kit['top']['crop']
        crop = np.dstack([top[y0:y1, x0:x1], np.full((y1 - y0, x1 - x0), 255.0)])
        tile = seamless(crop, kit['top']['overlap'])
        if 'ramp' in kit['top']:
            grade_top(tile, kit['top'])
        image = Image.fromarray(np.clip(tile[:, :, :3], 0, 255).astype('uint8')).resize((TOP_SIZE, TOP_SIZE), Image.Resampling.LANCZOS)
        save_webp(image, destination / 'top.webp')
    return {
        'mist': kit['mist'], 'topPeriod': TOP_PERIOD,
        'pieces': [{'file': span['file'], 'from': round(span['from'] / ground.shape[1], 5), 'to': round(span['to'] / ground.shape[1], 5)} for span in spans],
        'under': [{'file': span['file'], 'from': round(span['from'] / under.shape[1], 5), 'to': round(span['to'] / under.shape[1], 5)} for span in under_spans],
        'depth': round(depth, 3), 'outline': round(outline, 3),
        'decks': [{'file': cut['file'], 'width': cut['width'], 'chains': cut.get('chains')} for cut in kit['decks']],
        'chainWidth': kit['chain']['width'] if chained else None,
        'sets': sets,
    }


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


def ts_strip(strip: dict, extra: str = '') -> str:
    keys = ('x', 'y', 'height', 'span', 'chunk', 'stride', 'pxPerUnit')
    return '{ ' + ', '.join(f'{k}: {strip[k]}' for k in keys) + extra + ' }'


def write_layouts(layouts: dict) -> None:
    lines = [
        '// Written by scripts/prepare-backgrounds.py from art/backgrounds/<theme>/kit.json. Do not edit by hand.',
        "import type { StageTheme } from '../data/types';",
        "import { STARFALL_KITS } from './starfallKits';",
        '',
        '/**',
        ' * Where one painting lies in an atlas. Its pixels run `span` long from its',
        ' * left end; past each `chunk` of them they carry on `stride` rows lower, at x',
        ' * again (a long ground wraps onto further rows).',
        ' */',
        'export interface PaintStrip {',
        '  x: number;',
        '  /** Atlas row of the walking edge. */',
        '  y: number;',
        '  height: number;',
        '  span: number;',
        '  chunk: number;',
        '  stride: number;',
        '  /** Atlas pixels per world unit at the painting\'s natural size. */',
        '  pxPerUnit: number;',
        '}',
        '',
        '/**',
        ' * The ground\'s underside, in an atlas of its own: `file`.webp beside the',
        ' * kit\'s, `atlasWidth` by `atlasHeight`. Its `y` is the atlas row of its',
        ' * first row, which lies `drop` world units under the walking edge.',
        ' */',
        'export interface PaintUnder extends PaintStrip {',
        '  drop: number;',
        '  file: string;',
        '  atlasWidth: number;',
        '  atlasHeight: number;',
        '}',
        '',
        '/** One repeat of a chain\'s links in the atlas. */',
        'export interface PaintChain {',
        '  x: number;',
        '  y: number;',
        '  width: number;',
        '  height: number;',
        '}',
        '',
        '/** One atlas of a kit: `file`.webp in the theme\'s background folder. */',
        'export interface PaintSet {',
        '  file: string;',
        '  width: number;',
        '  height: number;',
        '  ground: PaintStrip;',
        '  under?: PaintUnder;',
        '  decks: readonly PaintStrip[];',
        '  chain?: PaintChain;',
        '}',
        '',
        'export interface PaintDeck {',
        '  /** The painting\'s source, under art/backgrounds/<theme>/. */',
        '  file: string;',
        '  /** World width at its natural size. */',
        '  width: number;',
        '  /** Where chains rise from its walking edge, as shares of its length. */',
        '  chains?: readonly number[];',
        '}',
        '',
        'export interface PaintKit {',
        '  /** The backdrop\'s haze, which the bottom of each mass fades into. */',
        '  mist: number;',
        '  /** World units one repeat of the top texture covers. */',
        '  topPeriod: number;',
        '  /** The ground\'s paintings in order, each as the share of the ground it covers. */',
        '  pieces: readonly { file: string; from: number; to: number }[];',
        '  /** The underside\'s close-ups in order, each as the share of the ground it covers. */',
        '  under: readonly { file: string; from: number; to: number }[];',
        '  /** World units from the walking edge to the lowest point painted under the ground\'s middle. */',
        '  depth: number;',
        '  /**',
        '   * World units between the lowest and highest points of the bottom outline',
        '   * over the ground\'s middle three quarters.',
        '   */',
        '  outline: number;',
        '  /** Floating deck paintings: a stage\'s decks take them in turn. */',
        '  decks: readonly PaintDeck[];',
        '  /** World width of a chain\'s links. */',
        '  chainWidth?: number;',
        '  /** The sharp set for large screens, and the smaller one phones load. */',
        '  desktop: PaintSet;',
        '  phone: PaintSet;',
        '}',
        '',
        'export const PAINT_KITS: Partial<Record<StageTheme, PaintKit>> = {',
        '  ...STARFALL_KITS,',
    ]
    for theme, kit in layouts.items():
        lines.append(f'  {theme}: {{')
        lines.append(f"    mist: 0x{kit['mist'].lstrip('#').lower()}, topPeriod: {kit['topPeriod']},")
        lines.append('    pieces: [')
        for piece in kit['pieces']:
            lines.append(f"      {{ file: '{piece['file']}', from: {piece['from']}, to: {piece['to']} }},")
        lines.append('    ],')
        lines.append('    under: [')
        for piece in kit['under']:
            lines.append(f"      {{ file: '{piece['file']}', from: {piece['from']}, to: {piece['to']} }},")
        lines.append('    ],')
        lines.append(f"    depth: {kit['depth']}, outline: {kit['outline']},")
        lines.append('    decks: [')
        for deck in kit['decks']:
            chains = f", chains: [{', '.join(str(c) for c in deck['chains'])}]" if deck['chains'] else ''
            lines.append(f"      {{ file: '{deck['file']}', width: {deck['width']}{chains} }},")
        lines.append('    ],')
        if kit['chainWidth']:
            lines.append(f"    chainWidth: {kit['chainWidth']},")
        for name in ('desktop', 'phone'):
            layout = kit['sets'][name]
            file = 'platforms-hd' if name == 'desktop' else 'platforms'
            lines.append(f'    {name}: {{')
            lines.append(f"      file: '{file}', width: {layout['width']}, height: {layout['height']},")
            lines.append(f"      ground: {ts_strip(layout['ground'])},")
            if 'under' in layout:
                under = layout['under']
                extra = f", drop: {under['drop']}, file: '{under['file']}', atlasWidth: {under['atlasWidth']}, atlasHeight: {under['atlasHeight']}"
                lines.append(f"      under: {ts_strip(under, extra)},")
            decks = [layout[f'deck{i}'] for i in range(len(kit['decks']))]
            lines.append('      decks: [' + ', '.join(ts_strip(deck) for deck in decks) + '],')
            if 'chain' in layout:
                chain = layout['chain']
                lines.append(f"      chain: {{ x: {chain['x']}, y: {chain['y']}, width: {chain['span']}, height: {chain['height']} }},")
            lines.append('    },')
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
        selected = not options.themes or directory.name in options.themes
        if selected:
            destination.mkdir(parents=True, exist_ok=True)
            if not options.kits_only:
                prepare_plates(directory, destination, kit)
        if kit:
            layouts[directory.name] = prepare_kit(directory, destination if selected else None, kit)
    write_layouts(layouts)


if __name__ == '__main__':
    main()
