"""Turn the campaign map art into the WebP pictures the game loads.

Sources and their exact prompts live in art/menus/map/. Run with any Python
that has Pillow:

    python3 art/menus/prepare.py

sky.png becomes an opaque WebP. Each island-<theme>-key.png was painted on a
flat #FF00FF backing: the backing is keyed out here, offline, and the edge
pixels lose their pink tint, so the game never keys anything.
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SOURCES = ROOT / 'art/menus/map'
OUT = ROOT / 'public/menus/map'

SKY_WIDTH = 1600
ISLAND_SIZE = 640
TRIMMED_SIZE = 560
TRIM_ROOM = 6


def key_out(image: Image.Image) -> Image.Image:
    """Alpha from closeness to pure magenta; pink fringe pulled back to the island's own colour."""
    rgba = image.convert('RGBA')
    pixels = []
    for r, g, b, _ in rgba.getdata():
        # How far the pixel is from the backing: 0 on the backing, large on the island.
        distance = max(255 - r, g, 255 - b)
        if distance < 40:
            pixels.append((0, 0, 0, 0))
            continue
        alpha = 255 if distance >= 110 else round((distance - 40) / 70 * 255)
        # Magenta spill shows as red and blue both above green: pull them down to it.
        spill = min(r, b) - g
        if spill > 0 and distance < 160:
            cut = spill * (1 - (distance - 40) / 120)
            r = max(0, round(r - cut))
            b = max(0, round(b - cut))
        pixels.append((r, g, b, alpha))
    keyed = Image.new('RGBA', rgba.size)
    keyed.putdata(pixels)
    box = keyed.getbbox()
    if box is None:
        raise SystemExit('island picture is empty after keying')
    return keyed


def trim(island: Image.Image) -> tuple[Image.Image, tuple[int, int, int]]:
    """The smallest square around the painted island (a little room kept), so
    the picture's box is the island and islands can fill the map. Returns the
    square's left, top and side in the 640 picture: the level spots in
    src/ui/campaignMap.ts are measured on the trimmed picture."""
    alpha = island.split()[3].point(lambda value: 255 if value > 40 else 0)
    left, top, right, bottom = alpha.getbbox()
    side = min(ISLAND_SIZE, max(right - left, bottom - top) + 2 * TRIM_ROOM)
    x = min(max(0, round((left + right - side) / 2)), ISLAND_SIZE - side)
    y = min(max(0, round((top + bottom - side) / 2)), ISLAND_SIZE - side)
    square = island.crop((x, y, x + side, y + side)).resize((TRIMMED_SIZE, TRIMMED_SIZE), Image.LANCZOS)
    return square, (x, y, side)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    sky = Image.open(SOURCES / 'sky.png').convert('RGB')
    if sky.width > SKY_WIDTH:
        sky = sky.resize((SKY_WIDTH, round(sky.height * SKY_WIDTH / sky.width)), Image.LANCZOS)
    sky.save(OUT / 'sky.webp', 'WEBP', quality=82, method=6)
    print('sky.webp', sky.size)
    for path in sorted(SOURCES.glob('island-*-key.png')):
        theme = path.stem[len('island-'):-len('-key')]
        island = key_out(Image.open(path))
        island = island.resize((ISLAND_SIZE, ISLAND_SIZE), Image.LANCZOS)
        island, crop = trim(island)
        island.save(OUT / f'island-{theme}.webp', 'WEBP', quality=86, method=6)
        print(f'island-{theme}.webp', island.size, 'square cut from the 640 picture at', crop)


if __name__ == '__main__':
    main()
