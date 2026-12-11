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
        island.save(OUT / f'island-{theme}.webp', 'WEBP', quality=86, method=6)
        print(f'island-{theme}.webp', island.size)


if __name__ == '__main__':
    main()
