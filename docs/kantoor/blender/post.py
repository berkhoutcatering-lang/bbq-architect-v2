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

def _frame(path, rand_px=1, masker=None):
    # harde alfa, kleur terug uit de premultiplied rand, donkere omlijning van rand_px pixels
    a = np.array(Image.open(path).convert('RGBA'))
    alpha = a[..., 3] > 100
    af = np.maximum(a[..., 3:4].astype(np.float32), 1.0) / 255.0
    rgb = np.clip(a[..., :3].astype(np.float32) / np.where(af > 0.3, af, 1.0), 0, 255).astype(np.uint8)
    m = np.array(Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(2*rand_px + 1))) > 0
    rand = m & ~alpha
    if masker is not None: rand &= ~masker      # hesje: geen lijn over het poppetje heen
    out = np.zeros_like(a)
    out[..., :3] = rgb
    out[..., 3] = np.where(alpha, 255, 0)
    out[rand] = (*RAND, 255)
    return out

RIJEN_V2 = ['typen', 'lopen', 'staan', 'slapen', 'hand-op', 'vast', 'overleggen', 'stempel', 'koffie', 'bladeren']

def sheet(frames_dir, naam, dst_png, dst_json, kleuren=64, rijen=None, prefix='', extra=None, masker_png=None):
    # 4 beelden per rij, cellen van 256 (direct gerenderd, geen vergroting); anker (128, 244)
    rijen = rijen or RIJEN_V2
    C = 256; R = len(rijen)
    masker = np.array(Image.open(masker_png))[..., 3] > 0 if masker_png else None
    big = np.zeros((C * R, C * 4, 4), np.uint8)
    for r in range(R):
        for f in range(4):
            mk = masker[r*C:(r+1)*C, f*C:(f+1)*C] if masker is not None else None
            big[r*C:(r+1)*C, f*C:(f+1)*C] = _frame(os.path.join(frames_dir, '%s%s_%d_%d.png' % (prefix, naam, r, f)), rand_px=2, masker=mk)
    alpha = big[..., 3] > 0
    rgb = Image.fromarray(big[..., :3]).quantize(colors=kleuren, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')
    rgb = np.array(rgb)
    rgb[big[..., 3] == 0] = 0
    rgb[(big[..., :3] == RAND).all(-1) & alpha] = RAND
    out = np.dstack([rgb, np.where(alpha, 255, 0).astype(np.uint8)])
    Image.fromarray(out, 'RGBA').save(dst_png)
    if dst_json:
        d = {'cel': 256, 'anker': [128, 244], 'rijen': rijen, 'beelden': 4}
        if extra: d.update(extra)
        with open(dst_json, 'w') as fh: json.dump(d, fh)

def schaduw(dst):
    # zacht ovaal onder de voeten, zelfde cel en anker
    im = Image.new('RGBA', (256, 256), (0, 0, 0, 0))
    a = np.zeros((256, 256), np.float32)
    yy, xx = np.mgrid[0:256, 0:256]
    d = ((xx - 128) / 46.0) ** 2 + ((yy - 242) / 13.0) ** 2
    a = np.clip(1.0 - d, 0, 1) ** 0.8 * 0.45
    # in stapjes (past bij de pixel-look)
    a = np.round(a * 6) / 6
    out = np.zeros((256, 256, 4), np.uint8); out[..., :3] = (20, 12, 6); out[..., 3] = (a * 255).astype(np.uint8)
    Image.fromarray(out, 'RGBA').save(dst)

if __name__ == '__main__':
    import sys
    sheet('/tmp/out/frames', sys.argv[1], '/tmp/%s.png' % sys.argv[1], '/tmp/%s.json' % sys.argv[1])

# ---------- hotel v2: kamer + avond + lagen met hetzelfde palet ----------
def _quant_palet(src, kleuren=160):
    im = Image.open(src).convert('RGB')
    q = im.quantize(colors=kleuren, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    return q

def _laag(src, palet, dst):
    a = np.array(Image.open(src).convert('RGBA'))
    alpha = a[..., 3] > 128
    af = np.maximum(a[..., 3:4].astype(np.float32), 1.0) / 255.0
    rgb = np.clip(a[..., :3].astype(np.float32) / np.where(af > 0.3, af, 1.0), 0, 255).astype(np.uint8)
    q = np.array(Image.fromarray(rgb).quantize(palette=palet, dither=Image.Dither.NONE).convert('RGB'))
    out = np.dstack([q, np.where(alpha, 255, 0).astype(np.uint8)])
    h, w = out.shape[:2]
    Image.fromarray(out, 'RGBA').resize((w * 2, h * 2), Image.NEAREST).save(dst)

def kamer_v2(raw, slug, dst, kleuren=160):
    # raw: map met <slug>_raw.png, <slug>_avond_raw.png, <slug>/<id>[_avond]_raw.png, <slug>_v2.json
    os.makedirs(os.path.join(dst, slug), exist_ok=True)
    for suf in ('', '_avond'):
        src = os.path.join(raw, slug + suf + '_raw.png')
        if not os.path.exists(src): continue
        q = _quant_palet(src, kleuren)
        big = q.convert('RGB').resize((q.width * 2, q.height * 2), Image.NEAREST)
        assert big.size == (1536, 1024), big.size
        big.save(os.path.join(dst, slug + suf + '.png'))
        d = os.path.join(raw, slug)
        for f in sorted(os.listdir(d)) if os.path.isdir(d) else []:
            if not f.endswith('_raw.png'): continue
            is_avond = f.endswith('_avond_raw.png')
            if is_avond != (suf == '_avond'): continue
            _laag(os.path.join(d, f), q, os.path.join(dst, slug, f.replace('_raw.png', '.png')))
    j = os.path.join(raw, slug + '_v2.json')
    if os.path.exists(j):
        with open(j) as fh: data = json.load(fh)
        with open(os.path.join(dst, slug + '.json'), 'w') as fh: json.dump(data, fh, indent=1)
