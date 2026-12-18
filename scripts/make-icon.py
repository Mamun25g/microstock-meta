#!/usr/bin/env python3
"""Render Microstock Meta icon PNGs + Windows .ico (matches build/icon.svg)."""
import os
from PIL import Image, ImageDraw

S = 4096  # supersample canvas, downscaled for antialiasing
k = S / 1024

def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))

BLUE, VIOLET = (0x3b, 0x82, 0xf6), (0x8b, 0x5c, 0xf6)

# diagonal gradient
grad = Image.new("RGB", (S, S))
px = grad.load()
for y in range(S):
    for x in range(0, S, 8):  # coarse columns, resized smooth below
        c = lerp(BLUE, VIOLET, (x + y) / (2 * S))
        for dx in range(8):
            px[min(x + dx, S - 1), y] = c

img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle(
    [64 * k, 64 * k, 960 * k, 960 * k], radius=220 * k, fill=255)
img.paste(grad, (0, 0), mask)

d = ImageDraw.Draw(img)
pts = [(330, 700), (330, 330), (512, 580), (694, 330), (694, 700)]
pts = [(x * k, y * k) for x, y in pts]
d.line(pts, fill=(255, 255, 255, 255), width=int(118 * k), joint="curve")
for x, y in (pts[0], pts[-1]):  # round caps
    r = 59 * k
    d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255, 255))
# tag hole in right leg foot
x, y, r = 694 * k, 700 * k, 34 * k
d.ellipse([x - r, y - r, x + r, y + r], fill=BLUE + (255,))
# sparkle
spark = [(806, 168), (830, 232), (894, 256), (830, 280),
         (806, 344), (782, 280), (718, 256), (782, 232)]
d.polygon([(x * k, y * k) for x, y in spark], fill=(255, 255, 255, 242))

root = os.path.join(os.path.dirname(__file__), "..")
sizes = [16, 24, 32, 48, 64, 128, 256, 512]
os.makedirs(os.path.join(root, "build", "icons"), exist_ok=True)
os.makedirs(os.path.join(root, "src", "assets"), exist_ok=True)
for s in sizes:
    img.resize((s, s), Image.LANCZOS).save(
        os.path.join(root, "build", "icons", f"icon-{s}.png"))
img.resize((512, 512), Image.LANCZOS).save(os.path.join(root, "build", "icon.png"))
img.resize((256, 256), Image.LANCZOS).save(os.path.join(root, "src", "assets", "icon.png"))
img.resize((512, 512), Image.LANCZOS).save(
    os.path.expanduser("~/workspace/goals/microstock-metadata-windows-app/files/microstock-meta-icon.png"))
img.save(os.path.join(root, "build", "icon.ico"),
         sizes=[(s, s) for s in sizes if s <= 256])
print("icon assets written")
