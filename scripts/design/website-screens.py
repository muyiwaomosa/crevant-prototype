"""Turns the HOW screens captured by e2e/harness/website/shoot.cjs into the
public website's WebP files (780 x 1688, no metadata, under 90 KB each).

    python3 -I scripts/design/website-screens.py <captured dir> public/media/landing/screens
"""
import os
import sys

from PIL import Image

src, out = sys.argv[1], sys.argv[2]
for step in ('discover', 'connect', 'create', 'contribute', 'earn'):
    im = Image.open(os.path.join(src, f'how-{step}.png')).convert('RGB')
    assert im.size == (780, 1688), (step, im.size)
    for q in (82, 76, 70, 64, 58):
        dest = os.path.join(out, f'how-{step}.webp')
        im.save(dest, 'WEBP', quality=q, method=6)
        if os.path.getsize(dest) < 88_000:
            break
    print(step, q, os.path.getsize(dest))
