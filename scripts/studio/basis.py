"""Blender-studio proef: één 44cl-blik in de vaste set (olijf wand, staal tafel).
Gebruik: python3 studio.py <etiket.png> <uit.png> [breedte] [samples]"""
import bpy, bmesh, math, sys, mathutils
import numpy as np

MODUS, uit = sys.argv[1], sys.argv[2]   # MODUS: opzet | uv
BR = int(sys.argv[3]) if len(sys.argv) > 3 else 800
SAMPLES = int(sys.argv[4]) if len(sys.argv) > 4 else 64
KEY = float(sys.argv[5]) if len(sys.argv) > 5 else 22

bpy.ops.wm.read_homefile(use_empty=True, use_factory_startup=True)
sc = bpy.context.scene

# --- blik 44cl in meters: 150 hoog, 66 breed ---
# BLIK: 33 (115x66), sleek (145x58), 44 (150x66), 50 (168x66). AFWERKING: papier | bedrukt
BLIK = sys.argv[6] if len(sys.argv) > 6 else "44"
AFW = sys.argv[7] if len(sys.argv) > 7 else "papier"
HMM, DMM = {"33": (115, 66), "sleek": (145, 58), "44": (150, 66), "50": (168, 66)}[BLIK]
R, HT = DMM / 2000, HMM / 1000
VUL = HMM / 240
LID = 0.0272                       # 202-deksel, voor alle blikken gelijk
sch = HT - 0.0155                  # begin van de schouder
def r_nek(f): return R - f * (R - LID)
prof = [(0.0001, 0.0085), (R * 0.36, 0.0075), (R * 0.61, 0.003), (R * 0.77, 0.0), (R * 0.83, 0.0005), (R * 0.91, 0.002), (R * 0.976, 0.0045), (R, 0.0070)]
prof += [(R, z) for z in np.linspace(0.012, sch, 12)]
prof += [(r_nek(0.12), sch + 0.003), (r_nek(0.36), sch + 0.0065), (r_nek(0.65), sch + 0.0095), (r_nek(0.87), sch + 0.012), (LID, sch + 0.014),
         (LID + 0.0002, HT), (LID - 0.0004, HT + 0.0003), (LID - 0.0012, HT - 0.0005), (LID - 0.0014, HT - 0.003), (0.020, HT - 0.0032), (0.0001, HT - 0.0032)]
if AFW == "papier":
    Z0, Z1 = 0.0069, HT - 0.0239       # papieren etiket: kaal aluminium erboven en eronder
else:
    Z0, Z1 = 0.0070, sch + 0.0015      # bedrukt blik: de hele romp
N = 160
bm = bmesh.new(); uvl = bm.loops.layers.uv.new()
rings = [[bm.verts.new((r * math.sin(2 * math.pi * (i / N - 0.5)), -r * math.cos(2 * math.pi * (i / N - 0.5)), z)) for i in range(N + 1)] for r, z in prof]
for j in range(len(rings) - 1):
    for i in range(N):
        vs = [rings[j][i], rings[j][i + 1], rings[j + 1][i + 1], rings[j + 1][i]]
        f = bm.faces.new(vs)
        for lp in f.loops:
            k = vs.index(lp.vert)
            lp[uvl].uv = ((i + (1 if k in (1, 2) else 0)) / N, (lp.vert.co.z - Z0) / (Z1 - Z0))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
me = bpy.data.meshes.new("blik"); bm.to_mesh(me); bm.free()
blik = bpy.data.objects.new("Blik", me); sc.collection.objects.link(blik)
for p in me.polygons: p.use_smooth = True

m = bpy.data.materials.new("BlikMat"); m.use_nodes = True
n, l = m.node_tree.nodes, m.node_tree.links; n.clear()
out = n.new("ShaderNodeOutputMaterial")
alu = n.new("ShaderNodeBsdfPrincipled"); alu.inputs["Base Color"].default_value = (0.80, 0.81, 0.83, 1); alu.inputs["Metallic"].default_value = 1; alu.inputs["Roughness"].default_value = 0.2
lab = n.new("ShaderNodeBsdfPrincipled"); lab.inputs["Roughness"].default_value = 0.5 if AFW == "papier" else 0.25
uv = n.new("ShaderNodeUVMap")
img = n.new("ShaderNodeRGB"); img.outputs[0].default_value = (0.82, 0.82, 0.80, 1)
sep = n.new("ShaderNodeSeparateXYZ")
ge = n.new("ShaderNodeMath"); ge.operation = 'GREATER_THAN'; ge.inputs[1].default_value = 0.0
le = n.new("ShaderNodeMath"); le.operation = 'LESS_THAN'; le.inputs[1].default_value = 1.0
mul = n.new("ShaderNodeMath"); mul.operation = 'MULTIPLY'
mix = n.new("ShaderNodeMixShader")
l.new(uv.outputs["UV"], sep.inputs[0])
l.new(sep.outputs["Y"], ge.inputs[0]); l.new(sep.outputs["Y"], le.inputs[0])
l.new(ge.outputs[0], mul.inputs[0]); l.new(le.outputs[0], mul.inputs[1])
l.new(img.outputs[0], lab.inputs["Base Color"])
l.new(mul.outputs[0], mix.inputs[0]); l.new(alu.outputs[0], mix.inputs[1]); l.new(lab.outputs[0], mix.inputs[2])
l.new(mix.outputs[0], out.inputs[0])
me.materials.append(m)

# --- schaduwvanger op de tafel (de set zelf komt uit de foto) ---
bpy.ops.mesh.primitive_plane_add(size=2, location=(0, 0, 0)); vanger = bpy.context.object
vanger.is_shadow_catcher = True
# --- licht: grote softbox links, smalle strip rechts, zacht van boven ---
def area(naam, loc, size, power, doel=(0, 0, 0.075)):
    d = bpy.data.lights.new(naam, 'AREA'); d.energy = power; d.shape = 'RECTANGLE'; d.size = size[0]; d.size_y = size[1]
    o = bpy.data.objects.new(naam, d); o.location = loc; sc.collection.objects.link(o)
    t = bpy.data.objects.new(naam + "_doel", None); t.location = doel; sc.collection.objects.link(t)
    o.constraints.new('TRACK_TO').target = t
area("Softbox", (-0.42, -0.30, 0.22), (0.45, 0.65), KEY)
area("Strip", (0.26, 0.16, 0.12), (0.03, 0.5), KEY*0.6)
area("Boven", (0.0, -0.10, 0.55), (0.5, 0.3), KEY*0.04)
w = bpy.data.worlds.new("W"); sc.world = w; w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (0.02, 0.02, 0.02, 1)

# --- camera: zo gekozen dat de voet op 82% staat en het blik 63% van de hoogte vult (net als de huidige studio) ---
from bpy_extras.object_utils import world_to_camera_view
cd = bpy.data.cameras.new("Cam"); cd.lens = 85; cd.sensor_fit = 'VERTICAL'; cd.sensor_height = 36
cam = bpy.data.objects.new("Camera", cd); sc.collection.objects.link(cam); sc.camera = cam
sc.render.resolution_x = BR; sc.render.resolution_y = BR * 3 // 2
HOOG = 0.10   # cameradoogte: iets boven de tafel, kijkt licht omlaag
best = None
for d10 in range(40, 130):
    d = d10 / 100
    for p10 in range(0, 200):
        pitch = math.radians(p10 / 10)
        cam.location = (0, -d, HOOG); cam.rotation_euler = (math.radians(90) - pitch, 0, 0)
        bpy.context.view_layer.update()
        onder = 1 - world_to_camera_view(sc, cam, mathutils.Vector((0, -R, 0))).y
        boven = 1 - world_to_camera_view(sc, cam, mathutils.Vector((0, 0, HT))).y
        fout = (onder - 0.82) ** 2 + ((onder - boven) - VUL) ** 2
        if best is None or fout < best[0]: best = (fout, d, pitch)
_, d, pitch = best
cam.location = (0, -d, HOOG); cam.rotation_euler = (math.radians(90) - pitch, 0, 0)
print("camera", round(d, 3), round(math.degrees(pitch), 2))

if MODUS == "uv":
    n.clear()
    o2 = n.new("ShaderNodeOutputMaterial"); em = n.new("ShaderNodeEmission"); uv2 = n.new("ShaderNodeUVMap")
    sp = n.new("ShaderNodeSeparateXYZ"); cb = n.new("ShaderNodeCombineXYZ")
    g2 = n.new("ShaderNodeMath"); g2.operation = 'GREATER_THAN'; g2.inputs[1].default_value = 0.0
    l2 = n.new("ShaderNodeMath"); l2.operation = 'LESS_THAN'; l2.inputs[1].default_value = 1.0
    m2 = n.new("ShaderNodeMath"); m2.operation = 'MULTIPLY'
    l.new(uv2.outputs["UV"], sp.inputs[0]); l.new(sp.outputs["X"], cb.inputs["X"]); l.new(sp.outputs["Y"], cb.inputs["Y"])
    l.new(sp.outputs["Y"], g2.inputs[0]); l.new(sp.outputs["Y"], l2.inputs[0]); l.new(g2.outputs[0], m2.inputs[0]); l.new(l2.outputs[0], m2.inputs[1])
    l.new(m2.outputs[0], cb.inputs["Z"]); l.new(cb.outputs[0], em.inputs["Color"]); l.new(em.outputs[0], o2.inputs[0])
    vanger.hide_render = True
    for o in list(sc.objects):
        if o.type == 'LIGHT': o.hide_render = True
    sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0, 0, 0, 1)
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = MODUS != 'uv'
sc.render.resolution_percentage = 100; sc.render.film_transparent = True
if MODUS == "uv":
    sc.view_settings.view_transform = 'Raw'; sc.render.filter_size = 0.01; sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '32'; sc.render.film_transparent = False
else:
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.view_settings.exposure = -0.7
sc.render.filepath = uit
bpy.ops.render.render(write_still=True)
