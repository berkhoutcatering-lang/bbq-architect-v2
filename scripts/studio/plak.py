"""Plak een plat etiket op een echt ogend basisblik.
python3 plak.py <basisfoto> <uv.npy> <etiket.png> <uit.jpg>
De uv-kaart komt uit Blender (zelfde camera als de opzet): per pixel u, v en of daar etiket zit."""
import sys
import cv2
import numpy as np

basis_pad, uv_pad, etiket_pad, uit = sys.argv[1:5]
uv = np.load(uv_pad)                     # H x W x 3: u, v, masker (bovenste rij eerst)
H, W = uv.shape[:2]
basis = cv2.imread(basis_pad)
basis = cv2.resize(basis, (W, H), interpolation=cv2.INTER_AREA)

# 1. Uitlijnen: de basisfoto precies op de opzet leggen (ECC op randen), want de uv-kaart past op de opzet.
masker = (uv[..., 2] > 0.5).astype(np.uint8)
if len(sys.argv) > 5:
    opzet = cv2.resize(cv2.imread(sys.argv[5]), (W, H), interpolation=cv2.INTER_AREA)
    def rand(img):
        g = cv2.GaussianBlur(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), (0, 0), 3).astype(np.float32)
        return cv2.magnitude(cv2.Sobel(g, cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1))
    k = 4
    t, i = cv2.resize(rand(opzet), (W // k, H // k)), cv2.resize(rand(basis), (W // k, H // k))
    warp = np.eye(2, 3, dtype=np.float32)
    _, warp = cv2.findTransformECC(t, i, warp, cv2.MOTION_AFFINE, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-6), None, 5)
    warp[:, 2] *= k
    print("uitlijnen:", np.round(warp, 4).tolist())
    basis = cv2.warpAffine(basis, warp, (W, H), flags=cv2.INTER_CUBIC + cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)

# 2. Gemini schuift de randen van de witte band soms een paar pixels: meet boven- en onderrand in het midden
#    van het blik en rek de uv-kaart verticaal mee. u komt uit Blender.
hsv = cv2.cvtColor(basis, cv2.COLOR_BGR2HSV)
wit = ((hsv[..., 2] > 110) & (hsv[..., 1] < 45))
kol = np.where(masker.any(0))[0]; midden = kol[len(kol) // 5: -len(kol) // 5]
xs_, dt, db = [], [], []
for x in midden[::3]:
    ym = np.where(masker[:, x])[0]; t_m, b_m = ym.min(), ym.max()
    k = wit[:, x].astype(np.int32); run = np.convolve(k, np.ones(20, int), 'same')
    rijen = np.where(run >= 19)[0]
    rijen = rijen[(rijen > t_m - 60) & (rijen < b_m + 60)]
    if len(rijen): xs_.append(x); dt.append(rijen.min() - 10 - t_m); db.append(rijen.max() + 10 - b_m)
xs_, dt, db = map(np.array, (xs_, dt, db))
def glad(v):   # rand volgt een ellips: robuust een parabool door de metingen
    goed = (np.abs(v - np.median(v)) < 12) & (np.abs(v) <= 30)
    if goed.sum() < 5: return np.poly1d([0.0])   # band niet betrouwbaar te meten: houd de vorm uit Blender
    return np.poly1d(np.polyfit(xs_[goed], v[goed], 2))
ft, fb = glad(dt), glad(db)
print("band midden: boven", round(ft(W / 2), 1), "onder", round(fb(W / 2), 1))
yy = np.arange(H, dtype=np.float32)[:, None]
my = np.tile(yy, (1, W)).astype(np.float32); mx = np.tile(np.arange(W, dtype=np.float32), (H, 1))
for x in kol:
    ym = np.where(masker[:, x])[0]; t_m, b_m = ym.min(), ym.max()
    t_b, b_b = t_m + ft(x), b_m + fb(x)
    my[:, x] = np.clip(t_m + (yy[:, 0] - t_b) * (b_m - t_m) / (b_b - t_b), 0, H - 1)
uvn = cv2.remap(uv, mx, my, cv2.INTER_NEAREST)
u, v = uvn[..., 0], uvn[..., 1]; masker = (uvn[..., 2] > 0.5).astype(np.uint8)
et = cv2.imread(etiket_pad)
eh, ew = et.shape[:2]
mapx = (u * ew - 0.5).astype(np.float32)
mapy = ((1 - v) * eh - 0.5).astype(np.float32)
geplakt = cv2.remap(et, mapx, mapy, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE).astype(np.float32) / 255
papier = float(np.clip(np.percentile(et.max(2), 99.5) / 255, 0.85, 1.0))   # het wit van het etiket = 1, één getal (kleur blijft kloppen)
geplakt = np.clip(geplakt / papier, 0, 1)

# 3. Licht van de basisfoto: schaduw vermenigvuldigen, glans erbovenop.
b = basis.astype(np.float32) / 255
m = masker.astype(bool)
ref = np.percentile(b[m], 96, axis=0)                                  # helderste papier zonder glans
S = b / ref
schaduw = np.clip(S, 0, 1)
if len(sys.argv) > 5:
    o = opzet.astype(np.float32).mean(2) / 255
    oref = np.percentile(o[m], 97)
    rond = np.clip(o / oref, 0, 1) ** 0.6
    schaduw = schaduw * rond[..., None]
glans = np.clip(b - ref, 0, 1)
op = np.clip(geplakt * schaduw + glans, 0, 1)

# 3b. Korrel: de basisfoto heeft ruis, het etiket dan ook (anders oogt het geplakt).
hp = b - cv2.GaussianBlur(b, (0, 0), 1.5)
korrel = float(np.std(hp[m])) * 0.9
rng = np.random.default_rng(1)
ruis = rng.normal(0, korrel, (H, W, 1)).astype(np.float32)
op = np.clip(op + ruis, 0, 1)

# 3c. Rand van het papier: een haarlijn net buiten het etiket, boven en onder.
rand = cv2.dilate(masker, np.ones((3, 1), np.uint8)) - masker
op_rand = rand.astype(bool)
b2 = b.copy(); b2[op_rand] *= 0.72

# 4. Zachte rand en terug in de foto.
a = cv2.GaussianBlur(masker.astype(np.float32), (0, 0), 0.8)[..., None]
uitbeeld = b2 * (1 - a) + op * a
cv2.imwrite(uit, (uitbeeld * 255).round().astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 93])
print("klaar", uit)
