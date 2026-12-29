"""
Zet de onderrand van het etiket op een basisblik gelijk met de echte verfrand in de basisfoto.

Bij de slanke blikken (sleek-*) lag de rand uit maak-basis.py te bol: rechts en links onder bleef wit blik
zichtbaar en liep er een dun donker lijntje schuin over. Dit script meet de verfrand in de basisfoto, legt de
v van de uv-kaart daarop, en haalt het lijntje uit achter.jpg. Eenmalig per basis.

    python3 scripts/studio/onderrand.py sleek-papier sleek-bedrukt
"""
import json, sys
import cv2, numpy as np

for naam in sys.argv[1:]:
    B = f'public/studio/basis/{naam}/'
    m = json.load(open(B + 'basis.json')); k = m['kader']; X, Y, W, H = k['x'], k['y'], k['b'], k['h']
    bron = cv2.imread(f'public/studio/bron/basis-{naam}.jpg')
    kad = bron[Y:Y + H, X:X + W]
    uv = cv2.imread(B + 'uv.png', -1); alfa = cv2.imread(B + 'alfa.png', 0)
    schaduw = cv2.imread(B + 'schaduw.png'); glans = cv2.imread(B + 'glans.png'); achter = cv2.imread(B + 'achter.jpg')
    masker = uv[..., 0] > 0                       # BGR: kanaal 0 = blauw = "hier hoort etiket"
    kol = np.where(masker.sum(0) > H * 0.5)[0]; x0, x1 = kol[0], kol[-1]; cx, r = (x0 + x1) / 2, (x1 - x0) / 2 + 0.5
    # verfrand: grootste daling van licht naar donker in de onderste strook
    g = cv2.GaussianBlur(cv2.cvtColor(kad, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 1.2)
    punten = []
    for x in range(int(cx - r * 0.75), int(cx + r * 0.75), 3):
        d = g[H - 60:H - 6, x] - g[H - 57:H - 3, x]; y = int(np.argmax(d)) + H - 58
        if d.max() > 8: punten.append((x, y))
    P = np.array(punten, float); f = np.sqrt(np.clip(1 - ((P[:, 0] - cx) / r) ** 2, 0, 1))
    goed = np.ones(len(P), bool)
    for _ in range(5):
        A = np.c_[np.ones(goed.sum()), f[goed]]; (yc, bol), *_ = np.linalg.lstsq(A, P[goed, 1], rcond=None)
        rest = np.abs(yc + bol * f - P[:, 1]); goed = rest < max(2, 2 * np.median(rest))
    print(naam, 'punten', len(P), 'goed', goed.sum(), 'rand midden', round(yc + bol, 1), 'zijkant', round(yc, 1))
    wit = np.array([np.percentile(kad[..., c][masker], 99) for c in range(3)])
    N_uv, N_a, N_s, N_g = uv.copy(), alfa.copy(), schaduw.copy(), glans.copy()
    for x in range(x0, x1 + 1):
        ys = np.where(masker[:, x])[0]; yt, ye = ys[0], ys[-1]
        yb = yc + bol * np.sqrt(max(0, 1 - ((x - cx) / r) ** 2)) - 1
        yy = np.arange(H); binnen = (yy >= yt) & (yy <= yb)
        v0 = uv[yt, x, 1] / 65535.0
        N_uv[:, x] = 0
        N_uv[binnen, x, 0] = 65535
        N_uv[binnen, x, 2] = uv[(yt + ye) // 2, x, 2]     # u is per kolom gelijk
        N_uv[binnen, x, 1] = np.clip(v0 * (1 - (yy[binnen] - yt) / (yb - yt)) * 65535, 0, 65535).astype(np.uint16)
        onder = yy > ye - 6
        N_a[onder, x] = np.clip((yb - yy[onder] + 0.5), 0, 1) * alfa[(yt + ye) // 2, x]
        nieuw = binnen & onder
        # licht en glans van net boven de oude rand doortrekken met de helderheid van de foto
        ref = kad[ye - 9, x].astype(float) + 1
        N_s[nieuw, x] = np.clip(schaduw[ye - 9, x] * (kad[nieuw, x] / ref), 0, 255)
        N_g[nieuw, x] = glans[ye - 9, x]
        N_s[~binnen & onder, x] = 0; N_g[~binnen & onder, x] = 0
    # Het oude randlijntje in de foto: donkerder dan zijn omgeving boven en onder, in de onderste strook van het blik.
    s = slice(Y + int(H * 0.8), Y + H + 12); strook = achter[s]
    dicht = np.stack([cv2.morphologyEx(strook[..., c], cv2.MORPH_CLOSE, np.ones((9, 1), np.uint8)) for c in range(3)], -1)
    lijn = (cv2.cvtColor(dicht, cv2.COLOR_BGR2GRAY).astype(int) - cv2.cvtColor(strook, cv2.COLOR_BGR2GRAY)) > 5
    lijn[:, :X + 3] = False; lijn[:, X + W - 3:] = False
    lijn = cv2.dilate(lijn.astype(np.uint8), np.ones((3, 3), np.uint8))
    achter[s] = cv2.inpaint(strook, lijn, 3, cv2.INPAINT_TELEA)
    cv2.imwrite(B + 'uv.png', N_uv); cv2.imwrite(B + 'alfa.png', N_a); cv2.imwrite(B + 'schaduw.png', N_s)
    cv2.imwrite(B + 'glans.png', N_g); cv2.imwrite(B + 'achter.jpg', achter, [cv2.IMWRITE_JPEG_QUALITY, 97])
