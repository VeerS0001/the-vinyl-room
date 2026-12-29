"""The Vinyl Room, modelled and lit in Blender (Cycles).

The website shows photographs of this scene. Run with Blender's Python package (bpy 5):

    python room.py --layout wide --mode dark  --out plates          # empty sleeve and label, no tonearm
    python room.py --layout wide --mode light --out plates          # same, with a white sleeve and label
    python room.py --layout wide --mode arm --frames 0-12 --out plates
    python room.py --layout wide --mode bare  --out plates          # just the platter, with the record lifted off

An installed Blender works too: blender -b --python room.py -- --layout wide --mode bare

dark + light let the page relight any album cover: cover = dark + (light - dark) * artwork.
Units are metres; x is right, y is away from the camera, z is up.
"""
import argparse
import json
import math
import os
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

ap = argparse.ArgumentParser()
ap.add_argument("--layout", choices=["wide", "tall"], default="wide")
ap.add_argument("--mode", choices=["dark", "light", "arm", "bare", "beauty"], default="beauty")
ap.add_argument("--frames", default="0")
ap.add_argument("--scale", type=float, default=1.0)
ap.add_argument("--samples", type=int, default=128)
ap.add_argument("--out", default="plates")
ap.add_argument("--device", choices=["cpu", "gpu"], default="gpu")
ap.add_argument("--gpu", choices=["ONEAPI", "CUDA", "OPTIX", "HIP", "METAL"], default="ONEAPI")
ap.add_argument("--threads", type=int, default=0, help="0 uses every core")
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:])
# Only the dark plate carries fine detail; the others denoise cleanly from fewer samples.
args.samples = min(args.samples, {"light": 40, "arm": 20}.get(args.mode, args.samples))
WIDE = args.layout == "wide"

SIZE = (2048, 1152) if WIDE else (1080, 2160)

# Turntable geometry -------------------------------------------------------------------
TT = Vector((0.075, 0.0, 0.0)) if WIDE else Vector((0.0, -0.05, 0.0))   # middle of the plinth
SPINDLE = TT + Vector((-0.055, 0.0, 0.0))
PIVOT = TT + Vector((0.160, 0.105, 0.0))
TOP = 0.100            # top of the plinth
RECORD_Z = 0.1235      # playing surface
RECORD_R = 0.1505
LABEL_R = 0.050
ARM_L = 0.254

# Tonearm frames: swing in from the rest, drop, then track across the record.
SWING, DROP, TRACK = 18, 3, 18
FRAMES = SWING + DROP + TRACK


def arm_pose(i):
    """Frame number -> (angle away from the spindle in degrees, lift in degrees)."""
    rest, outer, inner = 47.0, 34.0, 15.0
    lift = 2.6
    if i < SWING:
        t = i / (SWING - 1)
        ease = t * t * (3 - 2 * t)
        up = lift * min(1.0, t * 5)
        return rest + (outer - rest) * ease, up
    if i < SWING + DROP:
        return outer, lift * (1 - (i - SWING + 1) / DROP)
    t = (i - SWING - DROP + 1) / TRACK
    return outer + (inner - outer) * t, 0.0


# Scene helpers ------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
if "cycles" not in bpy.context.preferences.addons:
    import addon_utils
    addon_utils.enable("cycles", default_set=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"


def link(obj, mat=None, smooth=True):
    if obj.name not in scene.collection.objects:
        scene.collection.objects.link(obj)
    if mat:
        obj.data.materials.clear()
        obj.data.materials.append(mat)
    if smooth and obj.type == "MESH":
        for p in obj.data.polygons:
            p.use_smooth = True
    return obj


def box(name, size, loc, mat, bevel=0.002, rot=(0, 0, 0), segments=4):
    x, y, z = (s / 2 for s in size)
    verts = [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    obj = link(bpy.data.objects.new(name, mesh), mat, smooth=bevel > 0)
    obj.location, obj.rotation_euler = loc, rot
    if bevel:
        m = obj.modifiers.new("bevel", "BEVEL")
        m.width, m.segments, m.harden_normals = bevel, segments, True
    return obj


def lathe(name, profile, loc, mat, steps=160, rot=(0, 0, 0), sharp=35):
    """Spins (radius, height) points around z."""
    verts, faces = [], []
    n = len(profile)
    for s in range(steps):
        a = 2 * math.pi * s / steps
        verts += [(r * math.cos(a), r * math.sin(a), z) for r, z in profile]
    for s in range(steps):
        for k in range(n - 1):
            a, b = s * n + k, ((s + 1) % steps) * n + k
            faces.append((a, b, b + 1, a + 1))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.validate()
    obj = link(bpy.data.objects.new(name, mesh), mat)
    obj.location, obj.rotation_euler = loc, rot
    m = obj.modifiers.new("weld", "WELD")
    m.merge_threshold = 1e-6
    mesh.set_sharp_from_angle(angle=math.radians(sharp))
    return obj


def tube(name, points, radius, mat, cyclic=False):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions, curve.bevel_depth, curve.bevel_resolution = "3D", radius, 8
    curve.use_fill_caps = True
    sp = curve.splines.new("BEZIER")
    sp.bezier_points.add(len(points) - 1)
    for bp, p in zip(sp.bezier_points, points):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    sp.use_cyclic_u, sp.resolution_u = cyclic, 24
    obj = bpy.data.objects.new(name, curve)
    scene.collection.objects.link(obj)
    curve.materials.append(mat)
    return obj


class Nodes:
    """A small wrapper so materials read as formulas."""

    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.t = self.mat.node_tree
        self.t.nodes.clear()
        self.out = self.t.nodes.new("ShaderNodeOutputMaterial")

    def put(self, socket, value):
        if isinstance(value, bpy.types.NodeSocket):
            self.t.links.new(value, socket)
        elif value is not None:
            if socket.type == "RGBA" and len(value) == 3:
                value = (*value, 1)
            socket.default_value = value

    def node(self, kind, out=0, props=None, **inputs):
        n = self.t.nodes.new(kind)
        for k, v in (props or {}).items():
            setattr(n, k, v)
        for k, v in inputs.items():
            self.put(n.inputs[int(k[1:]) if k[0] == "i" and k[1:].isdigit() else k.replace("_", " ")], v)
        return n.outputs[out]

    def math(self, op, a, b=None, c=None):
        n = self.t.nodes.new("ShaderNodeMath")
        n.operation = op
        for i, v in enumerate((a, b, c)):
            if v is not None:
                self.put(n.inputs[i], v)
        return n.outputs[0]

    def coords(self, scale=(1, 1, 1), offset=(0, 0, 0)):
        c = self.t.nodes.new("ShaderNodeTexCoord").outputs["Object"]
        return self.node("ShaderNodeMapping", Vector=c, Scale=scale, Location=offset)

    def noise(self, vector, scale=1.0, detail=4.0, rough=0.5, distortion=0.0):
        return self.node("ShaderNodeTexNoise", 0, Vector=vector, Scale=scale, Detail=detail, Roughness=rough, Distortion=distortion)

    def ramp(self, value, stops):
        n = self.t.nodes.new("ShaderNodeValToRGB")
        self.put(n.inputs[0], value)
        e = n.color_ramp.elements
        while len(e) < len(stops):
            e.new(0.5)
        for el, (pos, col) in zip(e, stops):
            el.position = pos
            el.color = (*col, 1) if len(col) == 3 else col
        return n.outputs[0]

    def mix(self, factor, a, b, mode="MIX"):
        n = self.t.nodes.new("ShaderNodeMix")
        n.data_type, n.blend_type = "RGBA", mode
        self.put(n.inputs[0], factor)
        self.put(n.inputs[6], a)
        self.put(n.inputs[7], b)
        return n.outputs[2]

    def bump(self, height, strength=0.2, distance=0.001):
        return self.node("ShaderNodeBump", Height=height, Strength=strength, Distance=distance)

    def principled(self, **inputs):
        s = self.node("ShaderNodeBsdfPrincipled", 0, None, **inputs)
        self.t.links.new(s, self.out.inputs[0])
        return self.mat


def plain(name, color, roughness=0.5, metallic=0.0, **more):
    return Nodes(name).principled(Base_Color=color, Roughness=roughness, Metallic=metallic, **more)


# Materials ----------------------------------------------------------------------------
def wood(name, dark, mid, light, axis="x", ring=210.0, gloss=0.32, coat=0.35, offset=(0, 0, 0)):
    """Plain-sawn timber: growth rings cut by a flat saw, plus fibres and open pores."""
    n = Nodes(name)
    order = {"x": lambda l, w: (l, w, w), "y": lambda l, w: (w, l, w), "z": lambda l, w: (w, w, l)}[axis]
    warp = n.noise(n.coords(order(1.3, 5.0), offset), 1.0, 3, 0.5)
    fine_warp = n.noise(n.coords(order(5.0, 30.0), offset), 1.0, 3, 0.55)
    sep = n.t.nodes.new("ShaderNodeSeparateXYZ")
    n.put(sep.inputs[0], n.coords((1, 1, 1), offset))
    across, depth = {"x": (1, 2), "y": (0, 2), "z": (0, 1)}[axis]
    u = n.math("ADD", sep.outputs[across], n.math("MULTIPLY", n.math("SUBTRACT", warp, 0.5), 0.13))
    v = n.math("ADD", sep.outputs[depth], 0.21)
    radius = n.math("SQRT", n.math("ADD", n.math("MULTIPLY", u, u), n.math("MULTIPLY", v, v)))
    radius = n.math("ADD", radius, n.math("MULTIPLY", fine_warp, 0.012))
    rings = n.math("FRACT", n.math("MULTIPLY", radius, ring / 6.283))
    rings = n.math("POWER", rings, 2.2)
    fibre = n.noise(n.coords(order(7, 520), offset), 1.0, 5, 0.65)
    streak = n.noise(n.coords(order(1.2, 46), offset), 1.0, 4, 0.6)
    tone = n.math("ADD", n.math("MULTIPLY", rings, 0.24), n.math("MULTIPLY", fibre, 0.42))
    tone = n.math("ADD", tone, n.math("MULTIPLY", streak, 0.42))
    color = n.ramp(tone, [(0.30, light), (0.55, mid), (0.82, dark)])
    pores = n.noise(n.coords(order(42, 1500), offset), 1.0, 2, 0.5)
    pores = n.ramp(pores, [(0.60, (0, 0, 0)), (0.70, (1, 1, 1))])
    color = n.mix(n.math("MULTIPLY", pores, 0.55), color, tuple(c * 0.35 for c in dark))
    smudge = n.noise(n.coords((9, 9, 9), offset), 1.0, 4, 0.6)
    rough = n.math("ADD", gloss, n.math("MULTIPLY", n.math("SUBTRACT", smudge, 0.5), 0.16))
    height = n.math("SUBTRACT", n.math("MULTIPLY", fibre, 0.25), pores)
    return n.principled(Base_Color=color, Roughness=rough, Normal=n.bump(height, 0.22, 0.0004),
                        Coat_Weight=coat, Coat_Roughness=0.22)


TABLE = wood("table", (0.050, 0.013, 0.006), (0.125, 0.036, 0.015), (0.215, 0.070, 0.028), offset=(0.3, 0.12, 0.02))
WALNUT = wood("walnut", (0.022, 0.010, 0.005), (0.070, 0.031, 0.015), (0.135, 0.066, 0.033), ring=420, gloss=0.38,
              coat=0.2, offset=(1.7, 0.03, 0.05))


def plaster():
    n = Nodes("plaster")
    big = n.noise(n.coords((1.6, 1.6, 1.6)), 1.0, 5, 0.55)
    trowel = n.noise(n.coords((14, 14, 26)), 1.0, 6, 0.6, 0.4)
    grit = n.noise(n.coords((420, 420, 420)), 1.0, 3, 0.6)
    color = n.ramp(big, [(0.3, (0.50, 0.385, 0.275)), (0.7, (0.60, 0.475, 0.345))])
    height = n.math("ADD", trowel, n.math("MULTIPLY", grit, 0.18))
    return n.principled(Base_Color=color, Roughness=0.85, Normal=n.bump(height, 0.28, 0.0022))


def vinyl():
    n = Nodes("vinyl")
    sep = n.t.nodes.new("ShaderNodeSeparateXYZ")
    n.put(sep.inputs[0], n.coords())
    r = n.math("SQRT", n.math("ADD", n.math("MULTIPLY", sep.outputs[0], sep.outputs[0]), n.math("MULTIPLY", sep.outputs[1], sep.outputs[1])))
    ring = n.node("ShaderNodeCombineXYZ", X=r)
    loud = n.noise(ring, 520, 5, 0.7)      # louder passages have wider, duller grooves
    song = n.noise(ring, 70, 2, 0.5)
    gap = 0.0
    for at, width in ((0.1280, 0.0007), (0.1115, 0.0007), (0.0965, 0.0007), (0.0800, 0.0007), (0.1470, 0.0022), (0.0560, 0.0050)):
        gap = n.math("MAXIMUM", gap, n.math("LESS_THAN", n.math("ABSOLUTE", n.math("SUBTRACT", r, at)), width))
    rough = n.math("ADD", 0.20, n.math("ADD", n.math("MULTIPLY", loud, 0.13), n.math("MULTIPLY", song, 0.10)))
    rough = n.math("ADD", n.math("MULTIPLY", rough, n.math("SUBTRACT", 1.0, gap)), n.math("MULTIPLY", gap, 0.10))
    aniso = n.math("MULTIPLY", n.math("SUBTRACT", 1.0, gap), 0.88)
    tangent = n.node("ShaderNodeTangent", 0, {"direction_type": "RADIAL", "axis": "Z"})
    height = n.math("ADD", n.math("MULTIPLY", loud, 0.6), n.math("MULTIPLY", gap, -0.8))
    return n.principled(Base_Color=(0.0065, 0.006, 0.006), Roughness=rough, Anisotropic=aniso, Tangent=tangent,
                        Specular_IOR_Level=0.62, Normal=n.bump(height, 0.10, 0.00025))


def brushed(name, color, roughness=0.24, radial=True):
    n = Nodes(name)
    scratches = n.noise(n.coords((30, 30, 2600)), 1.0, 3, 0.6)
    more = {}
    if radial:
        more = {"Anisotropic": 0.6, "Tangent": n.node("ShaderNodeTangent", 0, {"direction_type": "RADIAL", "axis": "Z"})}
    return n.principled(Base_Color=color, Metallic=1.0, Roughness=n.math("ADD", roughness, n.math("MULTIPLY", scratches, 0.08)), **more)


def paint(name, color, roughness):
    n = Nodes(name)
    peel = n.noise(n.coords((900, 900, 900)), 1.0, 2, 0.5)
    wear = n.noise(n.coords((22, 22, 22)), 1.0, 5, 0.6)
    return n.principled(Base_Color=n.ramp(wear, [(0.2, tuple(c * 0.93 for c in color)), (0.8, color)]),
                        Roughness=n.math("ADD", roughness, n.math("MULTIPLY", n.math("SUBTRACT", wear, 0.5), 0.14)),
                        Normal=n.bump(peel, 0.05, 0.0002))


def clear_glass(name, tint):
    """Glass that lets light through in a straight line, so the bulb still lights the room."""
    n = Nodes(name)
    glass = n.node("ShaderNodeBsdfGlass", Color=tint, Roughness=0.0, IOR=1.45)
    clear = n.node("ShaderNodeBsdfTransparent", Color=tint)
    path = n.t.nodes.new("ShaderNodeLightPath")
    through = n.math("MAXIMUM", path.outputs["Is Shadow Ray"], path.outputs["Is Diffuse Ray"])
    mixed = n.node("ShaderNodeMixShader", i0=through, i1=glass, i2=clear)
    n.t.links.new(mixed, n.out.inputs[0])
    return n.mat


def glow(name, color, strength):
    n = Nodes(name)
    n.t.links.new(n.node("ShaderNodeEmission", Color=color, Strength=strength), n.out.inputs[0])
    return n.mat


CREAM = paint("cream", (0.62, 0.55, 0.44), 0.42)
CHROME = plain("chrome", (0.80, 0.77, 0.73), 0.07, 1.0)
SATIN = brushed("satin", (0.72, 0.69, 0.65), 0.20)
BRASS = brushed("brass", (0.62, 0.40, 0.17), 0.20)
BRONZE = brushed("bronze", (0.20, 0.115, 0.055), 0.28)
BLACK = plain("black", (0.012, 0.011, 0.011), 0.38)
RUBBER = plain("rubber", (0.016, 0.015, 0.014), 0.85)
light_cover = args.mode in ("light",)
if args.mode == "beauty":
    COVER = plain("cover", (0.16, 0.05, 0.03), 0.42, Coat_Weight=0.25, Coat_Roughness=0.2)
    LABEL = plain("label", (0.45, 0.13, 0.06), 0.6)
else:
    a = 0.80 if light_cover else 0.0
    COVER = plain("cover", (a, a, a), 0.42, Coat_Weight=0.25, Coat_Roughness=0.2)
    LABEL = plain("label", (a, a, a), 0.6)

# The room -----------------------------------------------------------------------------
WALL_Y = 0.43
box("wall", (6, 0.1, 4), (0, WALL_Y + 0.05, 1.2), plaster(), 0)
box("table", (3.4, 1.35, 0.04), (0, WALL_Y - 0.675 - 0.002, -0.02), TABLE, 0.004)


def turntable():
    box("plinth", (0.440, 0.352, 0.074), TT + Vector((0, 0, 0.049)), WALNUT, 0.0035)
    box("deck", (0.434, 0.346, 0.014), TT + Vector((0, 0, TOP - 0.007)), CREAM, 0.0016)
    box("reveal", (0.430, 0.342, 0.006), TT + Vector((0, 0, 0.0865)), BLACK, 0)
    for sx in (-1, 1):
        for sy in (-1, 1):
            lathe("foot", [(0, 0), (0.021, 0), (0.022, 0.002), (0.022, 0.012), (0, 0.012)], TT + Vector((sx * 0.185, sy * 0.14, 0)), RUBBER, 48)
    # Platter with a polished lip, felt mat, record, label and spindle
    lathe("platter", [(0, 0), (0.1440, 0), (0.1475, 0.0015), (0.1490, 0.004), (0.1490, 0.0165), (0.1478, 0.0185), (0.1455, 0.0190), (0, 0.0190)],
          SPINDLE + Vector((0, 0, TOP + 0.002)), SATIN, 256)
    lathe("mat", [(0, 0), (0.144, 0), (0.144, 0.0010), (0, 0.0010)], SPINDLE + Vector((0, 0, TOP + 0.021)), RUBBER, 200)
    e = RECORD_R
    if args.mode != "bare":
        lathe("record", [(0, 0), (e - 0.0015, 0), (e, 0.0006), (e, 0.0013), (e - 0.0014, 0.0019), (e - 0.004, 0.0015), (0.0520, 0.0015), (0.0505, 0.0019), (0, 0.0019)],
              SPINDLE + Vector((0, 0, RECORD_Z - 0.0017)), vinyl(), 360, sharp=60)
        lathe("label", [(0, 0), (LABEL_R - 0.0002, 0), (LABEL_R, 0.0001), (LABEL_R - 0.0002, 0.0003), (0, 0.0003)],
              SPINDLE + Vector((0, 0, RECORD_Z + 0.0002)), LABEL, 200)
    lathe("spindle", [(0, 0), (0.0036, 0), (0.0036, 0.008), (0.0030, 0.0098), (0.0014, 0.0110), (0, 0.0113)],
          SPINDLE + Vector((0, 0, RECORD_Z)), CHROME, 48)
    # Speed knob, lamp and arm-side hardware
    knob = TT + Vector((0.170, -0.130, TOP))
    lathe("knob ring", [(0, 0), (0.0170, 0), (0.0170, 0.0012), (0, 0.0012)], knob, BLACK, 80)
    lathe("knob", [(0, 0), (0.0135, 0), (0.0138, 0.001), (0.0136, 0.0125), (0.0128, 0.0138), (0, 0.0141)], knob + Vector((0, 0, 0.001)), BRASS, 80)
    box("knob mark", (0.0012, 0.008, 0.0004), knob + Vector((-0.002, -0.006, 0.0151)), BLACK, 0, rot=(0, 0, -0.35))
    lathe("pilot rim", [(0, 0), (0.0048, 0), (0.0048, 0.0018), (0.0036, 0.0022), (0, 0.0022)], TT + Vector((0.128, -0.134, TOP)), CHROME, 48)
    lathe("pilot", [(0.0030, 0), (0.0026, 0.0014), (0.0014, 0.0022), (0, 0.0025)], TT + Vector((0.128, -0.134, TOP + 0.0018)), glow("pilot", (1.0, 0.16, 0.03), 2.2), 32)
    # Tonearm base: fixed parts
    p = PIVOT + Vector((0, 0, TOP))
    lathe("arm plate", [(0, 0), (0.0300, 0), (0.0305, 0.0008), (0.0305, 0.0038), (0.0295, 0.0045), (0, 0.0045)], p, SATIN, 128)
    lathe("arm post", [(0, 0), (0.0195, 0), (0.0195, 0.022), (0.0180, 0.0235), (0, 0.0235)], p + Vector((0, 0, 0.0045)), BLACK, 96)
    # Cue lever and arm rest
    lathe("cue post", [(0, 0), (0.0042, 0), (0.0042, 0.026), (0, 0.027)], p + Vector((0.034, -0.030, 0)), BLACK, 40)
    tube("cue lever", [p + Vector((0.034, -0.030, 0.0225)), p + Vector((0.038, -0.048, 0.026)), p + Vector((0.040, -0.062, 0.033))], 0.0016, CHROME)
    a = math.radians(math.degrees(math.atan2(SPINDLE.y - PIVOT.y, SPINDLE.x - PIVOT.x)) + 47.0)
    rest = PIVOT + Vector((math.cos(a), math.sin(a), 0)) * 0.128 + Vector((0, 0, TOP))
    lathe("rest post", [(0, 0), (0.0050, 0), (0.0050, 0.002), (0.0032, 0.0034), (0.0032, 0.0290), (0, 0.0295)], rest, CHROME, 40)
    side = Vector((-math.sin(a), math.cos(a), 0))
    tube("rest cradle", [rest + side * 0.0080 + Vector((0, 0, 0.0420)), rest + side * 0.0070 + Vector((0, 0, 0.0325)), rest + Vector((0, 0, 0.0300)),
                         rest - side * 0.0070 + Vector((0, 0, 0.0325)), rest - side * 0.0080 + Vector((0, 0, 0.0390))], 0.0017, BLACK)


def tonearm(angle, lift):
    """Everything that moves with the arm, built along +x and then swung into place."""
    z = RECORD_Z + 0.0190
    root = bpy.data.objects.new("arm", None)
    scene.collection.objects.link(root)
    root.location = PIVOT + Vector((0, 0, z))
    base = math.atan2(SPINDLE.y - PIVOT.y, SPINDLE.x - PIVOT.x)
    root.rotation_euler = (0, -math.radians(lift), base + math.radians(angle))
    parts = []
    along = (0, math.pi / 2, 0)
    parts.append(lathe("yoke", [(0, -0.0155), (0.0150, -0.0155), (0.0160, -0.0145), (0.0160, -0.0110), (0.0145, -0.0100), (0, -0.0100)], (0, 0, 0), SATIN, 96))
    for s in (-1, 1):
        parts.append(box("yoke arm", (0.0150, 0.0036, 0.0250), (0, s * 0.0125, -0.0005), SATIN, 0.0014))
        parts.append(lathe("bearing", [(0, 0), (0.0040, 0), (0.0040, 0.0020), (0.0030, 0.0028), (0, 0.0028)], (0, s * 0.0143, 0.0030), BRASS, 40, rot=(-s * math.pi / 2, 0, 0)))
    parts.append(lathe("hub", [(0, -0.0170), (0.0085, -0.0170), (0.0092, -0.0160), (0.0092, 0.0160), (0.0085, 0.0170), (0, 0.0170)], (0, 0, 0.001), BLACK, 80, rot=along))
    length = ARM_L - 0.0360
    parts.append(lathe("arm tube", [(0, 0), (0.0045, 0), (0.0045, length * 0.45), (0.0041, length), (0, length)], (0.0150, 0, 0), CHROME, 64, rot=along))
    parts.append(lathe("arm collar", [(0, 0), (0.0062, 0), (0.0066, 0.0006), (0.0066, 0.0100), (0.0062, 0.0106), (0, 0.0106)], (0.0150, 0, 0), SATIN, 64, rot=along))
    parts.append(lathe("counter rod", [(0, 0), (0.0042, 0), (0.0042, 0.0700), (0, 0.0700)], (-0.0820, 0, 0), CHROME, 48, rot=along))
    parts.append(lathe("counterweight", [(0, 0), (0.0165, 0), (0.0178, 0.0012), (0.0178, 0.0250), (0.0165, 0.0262), (0, 0.0262)], (-0.0710, 0, -0.0010), SATIN, 128, rot=along))
    parts.append(lathe("weight dial", [(0, 0), (0.0150, 0), (0.0156, 0.0006), (0.0156, 0.0066), (0.0150, 0.0072), (0, 0.0072)], (-0.0440, 0, -0.0010), BLACK, 128, rot=along))
    # Headshell, turned in slightly towards the spindle
    head = bpy.data.objects.new("head", None)
    scene.collection.objects.link(head)
    head.location, head.rotation_euler = (ARM_L - 0.0230, 0, 0), (0, math.radians(3.0), math.radians(-19))
    head_parts = [
        lathe("head collar", [(0, 0), (0.0050, 0), (0.0054, 0.0005), (0.0054, 0.0110), (0, 0.0115)], (-0.0070, 0, 0), SATIN, 64, rot=along),
        box("headshell", (0.0340, 0.0170, 0.0026), (0.0195, 0, 0.0004), BLACK, 0.0011),
        box("cartridge", (0.0190, 0.0150, 0.0105), (0.0200, 0, -0.0062), plain("cartridge", (0.030, 0.012, 0.009), 0.28), 0.0014),
        box("cart mount", (0.0175, 0.0165, 0.0020), (0.0200, 0, -0.0012), BRASS, 0.0005),
        tube("finger lift", [(0.0240, 0.0080, 0.0012), (0.0245, 0.0150, 0.0016), (0.0250, 0.0210, 0.0048)], 0.0011, CHROME),
        tube("cantilever", [(0.0240, 0, -0.0108), (0.0262, 0, -0.0140), (0.0275, 0, -0.0182)], 0.0005, CHROME),
    ]
    for dy in (-0.0050, 0.0050):
        head_parts.append(lathe("screw", [(0, 0), (0.0017, 0), (0.0017, 0.0010), (0, 0.0014)], (0.0205, dy, 0.0016), CHROME, 24))
    for p in head_parts:
        p.parent = head
    head.parent = root
    for p in parts:
        p.parent = root
    return root


def sleeve(center, base_z, turn, lean=9.0):
    """An LP sleeve leaning on a small wooden stand. Returns the cover's corners (TL, TR, BR, BL)."""
    root = bpy.data.objects.new("sleeve root", None)
    scene.collection.objects.link(root)
    root.location, root.rotation_euler = (center[0], center[1], base_z), (0, 0, math.radians(turn))
    size, depth, lift = 0.314, 0.0042, 0.0165
    parts = [box("stand", (0.345, 0.078, 0.0150), (0, 0.010, 0.0075), WALNUT, 0.0022),
             box("stand lip", (0.345, 0.0085, 0.0120), (0, -0.0247, 0.0205), WALNUT, 0.0018)]
    for x in (-0.09, 0.09):
        parts.append(box("stand back", (0.020, 0.0090, 0.180), (x, 0.0330, 0.0980), WALNUT, 0.002, rot=(-math.radians(lean), 0, 0)))
    tilt = bpy.data.objects.new("tilt", None)
    scene.collection.objects.link(tilt)
    tilt.location, tilt.rotation_euler = (0, -0.0150, lift), (-math.radians(lean), 0, 0)
    tilt.parent = root
    body = box("sleeve", (size, depth, size), (0, depth / 2 + 0.0002, size / 2), plain("card", (0.030, 0.026, 0.022), 0.6), 0.0008, segments=3)
    s = size / 2 - 0.0006
    mesh = bpy.data.meshes.new("cover")
    mesh.from_pydata([(-s, 0, 0.0006), (s, 0, 0.0006), (s, 0, size - 0.0006), (-s, 0, size - 0.0006)], [], [(0, 1, 2, 3)])
    cover = link(bpy.data.objects.new("cover", mesh), COVER, False)
    body.parent = cover.parent = tilt
    for p in parts:
        p.parent = root
    bpy.context.view_layer.update()
    v = [cover.matrix_world @ x.co for x in mesh.vertices]
    return [v[3], v[2], v[1], v[0]]


def picture(cx, cz, w, h):
    """A framed print with a warm light hidden behind it."""
    y = WALL_Y - 0.030
    bar, deep = 0.016, 0.026
    for sx in (-1, 1):
        box("frame side", (bar, deep, h), (cx + sx * (w - bar) / 2, y, cz), wood_v, 0.0016)
    for sz in (-1, 1):
        box("frame rail", (w - 2 * bar, deep, bar), (cx, y, cz + sz * (h - bar) / 2), WALNUT, 0.0016)
    mat_board = plain("mat board", (0.40, 0.34, 0.265), 0.9)
    box("mat board", (w - bar, 0.003, h - bar), (cx, y + 0.004, cz), mat_board, 0)
    n = Nodes("print")
    cloud = n.noise(n.coords((3.0, 3.0, 5.5), (0.2, 0, 0.35)), 1.0, 6, 0.55, 0.5)
    ink = n.ramp(cloud, [(0.42, (0.0035, 0.003, 0.003)), (0.62, (0.022, 0.015, 0.010)), (0.80, (0.075, 0.045, 0.024))])
    box("print", (w - bar - 0.105, 0.001, h - bar - 0.105), (cx, y + 0.0015, cz), n.principled(Base_Color=ink, Roughness=0.5), 0)
    box("glazing", (w - bar, 0.0015, h - bar), (cx, y - 0.006, cz), clear_glass("glazing", (0.97, 0.97, 0.96)), 0)
    led = glow("led", (1.0, 0.62, 0.32), 24)
    for sx in (-1, 1):
        box("led", (0.006, 0.004, h - 0.06), (cx + sx * (w / 2 - 0.022), WALL_Y - 0.0145, cz), led, 0)
    for sz in (-1, 1):
        box("led", (w - 0.06, 0.004, 0.006), (cx, WALL_Y - 0.0145, cz + sz * (h / 2 - 0.022)), led, 0)


wood_v = wood("walnut upright", (0.022, 0.010, 0.005), (0.070, 0.031, 0.015), (0.135, 0.066, 0.033), axis="z", ring=420, gloss=0.38, coat=0.2)


def lamp(loc, s=1.0, strength=105):
    """A smoked-glass table lamp on a turned bronze foot."""
    loc = Vector(loc)
    foot = [(0, 0), (0.0600, 0), (0.0615, 0.0015), (0.0600, 0.0050), (0.0480, 0.0120), (0.0330, 0.0230), (0.0225, 0.0400), (0.0180, 0.0620),
            (0.0190, 0.0820), (0.0250, 0.1000), (0.0310, 0.1080), (0.0320, 0.1120), (0.0300, 0.1150), (0, 0.1150)]
    lathe("lamp foot", [(r * s, z * s) for r, z in foot], loc, BRONZE, 160, sharp=60)
    outer = [(0.0560, 0.0980), (0.0640, 0.1000), (0.0655, 0.1040), (0.0655, 0.2150)]
    outer += [(0.0655 * math.cos(t), 0.2150 + 0.0655 * math.sin(t)) for t in [math.pi / 2 * k / 18 for k in range(1, 19)]]
    inner = [(max(0.0, r - 0.0022), z - (0.0022 if z > 0.23 else 0)) for r, z in reversed(outer)]
    lathe("lamp shade", [(r * s, z * s) for r, z in outer + inner], loc, clear_glass("smoked glass", (0.95, 0.85, 0.68)), 160, sharp=80)
    lathe("lamp socket", [(0, 0.1150 * s), (0.0145 * s, 0.1150 * s), (0.0145 * s, 0.1420 * s), (0, 0.1430 * s)], loc, BRASS, 64)
    bulb = [(0.0120, 0.1420), (0.0135, 0.1500), (0.0205, 0.1640), (0.0255, 0.1780), (0.0262, 0.1880), (0.0235, 0.2000), (0.0165, 0.2090), (0.0070, 0.2130), (0, 0.2135)]
    lathe("bulb", [(r * s, z * s) for r, z in bulb], loc, glow("bulb", (1.0, 0.60, 0.29), strength), 64)


def papers(loc, turn):
    """A few loose liner-note sheets. Returns the top sheet's corners (TL, TR, BR, BL)."""
    n = Nodes("paper")
    tooth = n.noise(n.coords((700, 700, 700)), 1.0, 3, 0.6)
    age = n.noise(n.coords((10, 10, 10)), 1.0, 4, 0.6)
    sheet = n.principled(Base_Color=n.ramp(age, [(0.25, (0.50, 0.43, 0.32)), (0.75, (0.66, 0.585, 0.46))]), Roughness=0.8, Normal=n.bump(tooth, 0.12, 0.0002))
    w, d = 0.268, 0.190
    top = None
    for i, (dx, dy, da) in enumerate(((-0.020, 0.012, 7.5), (0.008, -0.007, -3.0), (-0.009, 0.003, 3.2), (0, 0, 0))):
        verts, faces, nx, ny = [], [], 24, 16
        for iy in range(ny + 1):
            for ix in range(nx + 1):
                u, v = ix / nx - 0.5, iy / ny - 0.5
                curl = 0.0011 * i + 0.020 * max(0.0, u + v - 0.62) ** 2 + 0.010 * max(0.0, -u - v - 0.62) ** 2
                verts.append((u * w, v * d, curl))
        for iy in range(ny):
            for ix in range(nx):
                k = iy * (nx + 1) + ix
                faces.append((k, k + 1, k + nx + 2, k + nx + 1))
        mesh = bpy.data.meshes.new("sheet")
        mesh.from_pydata(verts, [], faces)
        obj = link(bpy.data.objects.new("sheet", mesh), sheet)
        obj.modifiers.new("solid", "SOLIDIFY").thickness = 0.0005
        obj.location = (loc[0] + dx, loc[1] + dy, 0.0008)
        obj.rotation_euler = (0, 0, math.radians(turn + da))
        top = obj
    bpy.context.view_layer.update()
    z = 0.0011 * 3
    return [top.matrix_world @ Vector(c) for c in ((-w / 2, d / 2, z), (w / 2, d / 2, z), (w / 2, -d / 2, z), (-w / 2, -d / 2, z))]


def area(name, loc, target, size, power, color):
    light = bpy.data.lights.new(name, "AREA")
    light.shape, light.size, light.size_y = "RECTANGLE", size[0], size[1]
    light.energy, light.color = power, color
    obj = bpy.data.objects.new(name, light)
    scene.collection.objects.link(obj)
    obj.location = loc
    obj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return obj


def beam(name, loc, target, size, spread, power, color):
    obj = area(name, loc, target, (size, size), power, color)
    obj.data.spread = math.radians(spread)


turntable()
corners = {}
if WIDE:
    corners["sleeve"] = sleeve((-0.375, 0.165), 0.0, 6.0)
    picture(0.200, 0.655, 0.46, 0.42)
    lamp((0.500, 0.195, 0))
    corners["paper"] = papers((0.478, -0.150), -9.0)
    area("window", (-1.1, -1.5, 1.35), (-0.15, 0.1, 0.12), (1.0, 1.2), 5.0, (1.0, 0.82, 0.64))
    beam("sleeve light", (-0.62, -0.75, 1.15), (-0.375, 0.165, 0.17), 0.22, 44, 1.0, (1.0, 0.80, 0.58))
    area("wall wash", (-0.62, 0.20, 1.30), (-0.52, 0.43, 0.40), (0.35, 0.05), 4.2, (1.0, 0.66, 0.38))
    area("record light", (-0.16, 0.34, 1.05), tuple(SPINDLE + Vector((0, 0, 0.12))), (0.20, 0.05), 6.5, (1.0, 0.78, 0.55))
else:
    # On a phone the sleeve and lamp stand on a low ledge behind the turntable.
    box("ledge", (0.86, 0.165, 0.150), (0, WALL_Y - 0.0835, 0.075), WALNUT, 0.003)
    corners["sleeve"] = sleeve((-0.058, 0.345), 0.150, 0.0, 8.0)
    lamp((0.200, 0.335, 0.150), 0.92, 90)
    area("window", (-1.1, -1.5, 1.45), (-0.05, 0.1, 0.2), (1.0, 1.2), 5.0, (1.0, 0.82, 0.64))
    beam("sleeve light", (-0.40, -0.75, 1.35), (-0.058, 0.33, 0.33), 0.22, 44, 0.9, (1.0, 0.80, 0.58))
    area("wall wash", (-0.26, 0.20, 1.55), (-0.16, 0.43, 0.75), (0.35, 0.05), 3.4, (1.0, 0.66, 0.38))
    area("record light", (-0.10, 0.20, 1.15), tuple(SPINDLE + Vector((0, 0, 0.12))), (0.20, 0.05), 3.2, (1.0, 0.78, 0.55))

world = bpy.data.worlds.new("world")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.060, 0.045, 0.036, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.35

# Camera -------------------------------------------------------------------------------
cam_data = bpy.data.cameras.new("camera")
cam = bpy.data.objects.new("camera", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
if WIDE:
    cam.location, target, cam_data.lens = (0.020, -1.86, 0.90), Vector((0.020, 0.10, 0.200)), 51
else:
    cam.location, target, cam_data.lens = (0.0, -1.95, 1.12), Vector((0.0, 0.12, 0.250)), 58
    cam_data.sensor_fit = "VERTICAL"
    cam_data.sensor_height = 36
cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
cam_data.dof.use_dof = True
cam_data.dof.focus_distance = (Vector((SPINDLE.x, 0.03, RECORD_Z)) - cam.location).length
cam_data.dof.aperture_fstop = 5.0

# Render settings ----------------------------------------------------------------------
r = scene.render
r.resolution_x, r.resolution_y = (round(s * args.scale) for s in SIZE)
r.resolution_percentage = 100
r.image_settings.file_format = "PNG"
r.image_settings.color_mode = "RGB"
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.view_settings.exposure = 0.35
c = scene.cycles
c.samples, c.use_adaptive_sampling, c.adaptive_threshold = args.samples, True, 0.015
c.use_denoising, c.denoiser, c.denoising_input_passes = True, "OPENIMAGEDENOISE", "RGB_ALBEDO_NORMAL"
c.max_bounces, c.transmission_bounces, c.transparent_max_bounces = 8, 8, 12
c.sample_clamp_indirect, c.blur_glossy = 4.0, 0.6
c.caustics_reflective = c.caustics_refractive = False
r.use_persistent_data = True
if args.threads:
    r.threads_mode, r.threads = "FIXED", args.threads
if args.device == "gpu":
    prefs = bpy.context.preferences
    cp = prefs.addons["cycles"].preferences
    cp.compute_device_type = args.gpu
    cp.get_devices()
    for d in cp.devices:
        d.use = d.type == args.gpu
    scene.cycles.device = "GPU"

os.makedirs(args.out, exist_ok=True)
bpy.context.view_layer.update()


def project(p):
    v = world_to_camera_view(scene, cam, Vector(p))
    return [round(v.x, 6), round(1 - v.y, 6)]


R = RECORD_R
sp = Vector((SPINDLE.x, SPINDLE.y, RECORD_Z + 0.0004))
corners["record"] = [sp + Vector(o) for o in ((-R, R, 0), (R, R, 0), (R, -R, 0), (-R, -R, 0))]

W, H = SIZE


def frame(points, grid=8):
    """The rectangle of the picture, in pixels, that holds these points in the room."""
    pts = [project(p) for p in points]
    x0 = max(0, math.floor(min(p[0] for p in pts) * W / grid) * grid)
    x1 = min(W, math.ceil(max(p[0] for p in pts) * W / grid) * grid)
    y0 = max(0, math.floor(min(p[1] for p in pts) * H / grid) * grid)
    y1 = min(H, math.ceil(max(p[1] for p in pts) * H / grid) * grid)
    return [x0, y0, x1 - x0, y1 - y0]


# The part of the picture the tonearm (and its shadow) can touch, and the part the record can.
arm_box = frame([PIVOT + Vector((dx, dy, z)) for dx in (-0.29, 0.075) for dy in (-0.275, 0.095) for z in (TOP, 0.175)])
bare_box = frame([SPINDLE + Vector((dx, dy, z)) for dx in (-0.175, 0.175) for dy in (-0.175, 0.175) for z in (TOP, 0.14)])

geometry = {
    "size": [W, H],
    "labelRadius": LABEL_R / RECORD_R,
    "arm": {"box": arm_box, "swing": SWING, "drop": DROP, "track": TRACK},
    "bareBox": bare_box,
    **{k: [project(p) for p in v] for k, v in corners.items()},
    # Where things stand, so the page can put a live hand and record into the same space.
    "space": {
        "camera": list(cam.location), "target": list(target),
        "fovY": math.degrees(2 * math.atan((36 if not WIDE else 36 * H / W) / 2 / cam_data.lens)),
        "spindle": [SPINDLE.x, SPINDLE.y, RECORD_Z], "plinth": list(TT), "deck": TOP,
        "recordRadius": RECORD_R, "wall": WALL_Y,
        "lamp": [0.500, 0.195, 0.235] if WIDE else [0.200, 0.335, 0.366],
    },
}
with open(os.path.join(args.out, f"{args.layout}.json"), "w") as f:
    json.dump(geometry, f, indent=1)


def crop(box):
    x, y, w, h = box
    r.use_border = r.use_crop_to_border = True
    r.border_min_x, r.border_max_x = x / W, (x + w) / W
    r.border_min_y, r.border_max_y = 1 - (y + h) / H, 1 - y / H


def shoot(path):
    r.filepath = os.path.abspath(path)
    bpy.ops.render.render(write_still=True)


if args.mode == "beauty":
    angle, lift = arm_pose(int(args.frames))
    tonearm(angle, lift)
    shoot(os.path.join(args.out, f"{args.layout}-beauty.png"))
elif args.mode in ("dark", "light"):
    shoot(os.path.join(args.out, f"{args.layout}-{args.mode}.png"))
elif args.mode == "bare":
    crop(bare_box)
    shoot(os.path.join(args.out, f"{args.layout}-bare.png"))
else:
    lo, _, hi = args.frames.partition("-")
    crop(arm_box)
    arm = tonearm(*arm_pose(int(lo)))
    base = math.atan2(SPINDLE.y - PIVOT.y, SPINDLE.x - PIVOT.x)
    for i in range(int(lo), int(hi or lo) + 1):
        angle, lift = arm_pose(i)
        arm.rotation_euler = (0, -math.radians(lift), base + math.radians(angle))
        shoot(os.path.join(args.out, f"{args.layout}-arm-{i:02d}.png"))
