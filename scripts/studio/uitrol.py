"""Rol het etiket van een packshot (blik op witte achtergrond) plat uit.
python3 uitrol.py <bron.jpg> <uit.png>  -> drukt verhouding en meetwaarden af"""
import sys, json
import cv2
import numpy as np

bron, uit = sys.argv[1], sys.argv[2]
a = cv2.imread(bron)
h, w = a.shape[:2]
bg = np.median(np.concatenate([a[:5].reshape(-1, 3), a[-5:].reshape(-1, 3), a[:, :5].reshape(-1, 3), a[:, -5:].reshape(-1, 3)]), 0)
d = np.abs(a.astype(int) - bg).sum(2) > 9
d = cv2.morphologyEx(d.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)) > 0
links = np.array([np.argmax(d[y]) if d[y].any() else -1 for y in range(h)])
rechts = np.array([w - 1 - np.argmax(d[y][::-1]) if d[y].any() else -1 for y in range(h)])
breed = np.where(links >= 0, rechts - links, 0)
rijen = np.where(breed > 0.3 * breed.max())[0]
y0, y1 = rijen.min(), rijen.max()
mid = slice(y0 + (y1 - y0) * 2 // 5, y0 + (y1 - y0) * 3 // 5)
B = np.median(breed[mid]); cx = np.median((links[mid] + rechts[mid]) / 2); R = B / 2
recht = np.where(breed >= B * 0.985)[0]
# de langste aaneengesloten reeks rijen met volle breedte = de romp
reeks, best, start = [], (0, 0), recht[0]
for i in range(1, len(recht) + 1):
    if i == len(recht) or recht[i] != recht[i - 1] + 1:
        if recht[i - 1] - start > best[1] - best[0]: best = (start, recht[i - 1])
        if i < len(recht): start = recht[i]
top, bot = best
top += 2; bot -= 2
S = 3
W = int(round(2 * np.pi * R)) * S; H = int(bot - top) * S
thmax = np.radians(76)
u = np.clip((np.arange(W) + 0.5) / W * 2 * np.pi - np.pi, -thmax, thmax)
xs = (cx + R * np.sin(u)).astype(np.float32)
ys = (top + (np.arange(H) + 0.5) / S).astype(np.float32)
out = cv2.remap(a, np.tile(xs, (H, 1)), np.tile(ys[:, None], (1, W)), cv2.INTER_CUBIC)
cv2.imwrite(uit, out)
print(json.dumps({"blik_hoogte_px": int(y1 - y0), "breedte_px": float(B), "verhouding": round((y1 - y0) / B, 3),
                  "romp": [int(top), int(bot)], "band_tov_omtrek": round((bot - top) / (2 * np.pi * R), 3)}))
