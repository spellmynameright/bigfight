"""Normalize generated scenery; remove keyed backing offline, never during gameplay.
Requires Pillow and NumPy. Sources/prompts live in art/backgrounds; runtime WebP in public.

Backdrop plates (far, mid-key, near-key) become one WebP each. A theme folder
that also holds `kit.json` gets its platform art built. The ground is one long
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
# The desktop set is brought down to this density where a painting is denser:
# more is not seen at 1920x1080 and only costs memory and atlas room.
DESKTOP_UNIT = 192
# The phone set: the ground at this density, a deck at most at PHONE_DECK_UNIT
# of its own width. A 390 pixel tall phone screen at the game's 1.5 pixel ratio
# needs 85; a deck painting drawn on a narrower deck (7 units on 5) stays near 130.
PHONE_GROUND_UNIT = 56
PHONE_DECK_UNIT = 92
# Widest atlas row; a longer strip wraps onto the rows below.
ATLAS_WIDTH = 4096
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


def prepare_plates(directory: Path, destination: Path) -> None:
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


def deck_strip(directory: Path, cut: dict) -> np.ndarray:
    sprite = key_sprite(directory / f"{cut['file']}.png")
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


def pack(strips: dict, chain: np.ndarray | None) -> tuple[np.ndarray, dict]:
    """Packs a set's strips into one atlas. The ground fills whole rows and
    wraps onto the next when it is longer than one; decks and the chain share
    rows after it. Each strip's layout says where every part of it lies."""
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

    ground = strips['ground']
    rows = -(-ground.shape[1] // (ATLAS_WIDTH - 2 * WRAP_PAD))
    chunk = -(-ground.shape[1] // rows)
    padded = np.zeros((ground.shape[0], ground.shape[1] + 2 * WRAP_PAD, 4), np.float32)
    padded[:, WRAP_PAD:-WRAP_PAD] = ground
    for i in range(rows):
        placed.append((padded[:, i * chunk:min((i + 1) * chunk + 2 * WRAP_PAD, padded.shape[1])], 0, y))
        if i == 0:
            layout['ground'] = {'x': WRAP_PAD, 'y': y, 'height': ground.shape[0], 'span': ground.shape[1]}
        y += ground.shape[0] + GUTTER
    layout['ground'].update(chunk=chunk, stride=ground.shape[0] + GUTTER)
    shelf([(name, image) for name, image in strips.items() if name != 'ground'] + ([('chain', chain)] if chain is not None else []))
    for name, image in strips.items():
        if name != 'ground':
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
    decks = [deck_strip(directory, cut) for cut in kit['decks']]
    deck_units = [(cut['right'] - cut['left']) / cut['width'] for cut in kit['decks']]
    chained = [i for i, cut in enumerate(kit['decks']) if cut.get('chains')]
    chain = chain_tile(directory, kit['chain']) if chained else None
    sets = {}
    for name, ground_scale, deck_scales in (
        ('desktop', min(1.0, DESKTOP_UNIT / ground_unit), [min(1.0, DESKTOP_UNIT / unit) for unit in deck_units]),
        ('phone', PHONE_GROUND_UNIT / ground_unit, [min(1.0, PHONE_DECK_UNIT / unit) for unit in deck_units]),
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
        atlas, layout = pack(strips, chain_image)
        layout['ground']['pxPerUnit'] = round(ground_unit * ground_scale, 3)
        for i, (unit, factor) in enumerate(zip(deck_units, deck_scales)):
            layout[f'deck{i}']['pxPerUnit'] = round(unit * factor, 3)
        layout['width'], layout['height'] = atlas.shape[1], atlas.shape[0]
        sets[name] = layout
        if destination is not None:
            file = 'platforms-hd.webp' if name == 'desktop' else 'platforms.webp'
            save_webp(Image.fromarray(np.clip(atlas, 0, 255).astype('uint8')), destination / file)
    if ground_unit < SHARP_UNIT:
        raise SystemExit(f'{directory.name}: the ground is {ground_unit:.1f} pixels per unit, under {SHARP_UNIT}')
    for cut, unit in zip(kit['decks'], deck_units):
        if unit < SHARP_UNIT:
            raise SystemExit(f"{directory.name}/{cut['file']}: {unit:.1f} pixels per unit at its own width, under {SHARP_UNIT}")
    if destination is not None:
        top = np.array(Image.open(directory / 'top.png').convert('RGB')).astype(np.float32)
        x0, y0, x1, y1 = kit['top']['crop']
        crop = np.dstack([top[y0:y1, x0:x1], np.full((y1 - y0, x1 - x0), 255.0)])
        tile = seamless(crop, kit['top']['overlap'])
        image = Image.fromarray(np.clip(tile[:, :, :3], 0, 255).astype('uint8')).resize((TOP_SIZE, TOP_SIZE), Image.Resampling.LANCZOS)
        save_webp(image, destination / 'top.webp')
    return {
        'mist': kit['mist'], 'topPeriod': TOP_PERIOD,
        'pieces': [{'file': span['file'], 'from': round(span['from'] / ground.shape[1], 5), 'to': round(span['to'] / ground.shape[1], 5)} for span in spans],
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
    ]
    for theme, kit in layouts.items():
        lines.append(f'  {theme}: {{')
        lines.append(f"    mist: 0x{kit['mist'].lstrip('#').lower()}, topPeriod: {kit['topPeriod']},")
        lines.append('    pieces: [')
        for piece in kit['pieces']:
            lines.append(f"      {{ file: '{piece['file']}', from: {piece['from']}, to: {piece['to']} }},")
        lines.append('    ],')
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
                prepare_plates(directory, destination)
        if kit:
            layouts[directory.name] = prepare_kit(directory, destination if selected else None, kit)
    write_layouts(layouts)


if __name__ == '__main__':
    main()
