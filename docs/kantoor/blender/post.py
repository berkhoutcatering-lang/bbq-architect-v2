# Nabewerking voor het Blender-kantoor.
# kamer(): 768x512 render -> 64 kleuren -> 2x nearest -> 1536x1024
# sheet(): 24 frames van 128x128 -> harde alfa, donkere rand 1px, 48 kleuren -> 2x nearest -> 1024x1536
import os, json
import numpy as np
from PIL import Image, ImageFilter

RIJEN = ['typen', 'lopen', 'staan', 'slapen', 'hand-op', 'vast']
RAND = (30, 20, 12)

def kamer(src, dst, kleuren=160):
    im = Image.open(src).convert('RGB')
    q = im.quantize(colors=kleuren, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')
    q = q.resize((im.width * 2, im.height * 2), Image.NEAREST)
    assert q.size == (1536, 1024), q.size
    q.save(dst)

def voorgrond(src, dst, kleuren=48):
    im = Image.open(src).convert('RGBA')
    a = np.array(im)
    alpha = a[..., 3] > 128
    rgb = Image.fromarray(a[..., :3]).quantize(colors=kleuren, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')
    out = np.dstack([np.array(rgb), np.where(alpha, 255, 0).astype(np.uint8)])
    Image.fromarray(out, 'RGBA').resize((im.width * 2, im.height * 2), Image.NEAREST).save(dst)

def _frame(path):
    a = np.array(Image.open(path).convert('RGBA'))
    alpha = a[..., 3] > 100
    # kleur terug uit premultiplied rand halen
    af = np.maximum(a[..., 3:4].astype(np.float32), 1.0) / 255.0
    rgb = np.clip(a[..., :3].astype(np.float32) / np.where(af > 0.3, af, 1.0), 0, 255).astype(np.uint8)
    m = np.array(Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3))) > 0
    rand = m & ~alpha
    out = np.zeros_like(a)
    out[..., :3] = rgb
    out[..., 3] = np.where(alpha, 255, 0)
    out[rand] = (*RAND, 255)
    return out

def sheet(frames_dir, naam, dst_png, dst_json, kleuren=48):
    C = 128
    big = np.zeros((C * 6, C * 4, 4), np.uint8)
    for r in range(6):
        for f in range(4):
            big[r*C:(r+1)*C, f*C:(f+1)*C] = _frame(os.path.join(frames_dir, '%s_%d_%d.png' % (naam, r, f)))
    alpha = big[..., 3] > 0
    rgb = Image.fromarray(big[..., :3]).quantize(colors=kleuren, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')
    rgb = np.array(rgb)
    rgb[big[..., 3] == 0] = 0
    rgb[(big[..., :3] == RAND).all(-1) & alpha] = RAND
    out = np.dstack([rgb, np.where(alpha, 255, 0).astype(np.uint8)])
    Image.fromarray(out, 'RGBA').resize((C * 4 * 2, C * 6 * 2), Image.NEAREST).save(dst_png)
    with open(dst_json, 'w') as fh:
        json.dump({'cel': 256, 'anker': [128, 244], 'rijen': RIJEN}, fh)

if __name__ == '__main__':
    import sys
    sheet('/tmp/out/frames', sys.argv[1], '/tmp/%s.png' % sys.argv[1], '/tmp/%s.json' % sys.argv[1])
