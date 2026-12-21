"""Uitsnijder: echte flesfoto (witte achtergrond) uitknippen en op de vaste set zetten. Geen AI.
python3 uitsnijder.py <bron> <set.png> <uit.jpg> <hoogte_mm>
Maat: vulling = hoogte/320 (max 0,78) van de beeldhoogte, voet op 82%, midden."""
import sys
import cv2
import numpy as np

bron_pad, set_pad, uit, hmm = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4])
BW, BH = 1600, 2400
a = cv2.imread(bron_pad, cv2.IMREAD_UNCHANGED)
if a.shape[2] == 4:
    al = a[..., 3:4].astype(np.float32) / 255
    a = (a[..., :3].astype(np.float32) * al + 255 * (1 - al)).astype(np.uint8)

# 1. masker: niet-wit, per rij dicht tussen linker- en rechterrand (een fles is per rij bol)
d = np.abs(a.astype(int) - 255).sum(2) > 24
d = cv2.morphologyEx(d.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
n, lab, st, _ = cv2.connectedComponentsWithStats(d)
grootste = 1 + np.argmax(st[1:, cv2.CC_STAT_AREA]); d = (lab == grootste)
m = np.zeros(d.shape, np.uint8)
for y in np.where(d.any(1))[0]:
    xs = np.where(d[y])[0]; m[y, xs.min():xs.max() + 1] = 255
ys, xs = np.where(m > 0); y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
fles = a[y0:y1 + 1, x0:x1 + 1]; masker = m[y0:y1 + 1, x0:x1 + 1]
# zachte rand, een halve pixel naar binnen (geen witte zoom)
masker = cv2.erode(masker, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
alfa = cv2.GaussianBlur(masker.astype(np.float32) / 255, (0, 0), 1.2)
# witte zoom van de studio weghalen: in de randzone tellen lichte, grijze pixels minder mee
rand = (cv2.distanceTransform(masker, cv2.DIST_L2, 5) < 10).astype(np.float32)
hsv = cv2.cvtColor(fles, cv2.COLOR_BGR2HSV).astype(np.float32)
wit = np.clip((hsv[..., 2] - 170) / 60, 0, 1) * np.clip((60 - hsv[..., 1]) / 40, 0, 1)
rand[: int(0.03 * rand.shape[0])] = 1; rand[-int(0.02 * rand.shape[0]):] = 1   # dop en bodem: ook daar geen wit
alfa = alfa * (1 - 0.95 * wit * rand)

# 2. schaal en plek
vul = min(hmm / 320, 0.78)
s = vul * BH / fles.shape[0]
fw, fh = int(round(fles.shape[1] * s)), int(round(fles.shape[0] * s))
fles = cv2.resize(fles, (fw, fh), interpolation=cv2.INTER_LANCZOS4 if s > 1 else cv2.INTER_AREA)
alfa = cv2.resize(alfa, (fw, fh), interpolation=cv2.INTER_LINEAR)
voet = int(0.82 * BH); top = voet - fh; links = BW // 2 - fw // 2

# 3. licht van de set: de witte studio wordt een warme, donkere: iets donkerder en warmer
f = fles.astype(np.float32) / 255
f = np.clip(f * np.array([0.84, 0.88, 0.95]) ** 1.0 * 0.92, 0, 1)        # BGR: warmer en iets donkerder
# randlicht rechts versterken, linkerkant iets lichter (softbox links)
gx = np.linspace(-1, 1, fw)[None, :, None]
f = np.clip(f * (1 + 0.06 * (-gx)), 0, 1)

setb = cv2.resize(cv2.imread(set_pad), (BW, BH), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
uitb = setb.copy()

# 4. contactschaduw en zachte slagschaduw op het staal
sch = np.zeros((BH, BW), np.float32)
cv2.ellipse(sch, (BW // 2, voet - 4), (int(fw * 0.52), int(fw * 0.07)), 0, 0, 360, 1.0, -1)
sch = cv2.GaussianBlur(sch, (0, 0), fw * 0.05)
sch2 = np.zeros((BH, BW), np.float32)
cv2.ellipse(sch2, (BW // 2 + int(fw * 0.35), voet - 10), (int(fw * 0.9), int(fw * 0.14)), 0, 0, 360, 1.0, -1)
sch2 = cv2.GaussianBlur(sch2, (0, 0), fw * 0.18)
uitb *= (1 - 0.55 * sch[..., None]) * (1 - 0.25 * sch2[..., None])

# 5. reflectie in het staal: gespiegeld, snel vervagend, heel zacht
ref_h = min(fh // 3, int(0.853 * BH) - voet)
if ref_h > 10:
    r = f[::-1][8:ref_h + 8]; ra = alfa[::-1][8:ref_h + 8]
    fade = np.linspace(0.22, 0, ref_h)[:, None]
    r = cv2.GaussianBlur(r, (0, 0), 2.5)
    plek = uitb[voet:voet + ref_h, links:links + fw]
    w = (ra * fade)[..., None]
    uitb[voet:voet + ref_h, links:links + fw] = plek * (1 - w) + r * w

# 6. fles erop
plek = uitb[top:top + fh, links:links + fw]
uitb[top:top + fh, links:links + fw] = plek * (1 - alfa[..., None]) + f * alfa[..., None]

# korrel zoals de set
hp = setb - cv2.GaussianBlur(setb, (0, 0), 1.5)
k = float(np.std(hp)) * 0.6
ruis = np.random.default_rng(2).normal(0, k, (BH, BW, 1)).astype(np.float32)
aa = np.zeros((BH, BW, 1), np.float32); aa[top:top + fh, links:links + fw, 0] = alfa
uitb = np.clip(uitb + ruis * aa, 0, 1)
cv2.imwrite(uit, (uitb * 255).round().astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 93])
print("schaal", round(s, 3), "fles", fw, fh, "bovenkant", top)
