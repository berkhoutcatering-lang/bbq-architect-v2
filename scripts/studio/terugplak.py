"""Terugplakker voor flesjes: het echte etiket (uit een echte foto, met alfa) over het etiket van Gemini.
python3 terugplak.py <fles.jpg> <etiket.png> <uit.jpg> [debug-map]
Geen AI. Gemini verzint kleine tekst ("300. 09" i.p.v. "CAT. 05"); dit zet de echte tekst terug.

1. Zoeken: kenmerken (SIFT) van het echte etiket in de flesfoto -> homografie (RANSAC).
2. Fijn: ECC (homografie) op randen, binnen het etiket.
3. Licht: alleen het grove verloop van Gemini (vervaagd) neemt het over; detail en tekst komen van het echte etiket.
4. Korrel zoals in de foto, zachte rand.
"""
import json, os, sys
import cv2
import numpy as np

fles_pad, et_pad, uit = sys.argv[1:4]
dbg = sys.argv[4] if len(sys.argv) > 4 else None
if dbg: os.makedirs(dbg, exist_ok=True)
foto = cv2.imread(fles_pad); H, W = foto.shape[:2]
et4 = cv2.imread(et_pad, cv2.IMREAD_UNCHANGED)
et, ea = et4[..., :3], et4[..., 3].copy()
# Alfa schoonmaken: grijze, kleurloze randjes (glas of schaduw uit de bronfoto) die aan de buitenrand van de
# alfa vastzitten, horen niet bij het papier. Het kader binnenin (wit/zwart) zit niet aan de rand en blijft.
_hsv = cv2.cvtColor(et, cv2.COLOR_BGR2HSV)
_grijs = ((_hsv[..., 1] < 70) & (ea > 0)).astype(np.uint8)
_rand = ((ea > 0) & (cv2.erode((ea > 0).astype(np.uint8), np.ones((9, 9), np.uint8)) == 0))
_n, _lab = cv2.connectedComponents(_grijs)
_weg = np.isin(_lab, np.unique(_lab[_rand & (_grijs > 0)])) & (_lab > 0)
ea[_weg] = 0
ea = cv2.morphologyEx(ea, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
print("alfa: grijze rand weg,", int(_weg.sum()), "px")

def rand(g):
    g = cv2.GaussianBlur(g, (0, 0), 1.5).astype(np.float32)
    return cv2.magnitude(cv2.Sobel(g, cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1))

# 1. Kenmerken (SIFT) tussen het echte etiket en de flesfoto
sift = cv2.SIFT_create(8000)
g1, g2 = cv2.cvtColor(et, cv2.COLOR_BGR2GRAY), cv2.cvtColor(foto, cv2.COLOR_BGR2GRAY)
k1, d1 = sift.detectAndCompute(g1, (ea > 200).astype(np.uint8))
k2, d2 = sift.detectAndCompute(g2, None)
paren = cv2.BFMatcher(cv2.NORM_L2).knnMatch(d1, d2, k=2)
goed = [m for m, n in paren if m.distance < 0.8 * n.distance]
p1 = np.float64([k1[m.queryIdx].pt for m in goed]); p2 = np.float64([k2[m.trainIdx].pt for m in goed])
# ruime homografie alleen om de foute paren eruit te halen (Gemini tekent het etiket iets anders)
_, inl = cv2.findHomography(p1, p2, cv2.RANSAC, 25.0)
p1, p2 = p1[inl.ravel() > 0], p2[inl.ravel() > 0]

# 2. Buigzame passing: polynoom (graad 3) van foto naar etiket, foute punten iteratief eruit
eh, ew = et.shape[:2]
def termen(p, sx, sy):
    x, y = p[:, 0] / sx - 0.5, p[:, 1] / sy - 0.5
    return np.stack([x ** i * y ** j for i in range(4) for j in range(4) if i + j <= 3], 1)
houd = np.ones(len(p1), bool)
for _ in range(6):
    A = termen(p2[houd], W, H)
    cx = np.linalg.lstsq(A, p1[houd, 0], rcond=None)[0]; cy = np.linalg.lstsq(A, p1[houd, 1], rcond=None)[0]
    A_all = termen(p2, W, H)
    res = np.hypot(A_all @ cx - p1[:, 0], A_all @ cy - p1[:, 1])
    houd = res < max(3.0, 2.5 * np.median(res[houd]))
n_in = int(houd.sum())
print("kenmerken:", len(goed), "paren,", n_in, "passen; rest-fout", round(float(np.median(res[houd])), 2), "px (etiketpixels)")
if n_in < 25: sys.exit("te weinig kenmerken: etiket niet gevonden")
# terugrekenen: voor elke fotopixel waar in het echte etiket hij hoort
heen_A = termen(p1[houd], ew, eh)
hx = np.linalg.lstsq(heen_A, p2[houd, 0], rcond=None)[0]; hy = np.linalg.lstsq(heen_A, p2[houd, 1], rcond=None)[0]
ys_, xs_ = np.where(ea > 128)
rand_pt = np.float64([[xs_.min(), ys_.min()], [xs_.max(), ys_.min()], [xs_.min(), ys_.max()], [xs_.max(), ys_.max()],
                      [(xs_.min() + xs_.max()) / 2, ys_.min()], [(xs_.min() + xs_.max()) / 2, ys_.max()]])
hoek = np.stack([termen(rand_pt, ew, eh) @ hx, termen(rand_pt, ew, eh) @ hy], 1)
x0, y0 = np.floor(hoek.min(0) - 20).astype(int).clip(0); x1, y1 = np.ceil(hoek.max(0) + 20).astype(int)
x1, y1 = min(x1, W), min(y1, H)
gy, gx = np.mgrid[y0:y1, x0:x1]
pts = np.stack([gx.ravel(), gy.ravel()], 1).astype(np.float64)
Tm = termen(pts, W, H)
mapx = np.zeros((H, W), np.float32) - 10; mapy = np.zeros((H, W), np.float32) - 10
mapx[y0:y1, x0:x1] = (Tm @ cx).reshape(gx.shape); mapy[y0:y1, x0:x1] = (Tm @ cy).reshape(gx.shape)
w_et = cv2.remap(et, mapx, mapy, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE).astype(np.float32) / 255
w_a = cv2.remap(ea, mapx, mapy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0).astype(np.float32) / 255

# Nooit buiten de fles: omtrek van de fles uit het verschil met de lege set
set_pad = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "studio", "bier-set-olijf-staal-leeg.jpg")
leeg = cv2.resize(cv2.imread(set_pad), (W, H), interpolation=cv2.INTER_AREA)
d = (np.abs(foto.astype(int) - leeg.astype(int)).sum(2) > 45).astype(np.uint8)
d = cv2.morphologyEx(d, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
n, lab, st, _ = cv2.connectedComponentsWithStats(d); j = 1 + np.argmax(st[1:, 4]); fl = (lab == j)
# Linker- en rechterrand per rij, maar glad: waar de muur overgaat in de tafel springt het verschil met de set,
# dus in de etiketrijen een rechte lijn door de randen (een fles is daar recht), mediaan-robuust.
rijen = np.where(fl.any(1))[0]
L = np.array([np.where(fl[y])[0].min() for y in rijen], float); R = np.array([np.where(fl[y])[0].max() for y in rijen], float)
et_rijen = (rijen >= y0) & (rijen < y1)
fles = np.zeros((H, W), np.uint8)
def recht(y, v):
    goed = np.ones(len(y), bool)
    for _ in range(4):
        c = np.polyfit(y[goed], v[goed], 1); r = np.abs(np.polyval(c, y) - v); goed = r < max(1.5, 2 * np.median(r[goed]))
    return np.polyval(c, y)
Ls, Rs = L.copy(), R.copy()
if et_rijen.sum() > 20:
    Ls[et_rijen], Rs[et_rijen] = recht(rijen[et_rijen], L[et_rijen]), recht(rijen[et_rijen], R[et_rijen])
for y, l, r in zip(rijen, Ls, Rs):
    fles[y, int(round(l)) + 3:int(round(r)) - 3 + 1] = 1       # 3 px binnen de rand: daar is glas, geen papier
# Breedte: aan de randen heeft de passing geen kenmerken. Meet per rij waar de hoofdkleur van het etiket
# (het grootste vlak, bijv. het blauw van Papegaei) begint en eindigt, in Gemini's foto en in het echte etiket,
# rechte lijn door die randen, en rek het echte etiket per rij zodat ze samenvallen.
hsv_f = cv2.cvtColor(foto, cv2.COLOR_BGR2HSV).astype(np.int32)
hsv_e = cv2.cvtColor((np.clip(w_et, 0, 1) * 255).astype(np.uint8), cv2.COLOR_BGR2HSV).astype(np.int32)
ra = (w_a > 0.5)
kleurig = ra & (hsv_e[..., 1] > 40)
tint = int(np.median(hsv_e[..., 0][kleurig])) if kleurig.sum() > 500 else None
def in_tint(h, s): return (np.abs(((h - tint + 90) % 180) - 90) < 12) & (s > 30)
rows_e = np.where(ra.any(1))[0]; ry0, ry1 = rows_e.min(), rows_e.max()
gl, gr, el, er, yy_ = [], [], [], [], []
if tint is not None:
    tf, te = in_tint(hsv_f[..., 0], hsv_f[..., 1]) & (fles > 0), in_tint(hsv_e[..., 0], hsv_e[..., 1]) & ra
    for y in range(ry0 + (ry1 - ry0) // 6, ry1 - (ry1 - ry0) // 6, 2):
        a_, b_ = np.where(tf[y])[0], np.where(te[y])[0]
        if len(a_) > 50 and len(b_) > 50:
            gl.append(a_.min()); gr.append(a_.max()); el.append(b_.min()); er.append(b_.max()); yy_.append(y)
if len(yy_) > 20:
    yy_, gl, gr, el, er = map(np.array, (yy_, gl, gr, el, er))
    def lijn(v):
        goed = np.ones(len(v), bool)
        for _ in range(4):
            c = np.polyfit(yy_[goed], v[goed], 1); r = np.abs(np.polyval(c, yy_) - v); goed = r < max(1.5, 2 * np.median(r[goed]))
        return np.polyval(c, np.arange(H))
    GL, GR, EL, ER = lijn(gl), lijn(gr), lijn(el), lijn(er)
    print("hoofdkleur", tint, "breedte: Gemini", round(float(np.median(gr - gl)), 1), "echt", round(float(np.median(er - el)), 1))
    sx = np.tile(np.arange(W, dtype=np.float32), (H, 1)); sy = np.tile(np.arange(H, dtype=np.float32)[:, None], (1, W))
    for y in range(max(ry0 - 40, 0), min(ry1 + 40, H)):
        s = (ER[y] - EL[y]) / max(GR[y] - GL[y], 1)
        sx[y] = EL[y] + (np.arange(W) - GL[y]) * s
    w_et = cv2.remap(w_et, sx, sy, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    w_a = cv2.remap(w_a, sx, sy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
# Recht: een fles staat rechtop, dus boven- en onderrand van het hoofdvlak liggen samen vlak.
# Gemini tekent die randen soms scheef; meet de gemiddelde helling en schuif elke kolom verticaal terug.
if tint is not None:
    hsv_e = cv2.cvtColor((np.clip(w_et, 0, 1) * 255).astype(np.uint8), cv2.COLOR_BGR2HSV).astype(np.int32)
    te = in_tint(hsv_e[..., 0], hsv_e[..., 1]) & (w_a > 0.5)
    kol = np.where(te.sum(0) > 50)[0]
    kol = kol[len(kol) // 8: -len(kol) // 8]
    if len(kol) > 40:
        top = np.array([np.where(te[:, x])[0].min() for x in kol], float); bod = np.array([np.where(te[:, x])[0].max() for x in kol], float)
        cxk = kol.mean()
        def helling_van(v):                         # mediaan van hellingen tussen paren (Theil-Sen): uitschieters tellen niet
            i, j = np.triu_indices(len(kol), 15)
            return float(np.median((v[j] - v[i]) / (kol[j] - kol[i])))
        helling = (helling_van(top) + helling_van(bod)) / 2
        print("scheef:", round(float(np.degrees(np.arctan(helling))), 2), "graden, rechtgezet")
        sx = np.tile(np.arange(W, dtype=np.float32), (H, 1))
        sy = (np.arange(H, dtype=np.float32)[:, None] + helling * (np.arange(W, dtype=np.float32)[None, :] - cxk)).astype(np.float32)
        w_et = cv2.remap(w_et, sx, sy, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        w_a = cv2.remap(w_a, sx, sy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
w_a = w_a * cv2.GaussianBlur(fles.astype(np.float32), (0, 0), 1.0)
binnen = cv2.erode((w_a > 0.98).astype(np.uint8), np.ones((15, 15), np.uint8))
cc = 0.0

# 3. Licht: grof verloop van Gemini / grof verloop van het echte etiket (beide gemeten binnen het etiket)
f = foto.astype(np.float32) / 255
m = (w_a > 0.98).astype(np.float32)
S = 18.0
def grof(x):                                       # x: H x W (helderheid)
    num = cv2.GaussianBlur(x * m, (0, 0), S)
    den = cv2.GaussianBlur(m, (0, 0), S)
    return num / np.maximum(den, 1e-4)
# Kleur: het echte etiket kreeg ander licht (andere foto). Trek gemiddelde en spreiding per Lab-kanaal
# deels naar wat Gemini in deze set liet zien; vorm, tekst en detail blijven van het echte etiket.
KLEUR = float(os.environ.get("TERUGPLAK_KLEUR", "0.6"))
mb = m > 0
lab_e = cv2.cvtColor(w_et, cv2.COLOR_BGR2LAB); lab_f = cv2.cvtColor(f, cv2.COLOR_BGR2LAB)
for c in range(3):
    me, se = lab_e[..., c][mb].mean(), lab_e[..., c][mb].std() + 1e-6
    mf, sf = lab_f[..., c][mb].mean(), lab_f[..., c][mb].std() + 1e-6
    g = 1 + KLEUR * (min(max(sf / se, 0.7), 1.3) - 1)
    lab_e[..., c] = (lab_e[..., c] - me) * g + me + KLEUR * (mf - me)
w_et = np.clip(cv2.cvtColor(lab_e, cv2.COLOR_LAB2BGR), 0, 1)
lum = lambda x: x.mean(2)
licht = np.clip(grof(lum(f)) / np.maximum(grof(lum(w_et)), 1e-3), 0.3, 1.8)[..., None]
op = np.clip(w_et * licht, 0, 1)

# 4. Korrel als de foto (in het etiket gemeten), zachte rand
hp = f - cv2.GaussianBlur(f, (0, 0), 1.2)
korrel = float(np.std(hp[m > 0])) * 0.5   # het bronetiket heeft al eigen ruis
op = np.clip(op + np.random.default_rng(1).normal(0, korrel, (H, W, 1)).astype(np.float32), 0, 1)
a = cv2.GaussianBlur(w_a, (0, 0), 0.9)[..., None]
uitbeeld = f * (1 - a) + op * a
cv2.imwrite(uit, (uitbeeld * 255).round().astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 93])

# Meting: hoe goed liggen de randen van Gemini en van het echte etiket op elkaar (0..1)
r1, r2 = rand(g2), rand(cv2.cvtColor((w_et * 255).astype(np.uint8), cv2.COLOR_BGR2GRAY))
mm = binnen.astype(bool) if binnen.any() else m > 0
gelijk = float(np.corrcoef(r1[mm], r2[mm])[0, 1])
print(json.dumps({"kenmerken": n_in, "randen_gelijk": round(gelijk, 3), "korrel": round(korrel, 4)}))
if dbg:
    cv2.imwrite(os.path.join(dbg, "kenmerken.jpg"), cv2.resize(np.dstack([w_a*255]*3).astype(np.uint8),(W//2,H//2)))
