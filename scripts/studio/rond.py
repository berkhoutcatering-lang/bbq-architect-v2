"""Zet een (schoongemaakte) voorkant terug in een volledige omtrek: zijkanten = randkolommen doorgetrokken.
python3 rond.py <voorkant.png> <volledig_origineel.png> <uit.png> [hoek=80]"""
import sys, cv2, numpy as np
v = cv2.imread(sys.argv[1]); orig = cv2.imread(sys.argv[2]); H, W = orig.shape[:2]
hoek = float(sys.argv[4]) if len(sys.argv) > 4 else 80
R = W / (2 * np.pi); half = int(R * np.radians(hoek))
v = cv2.resize(v, (2 * half, H), interpolation=cv2.INTER_AREA)
x0 = W // 2 - half
cv2.imwrite(sys.argv[3], cv2.copyMakeBorder(v, 0, 0, x0, W - x0 - 2 * half, cv2.BORDER_REPLICATE))
