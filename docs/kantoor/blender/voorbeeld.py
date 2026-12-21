import json
from PIL import Image
B = '/home/claude/repo/public/beeld/blender/'
RIJ = {'typen': 0, 'lopen': 1, 'staan': 2, 'slapen': 3, 'hand-op': 4, 'vast': 5}

def cel(naam, rij, beeld=0, spiegel=False):
    s = Image.open(B + 'poppetjes/%s.png' % naam)
    c = s.crop((beeld * 256, RIJ[rij] * 256, beeld * 256 + 256, RIJ[rij] * 256 + 256))
    return c.transpose(Image.FLIP_LEFT_RIGHT) if spiegel else c

def zet(kamer, naam, rij, punt, beeld=0, spiegel=False):
    kamer.alpha_composite(cel(naam, rij, beeld, spiegel), (punt['x'] - 128, punt['y'] - 244))

def kamer(slug, plaatsing):
    im = Image.open(B + 'kamers/%s.png' % slug).convert('RGBA')
    j = json.load(open(B + 'kamers/%s.json' % slug))
    # achterste eerst tekenen
    for naam, rij, plek, beeld, sp in sorted(plaatsing, key=lambda p: _pt(j, p[2])['y']):
        zet(im, naam, rij, _pt(j, plek), beeld, sp)
    if 'voorgrond' in j:
        im.alpha_composite(Image.open(B + 'kamers/' + j['voorgrond']).convert('RGBA'))
    return im

def _pt(j, plek):
    soort, i = plek
    return j[soort] if i is None else j[soort][i]

kamers = [
    kamer('penthouse', [('mathijs', 'typen', ('baas', None), 1, False), ('noor', 'hand-op', ('vloer', 1), 1, False),
                        ('bram', 'lopen', ('vloer', 3), 0, False)]),
    kamer('secretariaat', [('noor', 'typen', ('zit', 0), 1, False), ('bram', 'slapen', ('zit', 1), 2, False),
                           ('teun', 'lopen', ('vloer', 0), 0, False), ('niek', 'staan', ('vloer', 4), 0, False),
                           ('lou', 'vast', ('vloer', 2), 1, False)]),
    kamer('bierkenner', [('bente', 'staan', ('vloer', 5), 1, False), ('roos', 'lopen', ('vloer', 0), 2, True),
                         ('mats', 'typen', ('zit', 0), 0, False), ('fleur', 'staan', ('vloer', 2), 0, False)]),
    kamer('makerij', [('koen', 'staan', ('vloer', 3), 0, False), ('job', 'typen', ('zit', 1), 2, False),
                      ('isa', 'hand-op', ('vloer', 4), 0, False), ('bas', 'lopen', ('vloer', 0), 1, False),
                      ('tess', 'lopen', ('vloer', 2), 3, True)]),
]
v = Image.new('RGBA', (3072, 2048), (20, 19, 17, 255))
for i, k in enumerate(kamers):
    v.alpha_composite(k, ((i % 2) * 1536, (i // 2) * 1024))
v.convert('RGB').save(B + 'voorbeeld.png')
v.convert('RGB').crop((0, 0, 1536, 1024)).save('/tmp/vb_penthouse.png')
print('ok')
