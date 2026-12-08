# Hero loop: velvet sheets (periwinkle, indigo, lilac, butter) rippling around a white ceramic shield with a keyhole.
# Every motion is periodic in LOOP frames, so frame LOOP == frame 0 (seamless).
#   D:\blender.exe -b -P art/hero.py -- <outdir> [size] [samples] [frames]
import bpy, bmesh, math, sys, os
from mathutils import Vector
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else os.path.join(os.path.dirname(__file__), "hero")
SIZE = int(argv[1]) if len(argv) > 1 else 1080
SAMPLES = int(argv[2]) if len(argv) > 2 else 48
LOOP = 100
FRAMES = int(argv[3]) if len(argv) > 3 else LOOP
TAU = 2 * math.pi

def lin(h):
    h = h.lstrip("#"); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c) + (1,)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
for dev in ("OPTIX", "CUDA"):
    try:
        prefs.compute_device_type = dev; prefs.get_devices()
        for d in prefs.devices: d.use = d.type == dev
        sc.cycles.device = "GPU"; break
    except Exception: pass
sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = True; sc.render.film_transparent = True
sc.cycles.max_bounces = 6
sc.render.resolution_x = sc.render.resolution_y = SIZE
sc.render.fps = 25; sc.frame_start = 0; sc.frame_end = FRAMES - 1
sc.view_settings.view_transform = "Standard"; sc.view_settings.look = "None"
sc.render.image_settings.file_format = "PNG"; sc.render.image_settings.color_mode = "RGBA"; sc.render.filepath = os.path.join(OUT, "f")

STAGE = "#e8e8e8"
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
bg = w.node_tree.nodes["Background"]; bg.inputs[0].default_value = lin(STAGE); bg.inputs[1].default_value = .55

def mat(name, col, rough=.6, sheen=0., metal=0., coat=0., sss=0.):
    m = bpy.data.materials.new(name); m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    p.inputs["Base Color"].default_value = lin(col); p.inputs["Roughness"].default_value = rough; p.inputs["Metallic"].default_value = metal
    for k, v in (("Sheen Weight", sheen), ("Coat Weight", coat), ("Subsurface Weight", sss)):
        if k in p.inputs: p.inputs[k].default_value = v
    if "Sheen Tint" in p.inputs and sheen: p.inputs["Sheen Tint"].default_value = (1, 1, 1, 1)
    if "Sheen Roughness" in p.inputs: p.inputs["Sheen Roughness"].default_value = .5
    return m

# backdrop catcher so the sheets cast soft shadows onto the stage colour
bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, -2.6))
floor = bpy.context.object; fm = mat("floor", STAGE, 1.0); floor.data.materials.append(fm); floor.is_shadow_catcher = True

# velvet sheets: grids whose z is a sum of periodic waves
SHEETS = [  # colour, centre, size, rotation z, tilt x, base height, phase
    ("#7f7be8", (-3.2, 1.6, -1.6), (11, 8), .45, .12, 0.0, .0),
    ("#5650c0", (3.4, 2.4, -1.9), (11, 8), -.55, .08, 0.0, 1.3),
    ("#f5e48a", (-2.6, -3.4, -2.4), (11, 6.5), -.25, .06, 0.0, 3.4),
    ("#c4c1fb", (1.6, -3.0, -2.15), (9, 6), .95, -.08, 0.0, 2.1),
    ("#a9a5f3", (4.6, -.8, -1.8), (7, 6), 1.35, -.04, 0.0, 4.6),
]
sheets = []
for i, (col, c, (sx, sy), rz, tx, _, ph) in enumerate(SHEETS):
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=120, y_subdivisions=80, size=1, location=c)
    o = bpy.context.object; o.scale = (sx, sy, 1); o.rotation_euler = (tx, 0, rz)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(mat(f"velvet{i}", col, 1.0, sheen=1.0))
    tex = bpy.data.textures.new(f"n{i}", "CLOUDS"); tex.noise_scale = .35
    dsp = o.modifiers.new("d", "DISPLACE"); dsp.texture = tex; dsp.strength = .07; dsp.mid_level = .5
    sol = o.modifiers.new("s", "SOLIDIFY"); sol.thickness = .12
    sub = o.modifiers.new("sub", "SUBSURF"); sub.levels = 1; sub.render_levels = 1
    bpy.ops.object.shade_smooth()
    base = [v.co.copy() for v in o.data.vertices]
    sheets.append((o, base, ph))

def ripple(x, y, t, ph):
    z = 0
    for (kx, ky, a, n) in ((1.3, .4, .42, 1), (-.6, 1.5, .28, 2), (2.3, -.9, .12, 3), (.35, -.8, .5, 1), (3.1, 1.7, .06, 2)):
        z += a * math.sin(kx * x + ky * y + ph + TAU * n * t)
    # gather toward the centre so sheets look like they cushion the shield
    r = math.hypot(x, y); z += .9 * math.exp(-r * r / 7.0)
    return z

def update(scene, *_):
    t = (scene.frame_current % LOOP) / LOOP
    for o, base, ph in sheets:
        vs = o.data.vertices
        for v, b in zip(vs, base):
            v.co.z = b.z + ripple(b.x, b.y, t, ph)
        o.data.update()
    # shield bob and sway, also periodic
    sh.location.z = 1.1 + .14 * math.sin(TAU * t)
    sh.rotation_euler = (math.radians(48) + .05 * math.sin(TAU * t + 1), .07 * math.sin(TAU * t), math.radians(-14) + .09 * math.sin(TAU * t + .5))

# ceramic shield: outline extruded with a deep bevel, keyhole cut through the face
S = [(x / 10 * 1.0, 1.5) for x in range(0, 11)]                       # flat top
S += [(1.0 + .15 * math.sin(a), 1.35 + .15 * math.cos(a)) for a in [k / 8 * math.pi / 2 for k in range(1, 9)]]  # rounded corner
S += [(1.15, 1.35 - k / 6 * 1.05) for k in range(1, 7)]               # straight side
P0, P1, P2 = (1.15, .3), (1.15, -.95), (0.0, -1.7)
S += [((1 - u) ** 2 * P0[0] + 2 * (1 - u) * u * P1[0] + u * u * P2[0], (1 - u) ** 2 * P0[1] + 2 * (1 - u) * u * P1[1] + u * u * P2[1]) for u in [k / 16 for k in range(1, 17)]]
pts = S + [(-x, y) for x, y in reversed(S[1:-1])]
pts = pts[:-1] if pts[-1] == pts[0] else pts
bm = bmesh.new(); verts = [bm.verts.new((x, y, 0)) for x, y in pts]; bm.faces.new(verts)
me = bpy.data.meshes.new("shield"); bm.to_mesh(me); bm.free()
sh = bpy.data.objects.new("shield", me); sc.collection.objects.link(sh)
bpy.context.view_layer.objects.active = sh; sh.select_set(True)
ext = sh.modifiers.new("e", "SOLIDIFY"); ext.thickness = .42; ext.offset = 0
bev = sh.modifiers.new("b", "BEVEL"); bev.width = .16; bev.segments = 8; bev.limit_method = "NONE"
bpy.ops.object.modifier_apply(modifier="e"); bpy.ops.object.modifier_apply(modifier="b")
# keyhole cutter
bpy.ops.mesh.primitive_cylinder_add(radius=.28, depth=2, location=(0, .35, 0)); c1 = bpy.context.object
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -.18, 0)); c2 = bpy.context.object; c2.scale = (.24, .78, 2)
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
for cut in (c1, c2):
    bo = sh.modifiers.new("cut", "BOOLEAN"); bo.operation = "DIFFERENCE"; bo.object = cut; bo.solver = "EXACT"
    bpy.context.view_layer.objects.active = sh; bpy.ops.object.modifier_apply(modifier="cut"); cut.hide_render = True; cut.hide_viewport = True
sh.data.materials.append(mat("ceramic", "#f4f4f6", .22, coat=1.0, sss=.05))
bpy.ops.object.select_all(action="DESELECT"); sh.select_set(True); bpy.context.view_layer.objects.active = sh; bpy.ops.object.shade_smooth()
sh.scale = (1.45, 1.45, 1.45); sh.location.y = -.2

# lights + camera
def area(loc, rot, size, power, col="#ffffff"):
    l = bpy.data.lights.new("a", "AREA"); l.size = size; l.energy = power; l.color = lin(col)[:3]
    o = bpy.data.objects.new("a", l); o.location = loc; o.rotation_euler = rot; sc.collection.objects.link(o)
area((4, -4, 7), (math.radians(40), 0, math.radians(45)), 6, 420)
area((-6, 2, 5), (math.radians(55), 0, math.radians(-110)), 5, 220, "#d9d6ff")
area((0, 6, 3), (math.radians(-70), 0, 0), 4, 160, "#fff3c8")
cam = bpy.data.cameras.new("c"); cam.lens = 50; cam.dof.use_dof = True; cam.dof.aperture_fstop = 5.6
co = bpy.data.objects.new("c", cam); sc.collection.objects.link(co); sc.camera = co
co.location = (0, -12.5, 8.2); co.rotation_euler = (math.radians(57), 0, 0); cam.dof.focus_object = sh

bpy.app.handlers.frame_change_pre.clear(); bpy.app.handlers.frame_change_pre.append(update)
sc.frame_set(0); update(sc)
os.makedirs(OUT, exist_ok=True)
if FRAMES == 1:
    sc.render.filepath = os.path.join(OUT, "still.png"); bpy.ops.render.render(write_still=True)
else:
    bpy.ops.render.render(animation=True)
print("done", OUT)
