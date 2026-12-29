"""Basisfles in de vaste set. Vorm uit een profiel (straal per hoogte), maat in mm.
python3 fles.py <modus: opzet|licht|uv> <uit> <breedte> <samples> <profiel.json> <hoogte_mm> <diameter_mm> <etiket_onder> <etiket_boven> <etiket_hoek>
- opzet: kale fles (bruin glas, bier, dop) zonder etiket -> voor Gemini
- licht: zelfde scène met een wit papieren etiket -> hoe het licht op het etiket valt
- uv:    alleen het etiket, emissie (u, v, masker) -> waar elk stukje etiket komt"""
import bpy, bmesh, math, sys, json, mathutils
from bpy_extras.object_utils import world_to_camera_view

a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
MODUS, UIT, BR, SAMPLES = a[0], a[1], int(a[2]), int(a[3])
PROF = json.load(open(a[4]))["profiel"]
HMM, DMM = float(a[5]), float(a[6])
E0, E1, EHOEK = float(a[7]), float(a[8]), math.radians(float(a[9]))
HT, R = HMM / 1000, DMM / 2000
VUL = min(HMM / 320, 0.78)

bpy.ops.wm.read_homefile(use_empty=True, use_factory_startup=True)
sc = bpy.context.scene

def draai(naam, punten, N=128, uvband=None):
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new()
    hoek0, hoek1 = (-math.pi, math.pi) if uvband is None else uvband
    rings = [[bm.verts.new((r * math.sin(hoek0 + (hoek1 - hoek0) * i / N), -r * math.cos(hoek0 + (hoek1 - hoek0) * i / N), z)) for i in range(N + 1)] for r, z in punten]
    for j in range(len(rings) - 1):
        for i in range(N):
            vs = [rings[j][i], rings[j][i + 1], rings[j + 1][i + 1], rings[j + 1][i]]
            f = bm.faces.new(vs)
            for lp in f.loops:
                k = vs.index(lp.vert)
                lp[uvl].uv = ((i + (1 if k in (1, 2) else 0)) / N, (j + (1 if k in (2, 3) else 0)) / (len(rings) - 1))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(naam); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(naam, me); sc.collection.objects.link(o)
    for p in me.polygons: p.use_smooth = True
    return o

# fles: profiel (fractie hoogte, fractie diameter)
pts = [(max(0.0005, R * d), HT * f) for f, d in PROF]
pts[0] = (0.0005, 0.0); pts[-1] = (0.0005, HT)
fles = draai("Fles", pts)
bier = draai("Bier", [(max(0.0004, r * 0.93), z) for r, z in pts if z < HT * 0.80] + [(0.0004, HT * 0.80)])
# dop
bpy.ops.mesh.primitive_cylinder_add(radius=R * 0.45, depth=0.007, location=(0, 0, HT - 0.0035)); dop = bpy.context.object
# etiket: dun papier net om het glas, alleen de band
r_et = R * 1.004
etiket = draai("Etiket", [(r_et, HT * E0), (r_et, HT * E1)], N=96, uvband=(-EHOEK, EHOEK))

def mat(naam, **kw):
    m = bpy.data.materials.new(naam); m.use_nodes = True; p = m.node_tree.nodes["Principled BSDF"]
    for k, v in kw.items(): p.inputs[k].default_value = v
    return m
fles.data.materials.append(mat("Glas", **{"Base Color": (0.35, 0.16, 0.04, 1), "Transmission Weight": 1.0, "Roughness": 0.05, "IOR": 1.5}))
bier.data.materials.append(mat("Bier", **{"Base Color": (0.8, 0.45, 0.1, 1), "Transmission Weight": 0.85, "Roughness": 0.1, "IOR": 1.33}))
dop.data.materials.append(mat("Dop", **{"Base Color": (0.03, 0.03, 0.03, 1), "Metallic": 1.0, "Roughness": 0.3}))
etiket.data.materials.append(mat("Papier", **{"Base Color": (0.82, 0.82, 0.80, 1), "Roughness": 0.6}))

bpy.ops.mesh.primitive_plane_add(size=2, location=(0, 0, 0)); vanger = bpy.context.object; vanger.is_shadow_catcher = True

def area(naam, loc, size, power, doel=(0, 0, 0.09)):
    d = bpy.data.lights.new(naam, 'AREA'); d.energy = power; d.shape = 'RECTANGLE'; d.size = size[0]; d.size_y = size[1]
    o = bpy.data.objects.new(naam, d); o.location = loc; sc.collection.objects.link(o)
    t = bpy.data.objects.new(naam + "_doel", None); t.location = doel; sc.collection.objects.link(t)
    o.constraints.new('TRACK_TO').target = t
area("Softbox", (-0.42, -0.30, 0.25), (0.45, 0.75), 10)
area("Strip", (0.26, 0.16, 0.14), (0.03, 0.6), 6)
area("Achter", (0.0, 0.35, 0.15), (0.4, 0.6), 4)        # licht door het glas
w = bpy.data.worlds.new("W"); sc.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (0.02, 0.02, 0.02, 1)

cd = bpy.data.cameras.new("Cam"); cd.lens = 85; cd.sensor_fit = 'VERTICAL'; cd.sensor_height = 36
cam = bpy.data.objects.new("Camera", cd); sc.collection.objects.link(cam); sc.camera = cam
sc.render.resolution_x = BR; sc.render.resolution_y = BR * 3 // 2
best = None
for d10 in range(40, 160):
    d = d10 / 100
    for p10 in range(0, 200):
        pitch = math.radians(p10 / 10)
        cam.location = (0, -d, 0.10); cam.rotation_euler = (math.radians(90) - pitch, 0, 0)
        bpy.context.view_layer.update()
        onder = 1 - world_to_camera_view(sc, cam, mathutils.Vector((0, -R, 0))).y
        boven = 1 - world_to_camera_view(sc, cam, mathutils.Vector((0, 0, HT))).y
        fout = (onder - 0.82) ** 2 + ((onder - boven) - VUL) ** 2
        if best is None or fout < best[0]: best = (fout, d, pitch)
_, d, pitch = best
cam.location = (0, -d, 0.10); cam.rotation_euler = (math.radians(90) - pitch, 0, 0)

if MODUS == "opzet":
    etiket.hide_render = True
if MODUS == "uv":
    m = etiket.data.materials[0]; n, l = m.node_tree.nodes, m.node_tree.links; n.clear()
    o2 = n.new("ShaderNodeOutputMaterial"); em = n.new("ShaderNodeEmission"); uv2 = n.new("ShaderNodeUVMap")
    sp = n.new("ShaderNodeSeparateXYZ"); cb = n.new("ShaderNodeCombineXYZ")
    l.new(uv2.outputs["UV"], sp.inputs[0]); l.new(sp.outputs["X"], cb.inputs["X"]); l.new(sp.outputs["Y"], cb.inputs["Y"])
    cb.inputs["Z"].default_value = 1.0
    l.new(cb.outputs[0], em.inputs["Color"]); l.new(em.outputs[0], o2.inputs[0])
    for o in (fles, bier, dop, vanger): o.hide_render = True
    for o in list(sc.objects):
        if o.type == 'LIGHT': o.hide_render = True

sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = SAMPLES
sc.cycles.use_denoising = MODUS != "uv"
sc.render.resolution_percentage = 100
if MODUS == "uv":
    sc.view_settings.view_transform = 'Raw'; sc.render.filter_size = 0.01
    sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '32'
else:
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.view_settings.exposure = -0.5
sc.render.filepath = UIT
bpy.ops.render.render(write_still=True)
print("camera", round(d, 3), round(math.degrees(pitch), 2))
