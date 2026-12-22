# Hop & Bites kantoor - bouwscript voor Blender 5.x
# Alles zelf gemodelleerd (geen externe modellen). Draai in Blender:
#   exec(open("<pad>/kantoor_bouw.py").read())
# Daarna: bouw_alles(); render_kamer(slug, pad); render_pop(naam, map)
import bpy, math, json, os
from mathutils import Vector, Euler, Matrix
from bpy_extras.object_utils import world_to_camera_view

# ---------- vaste maten ----------
KAMER_B, KAMER_D, KAMER_H = 8.0, 5.0, 2.7     # breed (x), diep (y), hoog (z)
CAM_TILT, CAM_YAW = 58.0, 18.0                # graden: kantel (90=horizontaal), draai
RENDER_W, RENDER_H, UPSCALE = 768, 512, 2       # wordt 1536x1024 (pixel-look)
SPRITE_RES = 256                                 # direct 256x256 (scherpe gezichten)
ANKER = (128, 244)

def hexrgb(h, a=1.0):
    h = h.lstrip('#'); c = [int(h[i:i+2], 16)/255 for i in (0, 2, 4)]
    c = [x/12.92 if x <= 0.04045 else ((x+0.055)/1.055)**2.4 for x in c]
    return (c[0], c[1], c[2], a)

KLEUR = dict(
    groen='#52632c', lichtgroen='#93a564', goud='#d3ae62', donkergoud='#a47b2c',
    creme='#f5f1e7', zwart='#141311', hout='#6b3f1f', donkerhout='#3e2412',
    lichthout='#9a6334', vloer='#8a5a2e', vloer2='#7a4c26', leer='#7a3a1c',
    metaal='#8d8a84', rvs='#c9c7c2', koper='#c07a3a', glas='#cfe3d2',
    bier='#d68a1e', papier='#efe6cf', karton='#b98a55', rood='#8a2b1e',
    grijs='#4a4844', donkergroen='#2f3a1a', blad='#4f7a2a', water='#3f6f6a',
)

_mats = {}
HOUT = {'#6b3f1f', '#3e2412', '#9a6334', '#8a5a2e', '#7a4c26'}
LEER = {'#7a3a1c'}

def _nerf(m, kleur, schaal=2.2, donker=0.62, leer=False):
    nt = m.node_tree; b = nt.nodes.get('Principled BSDF')
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    mp = nt.nodes.new('ShaderNodeMapping')
    nt.links.new(geo.outputs['Position'], mp.inputs['Vector'])
    if leer:
        tx = nt.nodes.new('ShaderNodeTexNoise'); tx.inputs['Scale'].default_value = 40; tx.inputs['Detail'].default_value = 6
    else:
        mp.inputs['Scale'].default_value = (1.0, 6.0, 6.0)
        tx = nt.nodes.new('ShaderNodeTexWave'); tx.inputs['Scale'].default_value = schaal
        tx.inputs['Distortion'].default_value = 7.0; tx.inputs['Detail'].default_value = 3
    nt.links.new(mp.outputs['Vector'], tx.inputs['Vector'])
    cr = nt.nodes.new('ShaderNodeValToRGB')
    c0 = hexrgb(kleur); c1 = tuple([c*donker for c in c0[:3]] + [1])
    cr.color_ramp.elements[0].color = c1 if not leer else tuple([c*0.8 for c in c0[:3]] + [1])
    cr.color_ramp.elements[1].color = c0
    nt.links.new(tx.outputs['Fac'], cr.inputs['Fac'])
    nt.links.new(cr.outputs['Color'], b.inputs['Base Color'])
    if leer:
        bm = nt.nodes.new('ShaderNodeBump'); bm.inputs['Strength'].default_value = 0.25
        nt.links.new(tx.outputs['Fac'], bm.inputs['Height']); nt.links.new(bm.outputs['Normal'], b.inputs['Normal'])

def M(naam, kleur, rough=0.7, metal=0.0, emit=0.0, alpha=1.0):
    key = (naam, kleur, rough, metal, emit)
    if key in _mats: return _mats[key]
    m = bpy.data.materials.new(naam)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = hexrgb(kleur)
    kl = kleur.lower() if kleur.startswith('#') else kleur
    if kl in HOUT and not emit: _nerf(m, kl)
    if kl in LEER and not emit: _nerf(m, kl, leer=True)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = hexrgb(kleur)
        b.inputs['Emission Strength'].default_value = emit
    _mats[key] = m
    return m

def mk(kleur, **kw):
    return M('m_' + kleur.lstrip('#') + ('_e' if kw.get('emit') else ''), KLEUR.get(kleur, kleur), **kw)

_coll = [None]
_GROEP = [None]   # objecten die nu gemaakt worden horen bij deze groep (voorgrond of laag)

class groep:
    # met groep('vg:secretariaat.bureau_1'): ... -> elk nieuw object krijgt o['groep']
    def __init__(self, naam): self.naam = naam
    def __enter__(self): self.oud = _GROEP[0]; _GROEP[0] = self.naam; return self
    def __exit__(self, *a): _GROEP[0] = self.oud

def _tag(o):
    if _GROEP[0]: o['groep'] = _GROEP[0]
    return o
def zet_coll(naam, parent=None):
    c = bpy.data.collections.get(naam)
    if not c:
        c = bpy.data.collections.new(naam)
        (parent or bpy.context.scene.collection).children.link(c)
    _coll[0] = c
    return c

import bmesh
_mesh = {}
def _meshdata(key, maker):
    if key in _mesh and _mesh[key].name in bpy.data.meshes: return _mesh[key]
    me = bpy.data.meshes.new('m_' + '_'.join(str(k) for k in key))
    bm = bmesh.new(); maker(bm); bm.to_mesh(me); bm.free()
    _mesh[key] = me; return me

def _obj(naam, me, loc, rot, scale, m, parent, smooth=False):
    o = bpy.data.objects.new(naam, me)
    _coll[0].objects.link(o)
    o.location = loc; o.rotation_euler = rot; o.scale = scale
    if len(me.materials) == 0: me.materials.append(None)
    o.material_slots[0].link = 'OBJECT'
    o.material_slots[0].material = m
    if parent: o.parent = parent
    return _tag(o)

def _rad(rx, ry, rz): return (math.radians(rx), math.radians(ry), math.radians(rz))

def box(sx, sy, sz, x, y, z, m, rz=0, rx=0, ry=0, naam='blok', parent=None):
    me = _meshdata(('kubus',), lambda bm: bmesh.ops.create_cube(bm, size=1))
    return _obj(naam, me, (x, y, z), _rad(rx, ry, rz), (sx, sy, sz), m, parent)

def cyl(r, h, x, y, z, m, rx=0, ry=0, rz=0, v=16, naam='cil', r2=None, parent=None):
    r2v = r if r2 is None else r2
    key = ('cil', v, round(r2v / r, 3) if r else 0)
    me = _meshdata(key, lambda bm: bmesh.ops.create_cone(bm, cap_ends=True, segments=v, radius1=1, radius2=r2v / r if r else 0, depth=1))
    return _obj(naam, me, (x, y, z), _rad(rx, ry, rz), (r, r, h), m, parent)

def bol(r, x, y, z, m, s=(1, 1, 1), naam='bol', parent=None, seg=16):
    def mk_(bm):
        bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2, radius=1)
        for f in bm.faces: f.smooth = True
    me = _meshdata(('bol', seg), mk_)
    return _obj(naam, me, (x, y, z), (0, 0, 0), (r*s[0], r*s[1], r*s[2]), m, parent)

def leeg(naam, loc=(0, 0, 0), parent=None):
    o = bpy.data.objects.new(naam, None); o.location = loc
    _coll[0].objects.link(o)
    if parent: o.parent = parent
    return _tag(o)

def lamp(naam, kind, energie, loc, kleur='#ffcf8a', size=0.3, rot=(0, 0, 0)):
    d = bpy.data.lights.new(naam, kind); d.energy = energie; d.color = hexrgb(kleur)[:3]
    if kind in ('POINT', 'SPOT'): d.shadow_soft_size = size
    if kind == 'AREA': d.size = size
    if kind == 'SUN': d.angle = math.radians(8)
    o = bpy.data.objects.new(naam, d); o.location = loc
    o.rotation_euler = [math.radians(a) for a in rot]
    _coll[0].objects.link(o); return _tag(o)

# ---------- camera ----------
def cam_rot():
    return Euler((math.radians(CAM_TILT), 0, math.radians(CAM_YAW)), 'XYZ')

def cam_vooruit():
    return cam_rot().to_matrix() @ Vector((0, 0, -1))

def cam_rechts():
    return cam_rot().to_matrix() @ Vector((1, 0, 0))

def maak_camera(naam, ortho, doel, shift=(0, 0)):
    d = bpy.data.cameras.get(naam) or bpy.data.cameras.new(naam)
    d.type = 'ORTHO'; d.ortho_scale = ortho; d.shift_x, d.shift_y = shift
    d.clip_start, d.clip_end = 0.1, 100
    o = bpy.data.objects.get(naam) or bpy.data.objects.new(naam, d)
    if not o.users_collection: _coll[0].objects.link(o)
    o.rotation_euler = cam_rot()
    o.location = Vector(doel) - cam_vooruit() * 30
    return o

# ---------- scene ----------
def scene_basis():
    s = bpy.context.scene
    s.render.engine = 'BLENDER_EEVEE'
    try:
        s.eevee.taa_render_samples = 32
        s.eevee.use_shadows = True
        s.eevee.use_raytracing = False
    except Exception: pass
    s.view_settings.view_transform = 'Standard'
    s.view_settings.look = 'None'
    s.view_settings.exposure = 0.0
    s.render.resolution_x, s.render.resolution_y = RENDER_W, RENDER_H
    bpy.context.view_layer.update()
    s.render.resolution_percentage = 100
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA'
    w = s.world or bpy.data.worlds.new('Wereld'); s.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get('Background')
    bg.inputs[0].default_value = hexrgb('#141311'); bg.inputs[1].default_value = 0.35

# ---------- kamer-schil (gelijk voor alle kamers) ----------
def bouw_schil():
    zet_coll('Basis')
    B, D, H = KAMER_B, KAMER_D, KAMER_H
    # vloerplaat met planken
    box(B + 0.3, D + 0.15, 0.3, 0, D/2 - 0.075, -0.15, mk('donkerhout'), naam='vloerplaat')
    n = 32
    for i in range(n):
        x = -B/2 + B/n*(i + 0.5)
        k = 'vloer' if i % 2 == 0 else 'vloer2'
        box(B/n - 0.012, D, 0.02, x, D/2, 0.01, mk(k, rough=0.55), naam='plank')
    # achterwand: groen boven, lambrisering onder
    box(B + 0.3, 0.15, H, 0, D + 0.075, H/2, mk('groen', rough=0.9), naam='achterwand')
    box(B + 0.5, 0.25, 0.2, 0, D + 0.1, H + 0.05, mk('donkerhout'), naam='achterbalk')
    box(B, 0.04, 0.9, 0, D - 0.02, 0.45, mk('hout'), naam='lambris')
    box(B, 0.06, 0.05, 0, D - 0.04, 0.92, mk('donkergoud', metal=0.6, rough=0.35), naam='lijst')
    for i in range(10):
        x = -B/2 + B/10*(i + 0.5)
        box(B/10 - 0.18, 0.02, 0.6, x, D - 0.045, 0.45, mk('donkerhout'), naam='paneel')
    # zijwanden
    # linkerwand heel, rechterwand open (zoals een poppenhuis), alleen een lage rand
    for s in (-1, 1):
        if s < 0:
            box(0.15, D + 0.15, H, s*(B/2 + 0.075), D/2, H/2, mk('groen', rough=0.9), naam='zijwand')
            box(0.04, D, 0.9, s*(B/2 - 0.02), D/2, 0.45, mk('hout'), naam='lambris_zij')
            box(0.06, D, 0.05, s*(B/2 - 0.04), D/2, 0.92, mk('donkergoud', metal=0.6, rough=0.35), naam='lijst_zij')
        else:
            box(0.15, D + 0.15, 0.12, s*(B/2 + 0.075), D/2, 0.06, mk('donkerhout'), naam='zijrand')
        # hoekbalk voorkant
        if s < 0:
            box(0.22, 0.22, H + 0.3, s*(B/2 + 0.04), -0.05, (H + 0.3)/2 - 0.15, mk('donkerhout'), naam='hoekpaal')
            box(0.22, D + 0.3, 0.2, s*(B/2 + 0.04), D/2, H + 0.05, mk('donkerhout'), naam='bovenbalk')
        else:
            box(0.22, 0.22, H + 0.3, s*(B/2 + 0.04), D + 0.1, (H + 0.3)/2 - 0.15, mk('donkerhout'), naam='hoekpaal_achter')
    # raam in linker zijwand
    wx = -B/2 + 0.01
    box(0.06, 1.1, 1.0, wx, 3.3, 1.65, mk('donkerhout'), naam='raamkozijn')
    box(0.07, 0.95, 0.85, wx + 0.01, 3.3, 1.65, M('raamglas', '#e9b46a', emit=1.4), naam='raamglas')
    box(0.08, 0.05, 0.85, wx + 0.02, 3.3, 1.65, mk('donkerhout'), naam='raamroede')
    box(0.08, 0.95, 0.05, wx + 0.02, 3.3, 1.65, mk('donkerhout'), naam='raamroede2')
    # wandlampen op de achterwand
    for x in (-1.9, 1.9):
        box(0.12, 0.08, 0.2, x, D - 0.06, 1.95, mk('donkergoud', metal=0.7, rough=0.35))
        cyl(0.012, 0.25, x, D - 0.18, 2.05, mk('donkergoud', metal=0.7), rx=90)
        cyl(0.16, 0.2, x, D - 0.3, 2.12, mk('goud', metal=0.6, rough=0.35), r2=0.05, v=20, rx=180, naam='kap')
        bol(0.06, x, D - 0.3, 2.04, M('peer_zacht', '#ffd9a0', emit=2.5), naam='peer')
    buizenpost()
    # licht
    lamp('L_hang_l', 'POINT', 90, (-1.9, D - 0.5, 1.9), size=0.6)
    lamp('L_hang_r', 'POINT', 90, (1.9, D - 0.5, 1.9), size=0.6)
    lamp('L_vul', 'AREA', 300, (0, 1.5, H + 1.5), kleur='#ffd0a0', size=8.0)
    lamp('L_raam', 'AREA', 60, (-B/2 + 0.3, 3.3, 1.7), kleur='#ffb870', size=1.0, rot=(0, -90, 0))

# ---------- buizenpost (in elke kamer op dezelfde plek) ----------
BUIS_Y, BUIS_Z, BUIS_R = 4.86, 2.42, 0.045
STATION_X = -3.05
BUIS = dict(
    # 3D-punten (meter); de app tekent de capsule langs 'in' -> 'station' en 'station' -> 'uit'
    in_=(-4.0, BUIS_Y, BUIS_Z), knik=(STATION_X, BUIS_Y, BUIS_Z), mond=(STATION_X, 4.70, 1.60),
    uit=(3.92, BUIS_Y, BUIS_Z), uit_muur=(3.92, 5.0, BUIS_Z),
)

def buizenpost():
    ms = M('messing', '#d3ae62', metal=0.9, rough=0.28)
    dh = mk('donkerhout')
    Y, Z = BUIS_Y, BUIS_Z
    cyl(BUIS_R, 7.92, -0.04, Y, Z, ms, ry=90, v=16, naam='buis')
    for x in (-3.55, -1.2, 1.2, 3.4):                       # beugels
        cyl(BUIS_R + 0.012, 0.05, x, Y, Z, ms, ry=90, v=16, naam='buis_ring')
        box(0.05, 0.12, 0.05, x, Y + 0.07, Z, dh, naam='buis_beugel')
    cyl(0.085, 0.04, -3.97, Y, Z, ms, ry=90, v=20, naam='buis_in')     # ingang in de linkerwand
    bol(BUIS_R + 0.008, 3.92, Y, Z, ms, naam='buis_bocht')             # uitgang: bocht de muur in
    cyl(BUIS_R, 0.14, 3.92, Y + 0.07, Z, ms, rx=90, v=16)
    cyl(0.085, 0.03, 3.92, 4.985, Z, ms, rx=90, v=20, naam='buis_uit')
    # station: valbuis naar een ontvangstkastje
    sx = STATION_X
    bol(BUIS_R + 0.015, sx, Y, Z, ms, naam='buis_t')
    cyl(BUIS_R, Z - 1.82, sx, Y, (Z + 1.82)/2, ms, v=16, naam='buis_val')
    cyl(BUIS_R + 0.012, 0.05, sx, Y, 1.85, ms, v=16)
    box(0.36, 0.22, 0.42, sx, 4.85, 1.6, dh, naam='station_kast')
    box(0.38, 0.23, 0.03, sx, 4.85, 1.82, ms, naam='station_kap')
    box(0.38, 0.23, 0.03, sx, 4.85, 1.385, ms)
    box(0.24, 0.02, 0.16, sx, 4.735, 1.62, mk('zwart'), naam='station_mond')
    box(0.26, 0.025, 0.03, sx, 4.73, 1.71, ms)
    box(0.3, 0.16, 0.025, sx, 4.68, 1.41, ms, naam='station_bakje')
    bol(0.022, sx + 0.13, 4.735, 1.76, M('lampje', '#ffb347', emit=4), naam='station_lampje')

# ---------- standaard werkplekken ----------
BUREAUS = [(-2.75, 3.15), (2.75, 3.15)]    # midden bureau
STOEL_Y = 2.45
DIJ = 0.27                                  # dijbeen-lengte poppetje

def bureau(x, y, kleur='hout', mok=True, slug=None, nr=1):
    g = groep('vg:%s.bureau_%d' % (slug, nr) if slug else None); g.__enter__()
    box(1.5, 0.75, 0.06, x, y, 0.6, mk(kleur), naam='bureaublad')
    for sx in (-0.68, 0.68):
        box(0.08, 0.68, 0.57, x + sx, y, 0.285, mk('donkerhout'), naam='bureaupoot')
    box(0.5, 0.65, 0.4, x + 0.45, y, 0.35, mk('donkerhout'), naam='ladeblok')
    for z in (0.25, 0.45):
        box(0.12, 0.02, 0.03, x + 0.45, y - 0.33, z, mk('goud', metal=0.8, rough=0.3), naam='greep')
    # laptop (open, scherm naar voren)
    box(0.42, 0.28, 0.02, x - 0.15, y - 0.02, 0.64, mk('grijs', metal=0.4), naam='laptop')
    box(0.42, 0.02, 0.28, x - 0.15, y + 0.12, 0.78, mk('grijs', metal=0.4), naam='laptopdeksel', rx=-12)
    box(0.38, 0.01, 0.24, x - 0.15, y + 0.105, 0.78, M('scherm', '#f0d9a8', emit=0.6), naam='laptopscherm', rx=-12)
    # bureaulamp
    cyl(0.08, 0.02, x + 0.55, y + 0.2, 0.64, mk('donkergoud', metal=0.8, rough=0.3))
    cyl(0.012, 0.3, x + 0.55, y + 0.2, 0.78, mk('donkergoud', metal=0.8, rough=0.3))
    box(0.25, 0.1, 0.06, x + 0.47, y + 0.17, 0.93, mk('donkergroen'), naam='lampkap')
    bol(0.03, x + 0.47, y + 0.15, 0.89, M('peer_zacht', '#ffd9a0', emit=2.5))
    lamp('L_bureaulamp', 'POINT', 3, (x + 0.47, y + 0.1, 0.84), kleur='#ffc070', size=0.05)
    # dossiers, mok, fotolijstje
    for i, k in enumerate(['#52632c', '#a47b2c', '#7a3a1c', '#efe6cf']):
        box(0.24, 0.3, 0.025, x + 0.25, y - 0.05, 0.645 + i*0.027, M('map_' + k, k, rough=0.8), rz=(i*9) % 11 - 5, naam='dossier')
    if mok: cyl(0.04, 0.09, x - 0.55, y - 0.15, 0.675, mk('creme', rough=0.4), naam='mok')
    box(0.12, 0.02, 0.15, x + 0.05, y + 0.28, 0.71, mk('goud', metal=0.7, rough=0.35), rx=-10, naam='fotolijst')
    box(0.09, 0.022, 0.11, x + 0.05, y + 0.275, 0.71, M('foto', '#c8703a', emit=0.1), rx=-10, naam='foto')
    g.__exit__()
    g = groep('vg:%s.stoel_%d' % (slug, nr) if slug else None); g.__enter__()
    # stoel (laag, voor de kleine poppetjes)
    sy = STOEL_Y
    cyl(0.04, 0.22, x, sy, 0.11, mk('grijs', metal=0.5), naam='stoelpoot')
    for a in range(5):
        h = math.radians(a*72)
        box(0.28, 0.04, 0.03, x + math.cos(h)*0.14, sy + math.sin(h)*0.14, 0.03, mk('grijs', metal=0.5), rz=math.degrees(h))
    box(0.46, 0.44, 0.08, x, sy, 0.27, mk('donkergroen', rough=0.8), naam='zitting')
    box(0.46, 0.07, 0.3, x, sy - 0.22, 0.46, mk('donkergroen', rough=0.8), naam='rugleuning')
    g.__exit__()

def werkplekken(slug=None):
    for i, (x, y) in enumerate(BUREAUS):
        bureau(x, y, mok=(slug not in KAMER_V2), slug=slug if slug in KAMER_V2 else None, nr=i + 1)

def klimop(x, y, z, n=7, s=1.0):
    for i in range(n):
        for j in range(2 + (i % 3)):
            bol(0.07*s, x + (j - 1)*0.08*s + (i % 2)*0.04, y, z - i*0.09*s - j*0.05, mk('blad', rough=0.8), s=(1.2, 0.6, 1), naam='klimop')

def aankleding(slug):
    # plant links voor, plankje met boeken en lijstjes op de linkerwand, klimop aan de balk
    if slug not in ('logistiek', 'onderhoud'):
        with groep('vg:%s.plant_voor' % slug if slug in KAMER_V2 else None):
            plant(-3.55, 1.0, s=0.9)
    wx = -KAMER_B/2 + 0.2
    box(0.25, 1.4, 0.04, wx, 1.8, 1.55, mk('hout'), naam='wandplank')
    for i in range(7):
        h = 0.18 + (i % 3)*0.04
        box(0.16, 0.05, h, wx, 1.25 + i*0.065, 1.57 + h/2, M('boek_' + str(i % 4), ['#6a2a1a', '#2f3a1a', '#7a5a2a', '#4a2a14'][i % 4], rough=0.8), naam='boek')
    pot(wx, 1.9, 1.57, kleur='#c78a2a'); pot(wx, 2.05, 1.57, kleur='#6e7f3a')
    bol(0.09, wx, 2.35, 1.66, mk('blad', rough=0.8), s=(1, 1, 1.2)); cyl(0.07, 0.1, wx, 2.35, 1.62, mk('creme'))
    o = schilderij(wx - 0.12, 1.8, 2.15, 0.6, 0.4, rz=90)
    klimop(-3.7, KAMER_D - 0.1, KAMER_H - 0.05, n=8)
    klimop(3.75, KAMER_D - 0.1, KAMER_H - 0.05, n=6)

def interactief(slug):
    # losse voorwerpen voor gebeurtenissen; standaard verborgen
    c = zet_coll('Interactief_' + slug)
    for i, (x, y) in enumerate(BUREAUS):
        k = cyl(0.045, 0.1, x - 0.4, y - 0.2, 0.68, mk('creme', rough=0.4), naam='IA_%s_koffie_%d' % (slug, i + 1))
        bol(0.035, x - 0.4, y - 0.2, 0.735, M('koffie', '#3a2214', rough=0.2), s=(1, 1, 0.15), parent=None, naam='IA_%s_koffie_%d_vulling' % (slug, i + 1))
        box(0.26, 0.32, 0.04, x - 0.05, y - 0.2, 0.66, mk('goud', metal=0.8, rough=0.3), naam='IA_%s_gouden_dossier_%d' % (slug, i + 1))
        box(0.18, 0.12, 0.02, x + 0.3, y - 0.25, 0.65, mk('papier'), rz=12, naam='IA_%s_envelop_%d' % (slug, i + 1))
    if slug == 'penthouse':
        box(0.34, 0.42, 0.05, 0.45, 3.75, 0.625, mk('goud', metal=0.85, rough=0.25), naam='IA_penthouse_gouden_dossier_baas')
    if slug == 'ontvangst':
        for i in range(3): krat(-0.2 + i*0.62, 3.9, 0)
        for o in list(c.objects):
            if not o.name.startswith('IA_'): o.name = 'IA_ontvangst_nieuwe_kratten'
    c.hide_render = True; c.hide_viewport = True
    return c

# ---------- hulp voor rekken/flessen ----------
def plank_kast(x, y, b, h, d=0.4, planken=4, kleur='hout', rz=0):
    o = leeg('kast', (x, y, 0)); o.rotation_euler[2] = math.radians(rz)
    box(b, d, 0.04, 0, 0, h, mk(kleur), parent=o)
    box(b, 0.03, h, 0, d/2 - 0.015, h/2, mk('donkerhout'), parent=o)
    for s in (-1, 1): box(0.05, d, h, s*(b/2 - 0.025), 0, h/2, mk(kleur), parent=o)
    zs = [0.05 + i*(h - 0.1)/planken for i in range(planken)]
    for z in zs: box(b - 0.1, d, 0.04, 0, 0, z, mk(kleur), parent=o)
    return o, zs

def fles(x, y, z, kleur='#5a2e0c', h=0.28, parent=None):
    cyl(0.04, h*0.65, x, y, z + h*0.325, M('fles_' + kleur, kleur, rough=0.2), parent=parent)
    cyl(0.04, h*0.2, x, y, z + h*0.75, M('fles_' + kleur, kleur, rough=0.2), r2=0.015, parent=parent)
    cyl(0.016, h*0.12, x, y, z + h*0.91, mk('goud', metal=0.7), parent=parent)

def blik(x, y, z, kleur='#6e7f3a', h=0.12, parent=None):
    cyl(0.033, h, x, y, z + h/2, M('blik_' + kleur, kleur, rough=0.3, metal=0.5), parent=parent)
    cyl(0.03, 0.01, x, y, z + h + 0.005, mk('rvs', metal=0.9, rough=0.3), parent=parent)

def pot(x, y, z, kleur='#c78a2a', parent=None):
    cyl(0.045, 0.12, x, y, z + 0.06, M('pot_' + kleur, kleur, rough=0.3), parent=parent)
    cyl(0.047, 0.03, x, y, z + 0.135, mk('goud', metal=0.7), parent=parent)

def boeken(x0, x1, y, z, h=0.3, parent=None, seed=1):
    kl = ['#6a2a1a', '#2f3a1a', '#7a5a2a', '#4a2a14', '#52632c', '#8a6a3a', '#3a1f12']
    x = x0; i = seed
    while x < x1 - 0.05:
        w = 0.04 + (i*7 % 5)*0.01; hh = h*(0.8 + (i*3 % 4)*0.06)
        box(w - 0.005, 0.22, hh, x + w/2, y, z + hh/2, M('boek_' + kl[i % 7], kl[i % 7], rough=0.8), parent=parent)
        x += w; i += 1

def doos(x, y, z, s=0.4, rz=0):
    box(s, s, s*0.8, x, y, z + s*0.4, mk('karton', rough=0.9), rz=rz)
    box(s*0.12, s + 0.005, s*0.8 + 0.005, x, y, z + s*0.4, M('tape', '#a8794a', rough=0.6), rz=rz)

def krat(x, y, z):
    box(0.55, 0.38, 0.3, x, y, z + 0.15, mk('lichthout'))
    for i in range(4):
        for j in range(3):
            fles(x - 0.2 + i*0.13, y - 0.12 + j*0.12, z + 0.05, h=0.32)

def plant(x, y, z=0, s=1.0):
    cyl(0.16*s, 0.3*s, x, y, z + 0.15*s, mk('creme', rough=0.6), r2=0.12*s)
    for i in range(7):
        a = math.radians(i*51)
        bol(0.15*s, x + math.cos(a)*0.12*s, y + math.sin(a)*0.12*s, z + (0.45 + (i % 3)*0.1)*s, mk('blad', rough=0.8), s=(1, 0.6, 1.4))

def schilderij(x, y, z, b, h, rz=0):
    o = leeg('schilderij', (x, y, z)); o.rotation_euler[2] = math.radians(rz)
    box(b, 0.05, h, 0, 0, 0, mk('goud', metal=0.7, rough=0.35), parent=o)
    box(b - 0.12, 0.06, h - 0.12, 0, -0.005, 0, M('lucht', '#c8703a', emit=0.25), parent=o)
    box(b - 0.12, 0.065, (h - 0.12)*0.35, 0, -0.008, -(h - 0.12)*0.32, M('hei', '#5a3a4a'), parent=o)
    return o

# ---------- de 16 kamers ----------
KAST_X = 1.4      # de postkast (en alles erop) staat zoveel meter rechts van het midden

def _schuif(voor, dx):
    # alles wat na 'voor' in deze collectie is gemaakt een stuk naar rechts
    for o in _coll[0].objects:
        if o not in voor and not o.parent: o.location.x += dx

def _brievenbus(x, y):
    # HERKENNING secretariaat: een manshoge ronde brievenbus met een envelop half in de gleuf
    rd = M('bus_rood', '#9c2f1f', rough=0.38); gd = mk('goud', metal=0.75, rough=0.3)
    cyl(0.62, 0.14, x, y, 0.07, mk('zwart', rough=0.5), v=32, naam='bus_voet')
    cyl(0.54, 1.55, x, y, 0.9, rd, v=32, naam='bus')
    for z in (0.18, 1.62): cyl(0.565, 0.06, x, y, z, gd, v=32, naam='bus_band')
    cyl(0.585, 0.08, x, y, 1.69, rd, v=32, naam='bus_rand')
    bol(0.55, x, y, 1.71, rd, s=(1, 1, 0.45), seg=32, naam='bus_kap')
    bol(0.07, x, y, 1.99, gd)
    # voorkant (naar de camera gedraaid): gleuf, envelop erin, deurtje met groot envelop-teken
    v = leeg('bus_voor', (x, y, 0)); v.rotation_euler[2] = math.radians(CAM_YAW)
    box(0.74, 0.16, 0.2, 0, -0.5, 1.42, gd, parent=v, naam='gleuf_rand')
    box(0.62, 0.02, 0.09, 0, -0.585, 1.42, mk('zwart'), parent=v, naam='gleuf')
    box(0.46, 0.3, 0.025, 0.02, -0.68, 1.42, mk('creme'), rx=12, parent=v, naam='brief')
    box(0.72, 0.1, 0.86, 0, -0.5, 0.78, rd, parent=v, naam='bus_deur')
    for sx in (-0.36, 0.36): box(0.03, 0.12, 0.88, sx, -0.5, 0.78, gd, parent=v)
    for z in (0.35, 1.21): box(0.75, 0.12, 0.03, 0, -0.5, z, gd, parent=v)
    e = _enveloppe(0, -0.57, 0.86, 0.6, 0.4); e.parent = v

def k_secretariaat():
    voor = set(_coll[0].objects)
    # postvakken: een vak per kamer (werkbonnen van de Verdeler)
    o, _ = plank_kast(0, 4.75, 2.2, 1.0, d=0.35, planken=1)
    o.location.z = 1.0
    for i in range(6):
        for j in range(3):
            x = -0.92 + i*0.37; z = 1.1 + j*0.3
            box(0.02, 0.33, 0.28, x - 0.18, 4.75, z + 0.14, mk('hout'))
            if (i*5 + j*3) % 4 != 0: box(0.28, 0.25, 0.03 + ((i + j) % 2)*0.03, x, 4.72, z + 0.04, mk('papier' if (i + j) % 3 else 'creme'))
    box(2.2, 0.02, 0.02, 0, 4.6, 1.4, mk('hout'))
    # lage kast met deurtjes
    box(2.4, 0.6, 0.85, 0, 4.4, 0.425, mk('hout'), naam='postkast')
    box(2.5, 0.68, 0.05, 0, 4.4, 0.87, mk('donkerhout', rough=0.4), naam='postkast_blad')
    for i in range(4):
        x = -0.9 + i*0.6
        box(0.5, 0.02, 0.62, x, 4.095, 0.42, mk('donkerhout'), naam='kastdeur')
        box(0.4, 0.025, 0.52, x, 4.09, 0.42, mk('hout'))
        bol(0.022, x + (0.18 if i % 2 else -0.18), 4.07, 0.5, mk('goud', metal=0.8, rough=0.3), naam='knop')
    # postbak (in)
    pb = (-0.8, 4.3)
    box(0.44, 0.34, 0.02, pb[0], pb[1], 0.905, mk('donkerhout'), naam='postbak')
    for s_ in (-1, 1): box(0.02, 0.34, 0.09, pb[0] + s_*0.21, pb[1], 0.95, mk('donkerhout'))
    box(0.44, 0.02, 0.12, pb[0], pb[1] + 0.16, 0.96, mk('donkerhout'))
    box(0.44, 0.02, 0.05, pb[0], pb[1] - 0.16, 0.93, mk('goud', metal=0.8, rough=0.3), naam='postbak_rand')
    # stempelkussen (het stempel zelf is een laag)
    box(0.2, 0.14, 0.025, 0.25, 4.3, 0.905, mk('goud', metal=0.8, rough=0.3), naam='stempeldoos')
    box(0.17, 0.11, 0.01, 0.25, 4.3, 0.92, M('vilt', '#3a2a22', rough=1.0), naam='stempelkussen')
    # printer
    box(0.46, 0.38, 0.26, 0.92, 4.45, 1.025, mk('grijs'), naam='printer')
    box(0.46, 0.38, 0.03, 0.92, 4.45, 1.17, mk('zwart'))
    box(0.32, 0.2, 0.015, 0.92, 4.22, 0.93, mk('papier'))
    box(0.06, 0.02, 0.02, 1.08, 4.255, 1.1, M('lampje', '#ffb347', emit=4))
    _schuif(voor, KAST_X)                                 # kast met postvakken naar rechts, plek voor de brievenbus
    # prikbord: het ochtendlijstje (drie kaartjes, geen tekst)
    px_ = -2.05
    box(0.9, 0.04, 0.6, px_, 4.95, 1.62, M('kurk', '#a8794a', rough=1.0), naam='prikbord')
    box(0.96, 0.03, 0.66, px_, 4.97, 1.62, mk('donkerhout'))
    for k, (dx, c) in enumerate([(-0.27, 'papier'), (0, 'creme'), (0.27, 'papier')]):
        box(0.2, 0.01, 0.26, px_ + dx, 4.925, 1.64 + (k % 2)*0.03, mk(c), naam='lijstkaart')
        bol(0.015, px_ + dx, 4.915, 1.76 + (k % 2)*0.03, M('punaise', '#a47b2c', metal=0.6), naam='punaise')
    with groep('vg:secretariaat.brievenbus'): _brievenbus(-0.85, 4.25)
    # wandklok zonder cijfers
    cyl(0.17, 0.04, 3.1, 4.96, 1.85, mk('donkergoud', metal=0.7, rough=0.35), rx=90, v=24, naam='klok')
    cyl(0.145, 0.045, 3.1, 4.955, 1.85, mk('creme'), rx=90, v=24)
    box(0.012, 0.02, 0.1, 3.1, 4.93, 1.89, mk('zwart')); box(0.07, 0.02, 0.012, 3.13, 4.93, 1.85, mk('zwart'))

def l_secretariaat():
    voor = set(_coll[0].objects)
    # wisselende lagen; elke groep wordt een losse doorzichtige PNG
    with groep('lg:secretariaat.envelop'):
        for k in range(3):
            box(0.3, 0.2, 0.012, -0.8 + (k - 1)*0.03, 4.28 + k*0.02, 0.925 + k*0.014, mk('papier' if k % 2 else 'creme'), rz=(k - 1)*7, naam='envelop')
        box(0.04, 0.04, 0.01, -0.8 + 0.03, 4.32, 0.96, mk('rood'), naam='zegel')
    with groep('lg:secretariaat.gouden_dossier'):
        box(0.3, 0.38, 0.04, -0.2, 4.3, 0.915, M('goud_dossier', '#d3ae62', rough=0.35, metal=0.35, emit=0.25), rz=-4, naam='gouden_dossier')
        box(0.31, 0.04, 0.045, -0.2, 4.3, 0.917, mk('rood'), rz=-4, naam='lint')
    with groep('lg:secretariaat.stempel'):
        box(0.1, 0.07, 0.035, 0.46, 4.3, 0.9, M('rubber', '#2a1f1a', rough=0.9), naam='stempel_voet')
        cyl(0.022, 0.11, 0.46, 4.3, 0.97, mk('hout'), naam='stempel_steel')
        bol(0.04, 0.46, 4.3, 1.04, mk('hout'), naam='stempel_knop')
    _schuif(voor, KAST_X)

def _telmachine(x, y):
    # HERKENNING factuur & prijs: een reuzen-telmachine met een papierrol die over de vloer loopt (geen cijfers)
    gn = M('tel_groen', '#46562a', rough=0.4, metal=0.25); gd = mk('goud', metal=0.75, rough=0.3); dh = mk('donkerhout')
    g_ = groep('vg:factuur-prijs.telmachine'); g_.__enter__()     # het papier hoort er niet bij: daar loop je overheen
    box(2.3, 0.95, 0.5, x, y, 0.25, dh, naam='tel_voet')
    box(2.36, 1.0, 0.05, x, y, 0.5, gd, naam='tel_rand')
    box(2.2, 0.45, 1.0, x, y + 0.24, 1.0, gn, naam='tel_kast')
    for s in (-1, 1): box(0.05, 0.47, 1.02, x + s*1.1, y + 0.24, 1.0, gd)
    box(2.24, 0.48, 0.05, x, y + 0.24, 1.51, gd, naam='tel_kap')
    # schuin toetsenbord
    k = leeg('toetsenbord', (x, y - 0.17, 0.78)); k.rotation_euler[0] = math.radians(38)
    box(2.2, 0.82, 0.3, 0, 0, -0.1, gn, parent=k, naam='tel_blad')
    box(1.5, 0.74, 0.02, 0.27, 0, 0.055, mk('zwart', rough=0.6), parent=k)
    for i in range(6):
        for j in range(4):
            m = mk('rood', rough=0.4) if i == 5 and j < 2 else gd if i == 5 else M('toets_groen', '#93a564', rough=0.4) if i == 4 else mk('creme', rough=0.4)
            cyl(0.082, 0.09, -0.36 + i*0.25, -0.27 + j*0.18, 0.1, m, v=18, parent=k, naam='toets')
    # venster met schijven (blanco)
    box(1.5, 0.04, 0.3, x + 0.27, y + 0.0, 1.27, mk('zwart'), naam='venster')
    for i in range(6): box(0.19, 0.05, 0.22, x - 0.35 + i*0.25, y - 0.005, 1.27, M('schijf', '#f5e6bd', emit=0.35), naam='schijf')
    # hendel rechts
    cyl(0.1, 0.12, x + 1.18, y + 0.2, 1.0, gd, ry=90, v=20)
    cyl(0.035, 0.75, x + 1.24, y + 0.08, 1.33, gd, rx=20, v=12, naam='hendel'); bol(0.11, x + 1.24, y - 0.05, 1.7, mk('rood', rough=0.35), naam='hendel_knop')
    g_.__exit__()
    # papier: grote rol bovenop, strook over de voorkant naar beneden en over de vloer
    pp = mk('papier'); r_ = -0.78
    for s in (-1, 1): box(0.04, 0.3, 0.42, x + r_ + s*0.3, y + 0.24, 1.72, gd)
    cyl(0.24, 0.5, x + r_, y + 0.24, 1.78, pp, ry=90, v=28, naam='papierrol')
    cyl(0.06, 0.56, x + r_, y + 0.24, 1.78, dh, ry=90, v=16)
    pad = [(0.0, 1.78), (-0.03, 1.5), (-0.06, 1.2), (-0.32, 0.98), (-0.58, 0.72), (-0.62, 0.4), (-0.66, 0.12), (-0.8, 0.045), (-1.1, 0.04), (-1.45, 0.045), (-1.62, 0.09), (-1.75, 0.05), (-2.05, 0.04)]
    st = 0
    for (y0, z0), (y1, z1) in zip(pad, pad[1:]):
        L = math.hypot(y1 - y0, z1 - z0); h = math.degrees(math.atan2(z1 - z0, y1 - y0))
        box(0.5, L + 0.012, 0.014, x + r_, y + (y0 + y1)/2, (z0 + z1)/2, pp, rx=h, naam='strook')
        n = max(1, int(L / 0.13))                      # regels als blokjes, geen cijfers
        for q in range(n):
            f = (q + 0.5)/n; w = (0.2, 0.28, 0.14)[st % 3]; st += 1
            for (dx, bb, kl) in ((-0.12, 0.16, 'grijs'), (0.2 - w/2 + 0.02, w*0.7, 'groen' if st % 4 else 'rood')):
                box(bb, 0.035, 0.02, x + r_ + dx, y + y0 + (y1 - y0)*f, z0 + (z1 - z0)*f, mk(kl), rx=h, naam='regel')

def k_factuur():
    _telmachine(0.15, 4.25)
    # bijzettafel links: binnengekomen facturen en het open kasboek
    box(1.0, 0.6, 0.72, -1.85, 4.55, 0.36, mk('hout'), naam='kantoorkast')
    box(1.08, 0.66, 0.05, -1.85, 4.55, 0.745, mk('donkerhout', rough=0.4))
    for k in range(16): box(0.3, 0.4, 0.02, -2.12, 4.55, 0.78 + k*0.022, mk('papier' if k % 3 else 'creme'), rz=(k*7) % 9 - 4)
    box(0.56, 0.44, 0.02, -1.62, 4.5, 0.78, mk('rood'))
    for s in (-1, 1): box(0.26, 0.4, 0.03, -1.62 + s*0.13, 4.5, 0.8, mk('papier'), ry=s*-6)
    # archiefkast
    box(0.6, 0.6, 1.5, 2.0, 4.6, 0.75, mk('hout'), naam='archiefkast')
    for i in range(5):
        box(0.5, 0.02, 0.24, 2.0, 4.29, 0.18 + i*0.285, mk('lichthout'))
        box(0.12, 0.03, 0.03, 2.0, 4.27, 0.23 + i*0.285, mk('goud', metal=0.8, rough=0.3))
    # kleine kluis (de grote staat bij Cijfers)
    _kluis(2.95, 4.55, s=0.75)

def _laaddeur(x=0.0):
    # HERKENNING ontvangst: brede open roldeur met de achterkant van de bestelbus erin
    Y = KAMER_D; st = mk('grijs', metal=0.5, rough=0.5); gd = mk('goud', metal=0.6, rough=0.35)
    # buiten: zelfde materiaal als het raam, dus bij avond vanzelf donker
    box(3.0, 0.03, 2.15, x, Y - 0.05, 1.08, M('raamglas', '#e9b46a', emit=1.4), naam='buiten')
    for s in (-1, 1): box(0.14, 0.2, 2.25, x + s*1.55, Y - 0.1, 1.12, st, naam='deurgeleider')
    box(3.3, 0.3, 0.26, x, Y - 0.15, 2.16, st, naam='rolkast')
    for i in range(3): box(2.98, 0.07, 0.1, x, Y - 0.12, 1.99 - i*0.115, M('lamel', '#6b6860', rough=0.5, metal=0.4), naam='lamel')
    box(2.98, 0.1, 0.05, x, Y - 0.12, 1.69, gd, naam='deurlat')
    # bestelbus, achterdeuren open
    bx = x - 0.45; bus = M('bus_creme', '#e9e0c8', rough=0.45); gn = M('bus_groen', '#52632c', rough=0.45)
    box(1.5, 0.22, 1.32, bx, Y - 0.16, 0.92, bus, naam='bestelbus')
    box(1.24, 0.03, 1.0, bx, Y - 0.275, 0.98, mk('zwart', rough=0.9), naam='laadruimte')
    for s in (-1, 1):
        box(0.05, 0.5, 1.12, bx + s*0.7, Y - 0.5, 0.96, bus, rz=s*14, naam='busdeur')
        box(0.055, 0.5, 0.24, bx + s*0.7, Y - 0.5, 0.6, gn, rz=s*14)
        box(0.09, 0.04, 0.22, bx + s*0.68, Y - 0.29, 0.42, M('achterlicht', '#c8402a', emit=1.2), naam='achterlicht')
        cyl(0.2, 0.18, bx + s*0.52, Y - 0.2, 0.2, mk('zwart', rough=0.9), rx=90, v=20, naam='wiel')
    box(1.56, 0.14, 0.12, bx, Y - 0.33, 0.33, st, naam='bumper')
    for (dx, z, s) in ((-0.33, 0.5, 0.46), (0.2, 0.5, 0.46), (-0.1, 0.87, 0.42)): box(s, 0.1, s*0.8, bx + dx, Y - 0.32, z + s*0.4, mk('karton', rough=0.9), naam='busdoos')
    # laadvak: gouden lijnen op de tegels
    lv = M('laadvak', '#d3ae62', rough=0.8)
    for s in (-1, 1): box(0.08, 1.75, 0.012, x + s*1.55, 3.9, 0.03, lv)
    box(3.18, 0.08, 0.012, x, 3.03, 0.03, lv)

def _pallet(x, y):
    # volle pallet op een pompwagen
    g_ = groep('vg:ontvangst.pallet'); g_.__enter__()
    lh = mk('lichthout'); gl = mk('goud', metal=0.4, rough=0.4)
    box(1.25, 0.95, 0.04, x, y, 0.06, lh, naam='pallet')
    for dx in (-0.55, 0, 0.55): box(0.13, 0.95, 0.12, x + dx, y, 0.12, lh)
    for i in range(5): box(1.25, 0.15, 0.04, x, y - 0.4 + i*0.2, 0.2, lh)
    for lz in range(3):
        for ix in range(2):
            for iy in range(2):
                if lz == 2 and ix == 1: continue
                doos(x - 0.29 + ix*0.58, y - 0.23 + iy*0.46, 0.22 + lz*0.37, s=0.455)
    krat(x + 0.29, y - 0.2, 0.96)
    g_.__exit__(); g_ = groep('vg:ontvangst.pompwagen'); g_.__enter__()
    # pompwagen: vorken en trekstang naar voren
    for dx in (-0.28, 0.28): box(0.16, 0.5, 0.06, x + dx, y - 0.55, 0.08, gl, naam='vork')
    box(0.74, 0.16, 0.2, x, y - 0.75, 0.16, gl, naam='pompwagen')
    cyl(0.03, 0.95, x, y - 0.93, 0.62, gl, rx=24, v=12, naam='trekstang'); cyl(0.035, 0.36, x, y - 1.12, 1.05, mk('zwart'), ry=90, v=12, naam='handgreep')
    g_.__exit__()

def k_ontvangst():
    _laaddeur(0.0)
    _pallet(0.95, 4.0)
    # wat binnen is: kratten langs de muur
    for i in range(2):
        for z in range(3 - i): krat(2.3 + i*0.62, 4.62, z*0.3)
    # handscanner op tafeltje
    box(0.6, 0.4, 0.04, -2.45, 4.6, 0.7, mk('hout'))
    box(0.05, 0.05, 0.68, -2.45, 4.6, 0.34, mk('donkerhout'))
    box(0.08, 0.16, 0.06, -2.45, 4.55, 0.76, mk('grijs'), rx=20)
    box(0.05, 0.05, 0.14, -2.45, 4.62, 0.72, mk('grijs'), rx=-20)

def k_bierkenner():
    # lange bar
    box(4.2, 0.7, 0.95, 0, 4.0, 0.475, mk('donkerhout'), naam='bar')
    box(4.4, 0.8, 0.06, 0, 4.0, 0.98, mk('hout', rough=0.3), naam='barblad')
    for i in range(7): box(0.5, 0.02, 0.6, -1.8 + i*0.6, 3.64, 0.48, mk('hout'))
    kl = ['#5a2e0c', '#2f3a1a', '#6a4a1a']
    for i in range(6): fles(-2.0 + i*0.2, 4.2, 1.01, kleur=kl[i % 3])
    for i in range(4):   # proefglazen met bier
        cyl(0.045, 0.14, -0.72 - i*0.16, 3.8, 1.08, M('bierglas', '#e0a040', rough=0.1, emit=0.15), r2=0.035)
        cyl(0.046, 0.03, -0.72 - i*0.16, 3.8, 1.16, mk('creme'))
    # boekenplank links boven, tap in het midden van de bar
    o, zs = plank_kast(-1.35, 4.85, 1.5, 0.9, d=0.25, planken=2); o.location.z = 1.35
    boeken(-2.0, -0.7, 4.85, 1.41, h=0.3)
    for i in range(5): fles(-1.95 + i*0.28, 4.85, 1.81, kleur=kl[i % 3])
    _biertap(0.55, 4.05, 1.01)
    # kamado
    kx, ky = 2.9, 4.3
    bol(0.38, kx, ky, 0.85, M('kamado', '#2f4a22', rough=0.35), s=(1, 1, 1.15))
    cyl(0.08, 0.1, kx, ky, 1.32, mk('zwart', metal=0.5))
    for a in (0, 120, 240):
        h = math.radians(a); box(0.05, 0.05, 0.45, kx + math.cos(h)*0.25, ky + math.sin(h)*0.25, 0.22, mk('donkerhout'))
    box(0.25, 0.05, 0.04, kx, ky - 0.4, 0.9, mk('hout'))

def k_toonbank():
    box(3.4, 0.7, 1.0, 0, 3.9, 0.5, mk('hout'), naam='toonbank')
    box(3.5, 0.8, 0.06, 0, 3.9, 1.03, mk('donkerhout', rough=0.4))
    for i in range(5): box(0.55, 0.02, 0.7, -1.3 + i*0.65, 3.54, 0.5, mk('lichthout'))
    # kassa (modern, scherm)
    box(0.45, 0.4, 0.12, -0.9, 3.95, 1.12, mk('zwart'))
    box(0.4, 0.04, 0.3, -0.9, 4.1, 1.3, mk('zwart'), rx=-15)
    box(0.36, 0.03, 0.26, -0.9, 4.08, 1.3, M('kassascherm', '#e8c890', emit=0.8), rx=-15)
    # pinautomaat
    box(0.12, 0.2, 0.05, -0.4, 3.75, 1.09, mk('grijs'), rx=25)
    box(0.09, 0.07, 0.01, -0.4, 3.78, 1.13, M('pinscherm', '#9ab07a', emit=0.5), rx=25)
    # weegschaal
    box(0.4, 0.35, 0.1, 0.4, 3.9, 1.11, mk('rvs', metal=0.8, rough=0.3))
    box(0.35, 0.3, 0.02, 0.4, 3.9, 1.17, mk('rvs', metal=0.9, rough=0.2))
    box(0.25, 0.05, 0.15, 0.4, 4.1, 1.25, mk('zwart'), rx=-20)
    # stickerprinter
    box(0.25, 0.3, 0.2, 1.1, 3.95, 1.16, mk('grijs'))
    box(0.15, 0.06, 0.01, 1.1, 3.79, 1.12, mk('papier'))
    # achterkast met vlees-vitrine gevoel
    box(4.0, 0.5, 0.8, 0, 4.7, 0.4, mk('donkerhout'))
    for i in range(6): pot(-1.6 + i*0.6, 4.7, 0.8, kleur=['#c78a2a', '#6e7f3a'][i % 2])
    o, zs = plank_kast(0, 4.85, 3.4, 0.7, d=0.25, planken=2); o.location.z = 1.4
    for i in range(10): blik(-1.5 + i*0.33, 4.85, 1.46, kleur=['#6e7f3a', '#a47b2c', '#3a3a34'][i % 3])

def k_inkoop():
    # bureau met bestellijsten midden achter
    box(1.8, 0.8, 0.06, 0, 4.2, 0.72, mk('hout'))
    box(1.7, 0.7, 0.68, 0, 4.25, 0.35, mk('donkerhout'))
    for i, (dx, rz) in enumerate([(-0.5, -6), (-0.15, 4), (0.25, -3)]):
        box(0.3, 0.4, 0.01, dx, 4.1, 0.76 + i*0.004, mk('papier'), rz=rz)
        for k in range(5): box(0.22, 0.01, 0.003, dx, 3.97 + k*0.05, 0.77 + i*0.004, mk('grijs'), rz=rz)
    box(0.2, 0.3, 0.02, 0.6, 4.05, 0.76, mk('hout')); box(0.18, 0.26, 0.01, 0.6, 4.05, 0.775, mk('papier'))
    # dozen met stalen
    for (x, y, z, s) in [(1.6, 4.4, 0, 0.5), (2.15, 4.4, 0, 0.45), (1.85, 4.4, 0.4, 0.4), (-1.6, 4.5, 0, 0.45)]:
        doos(x, y, z, s=s)
    for i in range(3): pot(1.7 + i*0.12, 4.15, 0.4, kleur='#c78a2a')
    # kalender (alleen vakjes)
    box(0.8, 0.03, 0.9, -1.3, 4.96, 1.7, mk('creme'))
    box(0.8, 0.035, 0.15, -1.3, 4.955, 2.08, mk('rood'))
    for r in range(5):
        for c in range(7):
            box(0.08, 0.04, 0.1, -1.3 - 0.33 + c*0.11, 4.95, 1.9 - r*0.13, mk('papier') if (r*7 + c) % 6 else mk('goud'))
    plant(3.3, 4.5)

def k_makerij():
    # rookoven (offset smoker, Yoder-achtig)
    sx, sy = -1.4, 4.2
    cyl(0.42, 1.6, sx, sy, 1.0, mk('zwart', metal=0.6, rough=0.45), ry=90, v=24, naam='rookkamer')
    box(0.7, 0.7, 0.7, sx + 1.15, sy, 0.85, mk('zwart', metal=0.6, rough=0.45), naam='vuurkast')
    cyl(0.09, 1.1, sx - 0.65, sy, 1.85, mk('zwart', metal=0.6, rough=0.45))
    for x in (-0.65, 0.65): box(0.08, 0.6, 0.6, sx + x, sy, 0.3, mk('zwart', metal=0.5))
    for s in (-1, 1): cyl(0.16, 0.08, sx + 1.15, sy + s*0.38, 0.2, mk('zwart'), rx=90)
    cyl(0.02, 1.0, sx, sy - 0.48, 1.15, mk('rvs', metal=0.9, rough=0.3), ry=90)
    cyl(0.05, 0.05, sx - 0.3, sy - 0.42, 1.3, mk('rvs', metal=0.9), rx=90)
    lamp('L_gloed', 'POINT', 25, (sx + 1.15, sy - 0.5, 0.7), kleur='#ff7a2a')
    # RVS werkbank + vacuummachine
    rm = mk('rvs', metal=0.9, rough=0.25)
    box(1.6, 0.7, 0.05, 1.1, 4.4, 0.85, rm)
    for s in (-1, 1): box(0.05, 0.6, 0.85, 1.1 + s*0.75, 4.4, 0.42, rm)
    box(1.5, 0.6, 0.03, 1.1, 4.4, 0.2, rm)
    box(0.55, 0.4, 0.18, 0.8, 4.45, 0.97, rm, naam='vacuum')
    box(0.55, 0.05, 0.02, 0.8, 4.25, 1.07, mk('zwart'))
    box(0.3, 0.4, 0.06, 1.45, 4.4, 0.9, mk('hout'))   # snijplank
    # koelcel (deur) rechts
    box(1.2, 0.3, 2.2, 2.95, 4.85, 1.1, rm, naam='koelcel')
    box(0.06, 0.08, 0.6, 2.5, 4.68, 1.1, mk('zwart'))
    for z in (0.3, 1.9): box(0.15, 0.06, 0.2, 3.45, 4.68, z, mk('grijs', metal=0.7))

def k_kwaliteit():
    rm = mk('rvs', metal=0.9, rough=0.2)
    box(3.0, 0.7, 0.05, 0, 4.35, 0.9, rm, naam='rvs_bank')
    box(2.9, 0.6, 0.85, 0, 4.4, 0.43, mk('rvs', metal=0.85, rough=0.35))
    for i in range(4): box(0.65, 0.02, 0.7, -1.05 + i*0.7, 4.08, 0.43, rm)
    # etikettenprinter
    box(0.35, 0.4, 0.25, -0.9, 4.4, 1.05, mk('grijs'))
    cyl(0.1, 0.25, -0.9, 4.4, 1.25, mk('papier'), ry=90)
    box(0.15, 0.08, 0.01, -0.9, 4.18, 0.94, mk('papier'))
    # thermometer
    box(0.18, 0.05, 0.08, 0, 4.2, 0.95, mk('zwart'))
    cyl(0.008, 0.3, 0.1, 4.2, 0.94, mk('rvs', metal=0.9), ry=90)
    box(0.1, 0.01, 0.04, 0, 4.17, 0.96, M('lcd', '#9ab07a', emit=0.4))
    # klembord met checklist (vinkjes, geen tekst)
    box(0.3, 0.4, 0.015, 0.8, 4.25, 0.93, mk('hout'), rz=-8)
    box(0.26, 0.34, 0.01, 0.8, 4.23, 0.94, mk('papier'), rz=-8)
    for k in range(5):
        box(0.035, 0.035, 0.004, 0.71, 4.1 + k*0.06, 0.95, mk('groen'), rz=-8)
        box(0.14, 0.008, 0.003, 0.82, 4.1 + k*0.06, 0.95, mk('grijs'), rz=-8)
    # wandrek met RVS bakken
    o, zs = plank_kast(0, 4.88, 3.0, 0.5, d=0.22, planken=1, kleur='rvs'); o.location.z = 1.5
    for i in range(6): box(0.35, 0.18, 0.15, -1.15 + i*0.46, 4.88, 1.65, rm)
    for i in range(4): cyl(0.12, 0.02, -1.5 + i*1.0, 4.94, 2.3, rm, rx=90)

def k_catering():
    box(3.0, 1.2, 0.06, 0, 4.0, 0.72, mk('hout', rough=0.4), naam='grote_tafel')
    for sx in (-1.35, 1.35):
        for sy in (-0.5, 0.5): box(0.08, 0.08, 0.7, sx, 4.0 + sy, 0.35, mk('donkerhout'))
    box(2.6, 0.5, 0.01, 0, 4.0, 0.755, mk('creme'))
    # menukaarten (blanco, gevouwen)
    for i in range(3):
        box(0.18, 0.02, 0.25, -1.1 + i*0.35, 3.65, 0.87, mk('papier'), rx=-12)
    # chafing dishes
    rm = mk('rvs', metal=0.9, rough=0.2)
    for x in (0.3, 1.0):
        box(0.55, 0.38, 0.12, x, 4.1, 0.86, rm)
        cyl(0.2, 0.18, x, 4.1, 0.94, rm, ry=90, v=20)
        box(0.06, 0.02, 0.02, x, 4.1, 1.12, mk('donkergoud', metal=0.8))
        cyl(0.04, 0.05, x, 4.1, 0.78, M('brander', '#ff8a2a', emit=3))
    # planbord (raster, geen tekst)
    box(1.8, 0.04, 1.0, 0, 4.97, 1.75, mk('creme'))
    box(1.86, 0.03, 1.06, 0, 4.98, 1.75, mk('donkerhout'))
    for r in range(4):
        box(1.7, 0.045, 0.01, 0, 4.95, 1.4 + r*0.22, mk('grijs'))
        for c in range(3):
            if (r + c) % 2: box(0.3, 0.05, 0.12, -0.5 + c*0.5, 4.94, 1.51 + r*0.22, mk(['goud', 'lichtgroen', 'creme'][c]))
    plant(-3.0, 4.6); plant(3.0, 4.6)

def k_logistiek():
    # laaddock: verhoogde rand + grote opening
    box(3.6, 0.6, 0.5, 0.6, 4.7, 0.25, mk('grijs', rough=0.9), naam='laaddock')
    for i in range(10): box(0.3, 0.62, 0.08, -1.0 + i*0.36, 4.7, 0.46, M('geel', '#d3ae62') if i % 2 else mk('zwart'))
    box(3.0, 0.05, 2.0, 0.6, 4.97, 1.5, M('buiten', '#2a2620', emit=0.2))
    # aanhanger (achter de opening)
    box(2.2, 1.2, 0.08, 0.6, 5.6, 0.55, mk('grijs', metal=0.5))
    box(2.2, 0.05, 0.4, 0.6, 5.0, 0.75, mk('grijs', metal=0.5))
    for x in (-0.2, 1.4): cyl(0.28, 0.15, x, 5.0, 0.28, mk('zwart'), ry=90)
    # rolkarren
    rm = mk('rvs', metal=0.85, rough=0.3)
    for x in (-2.2, -1.5):
        box(0.55, 0.45, 0.03, x, 4.2, 0.12, rm)
        for s in (-1, 1): box(0.03, 0.45, 1.2, x + s*0.27, 4.2, 0.7, rm)
        for z in (0.5, 0.9, 1.25): box(0.55, 0.03, 0.03, x, 4.0, z, rm)
        for s in (-1, 1):
            for t in (-1, 1): cyl(0.05, 0.04, x + s*0.22, 4.2 + t*0.18, 0.05, mk('zwart'), ry=90)
        box(0.45, 0.35, 0.3, x, 4.2, 0.3, mk('karton'))
    # Cambro-boxen
    for (x, z) in [(2.6, 0), (2.6, 0.55), (3.25, 0)]:
        box(0.6, 0.45, 0.52, x, 4.4, z + 0.26, M('cambro', '#2f3a1a', rough=0.5))
        box(0.5, 0.02, 0.06, x, 4.17, z + 0.38, mk('zwart'))

def k_vergaderzaal():
    box(4.2, 1.3, 0.08, 0, 3.6, 0.72, mk('hout', rough=0.4), naam='lange_tafel')
    for sx in (-1.9, 1.9):
        box(0.15, 0.9, 0.68, sx, 3.6, 0.34, mk('donkerhout'))
    for i in range(5):
        x = -1.6 + i*0.8
        box(0.42, 0.4, 0.07, x, 4.5, 0.32, mk('leer', rough=0.5))
        box(0.42, 0.07, 0.45, x, 4.7, 0.55, mk('leer', rough=0.5))
        cyl(0.03, 0.3, x, 4.5, 0.15, mk('grijs', metal=0.5))
    for x in (-1.2, 0, 1.2): cyl(0.12, 0.02, x, 3.6, 0.77, mk('creme'))
    schilderij(0, 4.95, 1.85, 2.0, 0.9)
    plant(-3.0, 4.6); plant(3.0, 4.6)

# ---------- kamers v2 (stap 5 en 6) ----------
def _boekje(x, y, z, b, h, d, kleur, rand=True, rz=0, naam='boek', staand=True):
    # opvallend boek met gouden hoekjes (geen tekst)
    m = M('boekband_' + kleur, kleur, rough=0.55)
    if staand:
        box(b, d, h, x, y, z + h/2, m, rz=rz, naam=naam)
        box(b*0.92, d + 0.004, h*0.12, x, y, z + h*0.8, mk('goud', metal=0.8, rough=0.3), rz=rz, naam=naam + '_band')
        box(b*0.92, d + 0.004, h*0.05, x, y, z + h*0.2, mk('goud', metal=0.8, rough=0.3), rz=rz)
        box(b*0.08, d*0.9, h*0.94, x + b*0.5, y, z + h/2, mk('papier'), rz=rz)
    else:
        box(b, d, h, x, y, z + h/2, m, rz=rz, naam=naam)
        box(b*0.94, d*0.94, h*0.7, x + 0.004, y, z + h/2, mk('papier'), rz=rz)

def _telefoon(x, y, z, rz=0):
    o = leeg('telefoon', (x, y, z)); o.rotation_euler[2] = math.radians(rz)
    box(0.24, 0.2, 0.08, 0, 0, 0.04, mk('zwart', rough=0.3), parent=o, naam='telefoon')
    cyl(0.07, 0.02, 0, -0.02, 0.085, mk('creme', rough=0.4), v=16, parent=o, naam='kiesschijf')
    cyl(0.02, 0.022, 0, -0.02, 0.087, mk('zwart'), v=12, parent=o)
    box(0.26, 0.06, 0.04, 0, 0.05, 0.13, mk('zwart', rough=0.3), parent=o, naam='hoorn')
    for s in (-1, 1): box(0.05, 0.07, 0.05, s*0.12, 0.05, 0.12, mk('zwart', rough=0.3), parent=o)
    return o

def _postbak(x, y, z, kleur='donkerhout', vol=0, naam='postbak'):
    box(0.42, 0.32, 0.02, x, y, z + 0.01, mk(kleur), naam=naam)
    for s in (-1, 1): box(0.02, 0.32, 0.08, x + s*0.2, y, z + 0.05, mk(kleur))
    box(0.42, 0.02, 0.11, x, y + 0.15, z + 0.055, mk(kleur))
    box(0.42, 0.02, 0.04, x, y - 0.15, z + 0.03, mk('goud', metal=0.8, rough=0.3))
    for k in range(vol): box(0.3, 0.22, 0.012, x, y, z + 0.03 + k*0.014, mk('papier' if k % 2 else 'creme'), rz=(k*5) % 7 - 3)

def _kluis(x, y, s=1.0):
    box(0.8*s, 0.7*s, 1.1*s, x, y, 0.55*s, mk('donkergroen', metal=0.4, rough=0.5), naam='kluis')
    box(0.66*s, 0.02, 0.96*s, x, y - 0.35*s - 0.005, 0.55*s, M('kluisdeur', '#3a4a22', metal=0.4, rough=0.45))
    cyl(0.12*s, 0.05, x, y - 0.37*s, 0.62*s, mk('goud', metal=0.8, rough=0.3), rx=90, v=20, naam='kluiswiel')
    for a in range(3): box(0.025, 0.04, 0.26*s, x, y - 0.385*s, 0.62*s, mk('goud', metal=0.8, rough=0.3), ry=a*60)
    box(0.06, 0.05, 0.2*s, x - 0.25*s, y - 0.37*s, 0.62*s, mk('goud', metal=0.8, rough=0.3))

def _krijtbord(x, y, z, b=1.2, h=0.9):
    box(b, 0.04, h, x, y, z, mk('hout', rough=0.6), naam='krijtbord_lijst')
    box(b - 0.1, 0.05, h - 0.1, x, y - 0.005, z, M('krijt', '#1f2419', rough=1.0), naam='krijtbord')
    box(b*0.9, 0.1, 0.04, x, y - 0.06, z - h/2 + 0.02, mk('hout'))
    for i in range(3): box(0.05, 0.02, 0.015, x - 0.2 + i*0.12, y - 0.08, z - h/2 + 0.05, mk('creme'))

def _prikbord(x, y, z, b=1.0, h=0.7, kaartjes=6):
    box(b + 0.06, 0.03, h + 0.06, x, y + 0.02, z, mk('donkerhout'))
    box(b, 0.04, h, x, y, z, M('kurk', '#a8794a', rough=1.0), naam='prikbord')
    kl = ['papier', 'creme', 'goud', 'lichtgroen', 'papier', 'creme', 'papier', 'creme']
    for i in range(kaartjes):
        cx = x - b/2 + 0.15 + (i % 4)*(b - 0.3)/3; cz = z + 0.15 - (i // 4)*0.32
        box(0.16, 0.01, 0.2, cx, y - 0.025, cz, mk(kl[i % 8]), ry=(i*7) % 9 - 4, naam='kaartje')
        bol(0.014, cx, y - 0.035, cz + 0.08, M('punaise', '#a47b2c', metal=0.6))

def _enveloppe(x, y, z, b, h, d=0.02, ry=0, rx=0, rz=0, zegel=True, kleur='creme'):
    # grote envelop (rechtop, klep naar ons) zonder tekst: vel, twee vouwlijnen en een lakzegel
    o = leeg('envelop', (x, y, z)); o.rotation_euler = _rad(rx, ry, rz)
    box(b, d, h, 0, 0, 0, mk(kleur), parent=o, naam='envelop')
    hoek = math.degrees(math.atan2(h*0.52, b/2)); lang = math.hypot(b/2, h*0.52)
    for s in (-1, 1):
        box(lang, 0.012, max(0.014, h*0.045), s*b/4, -d/2 - 0.004, h*0.24, mk('donkergoud'), ry=-s*hoek, parent=o, naam='vouw')
    if zegel: cyl(h*0.12, 0.03, 0, -d/2 - 0.012, -h*0.02, mk('rood', rough=0.4), rx=90, v=16, parent=o, naam='zegel')
    return o

# ---------- grote herkenbare voorwerpen (een per kamer) ----------
def _biertap(x, y, z):
    # bierkenner: grote messing taptoren met vijf kranen en een vol glas
    ms = M('messing', '#d3ae62', metal=0.9, rough=0.28)
    for s in (-0.62, 0.62):
        cyl(0.17, 0.05, x + s, y, z + 0.025, ms, v=24); cyl(0.09, 0.85, x + s, y, z + 0.45, ms, v=20, naam='tapzuil')
    cyl(0.15, 2.0, x, y, z + 0.92, ms, ry=90, v=24, naam='tapbalk')
    for s in (-1, 1): bol(0.17, x + s*1.0, y, z + 0.92, ms, naam='tapknop')
    kl = ['#8a2b1e', '#f5f1e7', '#52632c', '#f5f1e7', '#8a2b1e']
    for i in range(5):
        kx = x - 0.72 + i*0.36
        cyl(0.045, 0.24, kx, y - 0.22, z + 0.9, ms, rx=90, v=14); cyl(0.04, 0.16, kx, y - 0.32, z + 0.82, ms, v=14, naam='kraan')
        cyl(0.045, 0.42, kx, y - 0.3, z + 1.18, M('hendel_' + kl[i], kl[i], rough=0.35), r2=0.085, v=16, naam='taphendel'); bol(0.085, kx, y - 0.3, z + 1.4, M('hendel_' + kl[i], kl[i], rough=0.35))
    box(1.7, 0.36, 0.05, x, y - 0.3, z + 0.02, mk('rvs', metal=0.8, rough=0.3), naam='lekbak')
    for i in (1, 3):
        kx = x - 0.72 + i*0.36
        cyl(0.13, 0.46, kx, y - 0.32, z + 0.28, M('bierglas_groot', '#e0962a', rough=0.12, emit=0.35), v=20, naam='glas'); cyl(0.14, 0.12, kx, y - 0.32, z + 0.56, mk('creme'), v=20, naam='schuim')

def _ketel(x, y):
    # onderhoud: koperen stoomketel met een grote meter erop (vlakken, geen cijfers)
    km = mk('koper', metal=0.85, rough=0.3); ms = M('messing', '#d3ae62', metal=0.9, rough=0.28); zw = mk('zwart', rough=0.5)
    cyl(0.92, 0.18, x, y, 0.09, zw, v=32); cyl(0.85, 1.55, x, y, 0.95, km, v=36, naam='ketel'); bol(0.85, x, y, 1.72, km, s=(1, 1, 0.45), seg=32, naam='ketelkop')
    for z in (0.3, 1.66): cyl(0.88, 0.07, x, y, z, ms, v=36, naam='ketelband')
    cyl(0.1, 0.5, x, y, 2.2, ms, v=16)
    v = leeg('ketel_voor', (x, y, 0)); v.rotation_euler[2] = math.radians(CAM_YAW)
    cyl(0.6, 0.14, 0, -0.86, 1.08, ms, rx=90, v=40, parent=v, naam='meter'); cyl(0.52, 0.16, 0, -0.865, 1.08, mk('creme'), rx=90, v=40, parent=v)
    for i in range(9):
        a = math.radians(210 - i*30)
        box(0.13, 0.03, 0.12, math.cos(a)*0.4, -0.955, 1.08 + math.sin(a)*0.4, mk(['groen', 'groen', 'groen', 'lichtgroen', 'lichtgroen', 'goud', 'donkergoud', 'rood', 'rood'][i]), ry=-math.degrees(a), parent=v, naam='meterveld')
    box(0.05, 0.03, 0.42, -0.1, -0.965, 1.22, zw, ry=-35, parent=v, naam='meternaald'); cyl(0.07, 0.05, 0, -0.965, 1.08, zw, rx=90, parent=v)
    cyl(0.17, 0.06, 0, -0.9, 0.3, zw, rx=90, v=20, parent=v); cyl(0.11, 0.07, 0, -0.905, 0.3, M('vuur', '#ff8a2a', emit=6), rx=90, v=20, parent=v, naam='vuurluik')

def _reuzenboek(x, y):
    # bibliotheek: een groot open boek op een lessenaar (regels als streepjes)
    dh = mk('donkerhout'); gd = mk('goud', metal=0.75, rough=0.3)
    box(1.5, 0.75, 0.12, x, y, 0.06, dh); box(0.5, 0.4, 0.8, x, y, 0.5, mk('hout'), naam='lessenaar')
    o = leeg('boek', (x, y, 1.1)); o.rotation_euler = _rad(42, 0, 12)
    box(2.1, 1.24, 0.07, 0, 0, 0, M('boekband_rood', '#7a2a1a', rough=0.5), parent=o, naam='boekband')
    for sx in (-1, 1):
        for sy in (-1, 1): box(0.22, 0.22, 0.085, sx*0.95, sy*0.52, 0, gd, parent=o)
        box(0.98, 1.1, 0.12, sx*0.49, 0, 0.09, mk('papier'), ry=sx*5, parent=o, naam='bladzij')
        for r in range(6): box((0.66, 0.74, 0.5)[r % 3], 0.04, 0.02, sx*0.5 - (0.74 - (0.66, 0.74, 0.5)[r % 3])/2, 0.38 - r*0.15, 0.155, mk('grijs'), ry=sx*5, parent=o, naam='regel')
    box(0.1, 1.5, 0.02, 0.06, -0.12, 0.17, mk('rood', rough=0.5), parent=o, naam='leeslint')
    box(2.0, 0.1, 0.16, 0, -0.66, 0.04, dh, parent=o)

def _luifel(x, b, y=4.55):
    # etalage: winkelpui met gestreepte luifel boven het schap
    n = 9; s = b/n
    for i in range(n):
        m = mk('creme', rough=0.8) if i % 2 else M('luifel_groen', '#52632c', rough=0.8)
        kx = x - b/2 + s*(i + 0.5)
        box(s, 1.0, 0.04, kx, y - 0.1, 2.12, m, rx=28, naam='luifel'); cyl(s/2, 0.045, kx, y - 0.54, 1.86, m, rx=90, v=20, naam='luifel_rand')
    gd = mk('goud', metal=0.75, rough=0.3)
    for sx in (-1, 1): box(0.12, 0.12, 2.0, x + sx*(b/2 - 0.05), y + 0.05, 1.0, mk('hout'), naam='pui'); box(0.03, 0.9, 0.03, x + sx*(b/2 - 0.05), y - 0.12, 1.9, gd)

def _rookkast(x, y):
    # keuken: hoge rookkast, deur open, met worst en ham in de gloed
    zw = M('kast_zwart', '#262421', rough=0.45, metal=0.4); gd = mk('goud', metal=0.7, rough=0.3)
    B, D, H = 1.9, 0.8, 2.05
    box(B, 0.06, H, x, y + D/2, H/2, zw, naam='rookoven')
    for s in (-1, 1): box(0.08, D, H, x + s*(B/2 - 0.04), y, H/2, zw)
    box(B + 0.08, D + 0.06, 0.1, x, y, H, zw); box(B, D, 0.5, x, y, 0.25, zw)
    box(B + 0.1, D + 0.08, 0.04, x, y, H + 0.06, gd)
    box(B - 0.2, 0.02, H - 0.7, x, y + D/2 - 0.05, 1.25, M('gloed_wand', '#c2591c', emit=0.9), naam='gloed')
    box(1.0, 0.04, 0.3, x, y - D/2 - 0.01, 0.26, mk('grijs', metal=0.5)); box(0.86, 0.05, 0.18, x, y - D/2 - 0.02, 0.26, M('vuur', '#ff8a2a', emit=6), naam='vuur')
    for r_, yy in ((1.88, y - 0.12),): cyl(0.025, B - 0.15, x, yy, r_, mk('rvs', metal=0.9), ry=90)
    ws = M('worst', '#8a2f1c', rough=0.4); hm = M('ham', '#a8482a', rough=0.5)
    for i in range(7):
        kx = x - 0.72 + i*0.24
        if i in (1, 5):
            cyl(0.01, 0.2, kx, y - 0.12, 1.78, mk('creme')); bol(0.17, kx, y - 0.14, 1.42, hm, s=(0.95, 0.8, 1.6), naam='ham'); cyl(0.03, 0.18, kx, y - 0.14, 1.12, mk('creme'))
        else:
            for q in range(3): bol(0.075, kx, y - 0.14, 1.7 - q*0.27, ws, s=(0.95, 0.95, 1.9), naam='worst')
    # deur, open naar links
    d = leeg('rookdeur', (x - B/2, y - D/2, 0)); d.rotation_euler[2] = math.radians(-112)
    box(0.95, 0.06, 1.5, 0.48, 0, 1.25, zw, parent=d, naam='rookdeur'); box(0.06, 0.1, 0.4, 0.86, 0.04, 1.2, gd, parent=d)
    cyl(0.12, 0.55, x + 0.55, y + 0.05, H + 0.25, zw, v=20, naam='pijp')
    lamp('L_gloed', 'POINT', 45, (x, y - 0.75, 1.0), kleur='#ff7a2a')

def _reuzentelefoon(x, y):
    # bestellen: een grote ouderwetse telefoon op een lage kast (kiesschijf zonder cijfers)
    gn = M('tel_donker', '#1f1e1b', rough=0.25); gd = mk('goud', metal=0.75, rough=0.3)
    box(1.9, 0.9, 0.45, x, y, 0.225, mk('hout'), naam='mappenkast'); box(2.0, 1.0, 0.05, x, y, 0.47, mk('donkerhout', rough=0.4))
    o = leeg('telefoon', (x, y, 0.5)); o.rotation_euler[2] = math.radians(8)
    box(1.45, 0.98, 0.08, 0, 0.0, 0.04, gd, parent=o)
    for q in range(14):                                    # schuin toestel, in dunne laagjes
        f = q/13; y0 = -0.44 + f*0.36
        box(1.32 - f*0.5, 0.42 - y0, 0.05, 0, (0.42 + y0)/2, 0.1 + q*0.047, gn, parent=o, naam='telefoon')
    s_ = leeg('schijf', (0, -0.36, 0.46), parent=o); s_.rotation_euler[0] = math.radians(60)
    cyl(0.42, 0.06, 0, 0, 0, gd, v=36, parent=s_, naam='kiesschijf'); cyl(0.37, 0.08, 0, 0, 0, mk('creme', rough=0.4), v=36, parent=s_)
    for i in range(10):
        a = math.radians(-50 + i*30); cyl(0.058, 0.09, math.cos(a)*0.265, math.sin(a)*0.265, 0, gn, v=16, parent=s_, naam='gat')
    cyl(0.13, 0.1, 0, 0, 0, mk('rood', rough=0.4), v=20, parent=s_)
    for sx in (-1, 1): box(0.1, 0.3, 0.25, sx*0.33, 0.12, 0.8, gd, parent=o)
    cyl(0.1, 1.35, 0, 0.12, 1.02, gn, ry=90, v=20, parent=o, naam='hoorn')
    for sx in (-1, 1): cyl(0.24, 0.3, sx*0.72, 0.12, 0.9, gn, r2=0.13, v=24, parent=o, naam='schelp'); cyl(0.245, 0.04, sx*0.72, 0.12, 0.76, gd, v=24, parent=o)

def _reuzenkluis(x, y):
    # cijfers: grote kluis met open ronde deur, goud en het kasboek erin
    gn = M('kluis_groen', '#34421f', rough=0.45, metal=0.35); gd = mk('goud', metal=0.75, rough=0.28); st = mk('rvs', metal=0.7, rough=0.3)
    box(2.0, 0.75, 2.1, x, y, 1.05, gn, naam='kluis'); box(2.08, 0.8, 0.07, x, y, 2.1, gd); box(2.08, 0.8, 0.08, x, y, 0.04, mk('zwart'))
    F_ = y - 0.375
    cyl(0.84, 0.08, x, F_ - 0.02, 1.08, st, rx=90, v=48, naam='kluisring'); cyl(0.73, 0.1, x, F_ - 0.02, 1.08, M('kluis_binnen', '#1a1712', rough=0.9), rx=90, v=48)
    box(1.36, 0.05, 0.05, x, F_ - 0.09, 0.98, gd)
    for r in range(3):
        for i in range(5 - r): box(0.2, 0.12, 0.1, x - 0.42 + r*0.11 + i*0.22, F_ - 0.12, 0.57 + r*0.115, M('goudstaaf', '#e8b84a', rough=0.3, metal=0.5, emit=0.25), naam='goudstaaf')
    box(0.42, 0.14, 0.5, x - 0.22, F_ - 0.1, 1.27, mk('rood', rough=0.5), naam='kasboek'); box(0.05, 0.15, 0.5, x + 0.0, F_ - 0.1, 1.27, mk('papier')); box(0.42, 0.15, 0.06, x - 0.22, F_ - 0.1, 1.4, gd)
    for i in range(3):
        for q in range(3 + i): cyl(0.08, 0.035, x + 0.22 + i*0.18, F_ - 0.11, 1.03 + q*0.04, M('munt', '#e8b84a', rough=0.3, metal=0.5, emit=0.2), v=18, naam='munt')
    # deur, open naar links
    d = leeg('kluisdeur', (x - 0.86, F_ - 0.08, 1.08)); d.rotation_euler[2] = math.radians(-58)
    cyl(0.8, 0.18, -0.0, -0.8, 0, st, ry=0, rx=0, v=48, parent=d).rotation_euler = _rad(90, 0, 90)
    cyl(0.68, 0.2, -0.0, -0.8, 0, gn, v=48, parent=d).rotation_euler = _rad(90, 0, 90)
    for s in (-1, 1):
        for a in range(0, 180, 45): box(0.05, 0.9, 0.06, s*0.13, -0.8, 0, gd, rx=a, parent=d, naam='kluiswiel')
        cyl(0.15, 0.3, 0, -0.8, 0, gd, v=20, parent=d).rotation_euler = _rad(0, 90, 0)
    lamp('L_kluis', 'POINT', 14, (x + 0.1, F_ - 0.5, 1.2), kleur='#ffc860', size=0.2)

def _reuzenfoto(x, z, b, h):
    # beeld: een grote foto in gouden lijst (zon boven de hei)
    Y = KAMER_D - 0.05; gd = mk('goud', metal=0.7, rough=0.35)
    box(b, 0.1, h, x, Y, z, gd, naam='fotolijst'); box(b - 0.16, 0.11, h - 0.16, x, Y - 0.005, z, mk('creme'))
    bi, hi = b - 0.34, h - 0.34
    box(bi, 0.12, hi, x, Y - 0.01, z, M('fotolucht', '#e0843a', emit=0.7), naam='foto'); box(bi, 0.122, hi*0.3, x, Y - 0.012, z + hi*0.35, M('fotolucht2', '#b8522a', emit=0.55))
    cyl(hi*0.2, 0.13, x + bi*0.2, Y - 0.012, z + hi*0.06, M('fotozon', '#ffe6a0', emit=1.6), rx=90, v=32, naam='zon')
    for (dx, r, k_, dy) in ((-0.24, 0.5, '#5a4a26', 0.0), (0.24, 0.42, '#46562a', 0.01), (-0.02, 0.34, '#2f3a1a', 0.02)):
        w = bi*r; n = 36
        for q in range(n):
            u = (q + 0.5)/n*2 - 1; hh = hi*0.42*r*1.6*(1 - abs(u))
            box(w/n + 0.004, 0.14 + dy, hh, x + bi*dx + u*w/2, Y - 0.012, z - hi/2 + hi*0.1 + hh/2, M('heuvel_' + k_, k_, emit=0.12), naam='heuvel')
    box(bi, 0.17, hi*0.16, x, Y - 0.012, z - hi*0.42, M('heuvel_#2f3a1a', '#2f3a1a', emit=0.12))

def _cloche(x, y, z, s=1.0):
    # klant: een grote zilveren stolp op een schaal
    st = M('zilver', '#dcd6c6', rough=0.22, metal=0.55); gd = mk('goud', metal=0.8, rough=0.25)
    cyl(0.8*s, 0.05, x, y, z + 0.03, st, v=40, naam='schaal'); cyl(0.68*s, 0.05, x, y, z + 0.075, gd, v=40)
    bol(0.62*s, x, y, z + 0.09, st, s=(1, 1, 0.98), seg=40, naam='stolp'); cyl(0.625*s, 0.05, x, y, z + 0.12, gd, v=40)
    cyl(0.05*s, 0.1, x, y, z + 0.09 + 0.63*s, gd); bol(0.11*s, x, y, z + 0.09 + 0.75*s, gd, naam='knop')

def _gloeilamp(x, y):
    # ideeen: een manshoge gloeilamp die brandt
    gd = mk('goud', metal=0.8, rough=0.28); gl = M('gloeilamp', '#ffcf6a', emit=2.2)
    cyl(0.5, 0.12, x, y, 0.06, mk('donkerhout'), v=32); cyl(0.3, 0.12, x, y, 0.18, mk('zwart'), v=24)
    for i in range(5): cyl(0.31 - (i % 2)*0.03, 0.09, x, y, 0.28 + i*0.09, gd, v=28, naam='fitting')
    cyl(0.29, 0.36, x, y, 0.88, gl, r2=0.52, v=36, naam='lamphals'); bol(0.62, x, y, 1.36, gl, seg=36, naam='lampbol')
    gr = M('gloeidraad', '#a8501a', emit=0.5)
    v = leeg('draad', (x, y, 0)); v.rotation_euler[2] = math.radians(CAM_YAW)
    # de draad ligt net voor de bol, anders zie je hem niet
    for (dx, z0, L, a) in ((-0.17, 1.08, 0.5, 8), (0.17, 1.08, 0.5, -8)): box(0.045, 0.03, L, dx, -0.6, z0, gr, ry=a, rx=-8, parent=v)
    for i in range(4): box(0.045, 0.03, 0.2, -0.15 + i*0.1, -0.63, 1.36, gr, ry=35 if i % 2 else -35, parent=v)
    lamp('L_idee', 'POINT', 90, (x, y - 0.9, 1.4), kleur='#ffc860', size=0.5)

def _bagagekar(x, y):
    # lobby: gouden hotelkar met koffers
    gd = mk('goud', metal=0.8, rough=0.25); rd = mk('rood', rough=0.8)
    box(1.6, 0.85, 0.1, x, y, 0.24, gd, naam='kar'); box(1.5, 0.76, 0.03, x, y, 0.3, rd)
    for sx in (-1, 1):
        for sy in (-1, 1): cyl(0.1, 0.07, x + sx*0.65, y + sy*0.32, 0.1, mk('zwart'), rx=90, v=18); cyl(0.032, 1.35, x + sx*0.74, y + sy*0.36, 0.95, gd, v=12, naam='karstang')
        cyl(0.032, 0.72, x + sx*0.74, y, 1.62, gd, rx=90, v=12)
    pts = [(x + math.cos(math.radians(a))*0.74, 1.62 + math.sin(math.radians(a))*0.5) for a in range(0, 181, 15)]
    for sy in (-1, 1):
        for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
            L = math.hypot(x1 - x0, z1 - z0); cyl(0.032, L + 0.02, (x0 + x1)/2, y + sy*0.36, (z0 + z1)/2, gd, ry=math.degrees(math.atan2(x1 - x0, z1 - z0)), v=12, naam='karboog')
    cyl(0.03, 0.72, x, y, 2.12, gd, rx=90, v=12); bol(0.07, x, y - 0.36, 2.16, gd)
    for (dx, z, b, h, k_) in ((-0.28, 0.32, 0.8, 0.5, '#7a3a1c'), (0.42, 0.32, 0.5, 0.75, '#3f4f22'), (-0.28, 0.83, 0.66, 0.36, '#a47b2c')):
        m = M('koffer_' + k_, k_, rough=0.6)
        box(b, 0.5, h, x + dx, y, z + h/2, m, naam='koffer'); cyl(0.02, 0.2, x + dx, y - 0.1, z + h + 0.05, mk('donkerhout'), ry=90)
        for s in (-1, 1): box(0.05, 0.515, h + 0.01, x + dx + s*b*0.3, y, z + h/2, mk('donkerhout'), naam='riem')


def k_penthouse():
    D = KAMER_D
    box(0.85, 0.6, 0.12, 0, 4.5, 0.26, mk('leer', rough=0.4), naam='leerstoel_zit')
    box(0.85, 0.22, 1.0, 0, 4.82, 0.75, mk('leer', rough=0.4), naam='leerstoel_rug')
    for s in (-1, 1): box(0.16, 0.6, 0.45, s*0.46, 4.55, 0.42, mk('leer', rough=0.4), naam='leerstoel_leuning')
    for r in range(3):
        for c_ in range(4):
            bol(0.018, -0.27 + c_*0.18, 4.7, 0.55 + r*0.2, M('knoop', '#4a2210', rough=0.4), naam='leerknoop')
    with groep('vg:penthouse.groot_bureau'):
        box(2.4, 0.95, 0.08, 0, 3.9, 0.56, mk('hout', rough=0.4), naam='groot_bureau')
        box(2.3, 0.85, 0.52, 0, 3.9, 0.27, mk('donkerhout'), naam='bureau_onder')
        for x in (-0.8, 0, 0.8):
            box(0.6, 0.02, 0.38, x, 3.47, 0.28, mk('hout'), naam='bureau_paneel')
            box(0.5, 0.025, 0.29, x, 3.465, 0.28, mk('donkergoud', metal=0.6, rough=0.4), naam='paneel_rand')
            box(0.46, 0.03, 0.25, x, 3.46, 0.28, mk('donkerhout'), naam='paneel_vlak')
        box(0.9, 0.55, 0.01, -0.05, 3.85, 0.605, mk('donkergroen'), naam='onderlegger')
        # groot kasboek open op de onderlegger
        for s in (-1, 1): box(0.3, 0.4, 0.03, -0.05 + s*0.15, 3.82, 0.625, mk('papier'), ry=s*-5, naam='kasboek')
        box(0.64, 0.44, 0.02, -0.05, 3.82, 0.612, mk('rood'), naam='kasboek_band')
        for i in range(6): box(0.22, 0.008, 0.003, -0.2, 3.66 + i*0.05, 0.645, mk('grijs'))
        _telefoon(-0.78, 3.72, 0.6, rz=15)
        # drie postbakken boven elkaar (in, wacht, uit)
        for k in range(3):
            _postbak(0.82, 3.9, 0.6 + k*0.14, kleur=['donkerhout', 'hout', 'donkerhout'][k], vol=[3, 1, 2][k], naam='postbak_%d' % (k + 1))
            if k: [cyl(0.008, 0.14, 0.82 + sx*0.19, 3.9 + sy*0.13, 0.6 + k*0.14 - 0.07, mk('goud', metal=0.8)) for sx in (-1, 1) for sy in (-1, 1)]
        cyl(0.09, 0.03, -1.0, 4.15, 0.615, mk('donkergoud', metal=0.8, rough=0.3), naam='bankierslamp')
        cyl(0.012, 0.25, -1.0, 4.15, 0.74, mk('donkergoud', metal=0.8, rough=0.3))
        cyl(0.16, 0.1, -1.0, 4.08, 0.88, M('lampgroen', '#2f4a22', rough=0.3), r2=0.1, ry=90, rz=90, naam='bankierslamp_kap')
        lamp('L_bankier', 'POINT', 12, (-1.0, 4.0, 0.79), kleur='#ffc070', size=0.1)
    # trofeeënkast: glazen deuren, bekers op de planken
    o, zs = plank_kast(1.4, 4.78, 0.85, 2.1, d=0.35, planken=4, kleur='donkerhout')
    boeken(1.0, 1.8, 4.75, zs[0] + 0.02, h=0.3, seed=3)
    for z, n in ((zs[1], 3), (zs[2], 2), (zs[3], 3)):
        for i in range(n):
            x = 1.08 + i*(0.64/(n - 1 if n > 1 else 1))
            cyl(0.05, 0.03, x, 4.75, z + 0.035, mk('donkerhout'))
            cyl(0.07, 0.14, x, 4.75, z + 0.12, mk('goud', metal=0.85, rough=0.25), r2=0.03, naam='trofee')
            bol(0.06, x, 4.75, z + 0.22, mk('goud', metal=0.85, rough=0.25), s=(1, 1, 0.7))
    for dx in (-0.2, 0.2):    # deurstijlen van de vitrine (geen glas: dat verbergt de bekers)
        box(0.03, 0.03, 2.0, 1.4 + dx, 4.6, 1.1, mk('donkergoud', metal=0.7, rough=0.35), naam='trofeekast_stijl')
    for i in range(6): bol(0.05, 1.0 + i*0.15, 4.6, 2.12 - (i % 2)*0.06, M('hop', '#93a564', rough=0.7), s=(0.8, 0.8, 1.2), naam='hopbel')
    # grote wandkaart van het hotel (blokjes, geen tekst)
    box(1.7, 0.05, 1.0, 0, D - 0.03, 1.9, mk('goud', metal=0.7, rough=0.35), naam='wandkaart')
    box(1.58, 0.06, 0.88, 0, D - 0.035, 1.9, mk('papier'))
    kl = ['#52632c', '#93a564', '#d3ae62', '#a47b2c', '#7a3a1c']
    for r in range(5):
        for c_ in range(4):
            if r == 0 and c_ in (0, 3): continue
            box(0.3, 0.065, 0.13, -0.5 + c_*0.33, D - 0.04, 2.22 - r*0.16, M('kaartvak_' + kl[(r + c_) % 5], kl[(r + c_) % 5], rough=0.8), naam='kaartvak')
    box(0.9, 0.065, 0.04, 0, D - 0.04, 2.33, mk('donkerhout'))
    # wandkalender zonder cijfers
    box(0.5, 0.03, 0.6, -1.35, D - 0.03, 1.75, mk('creme'), naam='wandkalender')
    box(0.5, 0.035, 0.1, -1.35, D - 0.035, 2.0, mk('rood'))
    for r in range(4):
        for c_ in range(5): box(0.07, 0.04, 0.07, -1.35 - 0.18 + c_*0.09, D - 0.04, 1.85 - r*0.11, mk('papier') if (r*5 + c_) % 7 else mk('goud'))
    # jukebox in Rock-Ola-stijl (zonder merk of tekst)
    jx, jy = -3.35, 4.45
    with groep(None):
        box(0.8, 0.55, 1.1, jx, jy, 0.55, mk('hout', rough=0.35), naam='jukebox')
        cyl(0.4, 0.55, jx, jy, 1.1, mk('hout', rough=0.35), rx=90, v=32, naam='jukebox_boog')
        for i, (kl_, r) in enumerate([('#ff9a3a', 0.38), ('#d3ae62', 0.33), ('#c0402a', 0.28)]):
            cyl(r, 0.05, jx, jy - 0.27 - i*0.005, 1.1, M('juke_buis_' + kl_, kl_, emit=1.6), rx=90, v=32, naam='jukebox_lichtboog')
            cyl(r - 0.035, 0.056, jx, jy - 0.27 - i*0.005, 1.1, mk('hout', rough=0.35), rx=90, v=32)
        box(0.5, 0.05, 0.35, jx, jy - 0.28, 1.05, M('juke_venster', '#ffd38a', emit=1.2), naam='jukebox_venster')
        for i in range(6): box(0.08, 0.06, 0.02, jx - 0.2 + i*0.08, jy - 0.3, 0.86, mk('creme'), naam='jukebox_knop')
        for i in range(7): box(0.5, 0.06, 0.02, jx, jy - 0.285, 0.38 + i*0.055, mk('rvs', metal=0.9, rough=0.25), naam='jukebox_rooster')
        for s_ in (-1, 1): box(0.07, 0.07, 1.0, jx + s_*0.37, jy - 0.27, 0.6, M('juke_zuil', '#c0402a', emit=1.1), naam='jukebox_zuil')
        box(0.82, 0.57, 0.06, jx, jy, 0.03, mk('donkerhout'))
    # kluis en wereldbol
    _kluis(-2.25, 4.6, s=0.75)
    cyl(0.12, 0.03, 2.05, 4.05, 0.015, mk('donkerhout')); cyl(0.02, 0.6, 2.05, 4.05, 0.3, mk('donkergoud', metal=0.8))
    bol(0.22, 2.05, 4.05, 0.82, M('wereldbol', '#93a564', rough=0.6), naam='wereldbol', seg=24)
    for a in (0, 60, 120): bol(0.08, 2.05 + math.cos(math.radians(a))*0.15, 4.05 + math.sin(math.radians(a))*0.08 - 0.08, 0.86 + (a % 90)*0.0015, M('land', '#d3ae62', rough=0.7), s=(1, 0.5, 0.8))
    cyl(0.235, 0.015, 2.05, 4.05, 0.82, mk('donkergoud', metal=0.8), rx=90, rz=23, v=24, naam='wereldbol_ring')
    # haard rechts
    hx, hy = 2.95, 4.75
    box(1.1, 0.45, 1.2, hx, hy, 0.6, M('steen', '#6a3a2a', rough=0.95), naam='haard')
    box(0.65, 0.1, 0.6, hx, hy - 0.2, 0.4, mk('zwart'))
    for i in range(3): bol(0.09, hx - 0.13 + i*0.13, hy - 0.25, 0.22, M('vuur', '#ff8a2a', emit=6), s=(1, 0.6, 1.4), naam='vuur')
    lamp('L_haard', 'POINT', 70, (hx, hy - 0.6, 0.4), kleur='#ff9a40')
    box(1.3, 0.5, 0.08, hx, hy, 1.24, mk('donkerhout'))

def l_penthouse():
    with groep('lg:penthouse.gouden_dossier_baas'):
        box(0.34, 0.42, 0.05, 0.4, 3.75, 0.66, M('goud_dossier', '#d3ae62', rough=0.35, metal=0.35, emit=0.25), rz=8, naam='gouden_dossier_baas')
        box(0.35, 0.05, 0.055, 0.4, 3.75, 0.662, mk('rood'), rz=8)

def k_lobby():
    # balie met bel
    box(2.4, 0.6, 1.0, 0, 4.25, 0.5, mk('hout'), naam='balie')
    box(2.5, 0.7, 0.06, 0, 4.25, 1.02, mk('donkerhout', rough=0.4))
    for i in range(4): box(0.5, 0.02, 0.75, -0.9 + i*0.6, 3.945, 0.5, mk('lichthout'), naam='baliepaneel')
    box(2.4, 0.03, 0.05, 0, 3.94, 0.92, mk('goud', metal=0.8, rough=0.3))
    cyl(0.07, 0.015, 0.55, 4.1, 1.06, mk('donkerhout'), v=16)
    bol(0.065, 0.55, 4.1, 1.08, mk('goud', metal=0.85, rough=0.2), s=(1, 1, 0.8), naam='bel')
    bol(0.015, 0.55, 4.1, 1.15, mk('goud', metal=0.85, rough=0.2))
    box(0.3, 0.38, 0.03, -0.5, 4.2, 1.07, mk('rood'), rz=-6, naam='gastenboek')
    box(0.28, 0.36, 0.035, -0.5, 4.2, 1.07, mk('papier'), rz=-6)
    # sleutelbord achter de balie (haakjes met sleutels, geen nummers)
    box(1.4, 0.04, 0.8, 0, KAMER_D - 0.04, 1.75, mk('donkerhout'), naam='sleutelbord')
    box(1.3, 0.045, 0.7, 0, KAMER_D - 0.045, 1.75, mk('hout'))
    for r in range(3):
        for c_ in range(6):
            x = -0.5 + c_*0.2; z = 1.97 - r*0.22
            cyl(0.008, 0.04, x, KAMER_D - 0.08, z, mk('goud', metal=0.8), rx=90)
            if (r*6 + c_) % 4 != 1:
                box(0.025, 0.01, 0.08, x, KAMER_D - 0.09, z - 0.06, mk('goud', metal=0.85, rough=0.3), naam='sleutel')
                box(0.04, 0.012, 0.05, x, KAMER_D - 0.09, z - 0.12, mk('rood' if c_ % 2 else 'groen'), naam='sleutellabel')
    # klok zonder cijfers
    cyl(0.2, 0.05, 1.5, KAMER_D - 0.04, 2.05, mk('donkergoud', metal=0.7, rough=0.35), rx=90, v=28, naam='klok')
    cyl(0.17, 0.055, 1.5, KAMER_D - 0.045, 2.05, mk('creme'), rx=90, v=28)
    for a in range(0, 360, 30):
        h = math.radians(a); box(0.012, 0.02, 0.03, 1.5 + math.cos(h)*0.14, KAMER_D - 0.075, 2.05 + math.sin(h)*0.14, mk('zwart'), ry=-a + 90)
    box(0.015, 0.02, 0.11, 1.5, KAMER_D - 0.08, 2.09, mk('zwart')); box(0.08, 0.02, 0.015, 1.53, KAMER_D - 0.08, 2.05, mk('zwart'))
    # bankje links, kapstok rechts, deurmat bij de ingang
    bx, by = -2.6, 3.3
    with groep('vg:lobby.bankje'):
        box(1.4, 0.45, 0.06, bx, by, 0.45, mk('hout', rough=0.4), naam='bankje')
        box(1.4, 0.06, 0.45, bx, by + 0.21, 0.72, mk('hout', rough=0.4))
        for s in (-1, 1):
            box(0.06, 0.45, 0.45, bx + s*0.66, by, 0.225, mk('donkerhout'))
            box(0.06, 0.45, 0.06, bx + s*0.66, by, 0.62, mk('donkerhout'))
        box(0.5, 0.35, 0.06, bx - 0.3, by, 0.5, mk('donkergroen', rough=0.8), naam='kussen')
    with groep('vg:lobby.bagagekar'): _bagagekar(2.0, 3.1)
    kx, ky = 3.3, 4.4
    cyl(0.2, 0.03, kx, ky, 0.015, mk('donkerhout'))
    cyl(0.03, 1.8, kx, ky, 0.9, mk('donkerhout'), naam='kapstok')
    for a in range(4):
        h = math.radians(a*90 + 20)
        cyl(0.015, 0.25, kx + math.cos(h)*0.08, ky + math.sin(h)*0.08, 1.7, mk('donkergoud', metal=0.7), rx=math.sin(h)*50, ry=-math.cos(h)*50)
    box(0.36, 0.14, 0.6, kx + 0.02, ky - 0.12, 1.35, M('jas', '#3f4f22', rough=0.9), rz=10, naam='jas')
    bol(0.13, kx - 0.08, ky + 0.06, 1.88, M('hoed', '#3e2412', rough=0.8), s=(1, 1, 0.55), naam='hoed')
    cyl(0.2, 0.015, kx - 0.08, ky + 0.06, 1.83, M('hoed', '#3e2412', rough=0.8), v=20)
    box(0.25, 0.1, 0.5, kx + 0.12, ky + 0.12, 1.3, M('sjaal', '#8a2b1e', rough=0.9), rz=-20)
    box(1.0, 0.65, 0.02, 3.2, 1.5, 0.03, M('deurmat', '#8a6a3a', rough=1.0), naam='deurmat')
    box(0.85, 0.5, 0.022, 3.2, 1.5, 0.031, M('deurmat2', '#6a4a24', rough=1.0))
    # leestafel met kranten naast het bankje, schilderij erboven
    cyl(0.28, 0.04, -1.45, 3.35, 0.5, mk('hout', rough=0.4), v=20, naam='leestafel')
    cyl(0.03, 0.48, -1.45, 3.35, 0.24, mk('donkerhout')); cyl(0.18, 0.03, -1.45, 3.35, 0.015, mk('donkerhout'), v=16)
    for k in range(3): box(0.3, 0.22, 0.01, -1.45 + (k - 1)*0.04, 3.33 + k*0.02, 0.525 + k*0.01, mk('papier' if k % 2 else 'creme'), rz=(k - 1)*12, naam='krant')
    schilderij(-2.0, KAMER_D - 0.03, 1.8, 1.0, 0.6)
    plant(-1.6, 4.55, s=1.1); plant(1.6, 4.55, s=1.1)

def k_bibliotheek():
    for i, x in enumerate((-1.75, -0.5)):
        o, zs = plank_kast(x, 4.75, 1.25, 2.4, d=0.4, planken=6, kleur='donkerhout')
        for z in zs[:]: boeken(x - 0.57, x + 0.57, 4.72, z + 0.02, h=0.3, seed=i*5 + int(z*10))
    # vitrine met de vier opvallende boeken
    vx = 0.85
    box(1.3, 0.5, 0.9, vx, 4.6, 0.45, mk('donkerhout'), naam='boekvitrine')
    box(1.4, 0.58, 0.05, vx, 4.6, 0.92, mk('hout', rough=0.4))
    for i in range(3): box(0.36, 0.02, 0.7, vx - 0.42 + i*0.42, 4.345, 0.45, mk('hout'))
    for i, (kl, nm) in enumerate([('#2f4a22', 'besluitenboek'), ('#7a3a1c', 'handboek'), ('#a47b2c', 'ervaringenboek'), ('#4a2a14', 'personeelsboek')]):
        x = vx - 0.45 + i*0.3
        box(0.2, 0.2, 0.04, x, 4.58, 0.96, mk('goud', metal=0.8, rough=0.3))
        box(0.03, 0.18, 0.22, x, 4.64, 1.06, mk('donkerhout'), rx=-20)
        _boekje(x, 4.55, 0.98, 0.24, 0.34, 0.07, kl, naam=nm)
    box(1.3, 0.05, 0.05, vx, 4.95, 1.6, mk('donkergoud', metal=0.7))
    for i in range(4): cyl(0.05, 0.08, vx - 0.45 + i*0.3, 4.9, 1.55, mk('goud', metal=0.6, rough=0.35), r2=0.07, naam='boeklampje')
    lamp('L_vitrine', 'AREA', 25, (vx, 4.3, 1.5), kleur='#ffd08a', size=1.2, rot=(0, 0, 0))
    with groep('vg:bibliotheek.reuzenboek'): _reuzenboek(0.0, 3.35)
    # archiefkast met laden
    ax = 2.5
    box(1.1, 0.6, 1.5, ax, 4.6, 0.75, mk('hout'), naam='archiefkast')
    for r in range(4):
        for c_ in range(2):
            box(0.48, 0.02, 0.3, ax - 0.26 + c_*0.52, 4.29, 0.25 + r*0.35, mk('lichthout'))
            box(0.1, 0.03, 0.03, ax - 0.26 + c_*0.52, 4.27, 0.3 + r*0.35, mk('goud', metal=0.8, rough=0.3))
            box(0.12, 0.025, 0.06, ax - 0.26 + c_*0.52, 4.275, 0.2 + r*0.35, mk('creme'))
    box(1.15, 0.65, 0.05, ax, 4.6, 1.52, mk('donkerhout'))
    # leesfauteuil en staande lamp
    fx, fy = -3.15, 4.4
    with groep('vg:bibliotheek.fauteuil'):
        box(0.8, 0.7, 0.35, fx, fy, 0.3, mk('donkergroen', rough=0.6), naam='fauteuil')
        box(0.8, 0.2, 0.8, fx, fy + 0.3, 0.7, mk('donkergroen', rough=0.6))
        for s in (-1, 1): box(0.16, 0.7, 0.55, fx + s*0.42, fy, 0.4, mk('donkergroen', rough=0.6))
    lx, ly = -2.55, 4.15
    cyl(0.15, 0.03, lx, ly, 0.015, mk('donkergoud', metal=0.8))
    cyl(0.015, 1.4, lx, ly, 0.7, mk('donkergoud', metal=0.8))
    cyl(0.25, 0.32, lx, ly, 1.5, M('lampkap', '#f0d9a8', emit=1.5), r2=0.15)
    lamp('L_leeslamp', 'POINT', 60, (lx, ly - 0.1, 1.35), kleur='#ffc070')

def k_onderhoud():
    sx, sy = -1.8, 4.5
    box(0.8, 0.8, 2.0, sx, sy, 1.0, mk('zwart', metal=0.4, rough=0.5), naam='serverkast')
    for i in range(7):
        box(0.7, 0.02, 0.18, sx, sy - 0.41, 0.3 + i*0.24, mk('grijs', metal=0.5))
        for j in range(4):
            box(0.03, 0.02, 0.03, sx - 0.25 + j*0.07, sy - 0.425, 0.3 + i*0.24,
                M('led_' + str((i + j) % 3), ['#9adf6a', '#ffb347', '#9adf6a'][(i + j) % 3], emit=5))
    km = mk('koper', metal=0.9, rough=0.3)
    cyl(0.07, 3.6, 0.6, 4.8, 1.9, km, ry=90, naam='leiding')
    cyl(0.07, 1.9, -1.0, 4.8, 0.95, km); cyl(0.07, 1.9, 2.2, 4.8, 0.95, km)
    for x in (-1.0, 2.2): bol(0.1, x, 4.8, 1.9, km)
    cyl(0.18, 0.08, 1.72, 4.7, 1.9, mk('rood', metal=0.3), rx=90, v=24, naam='afsluiter'); cyl(0.11, 0.09, 1.72, 4.7, 1.9, mk('zwart'), rx=90, v=20)
    with groep('vg:onderhoud.ketel'): _ketel(0.6, 4.1)
    box(1.4, 0.6, 0.06, 2.6, 4.4, 0.8, mk('hout'), naam='werkbank')
    for s in (-1, 1): box(0.06, 0.55, 0.78, 2.6 + s*0.62, 4.4, 0.39, mk('donkerhout'))
    box(0.6, 0.3, 0.25, 2.6, 4.4, 0.95, mk('rood', metal=0.4, rough=0.4), naam='gereedschapskist')
    box(0.3, 0.06, 0.04, 2.6, 4.4, 1.1, mk('zwart'))
    for i in range(5): box(0.03, 0.02, 0.22, 2.1 + i*0.22, 4.97, 1.5, mk('rvs', metal=0.9), naam='gereedschap')
    box(1.3, 0.03, 0.6, 2.6, 4.98, 1.5, M('gaatjesbord', '#8a6a3a', rough=0.9))

def k_keuken():
    with groep('vg:keuken.rookkast'): _rookkast(-0.95, 4.45)
    # vriezer (kist) links achter
    box(1.0, 0.62, 0.85, -3.05, 4.55, 0.425, mk('creme', rough=0.4), naam='vriezer')
    box(1.02, 0.64, 0.06, -3.05, 4.55, 0.88, mk('rvs', metal=0.7, rough=0.3))
    box(0.3, 0.04, 0.05, -3.05, 4.22, 0.8, mk('grijs', metal=0.6))
    box(0.04, 0.02, 0.04, -2.7, 4.235, 0.7, M('lampje', '#ffb347', emit=4))
    # RVS werkbank met snijplank, messen en labelprinter
    rm = mk('rvs', metal=0.9, rough=0.25)
    box(1.7, 0.7, 0.05, 1.25, 4.45, 0.85, rm, naam='werkbank')
    for s in (-1, 1): box(0.05, 0.6, 0.85, 1.25 + s*0.8, 4.45, 0.42, rm)
    box(1.6, 0.6, 0.03, 1.25, 4.45, 0.2, rm)
    box(0.55, 0.38, 0.05, 1.0, 4.4, 0.9, mk('lichthout', rough=0.6), naam='snijplank')
    box(0.25, 0.03, 0.02, 1.05, 4.32, 0.93, mk('rvs', metal=0.9), rz=15)
    box(0.8, 0.03, 0.05, 1.1, 4.97, 1.35, mk('zwart'), naam='messenstrip')
    for i in range(5):
        box(0.04, 0.02, 0.22 + (i % 2)*0.06, 0.8 + i*0.14, 4.94, 1.2, mk('rvs', metal=0.9, rough=0.2), naam='mes')
        box(0.035, 0.025, 0.09, 0.8 + i*0.14, 4.94, 1.38, mk('donkerhout'))
    box(0.3, 0.32, 0.22, 1.75, 4.45, 0.985, mk('grijs'), naam='labelprinter')
    box(0.14, 0.06, 0.01, 1.75, 4.27, 0.93, mk('papier'))
    cyl(0.07, 0.2, 1.75, 4.48, 1.1, mk('papier'), ry=90)
    # koelcel rechts, thermometer ernaast
    box(1.2, 0.3, 2.2, 3.05, 4.85, 1.1, rm, naam='koelcel')
    box(0.06, 0.08, 0.6, 2.6, 4.68, 1.1, mk('zwart'))
    for z in (0.3, 1.9): box(0.15, 0.06, 0.2, 3.55, 4.68, z, mk('grijs', metal=0.7))
    cyl(0.13, 0.04, 2.3, 4.96, 1.55, mk('rvs', metal=0.9, rough=0.3), rx=90, v=24, naam='thermometer')
    cyl(0.11, 0.045, 2.3, 4.955, 1.55, mk('creme'), rx=90, v=24)
    for a in range(200, 341, 35): box(0.04, 0.02, 0.03, 2.3 + math.cos(math.radians(a))*0.07, 4.93, 1.55 - math.sin(math.radians(a))*0.07, mk(['groen', 'lichtgroen', 'goud', 'donkergoud', 'rood'][(a - 200)//35]))
    box(0.01, 0.02, 0.09, 2.3, 4.925, 1.58, mk('zwart'), ry=-30)

def k_bestellen():
    # rek met gaten: wat op is, is weg
    o, zs = plank_kast(-1.15, 4.72, 2.2, 1.9, d=0.4, planken=4, kleur='hout')
    kl = ['#6e7f3a', '#c78a2a', '#a47b2c', '#efe6cf']
    for r, z in enumerate(zs):
        for i in range(8):
            if (i*3 + r*5) % 7 in (2, 5): continue          # gat in het rek
            x = -1.15 - 0.95 + i*0.27
            if r % 2: pot(x, 4.7, z + 0.02, kleur=kl[(i + r) % 4])
            else: blik(x, 4.7, z + 0.02, kleur=kl[(i + r) % 4], h=0.16)
    # leveranciersmappen op een wandplank, grote telefoon eronder
    box(1.5, 0.32, 0.05, 1.15, 4.82, 1.68, mk('hout'), naam='mappenplank')
    for i in range(9):
        kl2 = ['#52632c', '#a47b2c', '#7a3a1c', '#2f3a1a', '#93a564', '#4a2a14', '#d3ae62', '#6a2a1a', '#52632c'][i]
        box(0.13, 0.28, 0.4, 0.54 + i*0.15, 4.8, 1.9, M('ordner_' + kl2, kl2, rough=0.7), naam='leveranciersmap')
        cyl(0.03, 0.005, 0.54 + i*0.15, 4.655, 1.82, mk('creme'), rx=90, v=12)
    with groep('vg:bestellen.telefoon'): _reuzentelefoon(1.15, 4.1)
    # stalen: dozen met potjes en blikjes
    for (x, y, z, s_) in [(2.8, 4.45, 0, 0.5), (3.3, 4.5, 0, 0.42), (2.95, 4.45, 0.4, 0.4)]:
        doos(x, y, z, s=s_)
    for i in range(3): pot(2.65 + i*0.12, 4.2, 0.4, kleur=['#c78a2a', '#6e7f3a', '#a47b2c'][i])
    blik(3.15, 4.25, 0.336, kleur='#a47b2c'); blik(3.3, 4.27, 0.336, kleur='#6e7f3a')

def k_cijfers():
    # bord met staafjes (geen cijfers)
    box(1.4, 0.04, 0.95, -1.75, KAMER_D - 0.04, 1.75, mk('donkerhout'), naam='staafjesbord')
    box(1.3, 0.045, 0.85, -1.75, KAMER_D - 0.045, 1.75, mk('creme'))
    for i, h in enumerate([0.25, 0.4, 0.33, 0.52, 0.47, 0.64]):
        box(0.13, 0.05, h, -2.25 + i*0.2, KAMER_D - 0.05, 1.4 + h/2, mk('groen' if i < 5 else 'goud'), naam='staafje')
    box(1.2, 0.05, 0.015, -1.75, KAMER_D - 0.05, 1.39, mk('donkerhout'))
    voor = set(_coll[0].objects)
    # lage kast met kassa, rekenmachine met papierrol en kasboeken
    box(2.2, 0.6, 0.85, 0.5, 4.45, 0.425, mk('hout'), naam='cijferkast')
    box(2.3, 0.68, 0.05, 0.5, 4.45, 0.875, mk('donkerhout', rough=0.4))
    kx, ky = 1.2, 4.45
    box(0.45, 0.4, 0.3, kx, ky, 1.05, mk('goud', metal=0.8, rough=0.3), naam='kassa')
    box(0.45, 0.2, 0.18, kx, ky + 0.1, 1.29, mk('goud', metal=0.8, rough=0.3), rx=-20)
    box(0.47, 0.3, 0.08, kx, ky - 0.08, 0.94, mk('donkergoud', metal=0.7, rough=0.3), naam='kassalade')
    for i in range(4):
        for j in range(3): cyl(0.025, 0.03, kx - 0.12 + i*0.08, ky - 0.15 + j*0.06, 1.22, mk('creme'))
    cyl(0.03, 0.12, kx + 0.27, ky, 1.12, mk('donkergoud', metal=0.8), ry=90)
    bol(0.04, kx + 0.34, ky, 1.12, mk('zwart'))
    rx_ = 0.25
    box(0.32, 0.4, 0.08, rx_, 4.35, 0.94, mk('grijs'), rx=8, naam='rekenmachine')
    for i in range(4):
        for j in range(4): box(0.05, 0.05, 0.02, rx_ - 0.1 + j*0.07, 4.25 + i*0.06, 0.985, mk('creme'), rx=8)
    cyl(0.05, 0.22, rx_, 4.56, 1.03, mk('papier'), ry=90, naam='papierrol')
    box(0.12, 0.25, 0.005, rx_, 4.55, 1.13, mk('papier'), rx=-70)
    for i, kl in enumerate(['#7a3a1c', '#2f3a1a', '#4a2a14', '#a47b2c']):
        _boekje(-0.45 + i*0.09, 4.55, 0.9, 0.08, 0.3, 0.24, kl, naam='kasboek')
    _schuif(voor, 1.95)
    with groep('vg:cijfers.kluis'): _reuzenkluis(0.35, 4.5)
    plant(-2.4, 4.55)

def k_beeld():
    # bewerktafel met groot scherm
    tx = -0.4
    box(2.0, 0.8, 0.06, tx, 4.4, 0.75, mk('hout', rough=0.4), naam='bewerktafel')
    for s in (-1, 1): box(0.06, 0.7, 0.72, tx + s*0.95, 4.4, 0.36, mk('donkerhout'))
    _reuzenfoto(tx, 1.62, 2.6, 1.5)
    box(0.4, 0.15, 0.02, tx, 4.25, 0.79, mk('grijs'), naam='toetsenbord')
    box(0.25, 0.18, 0.01, tx + 0.45, 4.25, 0.785, mk('zwart'), naam='tekentablet')
    # cameratas op de tafel en statief met camera
    box(0.42, 0.26, 0.26, tx + 0.75, 4.45, 0.91, mk('leer', rough=0.5), naam='cameratas')
    box(0.43, 0.27, 0.06, tx + 0.75, 4.45, 1.02, M('tasklep', '#5a2a14', rough=0.5))
    cyl(0.012, 0.5, tx + 0.75, 4.45, 1.15, M('tasband', '#3e2412', rough=0.6), ry=90)
    cx, cy = 1.75, 4.25
    for a in (90, 210, 330):
        h = math.radians(a); box(0.03, 0.03, 1.1, cx + math.cos(h)*0.2, cy + math.sin(h)*0.2, 0.52, mk('zwart'), rx=math.sin(h)*-14, ry=math.cos(h)*14, naam='statief')
    box(0.25, 0.14, 0.17, cx, cy, 1.12, mk('zwart'))
    cyl(0.06, 0.15, cx, cy - 0.12, 1.12, mk('grijs', metal=0.5), rx=90)
    # plant en een lage kast met lenzen
    plant(-2.4, 4.55)
    box(0.9, 0.45, 0.7, 2.85, 4.65, 0.35, mk('donkerhout'), naam='lenzenkast')
    box(0.95, 0.5, 0.04, 2.85, 4.65, 0.72, mk('hout', rough=0.4))
    for i in range(4):
        cyl(0.05 + (i % 2)*0.015, 0.1 + i*0.03, 2.5 + i*0.22, 4.62, 0.74 + (0.1 + i*0.03)/2, mk('zwart', rough=0.3), v=16, naam='lens')
        cyl(0.045, 0.012, 2.5 + i*0.22, 4.62, 0.74 + 0.1 + i*0.03, mk('grijs', metal=0.6), v=16)
    # moodboard rechts op de achterwand
    box(1.2, 0.03, 0.8, 2.75, KAMER_D - 0.03, 1.7, mk('creme'), naam='moodboard')
    box(1.26, 0.025, 0.86, 2.75, KAMER_D - 0.02, 1.7, mk('donkerhout'))
    kl = ['#c8703a', '#52632c', '#d3ae62', '#7a3a1c', '#93a564', '#a47b2c', '#3e2412']
    for i in range(7):
        box(0.28 + (i % 2)*0.06, 0.01, 0.22 + (i % 3)*0.04, 2.3 + (i % 4)*0.29, KAMER_D - 0.05, 1.88 - (i // 4)*0.33, M('foto_' + kl[i], kl[i], emit=0.12), ry=(i*5) % 7 - 3, naam='moodfoto')

def k_studio():
    # fotostudio: opnametafel met achterdoek, twee lampen en een grote camera op statief
    gd = mk('goud', metal=0.75, rough=0.3); zw = mk('zwart', rough=0.4); wit = M('achterdoek', '#efe6cf', rough=0.9)
    box(2.7, 0.05, 1.5, 0, 4.75, 1.4, wit, naam='achterdoek'); cyl(0.05, 2.9, 0, 4.75, 2.16, gd, ry=90)
    box(2.7, 1.1, 0.05, 0, 4.2, 0.64, wit, naam='opnametafel'); box(2.5, 0.95, 0.62, 0, 4.2, 0.31, mk('hout'))
    cyl(0.3, 0.09, 0, 4.2, 0.71, mk('hout'), v=32); cyl(0.17, 0.62, 0, 4.2, 1.06, M('blik_groot', '#6e7f3a', rough=0.3, metal=0.4), v=32, naam='product')
    cyl(0.172, 0.26, 0, 4.2, 1.06, gd, v=32); cyl(0.15, 0.04, 0, 4.2, 1.39, mk('rvs', metal=0.8), v=32)
    for s, nm in ((-1, 'lamp_l'), (1, 'lamp_r')):
        with groep('vg:studio.' + nm):
            o = leeg('softbox', (s*1.75, 3.9, 1.75)); o.rotation_euler = _rad(20, 0, s*-38)
            box(0.8, 0.3, 0.8, 0, 0.1, 0, zw, parent=o); box(0.72, 0.04, 0.72, 0, -0.07, 0, M('softbox', '#fff0cc', emit=2.6), parent=o, naam='softbox')
            cyl(0.025, 1.6, s*1.75, 4.0, 0.8, zw, naam='lampstatief')
            for a in (0, 120, 240): box(0.4, 0.03, 0.03, s*1.75 + math.cos(math.radians(a))*0.18, 4.0 + math.sin(math.radians(a))*0.18, 0.04, zw, rz=a)
    cx, cy = 0.45, 3.05
    with groep('vg:studio.camera'):
        for a in (90, 210, 330):
            h = math.radians(a); box(0.05, 0.05, 1.0, cx + math.cos(h)*0.22, cy + math.sin(h)*0.22, 0.48, mk('donkerhout'), rx=math.sin(h)*-16, ry=math.cos(h)*16, naam='statief')
        c = leeg('camera', (cx, cy, 1.2)); c.rotation_euler[2] = math.radians(8)
        box(0.62, 0.34, 0.44, 0, 0, 0, zw, parent=c, naam='camera'); box(0.64, 0.36, 0.08, 0, 0, 0.12, mk('leer'), parent=c); box(0.24, 0.22, 0.14, 0, 0, 0.28, zw, parent=c)
        cyl(0.16, 0.34, 0, 0.28, 0, gd, rx=90, v=28, parent=c); box(0.36, 0.02, 0.26, 0, -0.18, -0.02, M('schermpje', '#9ab07a', emit=0.8), parent=c); cyl(0.05, 0.05, 0.22, 0, 0.25, mk('rood'), parent=c)
    # plank met bronfoto's rechts aan de muur (lijstjes zonder tekst)
    box(1.3, 0.22, 0.04, 2.75, 4.86, 1.45, mk('hout'), naam='bronplank')
    for i, k_ in enumerate(('#6e7f3a', '#c78a2a', '#7a3a1c')):
        box(0.32, 0.03, 0.42, 2.33 + i*0.42, 4.86, 1.69, gd, rx=-6, naam='bronfoto'); box(0.25, 0.035, 0.35, 2.33 + i*0.42, 4.855, 1.69, mk('creme'), rx=-6)
        box(0.1, 0.04, 0.2, 2.33 + i*0.42, 4.85, 1.67, M('bron_' + k_, k_, rough=0.4), rx=-6)

def k_klant():
    with groep('vg:klant.offertetafel'):
        box(2.6, 1.0, 0.06, 0, 4.1, 0.72, mk('hout', rough=0.4), naam='offertetafel')
        for sx in (-1.2, 1.2):
            for sy in (-0.4, 0.4): box(0.08, 0.08, 0.7, sx, 4.1 + sy, 0.35, mk('donkerhout'))
        box(2.2, 0.45, 0.01, 0, 4.1, 0.755, mk('creme'))
        for i in range(3):                       # menukaarten (blanco, gevouwen)
            box(0.18, 0.02, 0.25, -1.1 + i*0.2, 3.75, 0.87, mk('papier'), rx=-12, naam='menukaart')
            box(0.16, 0.022, 0.03, -1.1 + i*0.2, 3.748, 0.93, mk('goud', metal=0.7), rx=-12)
        for k in range(5):                       # conceptmappen
            box(0.28, 0.36, 0.03, -1.0, 4.25, 0.77 + k*0.032, mk(['groen', 'creme', 'donkergoud', 'lichtgroen', 'creme'][k]), rz=(k*7) % 9 - 4, naam='conceptmap')
        _telefoon(1.08, 4.2, 0.75, rz=-15)
        _cloche(0.05, 4.15, 0.755, s=0.95)
    # postbak "uit" op een kastje, planbord aan de muur
    box(0.9, 0.5, 0.85, 2.5, 4.6, 0.425, mk('hout'), naam='uitkastje')
    box(0.95, 0.55, 0.04, 2.5, 4.6, 0.87, mk('donkerhout', rough=0.4))
    _postbak(2.5, 4.55, 0.89, kleur='hout', vol=2, naam='postbak_uit')
    box(0.12, 0.02, 0.06, 2.5, 4.38, 0.95, mk('lichtgroen'), naam='uit_label')
    box(1.8, 0.04, 1.0, 0, 4.97, 1.75, mk('creme'), naam='planbord')
    box(1.86, 0.03, 1.06, 0, 4.98, 1.75, mk('donkerhout'))
    for r in range(4):
        box(1.7, 0.045, 0.01, 0, 4.95, 1.4 + r*0.22, mk('grijs'))
        for c in range(3):
            if (r + c) % 2: box(0.3, 0.05, 0.12, -0.5 + c*0.5, 4.94, 1.51 + r*0.22, mk(['goud', 'lichtgroen', 'creme'][c]))
    plant(-2.8, 4.6)

def k_ideeen():
    _krijtbord(-1.45, KAMER_D - 0.04, 1.7, b=1.4, h=0.95)
    _prikbord(1.45, KAMER_D - 0.03, 1.72, b=1.1, h=0.8, kaartjes=8)
    # hopplanten aan touwtjes
    for hx in (-2.55, 2.75):
        cyl(0.2, 0.35, hx, 4.6, 0.175, mk('creme', rough=0.6), r2=0.15, naam='hoppot')
        for t in range(3):
            tx = hx - 0.15 + t*0.15
            cyl(0.006, 2.1, tx, 4.75, 1.4, M('touw', '#c9a46a', rough=1.0), ry=(t - 1)*4)
            for k in range(9):
                bol(0.07 - (k % 3)*0.01, tx + ((k % 2)*2 - 1)*0.04, 4.72, 0.45 + k*0.21, mk('blad', rough=0.8), s=(1.2, 0.6, 1.0), naam='hopblad')
                if k % 3 == 1: bol(0.04, tx + ((k % 2)*2 - 1)*0.07, 4.66, 0.4 + k*0.21, M('hop', '#93a564', rough=0.7), s=(0.8, 0.8, 1.2), naam='hopbel')
    # lage kast met receptenboeken en cadeaudozen
    box(1.8, 0.5, 0.8, 0, 4.6, 0.4, mk('donkerhout'), naam='receptenkast')
    box(1.85, 0.55, 0.04, 0, 4.6, 0.82, mk('hout', rough=0.4))
    for i, kl in enumerate(['#7a3a1c', '#52632c', '#a47b2c', '#4a2a14', '#93a564', '#6a2a1a']):
        _boekje(-0.82 + i*0.075, 4.6, 0.84, 0.07, 0.28 + (i % 2)*0.04, 0.22, kl, naam='receptenboek')
    _boekje(-0.22, 4.55, 0.84, 0.2, 0.04, 0.24, '#7a3a1c', staand=False, naam='receptenboek_open')
    for (x, z, s_, kl) in [(0.72, 0.84, 0.22, '#52632c'), (0.86, 1.02, 0.15, '#d3ae62')]:
        box(s_, s_, s_*0.8, x, 4.58, z + s_*0.4, M('cadeau_' + kl, kl, rough=0.6), naam='cadeaudoos')
        box(s_*0.15, s_ + 0.005, s_*0.8 + 0.005, x, 4.58, z + s_*0.4, mk('goud', metal=0.6, rough=0.4))
        box(s_ + 0.005, s_*0.15, s_*0.8 + 0.005, x, 4.58, z + s_*0.4, mk('goud', metal=0.6, rough=0.4))
        bol(0.035, x, 4.58, z + s_*0.8 + 0.02, mk('goud', metal=0.6, rough=0.4), s=(1.4, 0.8, 0.8))
    with groep('vg:ideeen.gloeilamp'): _gloeilamp(0.15, 3.95)
    # verrekijker op statief bij het raam
    vx, vy = -3.5, 4.25
    for a in (60, 180, 300):
        h = math.radians(a); box(0.025, 0.025, 1.05, vx + math.cos(h)*0.16, vy + math.sin(h)*0.16, 0.5, mk('donkerhout'), rx=math.sin(h)*-12, ry=math.cos(h)*12)
    cyl(0.045, 0.45, vx, vy, 1.08, mk('goud', metal=0.85, rough=0.25), rz=60, ry=80, naam='verrekijker')
    cyl(0.06, 0.08, vx - 0.17, vy - 0.1, 1.12, mk('goud', metal=0.85, rough=0.25), rz=60, ry=80)

def k_etalage():
    o, zs = plank_kast(-0.6, 4.75, 3.0, 1.9, d=0.4, planken=4)
    kl = ['#6e7f3a', '#c78a2a', '#efe6cf', '#a47b2c']
    for r, z in enumerate(zs):
        for i in range(12):
            x = -0.6 - 1.35 + i*0.245
            if r % 2 == 0: blik(x, 4.72, z + 0.02, kleur=kl[(i//3) % 4], h=0.14)
            else: pot(x, 4.72, z + 0.02, kleur=kl[(i//3 + 1) % 4])
            if i % 3 == 0: box(0.18, 0.01, 0.06, x + 0.1, 4.53, z + 0.0, mk('creme'), rx=-20, naam='schapkaartje')
    _luifel(-0.6, 3.5)
    _krijtbord(2.3, 4.96, 1.75, b=1.2, h=0.9)
    box(1.2, 0.6, 0.85, 2.3, 4.5, 0.425, mk('hout'), naam='toonbankje')
    kx, ky = 2.0, 4.45
    box(0.45, 0.4, 0.3, kx, ky, 1.0, mk('goud', metal=0.8, rough=0.3), naam='kassa')
    box(0.45, 0.2, 0.18, kx, ky + 0.1, 1.24, mk('goud', metal=0.8, rough=0.3), rx=-20)
    for i in range(4):
        for j in range(3): cyl(0.025, 0.03, kx - 0.12 + i*0.08, ky - 0.15 + j*0.06, 1.17, mk('creme'))
    # rekje met schapkaartjes (blanco)
    box(0.3, 0.2, 0.25, 2.65, 4.45, 0.975, mk('donkerhout'), naam='kaartjesrek')
    for k in range(4): box(0.26, 0.01, 0.16, 2.65, 4.38 + k*0.04, 1.08, mk('creme' if k % 2 else 'papier'), rx=-15)
    plant(3.45, 4.6)

def l_etalage():
    with groep('lg:etalage.nieuwe_blikken'):
        for i in range(5): blik(-1.95 + i*0.12, 4.38, 0, kleur=['#6e7f3a', '#a47b2c'][i % 2], h=0.16)
        doos(-1.4, 4.35, 0, s=0.35)

def l_ontvangst():
    with groep('lg:ontvangst.nieuwe_kratten'):
        for i in range(2): krat(-1.15 + i*0.6, 3.55, 0)
        krat(-0.85, 3.55, 0.3)

KAMERS = [
    ('penthouse', k_penthouse), ('secretariaat', k_secretariaat), ('lobby', k_lobby), ('onderhoud', k_onderhoud),
    ('bibliotheek', k_bibliotheek), ('factuur-prijs', k_factuur), ('ontvangst', k_ontvangst),
    ('bierkenner', k_bierkenner), ('etalage', k_etalage), ('keuken', k_keuken),
    ('bestellen', k_bestellen), ('cijfers', k_cijfers), ('studio', k_studio), ('beeld', k_beeld), ('klant', k_klant), ('ideeen', k_ideeen),
    # blijven in het .blend-bestand, niet in gebruik
    ('toonbank', k_toonbank), ('kwaliteit', k_kwaliteit), ('logistiek', k_logistiek), ('vergaderzaal', k_vergaderzaal),
    ('inkoop', k_inkoop), ('makerij', k_makerij), ('catering', k_catering),
]

# tegelvloer in deze kamers
TEGELVLOER = {'onderhoud', 'makerij', 'logistiek', 'kwaliteit', 'ontvangst', 'keuken'}

KLEED_ROND = {'secretariaat', 'klant', 'ideeen', 'bibliotheek', 'bierkenner'}     # niet elke kamer hetzelfde kleed

def bouw_kamer(slug, fn):
    zet_coll('Kamer_' + slug)
    if KAMER_V2.get(slug, {}).get('bureaus', True): werkplekken(slug)
    fn()
    zet_coll('Kamer_' + slug)
    aankleding(slug)
    if slug in KLEED_ROND:
        # rond kleed, zelfde kleuren
        for r_, h_, n_, k_ in ((1.05, 0.012, 'kleedrand', '#a47b2c'), (0.95, 0.016, 'kleed', '#3f4f22'), (0.8, 0.02, 'kleedrand', '#a47b2c'), (0.76, 0.024, 'kleed', '#3f4f22')):
            cyl(r_, h_, -0.3, 1.5, 0.022 + h_/2, M(n_, k_, rough=1.0), v=48, naam='kleed')
    elif slug not in TEGELVLOER:
        # groen kleed met gouden rand in het midden
        box(3.6, 1.9, 0.012, 0, 1.45, 0.026, M('kleedrand', '#a47b2c', rough=1.0), naam='kleed_rand')
        box(3.3, 1.6, 0.014, 0, 1.45, 0.028, M('kleed', '#3f4f22', rough=1.0), naam='kleed')
        box(3.0, 1.3, 0.016, 0, 1.45, 0.029, M('kleedrand', '#a47b2c', rough=1.0), naam='kleed_lijn')
        box(2.9, 1.2, 0.018, 0, 1.45, 0.030, M('kleed', '#3f4f22', rough=1.0), naam='kleed_mid')
    if slug in TEGELVLOER:
        for i in range(16):
            for j in range(10):
                box(0.49, 0.49, 0.022, -KAMER_B/2 + 0.25 + i*0.5, 0.25 + j*0.5, 0.012,
                    M('tegel', '#3e4a26', rough=0.6) if (i + j) % 2 else M('tegel2', '#4a5a2e', rough=0.6), naam='tegel')
    if slug in KAMER_V2: lagen_v2(slug)
    else: interactief(slug)

def _alleen_laag(houden):
    # collecties buiten de render helemaal uitsluiten: veel sneller dan verbergen (geen 10.000 objecten syncen)
    for lc in bpy.context.view_layer.layer_collection.children:
        lc.exclude = lc.name not in houden

def alleen_kamer(slug):
    _alleen_laag({'Basis', 'Kamer_' + slug, 'Lagen_' + slug, 'Voorgrond_' + slug})
    for c in bpy.context.scene.collection.children:
        if c.name.startswith('Kamer_'):
            c.hide_render = c.hide_viewport = (c.name != 'Kamer_' + slug)
        if c.name.startswith('Pop_') or c.name.startswith('Interactief_'):
            c.hide_render = c.hide_viewport = True
        if c.name.startswith('Voorgrond_'):
            c.hide_render = c.hide_viewport = (c.name != 'Voorgrond_' + slug)
    b = bpy.data.collections.get('Basis')
    if b: b.hide_render = b.hide_viewport = False

# ---------- camera kamer ----------
def kamer_camera():
    zet_coll('Basis')
    # pas ortho/shift zo aan dat de hele kamer erin valt
    pts = [Vector((x, y, z)) for x in (-KAMER_B/2 - 0.2, KAMER_B/2 + 0.2) for y in (-0.15, KAMER_D + 0.15) for z in (-0.3, KAMER_H + 0.2)]
    R = cam_rot().to_matrix(); Ri = R.transposed()
    loc = [Ri @ p for p in pts]
    xs = [p.x for p in loc]; ys = [p.y for p in loc]
    w = max(xs) - min(xs); h = max(ys) - min(ys)
    ortho = max(w, h * RENDER_W / RENDER_H) * 1.04
    cx = (max(xs) + min(xs))/2; cy = (max(ys) + min(ys))/2
    doel = R @ Vector((cx, cy, 0))
    cam = maak_camera('Cam_Kamer', ortho, doel)
    bpy.context.scene['ortho_kamer'] = ortho
    return cam

def px(cam, p):
    s = bpy.context.scene
    s.render.resolution_x, s.render.resolution_y = RENDER_W, RENDER_H
    bpy.context.view_layer.update()
    v = world_to_camera_view(s, cam, Vector(p))
    return {'x': int(round(v.x * RENDER_W * UPSCALE)), 'y': int(round((1 - v.y) * RENDER_H * UPSCALE))}

def kamer_json(cam, slug=''):
    vr = cam_vooruit(); vr.z = 0; vr.normalize()
    zit = []
    for x, y in BUREAUS:
        # voeten = voor de stoel richting bureau (poppetje kijkt naar het bureau, rug naar ons)
        zit.append(px(cam, (x, STOEL_Y + DIJ, 0)))
    vloer = [px(cam, (x, y, 0)) for (x, y) in [(-1.6, 0.9), (0, 0.8), (1.6, 0.9), (-0.9, 1.9), (0.9, 1.9), (0, 2.7)]]
    naambord = px(cam, (0, KAMER_D + 0.1, KAMER_H + 0.2))
    d = {'zit': zit, 'vloer': vloer, 'naambord': naambord}
    if slug == 'penthouse':
        d['baas'] = px(cam, (0, 4.5 - DIJ, 0))      # voeten van Mathijs achter het grote bureau
        d['voorgrond'] = 'penthouse_voor.png'        # bureau dat over Mathijs heen moet
    return d

def render_kamer(slug, map_uit):
    s = bpy.context.scene
    alleen_kamer(slug)
    cam = bpy.data.objects['Cam_Kamer']; s.camera = cam
    s.render.resolution_x, s.render.resolution_y = RENDER_W, RENDER_H
    bpy.context.view_layer.update()
    s.render.resolution_percentage = 100
    s.render.film_transparent = False
    os.makedirs(map_uit, exist_ok=True)
    s.render.filepath = os.path.join(map_uit, slug + '_raw.png')
    bpy.ops.render.render(write_still=True)
    with open(os.path.join(map_uit, slug + '.json'), 'w') as f:
        json.dump(kamer_json(cam, slug), f)
    vg = bpy.data.collections.get('Voorgrond_' + slug)
    if vg:
        # alleen het voorgrond-meubel, met de rest als 'holdout' (doorzichtig maar wel schaduw/licht)
        vl = bpy.context.view_layer
        lcs = {lc.name: lc for lc in vl.layer_collection.children}
        oud = {}
        for n, lc in lcs.items():
            if n in ('Basis', 'Kamer_' + slug):
                oud[n] = lc.holdout; lc.holdout = True
        s.render.film_transparent = True
        s.render.filepath = os.path.join(map_uit, slug + '_voor_raw.png')
        bpy.ops.render.render(write_still=True)
        for n, v in oud.items(): lcs[n].holdout = v
        s.render.film_transparent = False
    return s.render.filepath

# ---------- poppetjes (v2: gezicht, meer detail, types, extra rijen) ----------
# type: personage (AI-agent, eigen naam), robot (software-agent), manager, reviewer, monteur, postbode, baas (Mathijs)
POPPEN = {
    'noor':  dict(type='personage', huid='#e8b896', haar='#9a4a24', stijl='knot', outfit='vest', item='envelop', vrouw=True),
    'bram':  dict(type='personage', huid='#e2ad88', haar='#5a3820', stijl='kort', baard=True, bril=True, outfit='vest', item='kasboek'),
    'teun':  dict(type='personage', huid='#e8b896', haar='#3a2414', stijl='pet', outfit='bretels', item='doos'),
    'bente': dict(type='personage', huid='#c98e66', haar='#16120e', stijl='krul', outfit='schort', item='bierglas', vrouw=True),
    'mats':  dict(type='personage', huid='#e2ad88', haar='#3a2414', stijl='kort', outfit='vest', item='camera'),
    'roos':  dict(type='personage', huid='#efc2a0', haar='#b04a1e', stijl='staart', outfit='schortgroen', item='blik', vrouw=True),
    'lou':   dict(type='personage', huid='#e8b896', haar='#c9c5bd', stijl='grijs', bril=True, snor=True, outfit='vest', item='boek'),
    'job':   dict(type='personage', huid='#d9a07a', haar='#6a4424', stijl='kort', baard=True, outfit='overall', item='moersleutel'),
    'tess':  dict(type='personage', huid='#e8b896', haar='#c99a4a', stijl='paard', outfit='schortgroen', item='scanner', vrouw=True),
    'niek':  dict(type='personage', huid='#e2ad88', haar='#8a5a2a', stijl='kort', outfit='vest', item='klembord'),
    'koen':  dict(type='personage', huid='#d9a07a', haar='#2a1a10', stijl='kort', baard=True, outfit='schort', item='handschoenen'),
    'isa':   dict(type='personage', huid='#efc2a0', haar='#2a1a10', stijl='knot', outfit='schortgroen', item='thermometer', vrouw=True),
    'fleur': dict(type='personage', huid='#c98e66', haar='#6a3a1a', stijl='staart', outfit='vest', item='dienblad', vrouw=True),
    'bas':   dict(type='personage', huid='#e8b896', haar='#c99a4a', stijl='kort', outfit='bretels', item='rolkar'),
    'mathijs': dict(type='baas', huid='#e8b896', haar='#5a3820', stijl='kort', baard=True, outfit='vest', item=None, kroon=True),
    # de medewerker in de winkel (mensenwerk, naast Mathijs)
    'medewerker': dict(type='mens', huid='#efc2a0', haar='#c99a4a', stijl='pet', outfit='schort', item='doos'),
    # AI van Beeld en Ideeen: nog zonder naam (Mathijs kiest)
    'gezicht-beeld':  dict(type='personage', huid='#c98e66', haar='#16120e', stijl='krul', outfit='bretels', item='camera', vrouw=True),
    'gezicht-ideeen': dict(type='personage', huid='#efc2a0', haar='#c99a4a', stijl='knot', bril=True, outfit='schortgroen', item='boek', vrouw=True),
    # robots (software-agents): drie kleuren
    'robot-koper':   dict(type='robot', metaal='#c07a3a', accent='#3e2412', item=None),
    'robot-messing': dict(type='robot', metaal='#d3ae62', accent='#52632c', item=None),
    'robot-groen':   dict(type='robot', metaal='#52632c', accent='#d3ae62', item=None),
    # managers: klembord, nette kleding
    'manager-1': dict(type='manager', huid='#e8b896', haar='#3a2414', stijl='kort', outfit='pak', pak='#2f3a1a', das='#a47b2c', item='klembord'),
    'manager-2': dict(type='manager', huid='#c98e66', haar='#16120e', stijl='knot', outfit='pak', pak='#4a2a14', das='#93a564', item='klembord', vrouw=True),
    'manager-3': dict(type='manager', huid='#efc2a0', haar='#b5893a', stijl='kort', outfit='pak', pak='#3a3a34', das='#8a2b1e', item='klembord'),
    # reviewers: bril en vergrootglas
    'reviewer-1': dict(type='reviewer', huid='#e2ad88', haar='#5a3820', stijl='kort', bril=True, outfit='vest', item='vergrootglas'),
    'reviewer-2': dict(type='reviewer', huid='#d9a07a', haar='#2a1a10', stijl='staart', bril=True, outfit='schortgroen', item='vergrootglas', vrouw=True),
    'reviewer-3': dict(type='reviewer', huid='#efc2a0', haar='#c9c5bd', stijl='grijs', bril=True, snor=True, outfit='bretels', item='vergrootglas'),
    # monteurs: overall en gereedschapskist
    'monteur-1': dict(type='monteur', huid='#e8b896', haar='#6a4424', stijl='pet', outfit='overall', overall='#6a4424', item='gereedschapskist'),
    'monteur-2': dict(type='monteur', huid='#c98e66', haar='#16120e', stijl='kort', baard=True, outfit='overall', overall='#3f4f22', item='gereedschapskist'),
    'monteur-3': dict(type='monteur', huid='#efc2a0', haar='#b04a1e', stijl='paard', outfit='overall', overall='#7a3a1c', item='gereedschapskist', vrouw=True),
    # postbodes: schoudertas met enveloppen
    'postbode-1': dict(type='postbode', huid='#e8b896', haar='#3a2414', stijl='pet', outfit='postbode', jas='#52632c', item='envelop', tas=True),
    'postbode-2': dict(type='postbode', huid='#d9a07a', haar='#2a1a10', stijl='krul', outfit='postbode', jas='#7a3a1c', item='envelop', tas=True, vrouw=True),
    'postbode-3': dict(type='postbode', huid='#efc2a0', haar='#c99a4a', stijl='kort', outfit='postbode', jas='#4a2a14', item='envelop', tas=True),
}
RIJEN = ['typen', 'lopen', 'staan', 'slapen', 'hand-op', 'vast', 'overleggen', 'stempel', 'koffie', 'bladeren']

# lichaamsmaten (meter)
VOET_Z, SCHEEN, DIJBEEN = 0.04, 0.25, DIJ
HEUP_Z = VOET_Z + SCHEEN + DIJBEEN          # 0.56
ROMP, SCHOUDER_B = 0.40, 0.17
BOVENARM, ONDERARM = 0.21, 0.2
HOOFD_R = 0.2

def _donker(h, f):
    h = h.lstrip('#'); return '#%02x%02x%02x' % tuple(min(255, int(int(h[i:i+2], 16)*f)) for i in (0, 2, 4))

def _gezicht(naam, spec, hoofd, hc, huid, haar):
    # ogen (wit + pupil), wenkbrauwen, neus, mond, blosjes
    wit = M('oogwit', '#f5f1e7', rough=0.4); pup = M('pupil', '#24160e', rough=0.3)
    brauw = M('brauw_' + naam, _donker(spec['haar'], 0.7), rough=0.8)
    ogen, pupillen = [], []
    for s in (-1, 1):
        # oogwit, pupil en een lichtpuntje; op 256 px goed te lezen
        ogen.append(bol(0.038, s*0.072, -hc*0.86, hc*1.0, wit, s=(0.95, 0.45, 1.2), parent=hoofd, naam='oogwit'))
        pupillen.append(bol(0.024, s*0.068, -hc*0.93, hc*0.98, pup, s=(0.9, 0.45, 1.2), parent=hoofd, naam='pupil'))
        ogen.append(bol(0.008, s*0.068 - 0.01, -hc*0.985, hc*1.05, M('glans', '#ffffff', emit=0.6), parent=hoofd, naam='oogwit_glans'))
        box(0.08, 0.03, 0.022, s*0.075, -hc*0.88, hc*1.27, brauw, ry=s*-10, parent=hoofd, naam='wenkbrauw')
        bol(0.034, s*0.115, -hc*0.86, hc*0.74, M('blos', '#e08a70', rough=0.8), s=(1, 0.35, 0.7), parent=hoofd, naam='blos')
    bol(0.025, 0, -hc*0.97, hc*0.84, huid, s=(0.9, 0.8, 1), parent=hoofd, naam='neus')
    mond = leeg(naam + '_mond', (0, -hc*0.93, hc*0.6), hoofd)
    mm = M('mond', '#6a2418', rough=0.6)
    box(0.055, 0.02, 0.018, 0, 0, 0, mm, parent=mond, naam='mondlijn')
    for s in (-1, 1): box(0.024, 0.02, 0.015, s*0.035, 0, 0.011, mm, ry=s*35, parent=mond, naam='mondhoek')
    box(0.03, 0.021, 0.006, 0, -0.001, -0.006, M('lip', '#c26a58', rough=0.6), parent=mond, naam='onderlip')
    return ogen, pupillen, mond

def _haar(spec, hoofd, hc, haar, haar2):
    stijl = spec['stijl']
    bol(hc*1.07, 0, hc*0.14, hc*1.36, haar, s=(1, 0.98, 0.76), parent=hoofd, naam='haar')
    box(hc*1.95, 0.12, hc*0.9, 0, hc*0.45, hc*0.95, haar, parent=hoofd, naam='haar_achter')
    if stijl not in ('pet',):
        box(hc*1.5, 0.09, hc*0.26, 0, -hc*0.78, hc*1.74, haar, rx=-25, parent=hoofd, naam='pony')
        for i in range(5):                                   # lokken voor wat textuur
            a = math.radians(-60 + i*30)
            bol(0.055, math.sin(a)*hc*0.8, -math.cos(a)*hc*0.45, hc*1.84 - abs(i - 2)*0.02, haar2 if i % 2 else haar, s=(1, 1, 0.7), parent=hoofd, naam='lok')
    for s in (-1, 1): bol(0.05, s*hc*0.92, -0.01, hc*1.18, haar, s=(0.7, 1, 1.2), parent=hoofd, naam='bakkebaard')
    if spec.get('vrouw'):
        for s in (-1, 1): bol(0.085, s*hc*0.86, 0.07, hc*0.72, haar, s=(0.6, 1.15, 1.5), parent=hoofd, naam='lang_haar')
    if stijl == 'knot':
        bol(0.1, 0, 0.1, hc*2.05, haar, parent=hoofd, naam='knot'); bol(0.05, 0.03, 0.06, hc*2.15, haar2, parent=hoofd)
    elif stijl == 'krul':
        for i in range(12):
            a = math.radians(i*30)
            bol(0.075, math.cos(a)*hc*0.9, 0.06 + math.sin(a)*hc*0.45, hc*(1.45 + 0.22*math.sin(a*2)), haar2 if i % 3 == 0 else haar, parent=hoofd, naam='krul')
        bol(0.11, 0, 0.18, hc*1.2, haar, parent=hoofd)
    elif stijl == 'staart':
        for k in range(5): bol(0.075 - k*0.008, 0, 0.2 + k*0.03, hc*1.45 - k*0.11, haar if k % 2 else haar2, parent=hoofd, naam='staart')
    elif stijl == 'paard':
        bol(0.04, 0, 0.2, hc*1.55, mk('goud', metal=0.6), parent=hoofd)
        for k in range(4): bol(0.06 - k*0.005, 0, 0.23 + k*0.015, hc*1.45 - k*0.1, haar, parent=hoofd, naam='staart')
    elif stijl == 'pet':
        pk = spec.get('petkleur', '#5a5a2a')
        bol(hc*1.08, 0, 0.02, hc*1.5, M('pet_' + pk, pk, rough=0.9), s=(1, 1.05, 0.5), parent=hoofd, naam='pet')
        box(hc*1.5, 0.16, 0.03, 0, -hc*1.0, hc*1.6, M('pet_' + pk, pk, rough=0.9), parent=hoofd, rx=18, naam='klep')
        bol(0.02, 0, -0.0, hc*2.03, M('pet_' + pk, pk, rough=0.9), parent=hoofd)
    elif stijl == 'grijs':
        for s in (-1, 1): bol(0.07, s*hc*0.9, 0.02, hc*1.15, haar, parent=hoofd)
        for o in hoofd.children:
            if o.name.startswith('pony') or o.name.startswith('lok'): o.scale.z *= 0.4
    if spec.get('baard'):
        bol(hc*0.75, 0, -hc*0.5, hc*0.5, haar, s=(1, 0.7, 0.72), parent=hoofd, naam='baard')
    if spec.get('snor'):
        box(0.11, 0.03, 0.025, 0, -hc*0.98, hc*0.72, haar, parent=hoofd, naam='snor')
    if spec.get('bril'):
        g = mk('goud', metal=0.8, rough=0.3)
        for s in (-1, 1): cyl(0.045, 0.01, s*0.07, -hc*0.98, hc*1.02, g, rx=90, v=12, parent=hoofd, naam='bril')
        box(0.04, 0.01, 0.01, 0, -hc*1.0, hc*1.05, g, parent=hoofd)
    if spec.get('kroon'):
        g = mk('goud', metal=0.85, rough=0.25)
        cyl(0.11, 0.06, 0, 0.03, hc*2.22, g, v=12, parent=hoofd, naam='kroon')
        for a in range(5):
            h = math.radians(a*72)
            cyl(0.03, 0.08, math.cos(h)*0.095, 0.03 + math.sin(h)*0.095, hc*2.22 + 0.06, g, r2=0.0, v=6, parent=hoofd)
            bol(0.014, math.cos(h)*0.1, 0.03 + math.sin(h)*0.1, hc*2.22, M('kroonsteen', '#8a2b1e', rough=0.3), parent=hoofd)

def _robot(naam, spec):
    # zelfde rig als een mens, andere vormen
    zet_coll('Pop_' + naam)
    mt = M('robot_' + spec['metaal'], spec['metaal'], metal=0.4, rough=0.4)
    ac = M('robot_acc_' + spec['accent'], spec['accent'], metal=0.3, rough=0.5)
    oog = M('robotoog', '#ffb347', emit=3.0)
    dk = mk('zwart', metal=0.4, rough=0.5)
    root = leeg(naam + '_root'); heup = leeg(naam + '_heup', (0, 0, HEUP_Z), root)
    romp = leeg(naam + '_romp', (0, 0, 0), heup)
    box(0.26, 0.18, 0.1, 0, 0, 0.0, ac, parent=romp, naam='bekken')
    box(0.32, 0.22, ROMP*0.82, 0, 0, ROMP*0.47, mt, parent=romp, naam='borst')
    box(0.2, 0.02, 0.14, 0, -0.115, ROMP*0.55, ac, parent=romp, naam='paneel')
    cyl(0.04, 0.02, -0.04, -0.125, ROMP*0.55, M('robotmeter', '#f5f1e7', emit=0.3), rx=90, v=16, parent=romp, naam='meter')
    box(0.004, 0.01, 0.03, -0.04, -0.137, ROMP*0.57, dk, parent=romp)
    for k in range(3): bol(0.013, 0.05, -0.125, ROMP*0.5 + k*0.035, oog if k == 0 else ac, parent=romp, naam='knopje')
    for sx in (-1, 1):
        for sz in (0.12, 0.7): bol(0.01, sx*0.14, -0.112, ROMP*sz, mk('goud', metal=0.8), parent=romp, naam='klinknagel')
    nek = leeg(naam + '_nek', (0, 0, ROMP), romp)
    cyl(0.05, 0.06, 0, 0, 0.03, dk, parent=nek)
    hoofd = leeg(naam + '_hoofd', (0, 0, 0.05), nek)
    hc = HOOFD_R
    box(0.34, 0.3, 0.3, 0, 0, hc*0.85, mt, parent=hoofd, naam='hoofd')
    box(0.28, 0.02, 0.2, 0, -0.15, hc*0.85, ac, parent=hoofd, naam='gezicht')
    ogen, pupillen = [], []
    for s in (-1, 1):
        ogen.append(cyl(0.04, 0.02, s*0.065, -0.165, hc*0.95, M('robotring', '#3e2412', metal=0.3), rx=90, v=16, parent=hoofd, naam='oogwit'))
        pupillen.append(cyl(0.026, 0.02, s*0.065, -0.172, hc*0.95, oog, rx=90, v=16, parent=hoofd, naam='pupil'))
        cyl(0.04, 0.05, s*0.175, 0, hc*0.85, ac, ry=90, v=16, parent=hoofd, naam='oor')
    mond = leeg(naam + '_mond', (0, -0.165, hc*0.55), hoofd)
    for k in range(4): box(0.02, 0.02, 0.035, -0.036 + k*0.024, 0, 0, dk, parent=mond, naam='rooster')
    cyl(0.01, 0.12, 0, 0, hc*0.85 + 0.21, dk, parent=hoofd, naam='antenne')
    bol(0.026, 0, 0, hc*0.85 + 0.28, oog, parent=hoofd, naam='antennebol')
    armen = {}
    for s, kant in ((-1, 'L'), (1, 'R')):
        sch = leeg(naam + '_schouder' + kant, (s*(SCHOUDER_B + 0.01), 0, ROMP*0.9), romp)
        bol(0.055, 0, 0, 0, ac, parent=sch, naam='schoudergewricht')
        cyl(0.04, BOVENARM, 0, 0, -BOVENARM/2, mt, parent=sch, naam='bovenarm')
        elb = leeg(naam + '_elleboog' + kant, (0, 0, -BOVENARM), sch)
        bol(0.045, 0, 0, 0, ac, parent=elb)
        cyl(0.038, ONDERARM, 0, 0, -ONDERARM/2, mt, parent=elb, naam='onderarm')
        hand = leeg(naam + '_hand' + kant, (0, 0, -ONDERARM), elb)
        bol(0.05, 0, 0, -0.02, ac, s=(1, 0.8, 1), parent=hand, naam='hand')
        armen[kant] = (sch, elb, hand)
    benen = {}
    for s, kant in ((-1, 'L'), (1, 'R')):
        h = leeg(naam + '_heupgew' + kant, (s*0.08, 0, 0), heup)
        cyl(0.05, DIJBEEN, 0, 0, -DIJBEEN/2, mt, parent=h, naam='dij')
        kn = leeg(naam + '_knie' + kant, (0, 0, -DIJBEEN), h)
        bol(0.05, 0, 0, 0, ac, parent=kn)
        cyl(0.048, SCHEEN, 0, 0, -SCHEEN/2, mt, parent=kn, naam='scheen')
        box(0.13, 0.22, 0.07, 0, -0.03, -SCHEEN + 0.005, ac, parent=kn, naam='schoen')
        benen[kant] = (h, kn)
    itemroot = leeg(naam + '_item', (0, 0, 0), armen['R'][2])
    p = dict(root=root, heup=heup, romp=romp, nek=nek, hoofd=hoofd, armen=armen, benen=benen, ogen=ogen,
             pupillen=pupillen, mond=mond, item=itemroot, spec=spec)
    p.update(_props(naam, armen))
    return p

def _props(naam, armen):
    # vaste spullen voor de extra rijen, standaard verborgen
    h = armen['R'][2]
    st = leeg(naam + '_prop_stempel', (0, 0, 0), h)
    cyl(0.022, 0.1, 0, -0.03, 0.02, mk('hout'), parent=st); bol(0.035, 0, -0.03, 0.08, mk('hout'), parent=st)
    box(0.09, 0.07, 0.03, 0, -0.03, -0.045, M('rubber', '#2a1f1a', rough=0.9), parent=st)
    kp = leeg(naam + '_prop_kop', (0, 0, 0), h)
    cyl(0.04, 0.085, 0, -0.05, 0.02, mk('creme', rough=0.4), parent=kp)
    cyl(0.034, 0.004, 0, -0.05, 0.064, M('koffie', '#3a2214', rough=0.15), parent=kp)
    cyl(0.025, 0.012, 0.045, -0.05, 0.02, mk('creme', rough=0.4), rx=90, parent=kp)
    bk = leeg(naam + '_prop_boek', (0, 0, 0), h)
    box(0.34, 0.02, 0.24, -0.12, -0.08, 0.02, mk('rood'), parent=bk)
    for s in (-1, 1): box(0.15, 0.025, 0.22, -0.12 + s*0.08, -0.09, 0.02, mk('papier'), ry=s*-6, parent=bk)
    blad = leeg(naam + '_prop_blad', (-0.12, -0.1, 0.02), bk)
    box(0.15, 0.006, 0.21, 0.075, 0, 0, mk('creme'), parent=blad)
    return dict(prop_stempel=st, prop_kop=kp, prop_boek=bk, prop_blad=blad)

def bouw_pop(naam, spec):
    if spec['type'] == 'robot': return _robot(naam, spec)
    zet_coll('Pop_' + naam)
    huid = M('huid_' + naam, spec['huid'], rough=0.6)
    haar = M('haar_' + naam, spec['haar'], rough=0.8)
    haar2 = M('haar2_' + naam, _donker(spec['haar'], 1.3), rough=0.8)
    shirt = M('shirt', '#efe6d4', rough=0.85)
    manchet = M('manchet', '#dccfb4', rough=0.85)
    broek = M('broek', '#5a3a22', rough=0.9)
    schoen = M('schoen', '#3a2214', rough=0.5); zool = M('zool', '#1e140c', rough=0.7)
    outfit = spec['outfit']
    vestkl = {'vest': '#3f4f22', 'schort': '#8a5a22', 'schortgroen': '#4a5a2a', 'overall': spec.get('overall', '#6a4424'),
              'bretels': '#5a3a22', 'pak': spec.get('pak', '#2f3a1a'), 'postbode': spec.get('jas', '#52632c')}[outfit]
    vest = M('outfit_' + outfit + vestkl, vestkl, rough=0.8)
    goud = mk('goud', metal=0.8, rough=0.3)
    beenmat = vest if outfit == 'overall' else broek

    root = leeg(naam + '_root')
    heup = leeg(naam + '_heup', (0, 0, HEUP_Z), root)
    romp = leeg(naam + '_romp', (0, 0, 0), heup)
    box(0.3, 0.2, 0.12, 0, 0, 0.0, beenmat, parent=romp, naam='bekken')
    box(0.31, 0.21, 0.04, 0, 0, 0.07, M('riem', '#2a1a10', rough=0.5), parent=romp, naam='riem')
    box(0.05, 0.215, 0.035, 0, 0, 0.07, goud, parent=romp, naam='gesp')
    box(0.3, 0.19, ROMP*0.75, 0, 0, ROMP*0.45, shirt, parent=romp, naam='borst')
    box(0.27, 0.17, ROMP*0.25, 0, 0, ROMP*0.88, shirt, parent=romp, naam='schouders')
    for s in (-1, 1): box(0.07, 0.03, 0.05, s*0.04, -0.09, ROMP*0.97, manchet, ry=s*25, parent=romp, naam='kraag')
    if outfit in ('vest', 'postbode'):
        for s in (-1, 1): box(0.115, 0.205, ROMP*0.72, s*0.093, -0.003, ROMP*0.42, vest, parent=romp, naam='vestpand')
        for k in range(3): bol(0.012, 0.02, -0.105, 0.1 + k*0.08, goud, parent=romp, naam='knoop')
        box(0.1, 0.01, 0.008, -0.05, -0.106, ROMP*0.3, goud, rz=-12, parent=romp, naam='horlogeketting')
        box(0.06, 0.01, 0.035, 0.07, -0.106, ROMP*0.55, M('vestzak', _donker(vestkl, 0.8)), parent=romp, naam='vestzakje')
    elif outfit in ('schort', 'schortgroen'):
        box(0.26, 0.02, ROMP*0.65, 0, -0.1, ROMP*0.38, vest, parent=romp, naam='schort')
        box(0.3, 0.02, 0.24, 0, -0.105, -0.13, vest, parent=romp)
        box(0.12, 0.022, 0.06, 0, -0.112, ROMP*0.3, M('schortzak', _donker(vestkl, 0.8)), parent=romp, naam='schortzak')
        for s in (-1, 1): box(0.025, 0.2, 0.02, s*0.1, 0, ROMP*0.78, vest, parent=romp)
    elif outfit == 'overall':
        box(0.24, 0.02, ROMP*0.45, 0, -0.1, ROMP*0.3, vest, parent=romp, naam='slab')
        box(0.1, 0.022, 0.07, 0, -0.105, ROMP*0.38, M('overallzak', _donker(vestkl, 0.75)), parent=romp)
        for s in (-1, 1):
            box(0.035, 0.205, ROMP*0.5, s*0.08, 0, ROMP*0.6, vest, parent=romp, naam='bandje')
            bol(0.015, s*0.08, -0.105, ROMP*0.5, goud, parent=romp)
    elif outfit == 'bretels':
        for s in (-1, 1): box(0.03, 0.2, ROMP*0.8, s*0.08, 0, ROMP*0.45, vest, parent=romp, naam='bretel')
    elif outfit == 'pak':
        for s in (-1, 1): box(0.13, 0.215, ROMP*0.88, s*0.088, -0.002, ROMP*0.45, vest, parent=romp, naam='colbert')
        box(0.32, 0.22, 0.12, 0, 0, 0.0, vest, parent=romp)
        box(0.045, 0.01, ROMP*0.5, 0, -0.105, ROMP*0.58, M('das_' + spec['das'], spec['das'], rough=0.6), parent=romp, naam='das')
        box(0.05, 0.012, 0.035, 0, -0.106, ROMP*0.86, M('das_' + spec['das'], spec['das'], rough=0.6), parent=romp)
        for k in range(2): bol(0.012, 0.035, -0.11, 0.08 + k*0.08, goud, parent=romp)
        box(0.05, 0.01, 0.03, -0.09, -0.11, ROMP*0.72, mk('creme'), parent=romp, naam='pochet')
    if spec.get('tas'):
        box(0.03, 0.22, ROMP*1.05, 0, 0, ROMP*0.45, M('tasband', '#3e2412', rough=0.6), ry=38, parent=romp, naam='tasband')
        tas = leeg(naam + '_tas', (-0.19, 0, 0.02), romp)
        box(0.1, 0.24, 0.2, 0, 0, 0, mk('leer', rough=0.5), parent=tas, naam='tas')
        box(0.105, 0.245, 0.08, 0, 0, 0.07, M('tasklep', '#5a2a14', rough=0.5), parent=tas)
        bol(0.012, -0.055, -0.06, 0.05, goud, parent=tas)
        for k in range(3): box(0.02, 0.15, 0.1, 0.01 + k*0.012, 0.03 - k*0.03, 0.12, mk('papier' if k % 2 else 'creme'), rx=8 - k*6, parent=tas, naam='tasenvelop')
    nek = leeg(naam + '_nek', (0, 0, ROMP), romp)
    cyl(0.055, 0.06, 0, 0, 0.02, huid, parent=nek, naam='hals')
    hoofd = leeg(naam + '_hoofd', (0, 0, 0.04), nek)
    hc = HOOFD_R
    bol(hc, 0, 0, hc, huid, s=(1, 0.95, 1.0), parent=hoofd, naam='hoofd', seg=24)
    for s in (-1, 1): bol(0.042, s*hc*0.97, 0, hc*0.95, huid, s=(0.5, 1, 1), parent=hoofd, naam='oor')
    ogen, pupillen, mond = _gezicht(naam, spec, hoofd, hc, huid, haar)
    _haar(spec, hoofd, hc, haar, haar2)
    armen = {}
    mouw = vest if outfit == 'pak' else shirt
    for s, kant in ((-1, 'L'), (1, 'R')):
        sch = leeg(naam + '_schouder' + kant, (s*SCHOUDER_B, 0, ROMP*0.9), romp)
        cyl(0.052, BOVENARM, 0, 0, -BOVENARM/2, mouw, parent=sch, naam='bovenarm')
        elb = leeg(naam + '_elleboog' + kant, (0, 0, -BOVENARM), sch)
        if outfit == 'pak':
            cyl(0.047, ONDERARM*0.85, 0, 0, -ONDERARM*0.42, vest, parent=elb, naam='onderarm')
            cyl(0.05, 0.03, 0, 0, -ONDERARM*0.86, manchet, parent=elb, naam='manchet')
        else:
            cyl(0.056, 0.05, 0, 0, -0.01, manchet, parent=elb, naam='opgerold')       # opgerolde mouw
            cyl(0.042, ONDERARM, 0, 0, -ONDERARM/2, huid, parent=elb, naam='onderarm')
        hand = leeg(naam + '_hand' + kant, (0, 0, -ONDERARM), elb)
        handmat = M('handschoen', '#1a1a18', rough=0.6) if spec['item'] == 'handschoenen' else huid
        bol(0.05 if handmat is huid else 0.065, 0, 0, -0.02, handmat, parent=hand, naam='hand')
        armen[kant] = (sch, elb, hand)
    benen = {}
    for s, kant in ((-1, 'L'), (1, 'R')):
        h = leeg(naam + '_heupgew' + kant, (s*0.08, 0, 0), heup)
        cyl(0.066, DIJBEEN, 0, 0, -DIJBEEN/2, beenmat, parent=h, naam='dij')
        kn = leeg(naam + '_knie' + kant, (0, 0, -DIJBEEN), h)
        cyl(0.061, SCHEEN, 0, 0, -SCHEEN/2, beenmat, parent=kn, naam='scheen')
        cyl(0.066, 0.04, 0, 0, -SCHEEN + 0.07, M('omslag', _donker('#5a3a22' if outfit != 'overall' else vestkl, 0.8)), parent=kn, naam='omslag')
        box(0.13, 0.21, 0.08, 0, -0.04, -SCHEEN, schoen, parent=kn, naam='schoen')
        box(0.135, 0.215, 0.025, 0, -0.04, -SCHEEN - 0.035, zool, parent=kn, naam='zool')
        benen[kant] = (h, kn)
    item = spec['item']
    itemroot = leeg(naam + '_item', (0, 0, 0), armen['R'][2])
    ip = itemroot
    if item == 'envelop':
        box(0.16, 0.02, 0.11, 0, -0.04, 0.0, mk('papier'), parent=ip)
        box(0.03, 0.025, 0.03, 0, -0.05, 0.0, mk('rood'), parent=ip)
    elif item in ('kasboek', 'boek'):
        box(0.2, 0.05, 0.26, 0, -0.05, 0.02, mk('rood' if item == 'boek' else 'donkerhout'), parent=ip)
        box(0.18, 0.052, 0.24, 0.01, -0.05, 0.02, mk('papier'), parent=ip)
    elif item == 'doos':
        box(0.3, 0.26, 0.22, 0, -0.12, 0.02, mk('karton', rough=0.9), parent=ip)
        box(0.05, 0.265, 0.225, 0, -0.12, 0.02, M('tape', '#a8794a', rough=0.6), parent=ip)
    elif item == 'bierglas':
        cyl(0.04, 0.12, 0, -0.04, 0.06, M('bierglas', '#e0a040', rough=0.1, emit=0.15), r2=0.03, parent=ip)
        cyl(0.042, 0.025, 0, -0.04, 0.13, mk('creme'), parent=ip)
    elif item == 'camera':
        box(0.16, 0.1, 0.11, 0, -0.07, 0.03, mk('zwart'), parent=ip)
        cyl(0.04, 0.07, 0, -0.14, 0.03, mk('grijs', metal=0.5), rx=90, parent=ip)
    elif item == 'blik':
        cyl(0.035, 0.12, 0, -0.04, 0.04, M('blik_#6e7f3a', '#6e7f3a', rough=0.3, metal=0.5), parent=ip)
    elif item == 'moersleutel':
        box(0.03, 0.02, 0.25, 0, -0.02, 0.1, mk('rvs', metal=0.9, rough=0.3), parent=ip)
        box(0.08, 0.02, 0.05, 0, -0.02, 0.24, mk('rvs', metal=0.9, rough=0.3), parent=ip)
    elif item == 'scanner':
        box(0.06, 0.14, 0.05, 0, -0.07, 0.03, mk('grijs'), parent=ip)
        box(0.05, 0.04, 0.1, 0, -0.01, -0.03, mk('zwart'), parent=ip)
    elif item == 'klembord':
        box(0.2, 0.02, 0.27, 0, -0.05, 0.05, mk('hout'), parent=ip)
        box(0.17, 0.022, 0.22, 0, -0.051, 0.04, mk('papier'), parent=ip)
        box(0.08, 0.025, 0.03, 0, -0.052, 0.17, goud, parent=ip)
    elif item == 'thermometer':
        box(0.06, 0.03, 0.1, 0, -0.03, 0.03, mk('zwart'), parent=ip)
        cyl(0.007, 0.2, 0, -0.03, 0.17, mk('rvs', metal=0.9), parent=ip)
    elif item == 'dienblad':
        cyl(0.2, 0.02, 0, -0.08, 0.04, mk('rvs', metal=0.85, rough=0.3), v=20, parent=ip)
        for d in (-0.08, 0.08): cyl(0.035, 0.1, d, -0.08, 0.1, M('bierglas', '#e0a040', rough=0.1, emit=0.15), parent=ip)
    elif item == 'vergrootglas':
        cyl(0.015, 0.12, 0, -0.03, 0.06, mk('donkerhout'), parent=ip)
        cyl(0.07, 0.015, 0, -0.03, 0.18, goud, rx=90, v=20, parent=ip)
        cyl(0.058, 0.017, 0, -0.03, 0.18, M('lens', '#f0e6c8', rough=0.05, emit=0.2), rx=90, v=20, parent=ip)
    elif item == 'gereedschapskist':
        box(0.32, 0.16, 0.16, 0, -0.02, -0.12, M('kist', '#8a2b1e', metal=0.4, rough=0.4), parent=ip)
        box(0.33, 0.165, 0.02, 0, -0.02, -0.05, mk('zwart', metal=0.4), parent=ip)
        box(0.12, 0.03, 0.03, 0, -0.02, -0.015, mk('zwart'), parent=ip)
        for s in (-1, 1): box(0.02, 0.03, 0.04, s*0.06, -0.02, -0.03, mk('zwart'), parent=ip)
    elif item == 'rolkar':
        rm = mk('rvs', metal=0.85, rough=0.3)
        kar = leeg(naam + '_kar', (0, 0, 0), root)
        box(0.45, 0.35, 0.03, 0.35, -0.05, 0.1, rm, parent=kar)
        for sx in (-1, 1): box(0.03, 0.35, 0.75, 0.35 + sx*0.21, -0.05, 0.45, rm, parent=kar)
        box(0.38, 0.3, 0.25, 0.35, -0.05, 0.25, mk('karton', rough=0.9), parent=kar)
        for sx in (-1, 1): cyl(0.04, 0.03, 0.35 + sx*0.17, -0.05, 0.04, mk('zwart'), ry=90, parent=kar)
    p = dict(root=root, heup=heup, romp=romp, nek=nek, hoofd=hoofd, armen=armen, benen=benen, ogen=ogen,
             pupillen=pupillen, mond=mond, item=itemroot, spec=spec)
    p.update(_props(naam, armen))
    return p

def _hesje(naam, p):
    # geel testhesje: los over de romp, eigen groep zodat het apart te renderen is
    zet_coll('Pop_' + naam)
    hm = M('hesje', '#d9b23a', rough=0.7); st = M('hesje_strook', '#f5f1e7', rough=0.4, emit=0.15)
    romp = p['romp']; dik = 0.235 if p['spec']['type'] != 'robot' else 0.25
    with groep('hesje:' + naam):
        for s in (-1, 1):
            box(0.13, dik, ROMP*0.7, s*0.085, 0, ROMP*0.47, hm, parent=romp, naam='hesje')
            box(0.13, dik + 0.004, 0.03, s*0.085, 0, ROMP*0.3, st, parent=romp, naam='hesje_strook')
            box(0.03, dik + 0.004, ROMP*0.35, s*0.11, 0, ROMP*0.62, st, parent=romp, naam='hesje_strook')
        box(0.34, dik, 0.05, 0, 0, ROMP*0.84, hm, parent=romp, naam='hesje')

class _Verberg:
    # hide_render op een leeg object werkt niet door naar de kinderen; dit wel
    def __init__(self, o): self.o = o
    def __setattr__(self, k, v):
        if k == 'o': return object.__setattr__(self, k, v)
        for c in [self.o] + list(self.o.children_recursive): setattr(c, k, v)

def V(o): return _Verberg(o)

def _r(o, x=0, y=0, z=0):
    o.rotation_euler = (math.radians(x), math.radians(y), math.radians(z))

def reset(p):
    for k in ('heup', 'romp', 'nek', 'hoofd'): _r(p[k])
    p['heup'].location = (0, 0, HEUP_Z)
    p['root'].location = (0, 0, 0)
    for kant in 'LR':
        for o in p['armen'][kant]: _r(o)
        for o in p['benen'][kant]: _r(o)
    for o in p['ogen'] + p['pupillen']: o.hide_render = False; o.scale = tuple(o['s0'])
    p['mond'].scale = (1, 1, 1)
    _r(p['item'])
    V(p['item']).hide_render = False
    for k in ('prop_stempel', 'prop_kop', 'prop_boek'): V(p[k]).hide_render = True
    _r(p['prop_blad'])
    kar = bpy.data.objects.get(p['root'].name.replace('_root', '_kar'))
    if kar: V(kar).hide_render = True

def kijk(p, richting_graden):
    # richting: 0 = naar de kijker, 180 = van de kijker af, 90 = naar rechts in beeld
    _r(p['root'], z=CAM_YAW + richting_graden)

def zit(p):
    # zittend op stoel: heup op 0.30, voeten op de vloer (oorsprong = voeten)
    p['heup'].location = (0, DIJBEEN, 0.30)
    for kant in 'LR':
        h, kn = p['benen'][kant]
        _r(h, x=-90); _r(kn, x=90)

def ogen_dicht(p):
    for o in p['ogen']: o.hide_render = True
    for o in p['pupillen']:
        s0 = o['s0']
        o.scale = (0.03, 0.01, 0.006) if p['spec']['type'] != 'robot' else (s0[0], s0[1]*0.25, s0[2])

def pose(p, rij, f):
    reset(p)
    sp = p['spec']; item = sp['item']
    aL, aR = p['armen']['L'], p['armen']['R']
    if rij == 'typen':
        kijk(p, 0 if sp.get('kroon') else 180); zit(p)
        V(p['item']).hide_render = True
        _r(p['romp'], x=8)
        hop = [0, 6, 0, -6][f]
        _r(aL[0], x=-55 - hop); _r(aL[1], x=-35)
        _r(aR[0], x=-55 + hop); _r(aR[1], x=-35)
        _r(p['hoofd'], x=8, z=[0, 2, 0, -2][f])
    elif rij == 'lopen':
        kijk(p, 90)
        sw = [26, 0, -26, 0][f]
        _r(p['benen']['L'][0], x=-sw); _r(p['benen']['R'][0], x=sw)
        _r(p['benen']['L'][1], x=[5, 25, 5, 0][f]); _r(p['benen']['R'][1], x=[5, 0, 5, 25][f])
        p['heup'].location = (0, 0, HEUP_Z - [0.01, 0.0, 0.01, 0.0][f])
        if item == 'rolkar':
            kar = bpy.data.objects.get(p['root'].name.replace('_root', '_kar')); V(kar).hide_render = False
            kar.location = (0, -0.42, 0)
            _r(aL[0], x=-55); _r(aR[0], x=-55); V(p['item']).hide_render = True
        elif item in ('doos', 'dienblad'):
            _r(aL[0], x=-45); _r(aL[1], x=-45); _r(aR[0], x=-45); _r(aR[1], x=-45)
            if item == 'dienblad': _r(p['item'], x=90)
        elif item == 'gereedschapskist':
            _r(aR[0], y=-6); _r(aL[0], x=sw*0.8)
        else:
            _r(aL[0], x=sw*0.8); _r(aR[0], x=-sw*0.8); _r(aR[1], x=-20)
    elif rij == 'staan':
        kijk(p, 20)
        adem = [0, 0.006, 0.01, 0.006][f]
        p['heup'].location = (0, 0, HEUP_Z + adem*0.3)
        _r(p['romp'], x=-1)
        if item is None:
            _r(aL[0], y=8); _r(aR[0], y=-8)
        elif item == 'rolkar':
            kar = bpy.data.objects.get(p['root'].name.replace('_root', '_kar')); V(kar).hide_render = False
            kar.location = (-0.5, 0.2, 0)
            V(p['item']).hide_render = True
            _r(aR[0], x=-25, y=-20); _r(aR[1], x=-20); _r(aL[0], y=8)
        elif item in ('doos', 'dienblad'):
            _r(aL[0], x=-45); _r(aL[1], x=-45); _r(aR[0], x=-45); _r(aR[1], x=-45)
            if item == 'dienblad': _r(p['item'], x=90)
        elif item == 'gereedschapskist':
            _r(aR[0], y=-6); _r(aL[0], y=8)
        elif item in ('bierglas', 'blik', 'camera', 'thermometer', 'vergrootglas') and f in (1, 2):
            _r(aR[0], x=-75, y=-10); _r(aR[1], x=-60); _r(aL[0], y=8)
            _r(p['hoofd'], x=-6)
        else:
            _r(aR[0], x=-40, y=-8); _r(aR[1], x=-55); _r(aL[0], y=8)
            _r(p['hoofd'], x=6 if item in ('kasboek', 'boek', 'klembord', 'envelop', 'scanner') else 0)
        _r(p['hoofd'], x=p['hoofd'].rotation_euler.x*57.3, z=[0, 3, 0, -3][f])
    elif rij == 'slapen':
        kijk(p, 15); zit(p)
        V(p['item']).hide_render = True
        _r(p['romp'], x=10)
        _r(aL[0], x=-25); _r(aL[1], x=-40); _r(aR[0], x=-25); _r(aR[1], x=-40)
        _r(p['hoofd'], x=[20, 28, 32, 26][f], y=[0, 6, 8, 4][f])
        ogen_dicht(p)
    elif rij == 'hand-op':
        kijk(p, 10)
        V(p['item']).hide_render = True
        _r(aR[0], y=-165 + [0, 6, 0, -6][f]); _r(aR[1], y=[0, -10, 0, -10][f])
        _r(aL[0], y=8)
        _r(p['hoofd'], x=-6, z=[0, 2, 0, -2][f])
        p['heup'].location = (0, 0, HEUP_Z + [0, 0.01, 0, 0.01][f])
        p['mond'].scale = (1.1, 1, 1.8)
    elif rij == 'vast':
        kijk(p, 15)
        V(p['item']).hide_render = True
        _r(aR[0], x=10, y=-140); _r(aR[1], y=[-113, -125, -113, -100][f])
        _r(aL[0], y=8)
        _r(p['hoofd'], y=[-10, -14, -10, -6][f], x=4)
        p['mond'].scale = (0.7, 1, 0.7)
    elif rij == 'overleggen':
        # praten met iemand rechts in beeld; hand beweegt mee
        kijk(p, 55)
        V(p['item']).hide_render = True
        _r(aR[0], x=[-35, -50, -40, -30][f], y=[-15, -20, -10, -15][f]); _r(aR[1], x=[-60, -75, -50, -60][f])
        _r(aL[0], y=8, x=[0, 0, -20, 0][f]); _r(aL[1], x=[0, 0, -40, 0][f])
        _r(p['hoofd'], x=[0, -5, 0, 5][f], z=[0, 3, -2, 0][f])
        p['mond'].scale = (1, 1, [1.0, 2.0, 1.4, 1.0][f])
    elif rij == 'stempel':
        # schuin van opzij aan de kast of balie: stempel omhoog en neer, goed te zien
        # naar links-voor gedraaid: de rechterhand (met stempel) is naar ons toe
        kijk(p, -60)
        V(p['item']).hide_render = True; V(p['prop_stempel']).hide_render = False
        _r(aR[0], x=[-75, -100, -55, -50][f]); _r(aR[1], x=[-40, -45, -25, -20][f])
        _r(aL[0], x=-30, y=6); _r(aL[1], x=-50)
        _r(p['romp'], x=[4, 2, 10, 10][f]); _r(p['hoofd'], x=[12, 8, 16, 16][f])
    elif rij == 'koffie':
        kijk(p, 20)
        V(p['item']).hide_render = True; V(p['prop_kop']).hide_render = False
        _r(aR[0], x=[-35, -55, -60, -40][f], y=-12); _r(aR[1], x=[-80, -120, -125, -85][f])
        _r(aL[0], y=8)
        _r(p['hoofd'], x=[0, -10, -12, 0][f])
        if f in (1, 2): ogen_dicht(p)
    elif rij == 'bladeren':
        kijk(p, 20)
        V(p['item']).hide_render = True; V(p['prop_boek']).hide_render = False
        _r(aR[0], x=-48); _r(aR[1], x=-50)
        _r(aL[0], x=-48, y=10); _r(aL[1], x=-50, y=[0, 10, 20, 0][f])
        _r(p['prop_boek'], x=10)
        _r(p['prop_blad'], z=[0, -60, -140, -175][f])
        _r(p['hoofd'], x=14, z=[0, -3, -5, 0][f])
    bpy.context.view_layer.update()

def sprite_camera():
    zet_coll('Basis')
    # zelfde meter-per-pixel als de kamer na 2x vergroten: 256 px = 128 px van de 768-render
    ortho = bpy.context.scene['ortho_kamer'] * 128 / RENDER_W
    # voeten (oorsprong) op pixel (64,122) in 128 -> anker (128,244) in 256
    fx = ANKER[0]/256 - 0.5; fy = 0.5 - ANKER[1]/256   # zelfde verhouding bij 128
    cam = maak_camera('Cam_Sprite', ortho, (0, 0, 0), shift=(-fx, -fy))
    return cam

def sprite_licht():
    zet_coll('Basis_SpriteLicht')
    lamp('S_key', 'SUN', 3.2, (0, 0, 5), kleur='#ffd9a8', rot=(50, 0, -25))
    lamp('S_fill', 'SUN', 1.0, (0, 0, 5), kleur='#ffe7c8', rot=(60, 0, 150))
    lamp('S_rim', 'SUN', 1.2, (0, 0, 5), kleur='#ffb870', rot=(-40, 0, 200))

def alleen_pop(naam):
    _alleen_laag({'Basis', 'Pop_' + naam, 'Basis_SpriteLicht'})
    for c in bpy.context.scene.collection.children:
        if c.name.startswith('Kamer_') or c.name == 'Basis':
            c.hide_render = True
        if c.name.startswith('Pop_'):
            c.hide_render = c.hide_viewport = (c.name != 'Pop_' + naam)
        if c.name == 'Basis_SpriteLicht': c.hide_render = False

_POPPEN = {}
def _hesje_objs(naam):
    return [o for o in bpy.data.objects if o.get('groep') == 'hesje:' + naam]

def render_pop(naam, map_uit, met_hesje=True):
    # schrijft <naam>_<rij>_<beeld>.png en (met_hesje) hesje_<naam>_<rij>_<beeld>.png
    s = bpy.context.scene
    alleen_pop(naam)
    cam = bpy.data.objects['Cam_Sprite']; s.camera = cam
    s.render.resolution_x = s.render.resolution_y = SPRITE_RES
    s.render.film_transparent = True
    p = _POPPEN[naam]
    hes = _hesje_objs(naam)
    popobj = [o for o in p['root'].children_recursive if o.type == 'MESH' and o not in hes]
    os.makedirs(map_uit, exist_ok=True)
    for ri, rij in enumerate(RIJEN):
        for f in range(4):
            pose(p, rij, f)
            for o in hes: o.hide_render = True
            s.render.filepath = os.path.join(map_uit, '%s_%d_%d.png' % (naam, ri, f))
            bpy.ops.render.render(write_still=True)
            if met_hesje:
                for o in hes: o.hide_render = False
                for o in popobj: o.is_holdout = True
                s.render.filepath = os.path.join(map_uit, 'hesje_%s_%d_%d.png' % (naam, ri, f))
                bpy.ops.render.render(write_still=True)
                for o in popobj: o.is_holdout = False
                for o in hes: o.hide_render = True
    reset(p)
    with open(os.path.join(map_uit, naam + '.json'), 'w') as fh:
        json.dump({'cel': 256, 'anker': list(ANKER), 'rijen': RIJEN, 'beelden': 4, 'type': p['spec']['type']}, fh)

def bouw_alles():
    # leeg beginnen
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
    for c in list(bpy.data.collections): bpy.data.collections.remove(c)
    for me in list(bpy.data.meshes): bpy.data.meshes.remove(me)
    _mats.clear(); _mesh.clear()
    scene_basis()
    bouw_schil()
    for slug, fn in KAMERS: bouw_kamer(slug, fn)
    zet_coll('Basis')
    kamer_camera()
    sprite_camera()
    sprite_licht()
    bouw_sprites()
    for naam, spec in POPPEN.items():
        p = bouw_pop(naam, spec)
        for o in p['ogen'] + p['pupillen']: o['s0'] = tuple(o.scale)
        _hesje(naam, p)
        _POPPEN[naam] = p
        reset(p)
    # sprite-licht niet in de kamers
    bpy.data.collections['Basis_SpriteLicht'].hide_render = True
    return {'objecten': len(bpy.data.objects)}

def koppel_poppen():
    # na openen van het .blend: zoek de pop-onderdelen terug
    for naam, spec in POPPEN.items():
        g = lambda n: bpy.data.objects[naam + '_' + n]
        hoofd = g('hoofd')
        p = dict(root=g('root'), heup=g('heup'), romp=g('romp'), nek=g('nek'), hoofd=hoofd,
            armen={k: (g('schouder' + k), g('elleboog' + k), g('hand' + k)) for k in 'LR'},
            benen={k: (g('heupgew' + k), g('knie' + k)) for k in 'LR'},
            ogen=[c for c in hoofd.children if c.name.startswith('oogwit')],
            pupillen=[c for c in hoofd.children if c.name.startswith('pupil')],
            mond=g('mond'), item=g('item'), spec=spec)
        for k in ('prop_stempel', 'prop_kop', 'prop_boek', 'prop_blad'): p[k] = g(k)
        _POPPEN[naam] = p

# =====================================================================
# Hotel v2: voorgronden, wisselende lagen, looproute, plekken, avond
# =====================================================================
# Per kamer in KAMER_V2:
#   plekken  : id -> (punt 3D van het voorwerp, sta-punt op de vloer, functie)
#   route    : extra punten en verbindingen bovenop de standaardroute
#   verboden : extra rechthoeken (x0, y0, x1, y1) in meter
#   lagen    : functie die de wisselende voorwerpen bouwt (groepen 'lg:<slug>.<id>')
# Voorgronden zijn groepen 'vg:<slug>.<id>' (bureaus, stoelen, plant voor, ...).

def _std_route():
    # punten in meter (x, y) op de vloer; werkt voor de standaard indeling
    bx = BUREAUS
    p = {
        'ingang': (3.72, 1.25), 'voor_r': (2.0, 1.25), 'voor_m': (0.0, 1.25), 'voor_l': (-2.4, 1.25),
        'midden': (0.0, 2.55),
        'stoel_1': (-1.72, 2.45), 'stoel_2': (1.72, 2.45),
        'zit_1': (bx[0][0], STOEL_Y + DIJ), 'zit_2': (bx[1][0], STOEL_Y + DIJ),
        'achter_l': (-3.3, 3.85), 'achter_ml': (-1.72, 3.85), 'achter_m': (0.0, 3.85),
        'achter_mr': (1.72, 3.85), 'achter_r': (3.72, 3.85), 'zij_r': (3.72, 2.6),
        'zij_l': (-3.77, 2.4), 'zij_l_achter': (-3.77, 3.75),
    }
    v = [('ingang', 'voor_r'), ('voor_r', 'voor_m'), ('voor_m', 'voor_l'), ('voor_m', 'midden'),
         ('voor_r', 'stoel_2'), ('voor_l', 'stoel_1'), ('midden', 'stoel_1'), ('midden', 'stoel_2'),
         ('stoel_1', 'achter_ml'), ('stoel_2', 'achter_mr'), ('midden', 'achter_m'),
         ('achter_l', 'achter_ml'), ('achter_ml', 'achter_m'), ('achter_m', 'achter_mr'), ('achter_mr', 'achter_r'),
         ('ingang', 'zij_r'), ('zij_r', 'achter_r'),
         ('voor_l', 'zij_l'), ('zij_l', 'zij_l_achter'), ('zij_l_achter', 'achter_l'),
         ('stoel_1', 'zit_1', 'zitten'), ('stoel_2', 'zit_2', 'zitten')]
    return p, v

def _std_verboden(bureaus=True):
    r = {}
    for i, (x, y) in enumerate(BUREAUS if bureaus else []):
        r['bureau_%d' % (i + 1)] = (x - 0.75, y - 0.375, x + 0.75, y + 0.375)
        r['stoel_%d' % (i + 1)] = (x - 0.25, STOEL_Y - 0.26, x + 0.25, STOEL_Y + 0.22)
    r['plant_voor'] = (-3.78, 0.78, -3.32, 1.22)
    r['achterwand'] = (-4.0, 4.95, 4.0, 5.0)
    r['linkerwand'] = (-4.0, 0.0, -3.92, 5.0)
    return r

def _capsule(x, y, z, rz=0, naam='capsule'):
    ms = M('messing', '#d3ae62', metal=0.9, rough=0.28)
    o = leeg(naam, (x, y, z)); o.rotation_euler[2] = math.radians(rz)
    cyl(0.042, 0.2, 0, 0, 0, ms, ry=90, v=16, parent=o, naam=naam + '_romp')
    for s_ in (-1, 1):
        bol(0.042, s_*0.1, 0, 0, ms, s=(0.6, 1, 1), parent=o)
        cyl(0.045, 0.025, s_*0.06, 0, 0, M('capsuleband', '#7a3a1c', rough=0.5), ry=90, v=16, parent=o)
    return o

def l_std(slug):
    # standaardlagen in elke kamer: koffie en drukte op de bureaus, capsule in de buizenpost
    if KAMER_V2[slug].get('bureaus', True):
        for i, (x, y) in enumerate(BUREAUS):
            with groep('lg:%s.dossiers_%d' % (slug, i + 1)):
                for k in range(7):
                    kl = ['#52632c', '#a47b2c', '#7a3a1c', '#efe6cf'][(k + i) % 4]
                    box(0.24, 0.3, 0.025, x + 0.25 + ((k*5) % 3 - 1)*0.012, y - 0.05, 0.76 + k*0.027, M('map_' + kl, kl, rough=0.8), rz=(k*7) % 11 - 5, naam='dossier_druk')
            with groep('lg:%s.koffie_%d' % (slug, i + 1)):
                cyl(0.075, 0.012, x - 0.55, y - 0.15, 0.636, mk('creme', rough=0.4), naam='schoteltje')
                cyl(0.042, 0.09, x - 0.55, y - 0.15, 0.687, mk('creme', rough=0.4), naam='kop')
                cyl(0.036, 0.004, x - 0.55, y - 0.15, 0.73, M('koffie', '#3a2214', rough=0.15), naam='koffie')
                cyl(0.03, 0.012, x - 0.5, y - 0.15, 0.69, mk('creme', rough=0.4), rx=90, naam='oor')
    with groep('lg:%s.capsule' % slug):
        _capsule(STATION_X, 4.68, 1.465)

KAMER_V2 = {
    'secretariaat': dict(
        lagen=l_secretariaat,
        plekken={
            'postbak':       ((0.6, 4.3, 0.95), (0.6, 3.75), 'Binnengekomen opdrachten (Poortwachter)'),
            'postvakken':    ((1.4, 4.75, 1.5), (1.4, 3.75), 'Werkbonnen per kamer (Verdeler)'),
            'stempel':       ((1.75, 4.3, 0.95), (1.75, 3.75), 'Akkoorden van Mathijs, A/B/C (Lijstkeurder)'),
            'gouden_dossier':((1.2, 4.3, 0.92), (1.2, 3.75), 'Klare kettingen, op weg naar het penthouse'),
            'printer':       ((2.32, 4.45, 1.05), (2.32, 3.8), 'Pushmeldingen (Pusher)'),
            'prikbord':      ((-2.05, 4.95, 1.62), (-2.05, 4.3), 'Ochtendlijst van 07:00 (Lijstmaker)'),
            'klok':          ((3.1, 4.96, 1.85), (3.1, 4.3), 'Geplande taken (cron)'),
            'brievenbus':    ((-0.85, 3.9, 1.2), (-0.85, 3.4), 'Nieuwe post die binnenkomt (Poortwachter)'),
        },
        verboden={'postkast': (0.15, 4.06, 2.65, 4.74), 'brievenbus': (-1.47, 3.6, -0.23, 4.87)},
    ),
    'penthouse': dict(
        lagen=l_penthouse,
        plekken={
            'bureau':      ((0, 3.9, 0.6), (0.5, 3.15), 'Jouw lijstje van vandaag (Lijstmaker)'),
            'telefoon':    ((-0.78, 3.72, 0.7), (-0.5, 3.15), 'Pushmeldingen en akkoorden op niveau 2'),
            'kasboek':     ((-0.05, 3.82, 0.65), (0.5, 3.15), 'Kosten en omzet in één oogopslag'),
            'postbakken':  ((0.82, 3.9, 0.8), (0.5, 3.15), 'In, wacht, uit: keuzes A/B/C'),
            'kalender':    ((-1.35, 4.97, 1.75), (-1.6, 4.1), 'Agenda en geplande taken'),
            'wandkaart':   ((0, 4.97, 1.9), (0.5, 3.15), 'Het hotel: welke kamer draait'),
            'wereldbol':   ((2.05, 4.05, 0.82), (1.55, 3.55), 'Leveranciers en bestellingen onderweg'),
            'trofeeen':    ((1.4, 4.78, 1.3), (1.5, 4.35), 'Klare kettingen (gouden dossiers)'),
            'kluis':       ((-2.25, 4.6, 0.55), (-2.25, 4.05), 'Marges en geld'),
            'jukebox':     ((-3.35, 4.2, 0.9), 'achter_l', 'Snelknoppen'),
            'haard':       ((2.95, 4.75, 0.6), 'achter_r', 'Pauze: het kantoor even stil'),
        },
        verboden={'leerstoel': (-0.5, 4.2, 0.5, 4.95), 'groot_bureau': (-1.2, 3.42, 1.2, 4.38), 'trofeekast': (0.95, 4.6, 1.85, 4.95),
                  'jukebox': (-3.75, 4.17, -2.95, 4.73), 'kluis': (-2.55, 4.33, -1.95, 4.87), 'wereldbol': (1.8, 3.8, 2.3, 4.3),
                  'haard': (2.4, 4.5, 3.5, 4.97)},
    ),
    'lobby': dict(
        bureaus=False,
        plekken={
            'balie':       ((0, 4.25, 1.0), (0, 3.7), 'Nieuwe gebeurtenissen komen hier binnen'),
            'bel':         ((0.55, 4.1, 1.1), (0.55, 3.7), 'Meldingen voor jou (Pusher)'),
            'bankje':      ((-2.6, 3.3, 0.5), (-2.4, 2.75), 'Opdrachten die wachten'),
            'kapstok':     ((3.3, 4.4, 1.3), (3.3, 3.85), 'Wie er is: agents aan en uit'),
            'deurmat':     ((3.2, 1.5, 0.03), 'ingang', 'Ingang van het hotel'),
            'bagagekar':   ((2.0, 2.9, 1.0), (1.6, 2.2), 'Wat onderweg is naar een kamer'),
            'leestafel':   ((-1.45, 3.35, 0.55), (-1.45, 2.8), 'Nieuws: wat er vannacht binnenkwam'),
            'klok':        ((1.5, 4.96, 2.05), (1.5, 3.7), 'Geplande taken (cron)'),
            'sleutelbord': ((0, 4.96, 1.75), (-0.6, 3.7), 'Kamers open of op slot (fase 1, 2, 3)'),
        },
        verboden={'bagagekar': (1.15, 2.65, 2.85, 3.55), 'balie': (-1.25, 3.94, 1.25, 4.6), 'bankje': (-3.35, 3.07, -1.85, 3.55), 'kapstok': (3.05, 4.15, 3.55, 4.65),
                  'plant_l': (-1.85, 4.3, -1.35, 4.8), 'plant_r': (1.35, 4.3, 1.85, 4.8), 'leestafel': (-1.75, 3.05, -1.15, 3.65)},
    ),
    'onderhoud': dict(
        plekken={
            'meter':      ((0.4, 3.3, 1.1), (0.2, 2.9), 'AI-kosten vandaag en deze maand (Kostenteller)'),
            'serverkast': ((-1.8, 4.1, 1.0), 'achter_ml', 'Bolletje per geplande taak (Logboeklezer)'),
            'leidingen':  ((-1.0, 4.8, 1.2), (-0.7, 4.2), 'Koppelingen (Koppelingwachter)'),
            'afsluiter':  ((1.72, 4.7, 1.9), (1.72, 4.0), 'Kantoor stilzetten bij te hoge kosten'),
            'werkbank':   ((2.6, 4.4, 0.9), (2.6, 3.85), 'Reparaties als testversie (Reparatiebouwer)'),
        },
        verboden={'serverkast': (-2.2, 4.1, -1.4, 4.9), 'ketel': (-0.35, 3.15, 1.52, 5.0), 'leiding_l': (-1.08, 4.72, -0.92, 4.88), 'leiding_r': (2.12, 4.72, 2.28, 4.88),
                  'werkbank': (1.9, 4.1, 3.3, 4.7)},
    ),
    'bibliotheek': dict(
        plekken={
            'besluitenboek':  ((0.4, 4.55, 1.15), (0.4, 3.95), 'Besluitenboek'),
            'handboek':       ((0.7, 4.55, 1.15), (0.7, 3.95), 'Huisregels en brandbook'),
            'ervaringenboek': ((1.0, 4.55, 1.15), (1.0, 3.95), 'Geleerde lessen en voorbeelden van goed werk'),
            'personeelsboek': ((1.3, 4.55, 1.15), (1.3, 3.95), 'Agentkaarten: wie doet wat'),
            'archiefkast':    ((2.5, 4.6, 0.8), (2.5, 3.95), 'Archief van kettingen en dossiers'),
            'reuzenboek':     ((0.0, 3.2, 1.1), (0.0, 2.35), 'De vaste regels waar elke kamer naar werkt'),
            'boekenkast':     ((-1.1, 4.75, 1.2), (-1.1, 4.25), 'Smaak, leveranciersafspraken, prijsregels, recepten'),
            'leesplek':       ((-3.15, 4.4, 0.4), 'achter_l', 'Een agent leest hier na'),
        },
        verboden={'reuzenboek': (-1.05, 2.75, 1.05, 3.8), 'kasten': (-2.4, 4.55, 0.15, 4.95), 'vitrine': (0.15, 4.31, 1.55, 4.89), 'archiefkast': (1.95, 4.3, 3.05, 4.9),
                  'fauteuil': (-3.6, 4.05, -2.7, 4.85), 'leeslamp': (-2.75, 3.95, -2.35, 4.35)},
    ),
    'factuur-prijs': dict(
        plekken={
            'papierstapel': ((-2.12, 4.55, 1.0), (-2.1, 4.0), 'Binnengekomen facturen (Factuurlezer)'),
            'kasboek':      ((-1.62, 4.5, 0.82), (-1.6, 4.0), 'Factuurregels en artikelen (Artikelmatcher)'),
            'rekenmachine': ((0.4, 4.05, 1.0), (0.4, 3.4), 'Verkoopprijzen (Prijsrekenaar)'),
            'archiefkast':  ((2.0, 4.6, 0.8), (1.95, 4.05), 'Productpaspoorten'),
            'kluis':        ((2.95, 4.55, 0.5), (2.95, 4.05), 'Marges (Margebewaker)'),
        },
        verboden={'kantoorkast': (-2.4, 4.2, -1.3, 4.9), 'telmachine': (-1.0, 3.62, 1.42, 4.8), 'archiefkast': (1.7, 4.27, 2.3, 4.9), 'kluis': (2.63, 4.27, 3.27, 4.83)},
    ),
    'ontvangst': dict(
        lagen=l_ontvangst,
        plekken={
            'pallet':   ((0.95, 4.0, 0.7), (0.2, 3.3), 'Binnengekomen leveringen (Uitpaklijst)'),
            'scanner':  ((-2.45, 4.55, 0.75), (-2.45, 4.1), 'Barcode koppelen: jij scant (Barcodekoppelaar)'),
            'kratten':  ((2.55, 4.6, 0.6), (2.5, 4.1), 'Wat binnen is: voorraad omhoog (Ontvangstboeker)'),
            'roldeur':  ((-0.45, 4.8, 1.1), (-0.4, 4.15), 'Leveringen onderweg (Statuswachter)'),
        },
        verboden={'kratten': (2.0, 4.4, 3.2, 4.85), 'pallet': (0.3, 3.5, 1.6, 4.5), 'pompwagen': (0.55, 2.8, 1.35, 3.5), 'roldeur': (-1.65, 4.45, 1.65, 5.0),
                  'scannertafel': (-2.75, 4.4, -2.15, 4.8), 'nieuwe_kratten': (-1.45, 3.35, -0.25, 3.75)},
    ),
    'bierkenner': dict(
        plekken={
            'flessen':     ((-1.6, 4.2, 1.15), (-1.35, 3.3), 'Bieren met paspoort (Feitenzoeker)'),
            'proefglazen': ((-0.96, 3.8, 1.1), (-0.75, 3.3), 'Smaakprofiel (Smaakschrijver)'),
            'boekenplank': ((-1.35, 4.85, 1.7), (-1.1, 3.3), 'Bronnen bij elk feit'),
            'kamado':      ((2.9, 4.3, 0.9), 'achter_r', 'Vleescombinatie (Combinatiemaker)'),
            'bar':         ((0.55, 3.9, 1.7), (0.55, 3.3), 'Hop & Bites-cijfer, jij zet het vast (Cijfervoorsteller)'),
        },
        verboden={'bar': (-2.2, 3.6, 2.2, 4.4), 'kamado': (2.45, 3.85, 3.35, 4.75)},
    ),
    'etalage': dict(
        lagen=l_etalage,
        plekken={
            'schap':        ((-0.6, 4.75, 1.0), (-0.6, 4.2), 'Sitepagina en bierkaart (Sitemaker, Bierkaartmaker)'),
            'kassa':        ((2.0, 4.45, 1.1), (2.0, 3.9), 'Concept-artikel in de kassa (Kassamaker)'),
            'kaartjesrek':  ((2.65, 4.45, 1.0), (2.9, 3.9), 'Schapkaartjes (Kaartjesmaker)'),
            'krijtbord':    ((2.3, 4.96, 1.75), (2.4, 3.9), 'Post en quiz (Postschrijver, Quizmaker)'),
        },
        verboden={'schap': (-2.1, 4.55, 0.9, 4.95), 'toonbankje': (1.7, 4.2, 2.9, 4.8), 'plant': (3.25, 4.4, 3.65, 4.8),
                  'nieuwe_blikken': (-2.1, 4.15, -1.2, 4.55)},
    ),
    'keuken': dict(
        plekken={
            'vriezer':      ((-3.05, 4.55, 0.9), (-3.05, 3.95), 'Speedy-voorraad (Speedy-planner)'),
            'rookoven':     ((-0.95, 4.2, 1.2), (-0.7, 3.45), 'Productie van de dag'),
            'koelcel':      ((3.05, 4.7, 1.1), (3.0, 4.2), 'Koelvoorraad en houdbaarheid'),
            'snijplank':    ((1.0, 4.4, 0.9), (1.0, 3.85), 'Snijlijst (Snijlijstmaker)'),
            'labelprinter': ((1.75, 4.45, 1.0), (1.6, 3.85), 'Labels uit jouw recept (Labelmaker)'),
            'thermometer':  ((2.3, 4.96, 1.55), (2.3, 4.25), 'HACCP-taken (HACCP-herinnering)'),
        },
        verboden={'rookoven': (-2.35, 3.95, 0.1, 4.9), 'vriezer': (-3.55, 4.24, -2.55, 4.86), 'werkbank': (0.4, 4.1, 2.1, 4.8),
                  'koelcel': (2.45, 4.7, 3.65, 5.0)},
    ),
    'bestellen': dict(
        plekken={
            'rek':      ((-1.15, 4.72, 1.0), (-1.15, 4.2), 'Voorraad laag: bijbestellen (Voorraadwachter)'),
            'telefoon': ((1.15, 3.9, 0.95), (0.9, 3.25), 'Conceptbestelling en mail (Bestelvoorsteller)'),
            'mappen':   ((1.15, 4.8, 1.9), (-0.05, 4.2), 'Leveranciers en minimumbedragen'),
            'stalen':   ((2.95, 4.45, 0.4), (3.0, 3.9), 'Nieuwe releases en assortiment (Assortimentschecker)'),
        },
        verboden={'rek': (-2.3, 4.5, 0.0, 4.95), 'telefoon': (0.12, 3.58, 2.18, 4.62), 'stalen': (2.5, 4.15, 3.55, 4.75)},
    ),
    'cijfers': dict(
        plekken={
            'kassa':         ((3.15, 4.45, 1.1), (3.15, 3.85), 'Verkoopresultaten (Omzetteller)'),
            'kasboeken':     ((1.65, 4.55, 1.0), (1.65, 3.85), 'Weekrapport (Weekrapporteur)'),
            'rekenmachine':  ((2.2, 4.35, 0.95), (2.2, 3.85), 'Btw-concept (Btw-klaarzetter)'),
            'staafjesbord':  ((-1.35, 4.96, 1.75), (-1.9, 4.1), 'Omzet per week'),
            'kluis':         ((0.35, 4.1, 1.1), (0.5, 3.5), 'Marges en kasgeld'),
        },
        verboden={'cijferkast': (1.4, 4.1, 3.6, 4.8), 'kluis': (-0.7, 4.05, 1.4, 4.95), 'kluisdeur': (-1.7, 3.1, -0.4, 4.1), 'plant': (-2.6, 4.35, -2.2, 4.75)},
    ),
    'studio': dict(
        plekken={
            'opnametafel': ((0, 4.2, 1.1), (-0.5, 3.35), 'Product op maat in de vaste set (Opzetter)'),
            'camera':      ((0.45, 3.05, 1.2), (1.0, 2.75), 'Echte foto zoeken (Fotozoeker)'),
            'lampen':      ((-1.75, 3.9, 1.75), (-1.45, 3.35), 'Licht en glans (Belichter)'),
            'bronfotos':   ((2.75, 4.86, 1.7), (2.75, 4.35), 'Vaste bronfoto per bier (Bronvastlegger)'),
            'achterdoek':  ((0, 4.75, 1.6), (1.4, 3.2), 'Recht zetten en uitsnijden (Rechtzetter)'),
        },
        verboden={'opnametafel': (-1.35, 3.62, 1.35, 4.8), 'camera': (0.2, 2.8, 0.7, 3.3), 'lamp_l': (-1.97, 3.78, -1.53, 4.22), 'lamp_r': (1.53, 3.78, 1.97, 4.22)},
    ),
    'beeld': dict(
        plekken={
            'scherm':    ((-0.4, 4.9, 1.62), (-0.4, 3.75), 'Foto\'s bewerken (Beeldbewerker)'),
            'cameratas': ((0.35, 4.45, 0.95), (0.4, 3.75), 'Beelden op de site nakijken (Sitewachter)'),
            'statief':   ((1.75, 4.25, 1.1), (1.75, 3.75), 'Nieuwe opnames'),
            'moodboard': ((2.75, 4.97, 1.7), (2.75, 4.1), 'Contentplanning (Contentplanner)'),
        },
        verboden={'bewerktafel': (-1.45, 4.0, 0.65, 4.8), 'statief': (1.45, 3.95, 2.05, 4.55),
                  'plant': (-2.6, 4.35, -2.2, 4.75), 'lenzenkast': (2.38, 4.4, 3.32, 4.9)},
    ),
    'klant': dict(
        plekken={
            'offertetafel':  ((0, 4.1, 0.75), (0, 3.3), 'Offertes (concept)'),
            'menukaarten':   ((-0.9, 3.75, 0.87), (-0.75, 3.3), 'Menuvoorstellen'),
            'conceptmappen': ((-1.0, 4.25, 0.85), (-1.1, 3.3), 'Aanvragen en conceptmails (Aanvraaglezer)'),
            'telefoon':      ((1.08, 4.2, 0.8), (1.0, 3.3), 'Klantcontact'),
            'postbak_uit':   ((2.5, 4.55, 0.95), (2.5, 3.95), 'Klaar om te versturen: jij verstuurt'),
        },
        verboden={'offertetafel': (-1.35, 3.55, 1.35, 4.65), 'uitkastje': (2.0, 4.3, 3.0, 4.9), 'plant': (-3.0, 4.4, -2.6, 4.8)},
    ),
    'ideeen': dict(
        plekken={
            'krijtbord':      ((-1.45, 4.96, 1.7), (-1.45, 4.15), 'Dagpitch (leeg bord tot er een idee is)'),
            'prikbord':       ((1.45, 4.97, 1.72), (1.45, 4.15), 'Productconcepten'),
            'gloeilamp':      ((0.15, 3.6, 1.3), (0.15, 3.15), 'Idee van vandaag'),
            'verrekijker':    ((-3.5, 4.25, 1.08), (-2.9, 3.85), 'Trends'),
            'hopplanten':     ((2.75, 4.6, 1.2), (2.7, 4.05), 'Seizoen en nieuwe bieren'),
            'receptenboeken': ((-0.6, 4.6, 1.0), (-0.7, 4.1), 'Recepten'),
            'cadeaudozen':    ((0.78, 4.58, 1.0), (0.98, 4.1), 'Cadeaumomenten'),
        },
        verboden={'gloeilamp': (-0.4, 3.4, 0.7, 4.5), 'hop_l': (-2.8, 4.35, -2.3, 4.85), 'hop_r': (2.5, 4.35, 3.0, 4.85), 'receptenkast': (-0.95, 4.33, 0.95, 4.88),
                  'verrekijker': (-3.75, 4.0, -3.25, 4.5)},
    ),
}
# vaste plekken in elke kamer
for _slug, _k in KAMER_V2.items():
    _k['plekken'].setdefault('buizenpost', ((STATION_X, 4.8, 1.6), 'station', 'Dossiers van en naar andere kamers'))
    if _k.get('bureaus', True):
        _k['plekken'].setdefault('bureau_1', ((-2.75, 3.15, 0.7), 'stoel_1', 'Werkplek agent 1'))
        _k['plekken'].setdefault('bureau_2', ((2.75, 3.15, 0.7), 'stoel_2', 'Werkplek agent 2'))

def lagen_v2(slug):
    c = zet_coll('Lagen_' + slug)
    l_std(slug)
    if KAMER_V2[slug].get('lagen'): KAMER_V2[slug]['lagen']()
    c.hide_render = True; c.hide_viewport = True
    zet_coll('Kamer_' + slug)

def route_v2(slug):
    # standaardroute; punten en lijnen die door meubels gaan vallen weg; sta-punten van plekken
    # worden aan de dichtstbijzijnde vrije punten gekoppeld
    k = KAMER_V2[slug]; r = verboden_v2(slug)
    p, v = _std_route()
    p = dict(p); p['station'] = (STATION_X, 4.0); v = list(v) + [('achter_l', 'station'), ('zij_l_achter', 'station')]
    if not k.get('bureaus', True):
        p = {n: q for n, q in p.items() if not (n.startswith('stoel') or n.startswith('zit'))}
    extra = {}
    for pid, (_, sta, _) in k['plekken'].items():
        if isinstance(sta, tuple): extra['sta_' + pid] = sta
    for n, q in k.get('route_extra', {}).items(): extra[n] = q
    p.update(extra)
    vrij = lambda a, b: not any(_seg_rect(a, b, rr) for rr in r.values())
    p = {n: q for n, q in p.items() if n.startswith('zit') or vrij(q, q)}
    v = [e for e in v if e[0] in p and e[1] in p and (len(e) > 2 or vrij(p[e[0]], p[e[1]]))]
    graad = {n: 0 for n in p}
    for e in v: graad[e[0]] += 1; graad[e[1]] += 1
    for n in sorted(p):
        if n.startswith('zit'): continue
        if n in extra or graad[n] < 2:
            buren = sorted((math.hypot(p[n][0] - q[0], p[n][1] - q[1]), m) for m, q in p.items() if m != n and not m.startswith('zit'))
            gekoppeld = 0
            for d, m in buren:
                if gekoppeld >= 2 or d > 3.0: break
                if any(set(e[:2]) == {n, m} for e in v): gekoppeld += 1; continue
                if vrij(p[n], p[m]): v.append((n, m)); gekoppeld += 1; graad[n] += 1; graad[m] += 1
    return p, v

def plek_sta(slug, pid):
    sta = KAMER_V2[slug]['plekken'][pid][1]
    if isinstance(sta, tuple): return 'sta_' + pid
    if sta == 'station' and 'station' not in route_v2(slug)[0]: return 'achter_l'
    return sta

def verboden_v2(slug):
    r = _std_verboden(KAMER_V2[slug].get('bureaus', True)); r.update(KAMER_V2[slug].get('verboden', {})); return r

def _seg_rect(a, b, r, marge=0.12):
    # raakt het lijnstuk a-b de rechthoek r (vergroot met marge)?
    x0, y0, x1, y1 = r[0] - marge, r[1] - marge, r[2] + marge, r[3] + marge
    for t in [i / 60 for i in range(61)]:
        x = a[0] + (b[0] - a[0])*t; y = a[1] + (b[1] - a[1])*t
        if x0 < x < x1 and y0 < y < y1: return True
    return False

def check_route(slug):
    p, v = route_v2(slug); r = verboden_v2(slug); fout = []
    for e in v:
        if len(e) > 2: continue          # zitten: de stoel wordt bewust aangeraakt
        for rn, rr in r.items():
            if _seg_rect(p[e[0]], p[e[1]], rr): fout.append((e[0], e[1], rn))
    for n, q in p.items():
        if n.startswith('zit'): continue
        for rn, rr in r.items():
            if _seg_rect(q, q, rr, marge=0.1): fout.append((n, n, rn))
    return fout

# ---------- dag en avond ----------
def zet_avond(aan):
    s = bpy.context.scene
    for o in s.objects:
        if o.type != 'LIGHT': continue
        n = o.name
        if n.startswith('L_vul'): o.data.energy = 140 if aan else 300
        elif n.startswith('L_raam'): o.data.energy = 0 if aan else 60
        elif n.startswith('L_hang'): o.data.energy = 105 if aan else 90
        elif n.startswith('L_bureaulamp'): o.data.energy = 9 if aan else 3
    m = bpy.data.materials.get('raamglas')
    if m:
        b = m.node_tree.nodes.get('Principled BSDF')
        b.inputs['Base Color'].default_value = hexrgb('#1c1b17' if aan else '#e9b46a')
        b.inputs['Emission Color'].default_value = hexrgb('#2c2a20' if aan else '#e9b46a')
        b.inputs['Emission Strength'].default_value = 0.35 if aan else 1.4
        b.inputs['Roughness'].default_value = 0.15 if aan else 0.7
    bg = s.world.node_tree.nodes.get('Background')
    bg.inputs[1].default_value = 0.12 if aan else 0.35

# ---------- lagen renderen ----------
def _groepen(slug, soort):
    g = {}
    for o in bpy.data.objects:
        n = o.get('groep')
        if n and n.startswith('%s:%s.' % (soort, slug)): g.setdefault(n.split('.', 1)[1], []).append(o)
    return g

def _pix768(cam, p):
    s = bpy.context.scene
    v = world_to_camera_view(s, cam, Vector(p))
    return v.x * RENDER_W, (1 - v.y) * RENDER_H

def _bbox_px(cam, objs, pad=3):
    xs, ys = [], []
    for o in objs:
        if o.type != 'MESH': continue
        for c in o.bound_box:
            x, y = _pix768(cam, o.matrix_world @ Vector(c)); xs.append(x); ys.append(y)
    x0 = max(0, int(math.floor(min(xs))) - pad); x1 = min(RENDER_W, int(math.ceil(max(xs))) + pad)
    y0 = max(0, int(math.floor(min(ys))) - pad); y1 = min(RENDER_H, int(math.ceil(max(ys))) + pad)
    return x0, y0, x1, y1

def _diepte(cam, objs):
    # z-volgorde: pixel-y (1536x1024) van de voorkant van het voorwerp op de vloer
    pts = [o.matrix_world @ Vector(c) for o in objs if o.type == 'MESH' for c in o.bound_box]
    miny = min(p.y for p in pts); mx = (min(p.x for p in pts) + max(p.x for p in pts)) / 2
    return px(cam, (mx, miny, 0))['y']

def render_groep(slug, soort, gid, objs, pad_uit):
    s = bpy.context.scene; cam = bpy.data.objects['Cam_Kamer']; s.camera = cam
    s.render.resolution_x, s.render.resolution_y = RENDER_W, RENDER_H
    bpy.context.view_layer.update()
    lc = bpy.data.collections.get('Lagen_' + slug)
    if lc:
        lc.hide_render = lc.hide_viewport = False
        laag = bpy.context.view_layer.layer_collection.children.get('Lagen_' + slug)
        if laag: laag.exclude = False
    eigen = set(o.name for o in objs)
    oud = {}
    for o in bpy.context.view_layer.objects:
        if o.type != 'MESH': continue
        if o.get('groep', '').startswith('lg:') and o.name not in eigen:
            oud[o.name] = (o.hide_render, o.is_holdout); o.hide_render = True; continue
        oud[o.name] = (o.hide_render, o.is_holdout)
        o.is_holdout = o.name not in eigen
    x0, y0, x1, y1 = _bbox_px(cam, objs)
    s.render.use_border = True; s.render.use_crop_to_border = True
    s.render.border_min_x = (x0 + 0.25) / RENDER_W; s.render.border_max_x = (x1 + 0.25) / RENDER_W
    s.render.border_min_y = (RENDER_H - y1 + 0.25) / RENDER_H; s.render.border_max_y = (RENDER_H - y0 + 0.25) / RENDER_H
    s.render.film_transparent = True
    s.render.filepath = pad_uit
    bpy.ops.render.render(write_still=True)
    s.render.use_border = False; s.render.use_crop_to_border = False; s.render.film_transparent = False
    for n, (h, ho) in oud.items():
        o = bpy.data.objects[n]; o.hide_render = h; o.is_holdout = ho
    if lc: lc.hide_render = lc.hide_viewport = True
    pts = [o.matrix_world @ Vector(c) for o in objs if o.type == 'MESH' for c in o.bound_box]
    mid = (sum(p.x for p in pts) / len(pts), sum(p.y for p in pts) / len(pts))
    return {'id': '%s.%s' % (slug, gid), 'x': x0 * UPSCALE, 'y': y0 * UPSCALE, 'z': _diepte(cam, objs), '_mid': mid}

def kamer_json_v2(cam, slug):
    d = kamer_json(cam, slug)
    d['avond'] = slug + '_avond.png'
    p, v = route_v2(slug)
    d['looproute'] = {
        'punten': [dict(id=k, **px(cam, (q[0], q[1], 0))) for k, q in p.items()],
        'verbindingen': [{'van': e[0], 'naar': e[1], **({'soort': e[2]} if len(e) > 2 else {})} for e in v],
    }
    d['verboden'] = [{'id': k, 'punten': [px(cam, (x, y, 0)) for (x, y) in ((r[0], r[1]), (r[2], r[1]), (r[2], r[3]), (r[0], r[3]))]}
                     for k, r in verboden_v2(slug).items()]
    d['plekken'] = [dict(id='%s.%s' % (slug, k), **px(cam, q[0]), sta=plek_sta(slug, k), functie=q[2]) for k, q in KAMER_V2[slug]['plekken'].items()]
    if not KAMER_V2[slug].get('bureaus', True): d['zit'] = []
    b = BUIS
    d['buizenpost'] = {'in': px(cam, b['in_']), 'knik': px(cam, b['knik']), 'station': px(cam, b['mond']),
                       'uit': px(cam, b['uit']), 'pad_in': ['in', 'knik', 'station'], 'pad_uit': ['station', 'knik', 'uit']}
    return d

def render_kamer_v2(slug, map_uit, alleen=None):
    # schrijft: <slug>_raw.png, <slug>_avond_raw.png, <slug>/<id>_raw.png (+_avond) en <slug>_v2.json
    s = bpy.context.scene
    alleen_kamer(slug)
    cam = bpy.data.objects['Cam_Kamer']; s.camera = cam
    os.makedirs(os.path.join(map_uit, slug), exist_ok=True)
    meta = {'voorgrond': [], 'lagen': []}
    for avond in (False, True):
        zet_avond(avond)
        suf = '_avond' if avond else ''
        if alleen in (None, 'kamer'):
            s.render.resolution_x, s.render.resolution_y = RENDER_W, RENDER_H
            s.render.film_transparent = False; s.render.use_border = False
            s.render.filepath = os.path.join(map_uit, slug + suf + '_raw.png')
            bpy.ops.render.render(write_still=True)
        for soort, key in (('vg', 'voorgrond'), ('lg', 'lagen')):
            for gid, objs in sorted(_groepen(slug, soort).items()):
                if alleen not in (None, soort, gid): continue
                info = render_groep(slug, soort, gid, objs, os.path.join(map_uit, slug, gid + suf + '_raw.png'))
                if not avond:
                    info['bestand'] = '%s/%s.png' % (slug, gid); info['bestand_avond'] = '%s/%s_avond.png' % (slug, gid)
                    meta[key].append(info)
        alleen_kamer(slug)
    zet_avond(False)
    # een laag die op een voorgrond-meubel ligt, komt altijd net boven dat meubel
    vgz = {v['id']: v['z'] for v in meta['voorgrond']}
    for l in meta['lagen']:
        mx, my = l['_mid']
        for k, r in verboden_v2(slug).items():
            vid = '%s.%s' % (slug, k)
            if vid in vgz and r[0] <= mx <= r[2] and r[1] <= my <= r[3]:
                l['op'] = vid; l['z'] = max(l['z'], vgz[vid] + 1)
    for l in meta['voorgrond'] + meta['lagen']: l.pop('_mid', None)
    d = kamer_json_v2(cam, slug); d.update(meta)
    with open(os.path.join(map_uit, slug + '_v2.json'), 'w') as f: json.dump(d, f, indent=1)
    return d

# ---------- losse sprites (capsule voor de buizenpost) ----------
def bouw_sprites():
    c = zet_coll('Lagen_sprite')
    with groep('lg:sprite.capsule'):
        _capsule(0, 4.6, BUIS_Z, naam='capsule_sprite')
    c.hide_render = True; c.hide_viewport = True
    zet_coll('Basis')

def render_sprites(map_uit):
    # capsule met hetzelfde licht als de buis; anker = midden van de capsule
    alleen_kamer('secretariaat')
    bpy.context.view_layer.layer_collection.children['Lagen_sprite'].exclude = False
    cam = bpy.data.objects['Cam_Kamer']
    os.makedirs(map_uit, exist_ok=True)
    uit = {}
    for avond in (False, True):
        zet_avond(avond)
        for gid, objs in _groepen('sprite', 'lg').items():
            suf = '_avond' if avond else ''
            info = render_groep('sprite', 'lg', gid, objs, os.path.join(map_uit, gid + suf + '_raw.png'))
            m = px(cam, (0, 4.6, BUIS_Z))
            uit[gid] = {'anker': [m['x'] - info['x'], m['y'] - info['y']], 'bestand': 'sprites/%s.png' % gid,
                        'bestand_avond': 'sprites/%s_avond.png' % gid}
    zet_avond(False)
    with open(os.path.join(map_uit, 'sprites.json'), 'w') as f: json.dump(uit, f, indent=1)
    return uit
