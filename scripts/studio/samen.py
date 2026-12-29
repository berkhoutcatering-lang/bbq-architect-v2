import sys
from PIL import Image
r = Image.open(sys.argv[1]).convert('RGBA')
bg = Image.open(sys.argv[2]).convert('RGB').resize(r.size, Image.LANCZOS).convert('RGBA')
Image.alpha_composite(bg, r).convert('RGB').save(sys.argv[3], quality=92)
