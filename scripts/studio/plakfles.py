"""Plak een plat flesetiket (met alfa) op een echt ogende kale basisfles.
python3 plakfles.py <basis> <uv.npy> <etiket_rgba.png> <licht.png> <opzet.jpg> <uit.jpg>
Licht op het papier komt uit de Blender-render 'licht' (zelfde camera); de rest van de fles uit de basisfoto."""
import sys
import cv2
import numpy as np

basis_pad, uv_pad, et_pad, licht_pad, opzet_pad, uit = sys.argv[1:7]
uv = np.load(uv_pad); H, W = uv.shape[:2]
basis = cv2.resize(cv2.imread(basis_pad), (W, H), interpolation=cv2.INTER_AREA)
opzet = cv2.resize(cv2.imread(opzet_pad), (W, H), interpolation=cv2.INTER_AREA)

# 1. basisfoto precies op de opzet leggen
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

# 2. etiket via de uv-kaart
masker = uv[..., 2] > 0.5
et = cv2.imread(et_pad, cv2.IMREAD_UNCHANGED); eh, ew = et.shape[:2]
mx = (uv[..., 0] * ew - 0.5).astype(np.float32); my = ((1 - uv[..., 1]) * eh - 0.5).astype(np.float32)
geplakt = cv2.remap(et, mx, my, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE).astype(np.float32) / 255
kleur, alfa = geplakt[..., :3], geplakt[..., 3] * masker
papier = float(np.clip(np.percentile(et[..., :3].max(2)[et[..., 3] > 128], 99.5) / 255, 0.85, 1.0))
kleur = np.clip(kleur / papier, 0, 1)

# 3. licht op het papier: uit de Blender-render (wit etiket = 1), zacht gemaakt
licht = cv2.imread(licht_pad, cv2.IMREAD_UNCHANGED)
licht = cv2.resize(licht, (W, H), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
lum = licht[..., :3].mean(2)
ref = np.percentile(lum[masker], 97)
S = np.clip(lum / ref, 0, 1.15)
S = cv2.GaussianBlur(S, (0, 0), 2)[..., None]
op = np.clip(kleur * np.minimum(S, 1) + np.maximum(S - 1, 0) * 0.6, 0, 1)

# korrel zoals de basisfoto
b = basis.astype(np.float32) / 255
hp = b - cv2.GaussianBlur(b, (0, 0), 1.5)
korrel = float(np.std(hp[masker])) * 0.9
op = np.clip(op + np.random.default_rng(1).normal(0, korrel, (H, W, 1)).astype(np.float32), 0, 1)

# 4. rand van het papier: haarlijn en een zweem schaduw op het glas eronder
a = cv2.GaussianBlur(alfa.astype(np.float32), (0, 0), 0.7)[..., None]
schaduw = cv2.GaussianBlur((alfa > 0.5).astype(np.float32), (0, 0), 3)
schaduw = np.clip(schaduw - (alfa > 0.5), 0, 1)[..., None] * 0.35
b2 = b * (1 - schaduw)
uitbeeld = b2 * (1 - a) + op * a
cv2.imwrite(uit, (uitbeeld * 255).round().astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 93])
print("klaar", uit)
