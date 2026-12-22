# Maakt van de hotelbeelden een lichte versie voor de app (public/beeld/hotel/).
# De kamer-PNG's zijn 2x vergroot; de app krijgt 768x512 en vergroot zelf (geen verlies).
# Per kamer: dag, avond, een blad met alle losse meubels (dag en avond) en een JSON.
# Draaien vanuit de hoofdmap: python3 docs/kantoor/blender/app_beelden.py [naam ...]
import json, os, sys
from PIL import Image

BRON, UIT = 'public/beeld/blender/', 'public/beeld/hotel/'
KAMERS = sorted(f[:-5] for f in os.listdir(BRON + 'kamers') if f.endswith('.json'))
POPPEN = sorted(f[:-5] for f in os.listdir(BRON + 'poppetjes') if f.endswith('.json'))
# Zonder namen: alles wat nog ontbreekt. Met namen: alleen die, ook als ze er al zijn.
KIES = sys.argv[1:]
def nodig(naam, pad): return naam in KIES if KIES else not os.path.exists(pad)

def klein(im): return im.resize((im.width // 2, im.height // 2), Image.NEAREST)
def bewaar(im, pad):
    os.makedirs(os.path.dirname(pad), exist_ok=True); im.save(pad, 'WEBP', lossless=True, quality=100, method=6, exact=False)

def kamer(slug):
    j = json.load(open(BRON + 'kamers/%s.json' % slug))
    for a in ('', '_avond'): bewaar(klein(Image.open(BRON + 'kamers/%s%s.png' % (slug, a)).convert('RGB')), UIT + 'kamers/%s%s.webp' % (slug, a))
    stukken = [(l, 'voorgrond') for l in j['voorgrond']] + [(l, 'laag') for l in j['lagen']]
    plaat = sorted(((klein(Image.open(BRON + 'kamers/' + l['bestand']).convert('RGBA')), klein(Image.open(BRON + 'kamers/' + l['bestand_avond']).convert('RGBA')), l, s) for l, s in stukken), key=lambda t: -t[0].height)
    B = 512; x = y = rij = 0; plek = []
    for dag, avond, l, s in plaat:                       # plankjes vullen
        if x + dag.width > B: x = 0; y += rij; rij = 0
        plek.append((x, y)); x += dag.width; rij = max(rij, dag.height)
    H = y + rij
    uit = []
    for k, a in ((0, ''), (1, '_avond')):
        blad = Image.new('RGBA', (B, H))
        for (dag, avond, l, s), (px, py) in zip(plaat, plek): blad.paste((dag, avond)[k], (px, py))
        bewaar(blad, UIT + 'kamers/%s-lagen%s.webp' % (slug, a))
    for (dag, _, l, s), (px, py) in zip(plaat, plek):
        uit.append(dict(id=l['id'], soort=s, x=l['x'], y=l['y'], z=l['z'], blad=[px, py, dag.width, dag.height]))
    d = {k: j[k] for k in ('zit', 'naambord', 'looproute', 'plekken', 'buizenpost', 'baas') if k in j}; d['stukken'] = uit
    json.dump(d, open(UIT + 'kamers/%s.json' % slug, 'w'), separators=(',', ':'))

for s in KAMERS:
    if nodig(s, UIT + 'kamers/%s.json' % s): kamer(s)
for p in POPPEN:
    if nodig(p, UIT + 'poppetjes/%s.webp' % p): bewaar(Image.open(BRON + 'poppetjes/%s.png' % p).convert('RGBA'), UIT + 'poppetjes/%s.webp' % p)
bewaar(Image.open(BRON + 'poppetjes/schaduw.png').convert('RGBA'), UIT + 'poppetjes/schaduw.webp')
