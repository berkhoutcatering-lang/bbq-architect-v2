"""Glaskleurder: elke bruine fles dezelfde glaskleur (die van de goedgekeurde Papegaei) en zonder druppels.
python3 glaskleurder.py <foto.jpg> <set.png> <uit.jpg> <etiket: blauw|teal|...> [extra uitsluiting y0,y1,x0,x1]
Alleen glas en bier veranderen (oranje-bruin, verzadigd); etiket, dop en glans blijven."""
import sys
import cv2
import numpy as np

DOEL = (15.06, 190.3, 113.1)       # HSV-gemiddelde van het glas bij de goedgekeurde Papegaei

foto, set_pad, uit, soort = sys.argv[1:5]
a = cv2.imread(foto); Hh, Ww = a.shape[:2]
s = cv2.resize(cv2.imread(set_pad), (Ww, Hh), interpolation=cv2.INTER_AREA)

# fles
d = (np.abs(a.astype(int) - s.astype(int)).sum(2) > 45).astype(np.uint8)
d = cv2.morphologyEx(d, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
n, lab, st, _ = cv2.connectedComponentsWithStats(d); j = 1 + np.argmax(st[1:, 4]); f = (lab == j).astype(np.uint8)
fles = np.zeros_like(f)
for y in np.where(f.any(1))[0]:
    xs = np.where(f[y])[0]; fles[y, xs.min():xs.max() + 1] = 1
fles[int(0.823 * Hh):] = 0

hsv = cv2.cvtColor(a, cv2.COLOR_BGR2HSV).astype(np.float32)
H, S, V = hsv[..., 0], hsv[..., 1], hsv[..., 2]

# etiketten: elke grote vlek in de etiketkleur, als bolle vorm, met een rand erbij
bereik = {"blauw": (80, 110), "teal": (75, 105)}[soort]
kl = ((H > bereik[0]) & (H < bereik[1]) & (S > 40) & (fles > 0)).astype(np.uint8)
etiket = np.zeros_like(kl)
n, lab, st, _ = cv2.connectedComponentsWithStats(kl)
for i in range(1, n):
    if st[i, 4] > 1500:
        hull = cv2.convexHull(cv2.findNonZero((lab == i).astype(np.uint8))); cv2.fillConvexPoly(etiket, hull, 1)
etiket = cv2.dilate(etiket, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (45, 45)))
for doos in sys.argv[5:]:
    y0, y1, x0, x1 = map(int, doos.split(",")); etiket[y0:y1, x0:x1] = 1

vrij = (fles > 0) & (etiket == 0)
glas = vrij & (H >= 4) & (H <= 32) & (S > 60)

# 1. druppels weg: kleine, ronde afwijkingen van een gladde versie van het glas
glad = cv2.medianBlur(a, 41)
afw = np.abs(a.astype(int) - glad.astype(int)).max(2)
binnen = cv2.erode(vrij.astype(np.uint8), np.ones((25, 25), np.uint8)) > 0
kand = ((afw > 26) & binnen).astype(np.uint8)
n, lab, st, _ = cv2.connectedComponentsWithStats(kand)
drup = np.zeros_like(kand)
for i in range(1, n):
    x, y, w, h, ar = st[i]
    if 12 <= ar <= 3500 and w < 80 and h < 80 and h < 2.6 * w and w < 2.6 * h:
        comp = lab == i
        ring = cv2.dilate(comp.astype(np.uint8), np.ones((15, 15), np.uint8)) > 0
        # alleen echte druppels op glas: de omgeving is glas, en nergens etiket
        if glas[ring].mean() > 0.7 and not (etiket[ring] > 0).any():
            drup[comp] = 1
drup = cv2.dilate(drup, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)))
dw = cv2.GaussianBlur(drup.astype(np.float32), (0, 0), 2.5)[..., None]
schoon = a.astype(np.float32) * (1 - dw) + glad.astype(np.float32) * dw
print("druppels weg:", int(cv2.connectedComponents(drup)[0] - 1))

# 2. glaskleur naar de Papegaei; glans niet opblazen
hsv2 = cv2.cvtColor(schoon.astype(np.uint8), cv2.COLOR_BGR2HSV).astype(np.float32)
H, S, V = hsv2[..., 0], hsv2[..., 1], hsv2[..., 2]
g = glas
Hm, Sm, Vm = H[g].mean(), S[g].mean(), V[g].mean()
k = DOEL[2] / Vm
if k > 1:
    V2 = V + (V * k - V) * np.clip((185 - V) / 85, 0, 1)
else:
    V2 = V * (1 - (1 - k) * np.clip((S - 60) / 80, 0, 1))
H2 = np.clip(H + (DOEL[0] - Hm), 0, 179); S2 = np.clip(S * (DOEL[1] / Sm), 0, 255)
nieuw = cv2.cvtColor(np.dstack([H2, S2, np.clip(V2, 0, 255)]).astype(np.uint8), cv2.COLOR_HSV2BGR).astype(np.float32)
w = cv2.GaussianBlur(glas.astype(np.float32), (0, 0), 1.5)[..., None]
r = schoon * (1 - w) + nieuw * w
cv2.imwrite(uit, np.clip(r, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 93])
hc = cv2.cvtColor(np.clip(r, 0, 255).astype(np.uint8), cv2.COLOR_BGR2HSV)[glas].mean(0)
print("glas na:", np.round(hc, 1), " (doel", DOEL, ")")
