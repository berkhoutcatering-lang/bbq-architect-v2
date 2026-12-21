# Overzicht van alle kamers met poppetjes, zoals de app ze tekent (tekenvolgorde op z).
# python3 voorbeeld.py [repo]  ->  public/beeld/blender/voorbeeld.png (4x4 kamers, halve grootte)
import json, sys, os
from PIL import Image

REPO = sys.argv[1] if len(sys.argv) > 1 else os.path.abspath(os.path.join(os.path.dirname(__file__), '../../..'))
B = os.path.join(REPO, 'public/beeld/blender/')
RIJEN = ['typen', 'lopen', 'staan', 'slapen', 'hand-op', 'vast', 'overleggen', 'stempel', 'koffie', 'bladeren']

def cel(naam, rij, beeld=0, spiegel=False, map_='poppetjes'):
    s = Image.open(os.path.join(B, map_, naam + '.png')).convert('RGBA')
    r = RIJEN.index(rij)
    c = s.crop((beeld*256, r*256, beeld*256 + 256, r*256 + 256))
    return c.transpose(Image.FLIP_LEFT_RIGHT) if spiegel else c

def punt(j, plek):
    soort, waarde = plek
    if soort == 'route': return next(p for p in j['looproute']['punten'] if p['id'] == waarde)
    if soort == 'plek':
        sta = next(p for p in j['plekken'] if p['id'] == waarde)['sta']
        return next(p for p in j['looproute']['punten'] if p['id'] == sta)
    return j[soort] if waarde is None else j[soort][waarde]

def kamer(slug, poppen, lagen=(), avond=False, hesje=()):
    j = json.load(open(os.path.join(B, 'kamers', slug + '.json')))
    suf = '_avond' if avond else ''
    im = Image.open(os.path.join(B, 'kamers', slug + suf + '.png')).convert('RGBA')
    stukken = []
    for l in j.get('voorgrond', []) + [l for l in j.get('lagen', []) if l['id'].split('.', 1)[1] in lagen]:
        stukken.append((l['z'], 1, Image.open(os.path.join(B, 'kamers', l['bestand'].replace('.png', suf + '.png'))).convert('RGBA'), (l['x'], l['y'])))
    schaduw = Image.open(os.path.join(B, 'poppetjes/schaduw.png')).convert('RGBA')
    for naam, rij, plek, beeld, sp in poppen:
        p = punt(j, plek)
        pos = (p['x'] - 128, p['y'] - 244)
        c = cel(naam, rij, beeld, sp)
        if naam in hesje: c.alpha_composite(cel(naam, rij, beeld, sp, 'poppetjes/hesje'))
        if rij not in ('typen', 'slapen'):
            s = Image.new('RGBA', (256, 256)); s.alpha_composite(schaduw); s.alpha_composite(c); c = s
        stukken.append((p['y'], 0, c, pos))
    for z, _, img, pos in sorted(stukken, key=lambda t: (t[0], t[1])):
        im.alpha_composite(img, pos)
    return im

R = lambda n: ('route', n)
P = lambda n: ('plek', n)
Z = lambda i: ('zit', i)

KAMERS = [
    ('penthouse', [('mathijs', 'typen', ('baas', None), 1, False), ('postbode-1', 'hand-op', P('penthouse.bureau'), 1, False)], ('gouden_dossier_baas',), False),
    ('secretariaat', [('noor', 'typen', Z(0), 1, False), ('robot-messing', 'stempel', P('secretariaat.stempel'), 1, False),
                      ('robot-koper', 'lopen', R('achter_r'), 2, True), ('manager-1', 'overleggen', R('midden'), 1, False)], ('envelop', 'koffie_1', 'dossiers_1'), False),
    ('lobby', [('postbode-2', 'lopen', R('voor_r'), 0, True), ('reviewer-3', 'koffie', P('lobby.bankje'), 2, False)], ('capsule',), False),
    ('onderhoud', [('monteur-1', 'staan', P('onderhoud.werkbank'), 0, False), ('robot-groen', 'typen', Z(0), 0, False), ('monteur-2', 'vast', P('onderhoud.meter'), 1, False)], (), True),
    ('bibliotheek', [('lou', 'bladeren', P('bibliotheek.besluitenboek'), 2, False), ('reviewer-1', 'typen', Z(1), 1, False)], ('koffie_2',), True),
    ('factuur-prijs', [('bram', 'typen', Z(0), 0, False), ('robot-koper', 'typen', Z(1), 2, False), ('reviewer-2', 'staan', P('factuur-prijs.papierstapel'), 1, False)], ('dossiers_1',), False),
    ('ontvangst', [('tess', 'staan', P('ontvangst.pallet'), 0, False), ('teun', 'lopen', R('voor_m'), 1, False), ('robot-messing', 'typen', Z(1), 3, False)], ('nieuwe_kratten', 'capsule'), False),
    ('bierkenner', [('bente', 'staan', P('bierkenner.proefglazen'), 1, False), ('roos', 'overleggen', R('midden'), 2, False), ('robot-groen', 'typen', Z(1), 1, False)], ('koffie_1',), False),
    ('etalage', [('fleur', 'stempel', P('etalage.kaartjesrek'), 1, False), ('niek', 'typen', Z(0), 2, False)], ('nieuwe_blikken',), False),
    ('keuken', [('koen', 'staan', P('keuken.snijplank'), 0, False), ('isa', 'staan', P('keuken.thermometer'), 1, False), ('job', 'typen', Z(0), 1, False)], (), False),
    ('bestellen', [('manager-2', 'overleggen', P('bestellen.telefoon'), 1, False), ('robot-messing', 'typen', Z(0), 0, False)], ('dossiers_2',), False),
    ('cijfers', [('robot-koper', 'typen', Z(0), 0, False), ('reviewer-1', 'bladeren', P('cijfers.kasboeken'), 1, False)], ('koffie_2',), True),
    ('beeld', [('mats', 'typen', Z(1), 2, False), ('roos', 'lopen', R('midden'), 3, False)], (), False),
    ('klant', [('fleur', 'overleggen', P('klant.offertetafel'), 0, False), ('manager-3', 'typen', Z(0), 1, False)], ('koffie_1',), False),
    ('ideeen', [('bas', 'hand-op', P('ideeen.prikbord'), 1, False), ('noor', 'slapen', Z(1), 2, False)], (), True),
    ('secretariaat', [('noor', 'slapen', Z(0), 1, False), ('robot-groen', 'typen', Z(1), 0, False)], ('gouden_dossier', 'koffie_2'), True),
]

if __name__ == '__main__':
    v = Image.new('RGBA', (3072, 2048), (20, 19, 17, 255))
    for i, (slug, poppen, lagen, avond) in enumerate(KAMERS):
        k = kamer(slug, poppen, lagen, avond, hesje=('noor',))
        v.alpha_composite(k.resize((768, 512), Image.NEAREST), ((i % 4)*768, (i // 4)*512))
    v.convert('RGB').save(os.path.join(B, 'voorbeeld.png'))
    print('ok')
