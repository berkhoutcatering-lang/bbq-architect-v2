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
SPRITE_RES = 128                                 # wordt 256x256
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
    return o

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
    return o

def lamp(naam, kind, energie, loc, kleur='#ffcf8a', size=0.3, rot=(0, 0, 0)):
    d = bpy.data.lights.new(naam, kind); d.energy = energie; d.color = hexrgb(kleur)[:3]
    if kind in ('POINT', 'SPOT'): d.shadow_soft_size = size
    if kind == 'AREA': d.size = size
    if kind == 'SUN': d.angle = math.radians(8)
    o = bpy.data.objects.new(naam, d); o.location = loc
    o.rotation_euler = [math.radians(a) for a in rot]
    _coll[0].objects.link(o); return o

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
    # licht
    lamp('L_hang_l', 'POINT', 90, (-1.9, D - 0.5, 1.9), size=0.6)
    lamp('L_hang_r', 'POINT', 90, (1.9, D - 0.5, 1.9), size=0.6)
    lamp('L_vul', 'AREA', 300, (0, 1.5, H + 1.5), kleur='#ffd0a0', size=8.0)
    lamp('L_raam', 'AREA', 60, (-B/2 + 0.3, 3.3, 1.7), kleur='#ffb870', size=1.0, rot=(0, -90, 0))

# ---------- standaard werkplekken ----------
BUREAUS = [(-2.75, 3.15), (2.75, 3.15)]    # midden bureau
STOEL_Y = 2.45
DIJ = 0.27                                  # dijbeen-lengte poppetje

def bureau(x, y, kleur='hout'):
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
    # dossiers, mok, fotolijstje
    for i, k in enumerate(['#52632c', '#a47b2c', '#7a3a1c', '#efe6cf']):
        box(0.24, 0.3, 0.025, x + 0.25, y - 0.05, 0.645 + i*0.027, M('map_' + k, k, rough=0.8), rz=(i*9) % 11 - 5, naam='dossier')
    cyl(0.04, 0.09, x - 0.55, y - 0.15, 0.675, mk('creme', rough=0.4), naam='mok')
    box(0.12, 0.02, 0.15, x + 0.05, y + 0.28, 0.71, mk('goud', metal=0.7, rough=0.35), rx=-10, naam='fotolijst')
    box(0.09, 0.022, 0.11, x + 0.05, y + 0.275, 0.71, M('foto', '#c8703a', emit=0.1), rx=-10, naam='foto')
    # stoel (laag, voor de kleine poppetjes)
    sy = STOEL_Y
    cyl(0.04, 0.22, x, sy, 0.11, mk('grijs', metal=0.5), naam='stoelpoot')
    for a in range(5):
        h = math.radians(a*72)
        box(0.28, 0.04, 0.03, x + math.cos(h)*0.14, sy + math.sin(h)*0.14, 0.03, mk('grijs', metal=0.5), rz=math.degrees(h))
    box(0.46, 0.44, 0.08, x, sy, 0.27, mk('donkergroen', rough=0.8), naam='zitting')
    box(0.46, 0.07, 0.3, x, sy - 0.22, 0.46, mk('donkergroen', rough=0.8), naam='rugleuning')

def werkplekken():
    for x, y in BUREAUS: bureau(x, y)

def klimop(x, y, z, n=7, s=1.0):
    for i in range(n):
        for j in range(2 + (i % 3)):
            bol(0.07*s, x + (j - 1)*0.08*s + (i % 2)*0.04, y, z - i*0.09*s - j*0.05, mk('blad', rough=0.8), s=(1.2, 0.6, 1), naam='klimop')

def aankleding(slug):
    # plant links voor, plankje met boeken en lijstjes op de linkerwand, klimop aan de balk
    if slug not in ('logistiek', 'onderhoud'):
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
    if slug == 'studio':
        box(1.2, 0.05, 1.0, 0, 4.66, 1.25, M('flits', '#fff8ec', emit=12), naam='IA_studio_flits')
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
def k_penthouse():
    D = KAMER_D
    # leren stoel (laag, Mathijs zit daar alleen)
    box(0.85, 0.6, 0.12, 0, 4.5, 0.26, mk('leer', rough=0.4), naam='leerstoel_zit')
    box(0.85, 0.22, 1.0, 0, 4.82, 0.75, mk('leer', rough=0.4), naam='leerstoel_rug')
    for s in (-1, 1): box(0.16, 0.6, 0.45, s*0.46, 4.55, 0.42, mk('leer', rough=0.4), naam='leerstoel_leuning')
    for r in range(3):
        for c_ in range(4):
            bol(0.018, -0.27 + c_*0.18, 4.7, 0.55 + r*0.2, M('knoop', '#4a2210', rough=0.4), naam='leerknoop')
    # groot bureau: in een eigen voorgrond-collectie (de app tekent die over Mathijs heen)
    zet_coll('Voorgrond_penthouse')
    box(2.4, 0.95, 0.08, 0, 3.9, 0.56, mk('hout', rough=0.4), naam='groot_bureau')
    box(2.3, 0.85, 0.52, 0, 3.9, 0.27, mk('donkerhout'), naam='bureau_onder')
    for x in (-0.8, 0, 0.8):
        box(0.6, 0.02, 0.38, x, 3.47, 0.28, mk('hout'), naam='bureau_paneel')
        box(0.5, 0.025, 0.29, x, 3.465, 0.28, mk('donkergoud', metal=0.6, rough=0.4), naam='paneel_rand')
        box(0.46, 0.03, 0.25, x, 3.46, 0.28, mk('donkerhout'), naam='paneel_vlak')
    box(1.0, 0.6, 0.01, 0, 3.85, 0.605, mk('donkergroen'), naam='onderlegger')
    for k in range(4): box(0.3, 0.38, 0.02, 0.8, 3.85, 0.61 + k*0.022, mk('papier'), rz=k*3, naam='papieren')
    box(0.15, 0.015, 0.015, 0.7, 3.62, 0.615, mk('zwart'), rz=20, naam='pen')
    cyl(0.09, 0.03, -0.85, 4.05, 0.615, mk('donkergoud', metal=0.8, rough=0.3), naam='bankierslamp')
    cyl(0.012, 0.25, -0.85, 4.05, 0.74, mk('donkergoud', metal=0.8, rough=0.3))
    cyl(0.16, 0.1, -0.85, 3.98, 0.88, M('lampgroen', '#2f4a22', rough=0.3), r2=0.1, ry=90, rz=90, naam='bankierslamp_kap')
    lamp('L_bankier', 'POINT', 12, (-0.85, 3.9, 0.79), kleur='#ffc070', size=0.1)
    zet_coll('Kamer_penthouse')
    # boekenkast met flessen, trofee en hop
    o, zs = plank_kast(1.4, 4.78, 0.85, 2.1, d=0.35, planken=4, kleur='donkerhout')
    boeken(1.0, 1.8, 4.75, zs[1] + 0.02, h=0.3, seed=3)
    boeken(1.0, 1.8, 4.75, zs[3] + 0.02, h=0.3, seed=8)
    for i in range(4): fles(1.1 + i*0.19, 4.75, zs[2] + 0.02)
    cyl(0.08, 0.12, 1.4, 4.75, zs[0] + 0.08, mk('goud', metal=0.85, rough=0.25), r2=0.03, naam='trofee')
    bol(0.1, 1.4, 4.75, zs[0] + 0.24, mk('goud', metal=0.85, rough=0.25), s=(1, 1, 0.8))
    for i in range(6): bol(0.05, 1.0 + i*0.15, 4.6, 2.12 - (i % 2)*0.06, M('hop', '#93a564', rough=0.7), s=(0.8, 0.8, 1.2), naam='hopbel')
    # schilderij met smoker
    o = schilderij(0, D - 0.03, 1.9, 1.6, 0.9)
    box(0.5, 0.08, 0.18, -0.05, -0.04, -0.12, mk('zwart', metal=0.5), parent=o)
    cyl(0.03, 0.18, 0.15, -0.04, 0.03, mk('zwart', metal=0.5), parent=o)
    # jukebox links
    jx, jy = -3.35, 4.45
    box(0.75, 0.55, 1.3, jx, jy, 0.65, mk('hout', rough=0.35), naam='jukebox')
    cyl(0.4, 0.55, jx, jy, 1.3, mk('hout', rough=0.35), rx=90)
    box(0.6, 0.05, 0.6, jx, jy - 0.27, 0.95, M('juke', '#ffb347', emit=0.9))
    for i in range(5): box(0.5, 0.06, 0.025, jx, jy - 0.28, 0.72 + i*0.11, mk('donkergoud', metal=0.8, rough=0.3))
    for s_ in (-1, 1): box(0.06, 0.06, 1.1, jx + s_*0.33, jy - 0.28, 0.75, M('juke_rood', '#8a2b1e', emit=0.4))
    box(0.5, 0.06, 0.3, jx, jy - 0.28, 0.45, mk('goud', metal=0.8, rough=0.3))
    # haard rechts
    hx, hy = 2.6, 4.75
    box(1.4, 0.45, 1.2, hx, hy, 0.6, M('steen', '#6a3a2a', rough=0.95))
    box(0.8, 0.1, 0.6, hx, hy - 0.2, 0.4, mk('zwart'))
    for i in range(3): bol(0.1, hx - 0.15 + i*0.15, hy - 0.25, 0.22, M('vuur', '#ff8a2a', emit=6), s=(1, 0.6, 1.4))
    lamp('L_haard', 'POINT', 80, (hx, hy - 0.6, 0.4), kleur='#ff9a40')
    box(1.6, 0.5, 0.08, hx, hy, 1.24, mk('donkerhout'))
    plant(3.4, 4.3, s=1.3)

def k_secretariaat():
    # postvakken aan achterwand
    o, _ = plank_kast(0, 4.75, 2.2, 1.0, d=0.35, planken=1)
    o.location.z = 1.0
    for i in range(6):
        for j in range(3):
            x = -0.92 + i*0.37; z = 1.1 + j*0.3
            box(0.02, 0.33, 0.28, x - 0.18, 4.75, z + 0.14, mk('hout'))
            if (i + j) % 2 == 0: box(0.28, 0.25, 0.04, x, 4.72, z + 0.04, mk('papier'))
    box(2.2, 0.02, 0.02, 0, 4.6, 1.4, mk('hout'))
    # lage kast met stapels enveloppen
    box(2.4, 0.6, 0.85, 0, 4.4, 0.425, mk('hout'), naam='postkast')
    for i in range(4):
        for k in range(3 + i % 3):
            box(0.32, 0.22, 0.02, -0.9 + i*0.45, 4.35, 0.86 + k*0.025, mk('papier' if k % 2 else 'creme'), rz=(k*7) % 9 - 4)
    # printer
    box(0.5, 0.4, 0.3, 0.9, 4.45, 1.0, mk('grijs'), naam='printer')
    box(0.35, 0.25, 0.02, 0.9, 4.25, 1.06, mk('papier'))
    # prikbord rechts op zijmuur? -> achterwand rechts
    box(0.9, 0.04, 0.6, 2.3, 4.95, 1.7, M('kurk', '#a8794a', rough=1.0))
    box(0.96, 0.03, 0.66, 2.3, 4.97, 1.7, mk('donkerhout'))
    for (dx, dz, c) in [(-0.25, 0.1, 'papier'), (0.1, 0.15, 'creme'), (0.25, -0.12, 'papier'), (-0.1, -0.15, 'goud')]:
        box(0.18, 0.01, 0.2, 2.3 + dx, 4.92, 1.7 + dz, mk(c))
    plant(-2.0, 4.5)

def k_factuur():
    box(2.4, 0.6, 0.85, -0.3, 4.4, 0.425, mk('hout'), naam='kantoorkast')
    # rekenmachine
    box(0.3, 0.38, 0.06, -1.0, 4.3, 0.88, mk('grijs'), rx=10)
    box(0.24, 0.1, 0.01, -1.0, 4.42, 0.93, M('lcd', '#9ab07a', emit=0.4), rx=10)
    for i in range(4):
        for j in range(3): box(0.05, 0.04, 0.015, -1.07 + j*0.07, 4.17 + i*0.06, 0.92, mk('creme'), rx=10)
    # open kasboek
    for s in (-1, 1):
        box(0.4, 0.5, 0.03, -0.1 + s*0.2, 4.3, 0.88, mk('papier'), ry=s*-6)
    box(0.82, 0.54, 0.02, -0.1, 4.3, 0.86, mk('rood'))
    for i in range(6): box(0.32, 0.01, 0.003, -0.3, 4.15 + i*0.06, 0.9, mk('grijs'))
    # stapels papier
    for k in range(8): box(0.3, 0.4, 0.02, 0.6, 4.35, 0.87 + k*0.022, mk('papier'))
    # archiefkast
    box(0.6, 0.6, 1.6, 1.6, 4.55, 0.8, mk('hout'), naam='archiefkast')
    for i in range(5):
        box(0.5, 0.02, 0.26, 1.6, 4.24, 0.2 + i*0.3, mk('lichthout'))
        box(0.12, 0.03, 0.03, 1.6, 4.22, 0.25 + i*0.3, mk('goud', metal=0.8, rough=0.3))
    # kluis
    box(0.9, 0.8, 1.4, 2.7, 4.4, 0.7, mk('donkergroen', metal=0.4, rough=0.5), naam='kluis')
    cyl(0.14, 0.05, 2.7, 3.98, 0.85, mk('goud', metal=0.8, rough=0.3), rx=90)
    for a in range(4): box(0.03, 0.04, 0.3, 2.7, 3.97, 0.85, mk('goud', metal=0.8, rough=0.3), ry=a*45)
    box(0.08, 0.05, 0.25, 2.4, 3.98, 0.85, mk('goud', metal=0.8, rough=0.3))
    o, zs = plank_kast(-0.3, 4.85, 2.0, 0.3, d=0.25, planken=1); o.location.z = 1.6
    boeken(-1.2, 0.6, 4.85, 1.66, h=0.26)

def k_ontvangst():
    for i, (x, y) in enumerate([(-1.6, 4.5), (-1.0, 4.5), (-1.6, 4.5), (-1.0, 4.5)]):
        krat(x, y, 0 if i < 2 else 0.3)
    krat(-0.4, 4.5, 0)
    # pallet met dozen
    box(1.2, 0.9, 0.04, 0.8, 4.3, 0.02, mk('lichthout'))
    for x in (-0.5, 0, 0.5): box(0.12, 0.9, 0.1, 0.8 + x, 4.3, 0.09, mk('lichthout'))
    box(1.2, 0.9, 0.04, 0.8, 4.3, 0.16, mk('lichthout'))
    for (dx, dy, dz) in [(-0.28, 0, 0.18), (0.28, 0, 0.18), (0, 0, 0.5)]:
        doos(0.8 + dx, 4.3 + dy, dz, s=0.48)
    # roldeur rechts achter
    box(1.8, 0.05, 2.2, 2.5, 4.97, 1.1, mk('grijs', metal=0.5, rough=0.5), naam='roldeur')
    for i in range(16): box(1.8, 0.07, 0.02, 2.5, 4.93, 0.1 + i*0.135, mk('zwart', metal=0.4))
    box(2.0, 0.15, 0.25, 2.5, 4.9, 2.3, mk('grijs', metal=0.5))
    for i in range(8):
        box(0.2, 0.06, 0.08, 1.65 + i*0.24, 4.85, 0.04, M('geel', '#d3ae62') if i % 2 else mk('zwart'))
    # handscanner op tafeltje
    box(0.6, 0.4, 0.04, -2.6, 4.6, 0.7, mk('hout'))
    box(0.05, 0.05, 0.68, -2.6, 4.6, 0.34, mk('donkerhout'))
    box(0.08, 0.16, 0.06, -2.6, 4.55, 0.76, mk('grijs'), rx=20)
    box(0.05, 0.05, 0.14, -2.6, 4.62, 0.72, mk('grijs'), rx=-20)

def k_bierkenner():
    # lange bar
    box(4.2, 0.7, 0.95, 0, 4.0, 0.475, mk('donkerhout'), naam='bar')
    box(4.4, 0.8, 0.06, 0, 4.0, 0.98, mk('hout', rough=0.3), naam='barblad')
    for i in range(7): box(0.5, 0.02, 0.6, -1.8 + i*0.6, 3.64, 0.48, mk('hout'))
    kl = ['#5a2e0c', '#2f3a1a', '#6a4a1a']
    for i in range(6): fles(-1.9 + i*0.22, 4.15, 1.01, kleur=kl[i % 3])
    for i in range(5): blik(-0.4 + i*0.15, 4.1, 1.01, kleur=['#6e7f3a', '#a47b2c', '#3a3a34'][i % 3])
    for i in range(4):   # proefglazen met bier
        cyl(0.045, 0.14, 0.6 + i*0.18, 3.95, 1.08, M('bierglas', '#e0a040', rough=0.1, emit=0.15), r2=0.035)
        cyl(0.046, 0.03, 0.6 + i*0.18, 3.95, 1.16, mk('creme'))
    # boekenplank boven
    o, zs = plank_kast(0, 4.85, 4.0, 0.9, d=0.25, planken=2); o.location.z = 1.35
    boeken(-1.9, -0.2, 4.85, 1.41, h=0.3)
    for i in range(8): fles(0.1 + i*0.22, 4.85, 1.41 + (0.9 - 0.1)/2, kleur=kl[i % 3])
    boeken(-1.9, 1.9, 4.85, 1.81, h=0.28, seed=4)
    # kamado
    kx, ky = 2.9, 4.3
    bol(0.38, kx, ky, 0.85, M('kamado', '#2f4a22', rough=0.35), s=(1, 1, 1.15))
    cyl(0.08, 0.1, kx, ky, 1.32, mk('zwart', metal=0.5))
    for a in (0, 120, 240):
        h = math.radians(a); box(0.05, 0.05, 0.45, kx + math.cos(h)*0.25, ky + math.sin(h)*0.25, 0.22, mk('donkerhout'))
    box(0.25, 0.05, 0.04, kx, ky - 0.4, 0.9, mk('hout'))

def k_studio():
    # fotobox
    bx, by = 0, 4.2
    box(1.3, 0.9, 0.04, bx, by, 0.75, mk('creme', emit=0.0))
    box(1.3, 0.04, 1.0, bx, by + 0.45, 1.25, mk('creme'))
    for s in (-1, 1): box(0.04, 0.9, 1.0, bx + s*0.65, by, 1.25, M('doek', '#e8dcc4', rough=0.9))
    box(1.4, 1.0, 0.75, bx, by, 0.37, mk('hout'))
    blik(bx, by, 0.77, kleur='#6e7f3a', h=0.2)
    lamp('L_box', 'AREA', 6, (bx, by - 0.1, 1.65), kleur='#fff2dc', size=0.8, rot=(0, 0, 0))
    # softboxen
    for s in (-1, 1):
        x = s*1.6
        cyl(0.02, 1.6, x, 4.0, 0.8, mk('zwart', metal=0.5))
        for a in (0, 120, 240):
            h = math.radians(a); box(0.03, 0.03, 0.5, x + math.cos(h)*0.18, 4.0 + math.sin(h)*0.18, 0.2, mk('zwart'), rx=math.cos(h)*25, ry=-math.sin(h)*25)
        box(0.7, 0.3, 0.7, x, 4.0, 1.8, mk('zwart'), rz=s*30)
        box(0.62, 0.02, 0.62, x - s*0.08, 3.85, 1.8, M('softlicht', '#fff4e0', emit=1.2), rz=s*30)
    # camera op statief
    cx, cy = 0, 2.9
    for a in (90, 210, 330):
        h = math.radians(a); box(0.03, 0.03, 1.1, cx + math.cos(h)*0.2, cy + math.sin(h)*0.2, 0.52, mk('zwart'), rx=math.sin(h)*-14, ry=math.cos(h)*14)
    box(0.25, 0.14, 0.17, cx, cy, 1.12, mk('zwart'))
    cyl(0.06, 0.15, cx, cy + 0.12, 1.12, mk('grijs', metal=0.5), rx=90)

def k_etalage():
    o, zs = plank_kast(-0.6, 4.75, 3.0, 1.9, d=0.4, planken=4)
    kl = ['#6e7f3a', '#c78a2a', '#efe6cf', '#a47b2c']
    for r, z in enumerate(zs):
        for i in range(12):
            x = -0.6 - 1.35 + i*0.245
            if r % 2 == 0: blik(x, 4.72, z + 0.02, kleur=kl[(i//3) % 4], h=0.14)
            else: pot(x, 4.72, z + 0.02, kleur=kl[(i//3 + 1) % 4])
    # leeg krijtbord
    box(1.2, 0.04, 0.9, 2.3, 4.96, 1.7, mk('goud', metal=0.6, rough=0.4))
    box(1.08, 0.05, 0.78, 2.3, 4.95, 1.7, M('krijt', '#1f2419', rough=1.0))
    # oude kassa op toonbankje
    box(1.2, 0.6, 0.85, 2.3, 4.5, 0.425, mk('hout'))
    kx, ky = 2.3, 4.45
    box(0.45, 0.4, 0.3, kx, ky, 1.0, mk('goud', metal=0.8, rough=0.3), naam='kassa')
    box(0.45, 0.2, 0.18, kx, ky + 0.1, 1.24, mk('goud', metal=0.8, rough=0.3), rx=-20)
    for i in range(4):
        for j in range(3): cyl(0.025, 0.03, kx - 0.12 + i*0.08, ky - 0.15 + j*0.06, 1.17, mk('creme'))
    plant(3.4, 4.6)

def k_bibliotheek():
    for i, x in enumerate((-2.0, -0.7, 0.6)):
        o, zs = plank_kast(x, 4.75, 1.25, 2.4, d=0.4, planken=6, kleur='donkerhout')
        for z in zs[:]: boeken(x - 0.57, x + 0.57, 4.72, z + 0.02, h=0.3, seed=i*5 + int(z*10))
    # leesfauteuil
    fx, fy = -0.6, 3.6
    box(0.8, 0.7, 0.35, fx, fy, 0.3, mk('donkergroen', rough=0.6))
    box(0.8, 0.2, 0.8, fx, fy + 0.3, 0.7, mk('donkergroen', rough=0.6))
    for s in (-1, 1): box(0.16, 0.7, 0.55, fx + s*0.42, fy, 0.4, mk('donkergroen', rough=0.6))
    # staande lamp
    lx = 0.3
    cyl(0.15, 0.03, lx, 3.9, 0.015, mk('donkergoud', metal=0.8))
    cyl(0.015, 1.4, lx, 3.9, 0.7, mk('donkergoud', metal=0.8))
    cyl(0.25, 0.32, lx, 3.9, 1.5, M('lampkap', '#f0d9a8', emit=1.5), r2=0.15)
    lamp('L_leeslamp', 'POINT', 60, (lx, 3.8, 1.35), kleur='#ffc070')
    # aquarium
    ax, ay = 2.3, 4.55
    box(1.4, 0.6, 0.75, ax, ay, 0.375, mk('donkerhout'))
    box(1.3, 0.5, 0.7, ax, ay, 1.1, M('aquawater', '#3f6f6a', rough=0.1, emit=0.35))
    box(1.36, 0.56, 0.05, ax, ay, 1.47, mk('donkerhout'))
    for (dx, dz) in [(-0.3, 1.1), (0.2, 1.2), (0.35, 0.95)]:
        bol(0.05, ax + dx, ay - 0.26, dz, M('vis', '#e08a2a', emit=0.5), s=(1.6, 0.4, 1))
    for i in range(5): box(0.03, 0.03, 0.3, ax - 0.5 + i*0.25, ay, 0.9, mk('blad'))

def k_onderhoud():
    # serverkast
    sx, sy = -1.8, 4.5
    box(0.8, 0.8, 2.0, sx, sy, 1.0, mk('zwart', metal=0.4, rough=0.5), naam='serverkast')
    for i in range(7):
        box(0.7, 0.02, 0.18, sx, sy - 0.41, 0.3 + i*0.24, mk('grijs', metal=0.5))
        for j in range(4):
            box(0.03, 0.02, 0.03, sx - 0.25 + j*0.07, sy - 0.425, 0.3 + i*0.24,
                M('led_' + str((i + j) % 3), ['#9adf6a', '#ffb347', '#9adf6a'][(i + j) % 3], emit=5))
    # koperen leidingen
    km = mk('koper', metal=0.9, rough=0.3)
    cyl(0.07, 3.6, 0.6, 4.8, 1.9, km, ry=90)
    cyl(0.07, 1.9, -1.0, 4.8, 0.95, km)
    cyl(0.07, 1.9, 2.2, 4.8, 0.95, km)
    cyl(0.06, 1.4, 1.2, 4.8, 1.0, km, ry=90)
    for x in (-1.0, 2.2, 0.6): bol(0.1, x, 4.8, 1.9, km)
    cyl(0.12, 0.08, 1.2, 4.75, 1.0, mk('rood', metal=0.5), rx=90)
    # grote meter
    cyl(0.4, 0.1, 0.6, 4.7, 1.4, mk('koper', metal=0.9, rough=0.3), rx=90)
    cyl(0.34, 0.11, 0.6, 4.69, 1.4, mk('creme'), rx=90)
    box(0.02, 0.02, 0.28, 0.6, 4.62, 1.47, mk('zwart'), ry=40)
    for a in range(0, 360, 30):
        h = math.radians(a); box(0.015, 0.02, 0.05, 0.6 + math.cos(h)*0.28, 4.62, 1.4 + math.sin(h)*0.28, mk('zwart'), ry=-a + 90)
    # werkbank + gereedschapskist
    box(1.4, 0.6, 0.06, 2.6, 4.4, 0.8, mk('hout'))
    for s in (-1, 1): box(0.06, 0.55, 0.78, 2.6 + s*0.62, 4.4, 0.39, mk('donkerhout'))
    box(0.6, 0.3, 0.25, 2.6, 4.4, 0.95, mk('rood', metal=0.4, rough=0.4))
    box(0.3, 0.06, 0.04, 2.6, 4.4, 1.1, mk('zwart'))
    box(0.4, 0.04, 0.02, 0, 0.6, 0.002, mk('grijs', metal=0.5))   # putje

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

KAMERS = [
    ('penthouse', k_penthouse), ('secretariaat', k_secretariaat), ('factuur-prijs', k_factuur),
    ('ontvangst', k_ontvangst), ('bierkenner', k_bierkenner), ('studio', k_studio),
    ('etalage', k_etalage), ('bibliotheek', k_bibliotheek), ('onderhoud', k_onderhoud),
    ('toonbank', k_toonbank), ('inkoop', k_inkoop), ('makerij', k_makerij),
    ('kwaliteit', k_kwaliteit), ('catering', k_catering), ('logistiek', k_logistiek),
    ('vergaderzaal', k_vergaderzaal),
]

# vloer-varianten: kelder/makerij/logistiek/kwaliteit tegels
TEGELVLOER = {'onderhoud', 'makerij', 'logistiek', 'kwaliteit', 'ontvangst', 'studio'}

def bouw_kamer(slug, fn):
    zet_coll('Kamer_' + slug)
    werkplekken()
    fn()
    zet_coll('Kamer_' + slug)
    aankleding(slug)
    if slug not in TEGELVLOER:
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
    interactief(slug)

def alleen_kamer(slug):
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

# ---------- poppetjes ----------
POPPEN = {
    'noor':  dict(huid='#e8b896', haar='#b5461e', stijl='knot', outfit='vest', item='envelop', vrouw=True),
    'bram':  dict(huid='#e2ad88', haar='#5a3820', stijl='kort', baard=True, bril=True, outfit='vest', item='kasboek'),
    'teun':  dict(huid='#e8b896', haar='#3a2414', stijl='pet', outfit='bretels', item='doos'),
    'bente': dict(huid='#c98e66', haar='#16120e', stijl='krul', outfit='schort', item='bierglas', vrouw=True),
    'mats':  dict(huid='#e2ad88', haar='#3a2414', stijl='kort', outfit='vest', item='camera'),
    'roos':  dict(huid='#efc2a0', haar='#b04a1e', stijl='staart', outfit='schortgroen', item='blik', vrouw=True),
    'lou':   dict(huid='#e8b896', haar='#c9c5bd', stijl='grijs', bril=True, snor=True, outfit='vest', item='boek'),
    'job':   dict(huid='#d9a07a', haar='#6a4424', stijl='kort', baard=True, outfit='overall', item='moersleutel'),
    'tess':  dict(huid='#e8b896', haar='#c99a4a', stijl='paard', outfit='schortgroen', item='scanner', vrouw=True),
    'niek':  dict(huid='#e2ad88', haar='#8a5a2a', stijl='kort', outfit='vest', item='klembord'),
    'koen':  dict(huid='#d9a07a', haar='#2a1a10', stijl='kort', baard=True, outfit='schort', item='handschoenen'),
    'isa':   dict(huid='#efc2a0', haar='#2a1a10', stijl='knot', outfit='schortgroen', item='thermometer', vrouw=True),
    'fleur': dict(huid='#c98e66', haar='#6a3a1a', stijl='staart', outfit='vest', item='dienblad', vrouw=True),
    'bas':   dict(huid='#e8b896', haar='#c99a4a', stijl='kort', outfit='bretels', item='rolkar'),
    'mathijs': dict(huid='#e8b896', haar='#5a3820', stijl='kort', baard=True, outfit='vest', item=None, kroon=True),
}
RIJEN = ['typen', 'lopen', 'staan', 'slapen', 'hand-op', 'vast']

# lichaamsmaten (meter)
VOET_Z, SCHEEN, DIJBEEN = 0.04, 0.25, DIJ
HEUP_Z = VOET_Z + SCHEEN + DIJBEEN          # 0.56
ROMP, SCHOUDER_B = 0.40, 0.17
BOVENARM, ONDERARM = 0.21, 0.2
HOOFD_R = 0.18

def bouw_pop(naam, spec):
    zet_coll('Pop_' + naam)
    huid = M('huid_' + naam, spec['huid'], rough=0.6)
    haar = M('haar_' + naam, spec['haar'], rough=0.8)
    shirt = mk('creme', rough=0.8)
    broek = M('broek', '#5a3a22', rough=0.9)
    schoen = M('schoen', '#3a2214', rough=0.6)
    outfit = spec['outfit']
    vestkl = {'vest': '#3f4f22', 'schort': '#8a5a22', 'schortgroen': '#4a5a2a', 'overall': '#6a4424', 'bretels': '#5a3a22'}[outfit]
    vest = M('outfit_' + outfit, vestkl, rough=0.8)

    root = leeg(naam + '_root')
    heup = leeg(naam + '_heup', (0, 0, HEUP_Z), root)
    # romp
    romp = leeg(naam + '_romp', (0, 0, 0), heup)
    box(0.3, 0.2, 0.12, 0, 0, 0.0, broek if outfit != 'overall' else vest, parent=romp, naam='bekken')
    box(0.3, 0.19, ROMP*0.75, 0, 0, ROMP*0.45, shirt, parent=romp, naam='borst')
    box(0.27, 0.17, ROMP*0.25, 0, 0, ROMP*0.88, shirt, parent=romp, naam='schouders')
    if outfit == 'vest':
        for s in (-1, 1): box(0.11, 0.2, ROMP*0.7, s*0.095, -0.003, ROMP*0.42, vest, parent=romp)
        for k in range(3): bol(0.012, 0.02, -0.1, 0.1 + k*0.08, mk('goud', metal=0.8), parent=romp)
    elif outfit in ('schort', 'schortgroen'):
        box(0.26, 0.02, ROMP*0.65, 0, -0.1, ROMP*0.38, vest, parent=romp)
        box(0.3, 0.02, 0.22, 0, -0.105, -0.12, vest, parent=romp)
        for s in (-1, 1): box(0.025, 0.2, 0.02, s*0.1, 0, ROMP*0.78, vest, parent=romp)
    elif outfit == 'overall':
        box(0.24, 0.02, ROMP*0.45, 0, -0.1, ROMP*0.3, vest, parent=romp)
        for s in (-1, 1): box(0.035, 0.205, ROMP*0.5, s*0.08, 0, ROMP*0.6, vest, parent=romp)
    elif outfit == 'bretels':
        for s in (-1, 1): box(0.03, 0.2, ROMP*0.8, s*0.08, 0, ROMP*0.45, vest, parent=romp)
    # hoofd
    nek = leeg(naam + '_nek', (0, 0, ROMP), romp)
    hoofd = leeg(naam + '_hoofd', (0, 0, 0.04), nek)
    hc = HOOFD_R
    bol(hc, 0, 0, hc, huid, s=(1, 0.95, 1.0), parent=hoofd, naam='hoofd')
    bol(0.04, 0, -hc*0.95, hc*0.85, huid, parent=hoofd, naam='neus')
    for s in (-1, 1): bol(0.04, s*hc*0.97, 0, hc*0.95, huid, s=(0.5, 1, 1), parent=hoofd, naam='oor')
    ogen = []
    for s in (-1, 1):
        ogen.append(bol(0.028, s*0.07, -hc*0.95, hc*1.0, mk('zwart'), parent=hoofd, naam='oog'))
        bol(0.035, s*0.11, -hc*0.9, hc*0.72, M('blos', '#e08a70', rough=0.8), s=(1, 0.4, 0.7), parent=hoofd, naam='blos')
    stijl = spec['stijl']
    bol(hc*1.06, 0, hc*0.12, hc*1.22, haar, s=(1, 0.98, 0.82), parent=hoofd, naam='haar')
    if stijl != 'pet': box(hc*1.5, 0.09, hc*0.32, 0, -hc*0.8, hc*1.62, haar, rx=-25, parent=hoofd, naam='pony')
    box(hc*1.9, 0.12, hc*0.9, 0, hc*0.45, hc*0.95, haar, parent=hoofd, naam='haar_achter')
    if spec.get('vrouw'):
        for s in (-1, 1): box(0.07, 0.18, 0.22, s*hc*0.95, 0.04, hc*0.75, haar, parent=hoofd)
    if stijl == 'knot':
        bol(0.1, 0, 0.1, hc*2.05, haar, parent=hoofd)
    elif stijl == 'krul':
        for i in range(9):
            a = math.radians(i*40)
            bol(0.08, math.cos(a)*hc*0.85, 0.08 + math.sin(a)*hc*0.4, hc*(1.5 + 0.25*math.sin(a*2)), haar, parent=hoofd)
        bol(0.11, 0, 0.18, hc*1.2, haar, parent=hoofd)
    elif stijl == 'staart':
        for k in range(4): bol(0.075 - k*0.008, 0, 0.18 + k*0.035, hc*1.4 - k*0.11, haar, parent=hoofd)
    elif stijl == 'paard':
        for k in range(3): bol(0.06, 0, 0.2 + k*0.02, hc*1.5 - k*0.1, haar, parent=hoofd)
    elif stijl == 'pet':
        bol(hc*1.08, 0, 0.0, hc*1.25, M('pet', '#5a5a2a', rough=0.9), s=(1, 1.05, 0.55), parent=hoofd)
        box(hc*1.6, 0.18, 0.03, 0, -hc*1.05, hc*1.42, M('pet', '#5a5a2a', rough=0.9), parent=hoofd, rx=10)
    elif stijl == 'grijs':
        for s in (-1, 1): bol(0.07, s*hc*0.9, 0.02, hc*1.15, haar, parent=hoofd)
        bpy.data.objects[[o.name for o in hoofd.children if o.name.startswith('pony')][0]].scale.z *= 0.4
    if spec.get('baard'):
        bol(hc*0.75, 0, -hc*0.55, hc*0.55, haar, s=(1, 0.7, 0.75), parent=hoofd, naam='baard')
    if spec.get('snor'):
        box(0.1, 0.03, 0.025, 0, -hc*0.98, hc*0.7, haar, parent=hoofd, naam='snor')
    if spec.get('bril'):
        for s in (-1, 1):
            cyl(0.04, 0.01, s*0.065, -hc*0.96, hc*1.08, mk('goud', metal=0.8, rough=0.3), rx=90, v=12, parent=hoofd)
    if spec.get('kroon'):
        g = mk('goud', metal=0.85, rough=0.25)
        cyl(0.11, 0.06, 0, 0.03, hc*2.25, g, v=12, parent=hoofd, naam='kroon')
        for a in range(5):
            h = math.radians(a*72)
            cyl(0.03, 0.08, math.cos(h)*0.095, 0.03 + math.sin(h)*0.095, hc*2.25 + 0.06, g, r2=0.0, v=6, parent=hoofd)
    # armen
    armen = {}
    for s, kant in ((-1, 'L'), (1, 'R')):
        sch = leeg(naam + '_schouder' + kant, (s*SCHOUDER_B, 0, ROMP*0.9), romp)
        cyl(0.05, BOVENARM, 0, 0, -BOVENARM/2, shirt, parent=sch, naam='bovenarm')
        elb = leeg(naam + '_elleboog' + kant, (0, 0, -BOVENARM), sch)
        cyl(0.045, ONDERARM, 0, 0, -ONDERARM/2, shirt, parent=elb, naam='onderarm')
        hand = leeg(naam + '_hand' + kant, (0, 0, -ONDERARM), elb)
        handmat = M('handschoen', '#1a1a18', rough=0.6) if spec['item'] == 'handschoenen' else huid
        bol(0.05 if handmat is huid else 0.065, 0, 0, -0.02, handmat, parent=hand, naam='hand')
        armen[kant] = (sch, elb, hand)
    # benen
    benen = {}
    for s, kant in ((-1, 'L'), (1, 'R')):
        h = leeg(naam + '_heupgew' + kant, (s*0.08, 0, 0), heup)
        cyl(0.065, DIJBEEN, 0, 0, -DIJBEEN/2, broek if outfit != 'overall' else vest, parent=h, naam='dij')
        kn = leeg(naam + '_knie' + kant, (0, 0, -DIJBEEN), h)
        cyl(0.06, SCHEEN, 0, 0, -SCHEEN/2, broek if outfit != 'overall' else vest, parent=kn, naam='scheen')
        box(0.12, 0.2, 0.08, 0, -0.04, -SCHEEN - 0.0, schoen, parent=kn, naam='schoen')
        benen[kant] = (h, kn)
    # item in de rechterhand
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
    elif item == 'thermometer':
        box(0.06, 0.03, 0.1, 0, -0.03, 0.03, mk('zwart'), parent=ip)
        cyl(0.007, 0.2, 0, -0.03, 0.17, mk('rvs', metal=0.9), parent=ip)
    elif item == 'dienblad':
        cyl(0.2, 0.02, 0, -0.08, 0.04, mk('rvs', metal=0.85, rough=0.3), v=20, parent=ip)
        for d in (-0.08, 0.08): cyl(0.035, 0.1, d, -0.08, 0.1, M('bierglas', '#e0a040', rough=0.1, emit=0.15), parent=ip)
    elif item == 'rolkar':
        rm = mk('rvs', metal=0.85, rough=0.3)
        kar = leeg(naam + '_kar', (0, 0, 0), root)
        box(0.45, 0.35, 0.03, 0.35, -0.05, 0.1, rm, parent=kar)
        for sx in (-1, 1): box(0.03, 0.35, 0.75, 0.35 + sx*0.21, -0.05, 0.45, rm, parent=kar)
        box(0.38, 0.3, 0.25, 0.35, -0.05, 0.25, mk('karton', rough=0.9), parent=kar)
        for sx in (-1, 1): cyl(0.04, 0.03, 0.35 + sx*0.17, -0.05, 0.04, mk('zwart'), ry=90, parent=kar)
    return dict(root=root, heup=heup, romp=romp, nek=nek, hoofd=hoofd, armen=armen, benen=benen, ogen=ogen,
                item=itemroot, spec=spec)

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
    for o in p['ogen']: o.scale = (0.028, 0.028, 0.028)
    _r(p['item'])
    V(p['item']).hide_render = False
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
        elif item in ('bierglas', 'blik', 'camera', 'thermometer') and f in (1, 2):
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
        for o in p['ogen']: o.scale = (0.032, 0.028, 0.006)
    elif rij == 'hand-op':
        kijk(p, 10)
        V(p['item']).hide_render = True
        _r(aR[0], y=-165 + [0, 6, 0, -6][f]); _r(aR[1], y=[0, -10, 0, -10][f])
        _r(aL[0], y=8)
        _r(p['hoofd'], x=-6, z=[0, 2, 0, -2][f])
        p['heup'].location = (0, 0, HEUP_Z + [0, 0.01, 0, 0.01][f])
    elif rij == 'vast':
        kijk(p, 15)
        V(p['item']).hide_render = True
        _r(aR[0], x=10, y=-140); _r(aR[1], y=[-113, -125, -113, -100][f])
        _r(aL[0], y=8)
        _r(p['hoofd'], y=[-10, -14, -10, -6][f], x=4)
    bpy.context.view_layer.update()

def sprite_camera():
    zet_coll('Basis')
    ortho = bpy.context.scene['ortho_kamer'] * SPRITE_RES / RENDER_W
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
    for c in bpy.context.scene.collection.children:
        if c.name.startswith('Kamer_') or c.name == 'Basis':
            c.hide_render = True
        if c.name.startswith('Pop_'):
            c.hide_render = c.hide_viewport = (c.name != 'Pop_' + naam)
        if c.name == 'Basis_SpriteLicht': c.hide_render = False

_POPPEN = {}
def render_pop(naam, map_uit):
    s = bpy.context.scene
    alleen_pop(naam)
    cam = bpy.data.objects['Cam_Sprite']; s.camera = cam
    s.render.resolution_x = s.render.resolution_y = SPRITE_RES
    s.render.film_transparent = True
    p = _POPPEN[naam]
    os.makedirs(map_uit, exist_ok=True)
    for ri, rij in enumerate(RIJEN):
        for f in range(4):
            pose(p, rij, f)
            s.render.filepath = os.path.join(map_uit, '%s_%d_%d.png' % (naam, ri, f))
            bpy.ops.render.render(write_still=True)
    reset(p)
    with open(os.path.join(map_uit, naam + '.json'), 'w') as fh:
        json.dump({'cel': 256, 'anker': list(ANKER), 'rijen': RIJEN, 'beelden': 4}, fh)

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
    for naam, spec in POPPEN.items():
        _POPPEN[naam] = bouw_pop(naam, spec)
        reset(_POPPEN[naam])
    # sprite-licht niet in de kamers
    bpy.data.collections['Basis_SpriteLicht'].hide_render = True
    return {'objecten': len(bpy.data.objects)}

def koppel_poppen():
    # na openen van het .blend: zoek de pop-onderdelen terug
    for naam, spec in POPPEN.items():
        g = lambda n: bpy.data.objects[naam + '_' + n]
        _POPPEN[naam] = dict(root=g('root'), heup=g('heup'), romp=g('romp'), nek=g('nek'), hoofd=g('hoofd'),
            armen={k: (g('schouder' + k), g('elleboog' + k), g('hand' + k)) for k in 'LR'},
            benen={k: (g('heupgew' + k), g('knie' + k)) for k in 'LR'},
            ogen=[c for c in g('hoofd').children if c.name.startswith('oog')], item=g('item'), spec=spec)
