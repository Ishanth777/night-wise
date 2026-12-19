"""Generate NightWise Android launcher assets. Requires Pillow."""
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

RES = Path(__file__).resolve().parents[1] / 'android/app/src/main/res'
LIME = (198, 243, 106)
BACKGROUND = (8, 9, 11)


def crescent(size, radius_fraction):
    radius = size * radius_fraction
    cx = cy = size / 2
    outer = Image.new('L', (size, size))
    inner = Image.new('L', (size, size))
    ImageDraw.Draw(outer).ellipse((cx-radius, cy-radius, cx+radius, cy+radius), fill=255)
    x, y, r = cx + radius * .48, cy - radius * .18, radius * .88
    ImageDraw.Draw(inner).ellipse((x-r, y-r, x+r, y+r), fill=255)
    return ImageChops.subtract(outer, inner)


def foreground(fraction):
    mask = crescent(1024, fraction)
    image = Image.new('RGBA', mask.size, LIME + (255,))
    image.putalpha(mask)
    return image


def save():
    for density, size in [('mdpi', 48), ('hdpi', 72), ('xhdpi', 96),
                          ('xxhdpi', 144), ('xxxhdpi', 192)]:
        folder = RES / ('mipmap-' + density)
        folder.mkdir(parents=True, exist_ok=True)
        canvas = Image.new('RGBA', (1024, 1024), BACKGROUND + (255,))
        canvas.alpha_composite(foreground(.32))
        canvas.resize((size, size), Image.Resampling.LANCZOS).save(folder / 'ic_launcher.png')
    folder = RES / 'drawable-nodpi'
    folder.mkdir(parents=True, exist_ok=True)
    foreground(.27).resize((432, 432), Image.Resampling.LANCZOS).save(
        folder / 'nightwise_icon_foreground.png')


if __name__ == '__main__':
    save()
