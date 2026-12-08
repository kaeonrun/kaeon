# Service icons sheet, 1920x1080 on transparent film (composited on #100c20 later): an ML-DSA key,
# a verifier block with a tick, and an agent head. Centres at x = 369, 950, 1540 px (the page crops 520 px squares).
# Motion is periodic in LOOP frames.   D:\blender.exe -b -P art/icons.py -- <outdir> [samples] [frames]
import bpy, math, sys, os
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else os.path.join(os.path.dirname(__file__), "icons")
SAMPLES = int(argv[1]) if len(argv) > 1 else 48
LOOP = 100
FRAMES = int(argv[2]) if len(argv) > 2 else LOOP
TAU = 2 * math.pi
def lin(h):
    h = h.lstrip("#"); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c) + (1,)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene; sc.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
for dev in ("OPTIX", "CUDA"):
    try:
        prefs.compute_device_type = dev; prefs.get_devices()
        for d in prefs.devices: d.use = d.type == dev
        sc.cycles.device = "GPU"; break
    except Exception: pass
sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = True; sc.render.film_transparent = True
sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
sc.render.fps = 25; sc.frame_start = 0; sc.frame_end = FRAMES - 1
sc.view_settings.view_transform = "Standard"
sc.render.image_settings.file_format = "PNG"; sc.render.image_settings.color_mode = "RGBA"; sc.render.filepath = os.path.join(OUT, "f")
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = lin("#2a2550"); w.node_tree.nodes["Background"].inputs[1].default_value = .6

def mat(name, col, rough=.25, coat=1.0, emit=0.):
    m = bpy.data.materials.new(name); m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = lin(col); p.inputs["Roughness"].default_value = rough
    if "Coat Weight" in p.inputs: p.inputs["Coat Weight"].default_value = coat
    if emit and "Emission Strength" in p.inputs: p.inputs["Emission Color"].default_value = lin(col); p.inputs["Emission Strength"].default_value = emit
    return m
LIL, IND, BUT, WHT = mat("lil", "#c4c1fb"), mat("ind", "#7d78e6"), mat("but", "#f8ec9e"), mat("wht", "#f6f6fb", .18)

def rbox(size, loc, m, r=.18, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc); o = bpy.context.object; o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    b = o.modifiers.new("b", "BEVEL"); b.width = r; b.segments = 8; b.limit_method = "NONE"
    o.data.materials.append(m); bpy.ops.object.shade_smooth(); o.parent = parent; return o
def empty(x):
    e = bpy.data.objects.new("g", None); sc.collection.objects.link(e); e.location = (x, 0, 0); return e

UNIT = 100  # px per world unit with ortho scale 19.2
X = [(369 - 960) / UNIT, (950 - 960) / UNIT, (1540 - 960) / UNIT]
groups = []
# 1. ML-DSA key: lilac body, indigo panel, butter lattice dots, ring on top
g1 = empty(X[0])
rbox((1.5, 2.1, .42), (0, -.15, 0), LIL, .2, g1)
rbox((1.12, 1.45, .1), (0, -.3, .2), IND, .08, g1)
for j in range(5):
    for i in range(4):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=.075, location=(-.36 + i * .24 + (j % 2) * .12 - .06, -.85 + j * .27, .27)); d = bpy.context.object; d.data.materials.append(BUT); bpy.ops.object.shade_smooth(); d.parent = g1
bpy.ops.mesh.primitive_torus_add(major_radius=.34, minor_radius=.1, location=(0, 1.12, 0)); r = bpy.context.object; r.data.materials.append(LIL); bpy.ops.object.shade_smooth(); r.parent = g1
groups.append(g1)
# 2. verifier block: indigo rounded block, white tick on the face, butter base slab
g2 = empty(X[1])
rbox((2.0, 1.7, .8), (0, .1, 0), IND, .26, g2)
rbox((2.3, .35, 1.0), (0, -1.0, 0), BUT, .12, g2)
for (cx, cy, ln, ang) in ((-.32, .02, .62, -.85), (.2, .2, 1.05, .9)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(cx, cy, .44), rotation=(0, 0, ang)); t = bpy.context.object; t.scale = (ln, .2, .14)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); bv = t.modifiers.new("b", "BEVEL"); bv.width = .08; bv.segments = 6; bv.limit_method = "NONE"
    t.data.materials.append(WHT); bpy.ops.object.shade_smooth(); t.parent = g2
groups.append(g2)
# 3. agent head: butter head, lilac visor, white eyes, antenna
g3 = empty(X[2])
rbox((2.0, 1.6, 1.3), (0, -.1, 0), BUT, .38, g3)
rbox((1.5, .7, .2), (0, 0, .62), IND, .14, g3)
for ex in (-.36, .36):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.15, location=(ex, 0, .74)); e = bpy.context.object; e.data.materials.append(WHT); bpy.ops.object.shade_smooth(); e.parent = g3
bpy.ops.mesh.primitive_cylinder_add(radius=.06, depth=.5, location=(0, .9, 0), rotation=(math.pi / 2, 0, 0)); a = bpy.context.object; a.data.materials.append(LIL); a.parent = g3
bpy.ops.mesh.primitive_uv_sphere_add(radius=.16, location=(0, 1.2, 0)); b = bpy.context.object; b.data.materials.append(LIL); bpy.ops.object.shade_smooth(); b.parent = g3
for ex in (-1.05, 1.05):
    bpy.ops.mesh.primitive_cylinder_add(radius=.22, depth=.25, location=(ex, -.1, 0), rotation=(0, math.pi / 2, 0)); ear = bpy.context.object; ear.data.materials.append(LIL); bpy.ops.object.shade_smooth(); ear.parent = g3
groups.append(g3)

for g in groups: g.scale = (1.35, 1.35, 1.35)
def update(scene, *_):
    t = (scene.frame_current % LOOP) / LOOP
    for k, g in enumerate(groups):
        ph = k * 2.1
        g.rotation_euler = (.28 + .1 * math.sin(TAU * t + ph), .55 * math.sin(TAU * t + ph), .05 * math.sin(TAU * t * 2 + ph))
        g.location.y = .08 * math.sin(TAU * t + ph)

def area(loc, rot, size, power, col="#ffffff"):
    l = bpy.data.lights.new("a", "AREA"); l.size = size; l.energy = power; l.color = lin(col)[:3]
    o = bpy.data.objects.new("a", l); o.location = loc; o.rotation_euler = rot; sc.collection.objects.link(o)
area((3, 4, 8), (math.radians(-25), math.radians(15), 0), 8, 900)
area((-8, -2, 3), (math.radians(80), 0, math.radians(-80)), 6, 500, "#b9b4ff")
area((8, 2, 2), (math.radians(80), 0, math.radians(80)), 6, 350, "#fff1b8")
cam = bpy.data.cameras.new("c"); cam.type = "ORTHO"; cam.ortho_scale = 19.2
co = bpy.data.objects.new("c", cam); sc.collection.objects.link(co); sc.camera = co; co.location = (0, 0, 20)
bpy.app.handlers.frame_change_pre.clear(); bpy.app.handlers.frame_change_pre.append(update)
sc.frame_set(0); update(sc); os.makedirs(OUT, exist_ok=True)
if FRAMES == 1: sc.render.filepath = os.path.join(OUT, "still.png"); bpy.ops.render.render(write_still=True)
else: bpy.ops.render.render(animation=True)
print("done", OUT)
