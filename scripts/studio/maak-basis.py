"""Maak een basisblik klaar voor de Plakker (eenmalig per basis, geen AI, geen kosten).

python3 maak-basis.py <id> <basisfoto.png> [breedte=1200] [samples=64]
  id: 33-bedrukt | sleek-bedrukt | sleek-papier | 44-papier | 44-bedrukt | 50-bedrukt

Wat het doet (het zware deel van plak.py, nu één keer in plaats van per bier):
  1. Blender (basis.py): de opzet (zelfde camera als de basisfoto) en de uv-kaart.
  2. Uitlijnen: de basisfoto precies op de opzet (ECC op randen).
  3. Band volgen: Gemini schuift de randen van de witte band soms een paar pixels; de uv-kaart rekt mee.
  4. Licht vooraf uitrekenen: schaduw (incl. rondheid uit de opzet), glans, korrel, papierrand, zachte rand.

Uit: public/studio/basis/<id>/
  achter.jpg   de uitgelijnde basisfoto met de papierrand er al in
  schaduw.png  vermenigvuldiger per pixel (RGB, 0..1)
  glans.png    glans bovenop (RGB, 0..1)
  alfa.png     zachte rand van het etiket (0..1)
  uv.png       16 bit: R = u, G = v, B = 65535 waar etiket zit
  basis.json   maten, korrel, uitlijning, bron
De Plakker (src/lib/kantoor/studio/keten/plakker.ts) doet per bier alleen nog: etiket via uv, x schaduw, + glans, + korrel.
"""
import hashlib, json, os, subprocess, sys
os.environ.setdefault("OPENCV_IO_ENABLE_OPENEXR", "1")
import cv2
import numpy as np

BASISSEN = {  # id -> (blik, afwerking) zoals basis.py ze kent
    "33-bedrukt": ("33", "bedrukt"), "sleek-bedrukt": ("sleek", "bedrukt"), "sleek-papier": ("sleek", "papier"),
    "44-papier": ("44", "papier"), "44-bedrukt": ("44", "bedrukt"), "50-bedrukt": ("50", "bedrukt"),
}
MM = {"33": (115, 66), "sleek": (145, 58), "44": (150, 66), "50": (168, 66)}

bid, foto = sys.argv[1], sys.argv[2]
BR = int(sys.argv[3]) if len(sys.argv) > 3 else 1200
SAMPLES = int(sys.argv[4]) if len(sys.argv) > 4 else 64
blik, afw = BASISSEN[bid]
hier = os.path.dirname(os.path.abspath(__file__))
repo = os.path.dirname(os.path.dirname(hier))
uitmap = os.path.join(repo, "public", "studio", "basis", bid)
werk = os.path.join(os.environ.get("STUDIO_WERK", "/tmp/studio-basis"), bid)
os.makedirs(uitmap, exist_ok=True); os.makedirs(werk, exist_ok=True)

# --- 1. Blender: opzet en uv (zelfde camera) ---
opzet_pad, uv_pad = os.path.join(werk, "opzet.png"), os.path.join(werk, "uv.exr")
for modus, pad, s in (("opzet", opzet_pad, SAMPLES), ("uv", uv_pad, 1)):
    if not os.path.exists(pad):
        subprocess.run([sys.executable, os.path.join(hier, "basis.py"), modus, pad, str(BR), str(s), "22", blik, afw], check=True,
                       stdout=subprocess.DEVNULL)
import OpenEXR                                          # pip install OpenEXR (cv2 leest exr niet altijd)
exr = OpenEXR.File(uv_pad).channels()["RGBA"].pixels    # bovenste rij eerst: R = u, G = v, B = masker
uv = np.ascontiguousarray(exr[..., :3], dtype=np.float32)
H, W = uv.shape[:2]
opzet = cv2.imread(opzet_pad)                          # net als plak.py: alfa valt weg
basis = cv2.resize(cv2.imread(foto), (W, H), interpolation=cv2.INTER_AREA)

# --- 2. Uitlijnen (ECC), als in plak.py ---
masker = (uv[..., 2] > 0.5).astype(np.uint8)
def rand(img):
    g = cv2.GaussianBlur(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), (0, 0), 3).astype(np.float32)
    return cv2.magnitude(cv2.Sobel(g, cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1))
k = 4
t, i = cv2.resize(rand(opzet), (W // k, H // k)), cv2.resize(rand(basis), (W // k, H // k))
warp = np.eye(2, 3, dtype=np.float32)
cc, warp = cv2.findTransformECC(t, i, warp, cv2.MOTION_AFFINE, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-6), None, 5)
warp[:, 2] *= k
basis = cv2.warpAffine(basis, warp, (W, H), flags=cv2.INTER_CUBIC + cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)

# --- 3. Band volgen, als in plak.py ---
hsv = cv2.cvtColor(basis, cv2.COLOR_BGR2HSV)
wit = ((hsv[..., 2] > 110) & (hsv[..., 1] < 45))
kol = np.where(masker.any(0))[0]; midden = kol[len(kol) // 5: -len(kol) // 5]
xs_, dt, db = [], [], []
for x in midden[::3]:
    ym = np.where(masker[:, x])[0]; t_m, b_m = ym.min(), ym.max()
    kk = wit[:, x].astype(np.int32); run = np.convolve(kk, np.ones(20, int), 'same')
    rijen = np.where(run >= 19)[0]
    rijen = rijen[(rijen > t_m - 60) & (rijen < b_m + 60)]
    if len(rijen): xs_.append(x); dt.append(rijen.min() - 10 - t_m); db.append(rijen.max() + 10 - b_m)
xs_, dt, db = map(np.array, (xs_, dt, db))
def glad(v):
    goed = (np.abs(v - np.median(v)) < 12) & (np.abs(v) <= 30) if len(v) else np.zeros(0, bool)
    if goed.sum() < 5: return np.poly1d([0.0])
    return np.poly1d(np.polyfit(xs_[goed], v[goed], 2))
ft, fb = glad(dt), glad(db)
yy = np.arange(H, dtype=np.float32)[:, None]
my = np.tile(yy, (1, W)).astype(np.float32); mx = np.tile(np.arange(W, dtype=np.float32), (H, 1))
for x in kol:
    ym = np.where(masker[:, x])[0]; t_m, b_m = ym.min(), ym.max()
    t_b, b_b = t_m + ft(x), b_m + fb(x)
    my[:, x] = np.clip(t_m + (yy[:, 0] - t_b) * (b_m - t_m) / (b_b - t_b), 0, H - 1)
uvn = cv2.remap(uv, mx, my, cv2.INTER_NEAREST)
masker = (uvn[..., 2] > 0.5).astype(np.uint8)
m = masker.astype(bool)

# --- 4. Licht, korrel, rand (alles wat niet van het etiket afhangt) ---
b = basis.astype(np.float32) / 255
ref = np.percentile(b[m], 96, axis=0)
schaduw = np.clip(b / ref, 0, 1)
o = opzet.astype(np.float32).mean(2) / 255
oref = np.percentile(o[m], 97)
schaduw = schaduw * (np.clip(o / oref, 0, 1) ** 0.6)[..., None]
glans = np.clip(b - ref, 0, 1)
hp = b - cv2.GaussianBlur(b, (0, 0), 1.5)
korrel = float(np.std(hp[m])) * 0.9
rnd = cv2.dilate(masker, np.ones((3, 1), np.uint8)) - masker
b2 = b.copy(); b2[rnd.astype(bool)] *= 0.72
alfa = cv2.GaussianBlur(masker.astype(np.float32), (0, 0), 0.8)

# Alleen het kader rond het etiket hoeft per bier gerekend te worden: de kaarten worden uitgesneden (kleiner, sneller).
nodig = alfa > 0.5 / 255
ys_, xs_n = np.where(nodig)
kx, ky = int(xs_n.min()), int(ys_.min()); kb, kh = int(xs_n.max()) + 1 - kx, int(ys_.max()) + 1 - ky
kader = (slice(ky, ky + kh), slice(kx, kx + kb))
def png8(naam, x):
    x = np.where(nodig[..., None] if x.ndim == 3 else nodig, x, 0)[kader]
    cv2.imwrite(os.path.join(uitmap, naam), (np.clip(x, 0, 1) * 255).round().astype(np.uint8))
cv2.imwrite(os.path.join(uitmap, "achter.jpg"), (b2 * 255).round().astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 95])
png8("schaduw.png", schaduw); png8("glans.png", glans); png8("alfa.png", alfa)
# uv: overal waar alfa > 0 een bruikbare waarde (net buiten het masker: de dichtstbijzijnde etiketpixel)
u, v = uvn[..., 0].copy(), uvn[..., 1].copy()
if (nodig & ~m).any():
    _, lab = cv2.distanceTransformWithLabels((1 - masker).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.where(m); idx = np.zeros(lab.max() + 1, np.int64)
    idx[lab[ys, xs]] = ys * W + xs
    buiten = nodig & ~m; bron = idx[lab[buiten]]
    u[buiten] = u.ravel()[bron]; v[buiten] = v.ravel()[bron]
uv16 = np.dstack([np.where(nodig, 65535, 0), np.clip(v, 0, 1) * 65535, np.clip(u, 0, 1) * 65535]).round().astype(np.uint16)  # BGR
cv2.imwrite(os.path.join(uitmap, "uv.png"), uv16[kader])
meta = {
    "id": bid, "blik": blik, "afwerking": afw, "hoogteMm": MM[blik][0], "diameterMm": MM[blik][1],
    "breedte": W, "hoogte": H, "kader": {"x": kx, "y": ky, "b": kb, "h": kh}, "korrel": round(korrel, 6),
    "uitlijning": {"warp": np.round(warp, 5).tolist(), "ecc": round(float(cc), 4)},
    "band": {"boven": round(float(ft(W / 2)), 2), "onder": round(float(fb(W / 2)), 2)},
    "bron": {"bestand": os.path.basename(foto), "sha256": hashlib.sha256(open(foto, "rb").read()).hexdigest()},
    "blender": {"samples": SAMPLES, "key": 22},
}
json.dump(meta, open(os.path.join(uitmap, "basis.json"), "w"), indent=2)
print(json.dumps({k: meta[k] for k in ("id", "korrel", "uitlijning", "band")}))
