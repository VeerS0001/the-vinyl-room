"""The Vinyl Room, modelled and lit in Blender (Cycles).

The website shows photographs of this scene. Run with Blender's Python package (bpy 5):

    python room.py --layout wide --mode dark  --out plates          # empty sleeve and label, no tonearm
    python room.py --layout wide --mode light --out plates          # same, with a white sleeve and label
    python room.py --layout wide --mode arm --frames 0-12 --out plates
    python room.py --layout wide --mode bare  --out plates          # just the platter, with the record lifted off

Add --place pub (or beach, rooftop, cyberpunk, cabin, cafe) for the same table somewhere else;
backdrops.py says where those views come from.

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
ap.add_argument("--mode", choices=["dark", "light", "arm", "bare", "beauty", "player", "unlit"], default="beauty")
ap.add_argument("--place", choices=["home", "pub", "beach", "rooftop", "cyberpunk", "cabin", "cafe"], default="home")
ap.add_argument("--player", choices=["turntable", "radio", "laptop", "stereo"], default="turntable", help="what the music comes from; needs --mode player")
ap.add_argument("--places-only", action="store_true", help="with --mode player: only note where its parts are, without taking the picture")
ap.add_argument("--photos", default="photos", help="folder of Poly Haven photographs, see backdrops.py")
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
    return n.principled(Base_Color=PRESSINGS.get(args.place, (0.0065, 0.006, 0.006)), Roughness=rough, Anisotropic=aniso, Tangent=tangent,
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


UNLIT = args.mode == "unlit"  # the same picture with the lamp switched off
OFF = {"bulb": (0.62, 0.58, 0.50), "tube bulb": (0.60, 0.58, 0.54), "neon blue": (0.42, 0.46, 0.50), "neon pink": (0.50, 0.42, 0.45), "under dome": (0.30, 0.27, 0.23)}


def glow(name, color, strength):
    if UNLIT and name in OFF:
        return plain(name, OFF[name], 0.18, Coat_Weight=0.5)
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

# The desk suits the place -------------------------------------------------------------
def planks(name, dark, mid, light, width, gloss, coat, knots=0.0, wear=0.0):
    """Boards side by side, running left to right, each cut from a different tree."""
    n = Nodes(name)
    c = n.coords()
    split = n.t.nodes.new("ShaderNodeSeparateXYZ")
    n.t.links.new(c, split.inputs[0])
    row = n.math("DIVIDE", split.outputs[1], width)
    board = n.math("FLOOR", row)
    across = n.math("SUBTRACT", row, board)
    own = n.node("ShaderNodeTexWhiteNoise", 0, props={"noise_dimensions": "1D"}, W=board)
    shift = n.node("ShaderNodeCombineXYZ", X=n.math("MULTIPLY", own, 9.0), Y=n.math("MULTIPLY", own, 3.0), Z=0.0)
    at = n.node("ShaderNodeVectorMath", 0, props={"operation": "ADD"}, i0=c, i1=shift)
    grain = n.noise(n.node("ShaderNodeMapping", Vector=at, Scale=(3.2, 70.0, 1.0)), 2.2, 9.0, 0.62, 0.9)
    broad = n.noise(n.node("ShaderNodeMapping", Vector=at, Scale=(1.4, 13.0, 1.0)), 1.7, 4.0, 0.5, 1.6)
    value = n.math("ADD", n.math("MULTIPLY", grain, 0.62), n.math("MULTIPLY", broad, 0.38))
    tone = n.ramp(value, [(0.30, dark), (0.50, mid), (0.70, light)])
    tone = n.mix(n.math("MULTIPLY", own, 0.34), tone, dark)
    if knots:
        spots = n.node("ShaderNodeTexVoronoi", 0, Vector=n.node("ShaderNodeMapping", Vector=at, Scale=(3.4, 9.0, 1.0)), Scale=1.0)
        tone = n.mix(n.math("MULTIPLY", n.ramp(spots, [(0.05, (1, 1, 1)), (0.17, (0, 0, 0))]), knots), tone, [v * 0.30 for v in dark])
    if wear:
        tone = n.mix(n.math("MULTIPLY", n.ramp(n.noise(c, 7.0, 7.0, 0.65), [(0.46, (0, 0, 0)), (0.68, (1, 1, 1))]), wear), tone, (0.52, 0.48, 0.43))
    gap = n.math("LESS_THAN", n.math("MINIMUM", across, n.math("SUBTRACT", 1.0, across)), 0.0011 / width)
    tone = n.mix(gap, tone, (0.006, 0.004, 0.003))
    height = n.math("SUBTRACT", n.math("MULTIPLY", grain, 0.5), n.math("MULTIPLY", gap, 1.5))
    return n.principled(Base_Color=tone, Roughness=n.math("MULTIPLY_ADD", grain, 0.18, gloss), Coat_Weight=coat, Coat_Roughness=0.10, Normal=n.bump(height, 0.35, 0.0011))


def marble():
    n = Nodes("marble")
    c = n.coords()
    drift = n.noise(c, 3.0, 8.0, 0.6, 1.2)
    bent = n.node("ShaderNodeVectorMath", 0, props={"operation": "ADD"}, i0=c, i1=n.node("ShaderNodeCombineXYZ", X=drift, Y=n.math("MULTIPLY", drift, 0.7), Z=0.0))
    veins = lambda scale, wide: n.ramp(n.math("ABSOLUTE", n.math("SUBTRACT", n.noise(bent, scale, 5.0, 0.52, 0.6), 0.5)), [(0.0, (1, 1, 1)), (wide, (0, 0, 0))])
    tone = n.mix(n.math("MULTIPLY", n.noise(c, 2.0, 5.0, 0.5), 0.35), (0.72, 0.69, 0.64), (0.50, 0.48, 0.45))
    tone = n.mix(n.math("MULTIPLY", veins(2.1, 0.030), 0.62), tone, (0.17, 0.155, 0.145))
    tone = n.mix(n.math("MULTIPLY", veins(5.5, 0.018), 0.30), tone, (0.24, 0.20, 0.165))
    return n.principled(Base_Color=tone, Roughness=0.20, Coat_Weight=0.5, Coat_Roughness=0.06)


def stone():
    """Cast concrete, sealed: cloudy, pitted, faintly polished."""
    n = Nodes("concrete")
    c = n.coords()
    cloud, grit = n.noise(c, 4.5, 8.0, 0.6, 0.4), n.noise(c, 230.0, 3.0, 0.6)
    tone = n.ramp(n.math("ADD", n.math("MULTIPLY", cloud, 0.8), n.math("MULTIPLY", grit, 0.2)), [(0.32, (0.085, 0.087, 0.095)), (0.52, (0.155, 0.156, 0.163)), (0.72, (0.240, 0.238, 0.238))])
    pits = n.ramp(n.node("ShaderNodeTexVoronoi", 0, Vector=c, Scale=62.0), [(0.05, (1, 1, 1)), (0.11, (0, 0, 0))])
    pits = n.math("MULTIPLY", pits, n.math("GREATER_THAN", n.noise(c, 21.0), 0.56))
    tone = n.mix(n.math("MULTIPLY", pits, 0.7), tone, (0.03, 0.03, 0.034))
    return n.principled(Base_Color=tone, Roughness=n.math("MULTIPLY_ADD", cloud, 0.30, 0.22), Coat_Weight=0.25, Coat_Roughness=0.2, Normal=n.bump(n.math("SUBTRACT", n.math("MULTIPLY", grit, 0.3), pits), 0.4, 0.0009))


def black_metal():
    """Powder-black steel under a clear coat, smeared by use, so the neon runs down it."""
    n = Nodes("black metal")
    c = n.coords()
    smear = n.noise(n.node("ShaderNodeMapping", Vector=c, Scale=(2.0, 5.0, 1.0)), 3.0, 7.0, 0.6, 1.0)
    fine = n.noise(n.node("ShaderNodeMapping", Vector=c, Scale=(4.0, 900.0, 1.0)), 1.0, 3.0, 0.6)
    return n.principled(Base_Color=n.mix(smear, (0.008, 0.008, 0.012), (0.024, 0.023, 0.032)), Metallic=0.35, Roughness=n.math("ADD", n.math("MULTIPLY_ADD", smear, 0.30, 0.06), n.math("MULTIPLY", fine, 0.10)),
                        Coat_Weight=0.8, Coat_Roughness=0.07)


DESKS = {
    "pub": lambda: wood("bar top", (0.022, 0.0055, 0.0028), (0.062, 0.0150, 0.0065), (0.130, 0.034, 0.0135), gloss=0.16, coat=1.0),
    "cyberpunk": black_metal, "rooftop": stone, "cafe": marble,
    "beach": lambda: planks("driftwood", (0.150, 0.118, 0.090), (0.290, 0.240, 0.190), (0.430, 0.375, 0.310), 0.125, 0.52, 0.0, knots=0.35, wear=0.35),
    "cabin": lambda: planks("pine", (0.140, 0.060, 0.021), (0.290, 0.142, 0.054), (0.430, 0.245, 0.108), 0.142, 0.36, 0.25, knots=0.85),
}
DESK = DESKS[args.place]() if args.place in DESKS else TABLE

# The room -----------------------------------------------------------------------------
WALL_Y = 0.43
HOME = args.place == "home"
if HOME:
    box("wall", (6, 0.1, 4), (0, WALL_Y + 0.05, 1.2), plaster(), 0)
box("table", (3.4, 1.35, 0.04), (0, WALL_Y - 0.675 - 0.002, -0.02), DESK, 0.004)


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


def opal(name, color, strength, tint=(0.95, 0.93, 0.90)):
    """Milk glass, lit from inside: brightest facing you, softer towards the rim."""
    n = Nodes(name)
    facing = n.node("ShaderNodeLayerWeight", out=1, Blend=0.35)
    if UNLIT:
        strength = 0.0
    lit = n.node("ShaderNodeEmission", Color=color, Strength=n.math("MULTIPLY", n.math("SUBTRACT", 1.0, n.math("MULTIPLY", facing, 0.62)), strength))
    skin = n.node("ShaderNodeBsdfPrincipled", **{"Base Color": tint, "Roughness": 0.12, "Coat Weight": 0.6, "Coat Roughness": 0.04})
    n.t.links.new(n.node("ShaderNodeAddShader", i0=lit, i1=skin), n.out.inputs[0])
    return n.mat


def spot(loc, radius, power, color):
    """The light itself, hidden inside a flame or a shade, so it falls off and throws shadows as it should."""
    if UNLIT:
        return
    light = bpy.data.lights.new("lamp light", "POINT")
    light.energy, light.color, light.shadow_soft_size = power, color, radius
    obj = bpy.data.objects.new("glowing", light)
    scene.collection.objects.link(obj)
    obj.location = loc
    obj.visible_camera = obj.visible_transmission = False


def flame(loc, s, strength):
    """A candle flame, leaning a little: blue at the wick, white-gold, then orange at the tip."""
    if UNLIT:
        return
    n = Nodes("flame")
    height = n.t.nodes.new("ShaderNodeTexCoord").outputs["Generated"]
    split = n.t.nodes.new("ShaderNodeSeparateXYZ")
    n.t.links.new(height, split.inputs[0])
    hue = n.ramp(split.outputs[2], [(0.0, (0.10, 0.16, 0.60)), (0.14, (0.75, 0.42, 0.18)), (0.40, (1.0, 0.70, 0.30)), (1.0, (1.0, 0.34, 0.06))])
    n.t.links.new(n.node("ShaderNodeEmission", Color=hue, Strength=strength), n.out.inputs[0])
    shape = [(0, 0), (0.0032, 0.0015), (0.0056, 0.0070), (0.0062, 0.0120), (0.0050, 0.0200), (0.0029, 0.0285), (0.0011, 0.0350), (0, 0.0385)]
    lathe("flame", [(r * s, z * s) for r, z in shape], loc, n.mat, 48, rot=(0.03, 0.06, 0), sharp=180)


def scaled(points, s):
    return [(r * s, z * s) for r, z in points]


def arc(radius, z, start, stop, steps=24, squash=1.0):
    """Points round part of a circle, in degrees, for a lathe."""
    turn = [math.radians(start + (stop - start) * k / steps) for k in range(steps + 1)]
    return [(max(0.0, radius * math.cos(t)), z + radius * squash * math.sin(t)) for t in turn]


def bankers_lamp(loc, s, strength):
    """The pub: green glass over brass."""
    lathe("base", scaled([(0, 0), (0.056, 0), (0.058, 0.003), (0.056, 0.008), (0.044, 0.012), (0.018, 0.018), (0.0085, 0.030), (0.0068, 0.05)], s), loc, BRASS, 128, sharp=50)
    lathe("stem", scaled([(0.0062, 0.04), (0.0062, 0.150), (0.0095, 0.153), (0.0095, 0.158), (0.0062, 0.161), (0.0062, 0.222), (0.0100, 0.226), (0.0085, 0.234), (0.004, 0.240), (0, 0.241)], s), loc, BRASS, 64, sharp=50)
    n = Nodes("green glass")
    lit = n.node("ShaderNodeEmission", Color=(0.012, 0.40, 0.10), Strength=0.0 if UNLIT else 0.42)
    skin = n.node("ShaderNodeBsdfPrincipled", **{"Base Color": (0.004, 0.100, 0.035), "Roughness": 0.08, "Coat Weight": 1.0, "Coat Roughness": 0.03})
    n.t.links.new(n.node("ShaderNodeAddShader", i0=lit, i1=skin), n.out.inputs[0])
    # Half a barrel, open underneath, rounded at both ends
    half, deep, tall, verts, faces, rows, cols = 0.092 * s, 0.044 * s, 0.056 * s, [], [], 40, 28
    for i in range(rows + 1):
        u = -1 + 2 * i / rows
        close = (1 - abs(u) ** 7) ** 0.5
        for k in range(cols + 1):
            t = math.pi * k / cols
            verts.append((u * half, -math.cos(t) * deep * (0.55 + 0.45 * close), math.sin(t) * tall * max(0.08, close)))
    for i in range(rows):
        for k in range(cols):
            a = i * (cols + 1) + k
            faces.append((a, a + 1, a + cols + 2, a + cols + 1))
    mesh = bpy.data.meshes.new("shade")
    mesh.from_pydata(verts, [], faces)
    shade = link(bpy.data.objects.new("shade", mesh), n.mat)
    shade.location = loc + Vector((0, -0.006 * s, 0.176 * s))
    shade.rotation_euler = (math.radians(9), 0, math.radians(-7))
    thick = shade.modifiers.new("thick", "SOLIDIFY")
    thick.thickness = 0.0024 * s
    tube("pull", [loc + Vector((0.040, -0.012, 0.176)) * s, loc + Vector((0.041, -0.012, 0.125)) * s], 0.0009 * s, BRASS)
    lathe("bead", scaled([(0, -0.005), (0.0035, -0.003), (0.0042, 0), (0.003, 0.004), (0, 0.006)], s), loc + Vector((0.041, -0.012, 0.121)) * s, BRASS, 32)
    under = area("under shade", loc + Vector((0, -0.008, 0.186)) * s, loc + Vector((0, -0.03, 0)) * s, (0.12 * s, 0.03 * s), 0.030 * strength * s, (1.0, 0.68, 0.36))
    under.visible_camera = False
    if UNLIT:
        under.data.energy = 0.0
    lathe("tube bulb", scaled([(0, -0.055), (0.009, -0.052), (0.010, 0.050), (0, 0.055)], s), loc + Vector((0, -0.008, 0.190)) * s, glow("tube bulb", (1.0, 0.68, 0.36), 9), 32, rot=(0, math.pi / 2, 0))


def neon_ring(loc, s, strength):
    """The neon city: two bent tubes on a black steel block."""
    steel = plain("black steel", (0.016, 0.016, 0.019), 0.22, 0.6, Coat_Weight=0.6)
    lathe("block", scaled([(0, 0), (0.047, 0), (0.049, 0.002), (0.049, 0.021), (0.047, 0.023), (0, 0.023)], s), loc, steel, 96, sharp=40)
    lathe("collar", scaled([(0.0085, 0.022), (0.0085, 0.040), (0.007, 0.042), (0, 0.042)], s), loc, CHROME, 48, sharp=40)
    ring = lambda radius, k=16: [loc + Vector((radius * math.sin(2 * math.pi * i / k), 0.004 * math.sin(4 * math.pi * i / k), 0.127 + radius * -math.cos(2 * math.pi * i / k))) * s for i in range(k)]
    tube("neon blue", ring(0.082), 0.0040 * s, glow("neon blue", (0.02, 0.62, 1.0), 0.13 * strength), True)
    tube("neon pink", ring(0.058), 0.0034 * s, glow("neon pink", (1.0, 0.035, 0.42), 0.13 * strength), True)
    for z in (0.045, 0.069, 0.185, 0.209):  # the little clips that hold them
        lathe("clip", scaled([(0, -0.003), (0.0056, -0.003), (0.0056, 0.003), (0, 0.003)], s), loc + Vector((0, 0.006, z)) * s, steel, 24, rot=(math.pi / 2, 0, 0))
    spot(loc + Vector((0, -0.02, 0.127)) * s, 0.05 * s, 0.020 * strength, (0.35, 0.45, 1.0))
    tube("strut", [loc + Vector((0, 0.013, 0.02)) * s, loc + Vector((0, 0.013, 0.21)) * s], 0.0026 * s, steel)


def candle(loc, s, strength):
    """The beach: a church candle in a tall glass, burnt down a little."""
    lathe("dish", scaled([(0, 0), (0.054, 0), (0.060, 0.004), (0.061, 0.009), (0.058, 0.010), (0.052, 0.006), (0, 0.006)], s), loc, WALNUT, 128, sharp=40)
    n = Nodes("wax")
    split = n.t.nodes.new("ShaderNodeSeparateXYZ")
    n.t.links.new(n.t.nodes.new("ShaderNodeTexCoord").outputs["Generated"], split.inputs[0])
    warm = n.ramp(split.outputs[2], [(0.35, (0, 0, 0)), (0.80, (0.22, 0.075, 0.014)), (1.0, (0.95, 0.36, 0.075))])
    n.principled(**{"Base Color": (0.80, 0.70, 0.54), "Roughness": 0.42, "Subsurface Weight": 0.6, "Subsurface Radius": (0.02, 0.009, 0.004), "Subsurface Scale": 0.6,
                           "Emission Color": warm, "Emission Strength": 0.0 if UNLIT else 1.5})
    lathe("wax", scaled([(0, 0.006), (0.031, 0.006), (0.032, 0.009), (0.032, 0.103), (0.0315, 0.108), (0.029, 0.110), (0.024, 0.106), (0.012, 0.102), (0, 0.101)], s), loc, n.mat, 128, sharp=70)
    tube("wick", [loc + Vector((0, 0, 0.100)) * s, loc + Vector((0.0005, 0, 0.108)) * s, loc + Vector((0.0022, 0, 0.114)) * s], 0.0010 * s, BLACK)
    flame(loc + Vector((0.001, 0, 0.109)) * s, s * 1.12, 46)
    outer = [(0.0480, 0.010), (0.0495, 0.012), (0.0500, 0.215), (0.0494, 0.2168)]
    lathe("glass", scaled(outer + [(r - 0.0021, z) for r, z in reversed(outer)], s), loc, clear_glass("hurricane glass", (0.985, 0.985, 0.97)), 128, sharp=60)
    spot(loc + Vector((0.001, 0, 0.131)) * s, 0.011 * s, 0.030 * strength, (1.0, 0.47, 0.15))


def globe(loc, s, strength):
    """The rooftop: a moon on a brass stand."""
    lathe("stand", scaled([(0, 0), (0.044, 0), (0.046, 0.003), (0.044, 0.007), (0.020, 0.011), (0.0095, 0.019), (0.0078, 0.034), (0.0078, 0.060), (0.013, 0.070), (0.024, 0.078), (0.027, 0.083), (0.025, 0.086), (0, 0.086)], s), loc, BRASS, 128, sharp=50)
    lathe("globe", scaled(arc(0.0680, 0.1490, -68, 90, 48), s), loc, opal("moon glass", (1.0, 0.60, 0.29), 0.030 * strength), 160, sharp=180)
    spot(loc + Vector((0, -0.075, 0.149)) * s, 0.03 * s, 0.020 * strength, (1.0, 0.62, 0.32))


def lantern(loc, s, strength):
    """The cabin: a paraffin storm lantern."""
    enamel = plain("enamel", (0.150, 0.012, 0.008), 0.24, 0.0, Coat_Weight=0.8, Coat_Roughness=0.08)
    iron = plain("old tin", (0.30, 0.285, 0.265), 0.34, 1.0)
    lathe("tank", scaled([(0, 0), (0.050, 0), (0.054, 0.004), (0.055, 0.012), (0.054, 0.030), (0.048, 0.039), (0.030, 0.043), (0.026, 0.047), (0.026, 0.056), (0.031, 0.059), (0.031, 0.063), (0, 0.063)], s), loc, enamel, 128, sharp=40)
    lathe("filler", scaled([(0, 0), (0.0085, 0), (0.0085, 0.008), (0, 0.009)], s), loc + Vector((0.038, -0.018, 0.038)) * s, iron, 32, sharp=40)
    outer = [(0.0270, 0.063), (0.0330, 0.076), (0.0390, 0.094), (0.0400, 0.106), (0.0370, 0.124), (0.0300, 0.143), (0.0262, 0.158)]
    lathe("chimney", scaled(outer + [(r - 0.0016, z) for r, z in reversed(outer)], s), loc, clear_glass("lantern glass", (0.98, 0.97, 0.94)), 128, sharp=70)
    lathe("cap", scaled([(0.0285, 0.156), (0.0330, 0.158), (0.0340, 0.163), (0.0270, 0.168), (0.0220, 0.176), (0.0220, 0.196), (0.0300, 0.200), (0.0290, 0.205), (0.0150, 0.213), (0, 0.215)], s), loc, enamel, 128, sharp=40)
    lathe("burner", scaled([(0.016, 0.062), (0.0165, 0.070), (0.010, 0.077), (0.006, 0.079), (0, 0.079)], s), loc, BRASS, 64, sharp=40)
    for side in (-1, 1):  # the air tubes that make the frame
        tube("frame", [loc + Vector((side * x, 0.004, z)) * s for x, z in ((0.047, 0.030), (0.0585, 0.060), (0.0600, 0.115), (0.0555, 0.165), (0.0400, 0.186), (0.0210, 0.188))], 0.0046 * s, enamel)
    for z in (0.092, 0.118):  # wire guard
        r = 0.0425 if z < 0.1 else 0.0410
        tube("guard", [loc + Vector((r * math.cos(t), r * math.sin(t), z)) * s for t in [2 * math.pi * k / 12 for k in range(12)]], 0.0011 * s, iron, True)
    tube("bail", [loc + Vector((x, 0.016 + 0.014 * (1 - (x / 0.057) ** 2), z)) * s for x, z in ((-0.057, 0.162), (-0.050, 0.205), (-0.026, 0.234), (0, 0.241), (0.026, 0.234), (0.050, 0.205), (0.057, 0.162))], 0.0015 * s, iron)
    flame(loc + Vector((0, 0, 0.077)) * s, s * 1.30, 60)
    spot(loc + Vector((0, 0, 0.105)) * s, 0.013 * s, 0.026 * strength, (1.0, 0.50, 0.18))


def mushroom(loc, s, strength):
    """The café: one piece of blown glass on another."""
    smoke = plain("amber foot", (0.42, 0.150, 0.030), 0.10, 0.0, Coat_Weight=1.0, Transmission_Weight=0.35)
    lathe("foot", scaled([(0, 0), (0.049, 0), (0.053, 0.004), (0.052, 0.012), (0.042, 0.026), (0.028, 0.044), (0.020, 0.068), (0.0175, 0.096), (0.0185, 0.126), (0.022, 0.142), (0, 0.142)], s), loc, smoke, 160, sharp=60)
    lathe("rim", scaled([(0.021, 0.139), (0.0235, 0.140), (0.0235, 0.146), (0.021, 0.147)], s), loc, BRASS, 96, sharp=40)
    dome = [(0.0800, 0.1480), (0.0815, 0.1510)] + arc(0.0815, 0.1520, 2, 90, 40, 0.98)
    lathe("dome", scaled(dome, s), loc, opal("dome glass", (1.0, 0.58, 0.27), 0.021 * strength), 160, sharp=180)
    lathe("under", scaled([(0.0800, 0.1482), (0.060, 0.1500), (0.022, 0.1500)], s), loc, glow("under dome", (1.0, 0.62, 0.31), 0.060 * strength), 128, sharp=180)
    spot(loc + Vector((0, 0, 0.130)) * s, 0.02 * s, 0.022 * strength, (1.0, 0.62, 0.32))


LAMPS = {"pub": bankers_lamp, "cyberpunk": neon_ring, "beach": candle, "rooftop": globe, "cabin": lantern, "cafe": mushroom}
def stand_lamp(loc, s=1.0, strength=105):
    LAMPS.get(args.place, lamp)(Vector(loc), s, strength)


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


# How each place is lit: a colour for the lights that favour the table, the light from the view
# itself (where from, size, power, colour), and what the metal and lacquer see all around.
MOODS = {
    "pub": {"key": (1.0, 0.70, 0.56), "wash": 0.42, "lamp": 0.80, "around": ((0.150, 0.060, 0.150), 0.40), "view": [
        ((-1.45, 0.75, 0.95), (0.5, 0.9), 11.0, (1.0, 0.04, 0.48)), ((1.55, 0.95, 1.00), (0.5, 0.9), 15.0, (0.06, 0.28, 1.0))]},
    "beach": {"key": (1.0, 0.76, 0.60), "wash": 0.80, "lamp": 0.50, "around": ((0.52, 0.36, 0.36), 0.40), "view": [
        ((0.9, 1.9, 0.75), (1.6, 0.5), 10.0 if WIDE else 24.0, (1.0, 0.50, 0.22))]},
    "rooftop": {"key": (1.0, 0.74, 0.52), "wash": 0.62, "lamp": 0.95, "around": ((0.070, 0.085, 0.170), 0.55), "view": [
        ((-1.3, 1.6, 1.3), (1.4, 0.8), 9.0, (0.36, 0.50, 1.0))]},
    "cyberpunk": {"key": (0.86, 0.70, 1.0), "wash": 0.40, "lamp": 0.55, "around": ((0.085, 0.040, 0.170), 0.55), "view": [
        ((-1.35, 0.85, 0.80), (0.25, 1.3), 19.0, (1.0, 0.04, 0.50)), ((1.45, 0.95, 0.90), (0.25, 1.3), 20.0, (0.02, 0.62, 1.0))]},
    "cabin": {"key": (1.0, 0.76, 0.54), "wash": 0.70, "lamp": 1.05, "around": ((0.150, 0.190, 0.290), 0.45), "view": [
        ((-0.5, 1.7, 1.2), (2.4, 1.0), 13.0, (0.50, 0.68, 1.0))]},
    "cafe": {"key": (1.0, 0.80, 0.60), "wash": 0.85, "lamp": 0.80, "around": ((0.200, 0.145, 0.100), 0.45), "view": [
        ((0.2, 1.5, 1.5), (1.4, 0.6), 9.0, (1.0, 0.74, 0.46))]},
}
# The pressing suits the place. Swirls and glowing rings turn, so the page draws those itself.
PRESSINGS = {
    "pub": (0.200, 0.006, 0.035), "beach": (0.400, 0.105, 0.012), "rooftop": (0.008, 0.016, 0.060),
    "cyberpunk": (0.0060, 0.0055, 0.0090), "cabin": (0.400, 0.450, 0.520), "cafe": (0.115, 0.050, 0.022),
}


def outdoors(mood):
    """Relights the table for the open air, and gives it an edge to stand at."""
    for light in [o for o in scene.collection.objects if o.type == "LIGHT"]:
        if light.name.startswith("wall wash"):
            bpy.data.objects.remove(light)
            continue
        light.data.energy *= mood["wash"]
        light.data.color = mood["key"]
    for loc, size, power, color in mood["view"]:
        area("view light", loc, (0, 0.05, 0.12), size, power, color).visible_camera = False
    if args.place == "cabin":  # a deep sill with a little snow blown along it
        box("sill", (3.4, 0.10, 0.045), (0, WALL_Y + 0.055, 0.0205), WALNUT, 0.004)
    if args.place == "rooftop":  # party lights, strung between poles that are out of sight
        z, y = (0.735, 0.62) if WIDE else (1.02, 0.60)
        half = 1.0 if WIDE else 0.55
        points = [(x, y, z + 0.16 * (x / half) ** 2 - 0.02) for x in [half * (k / 8 - 1) for k in range(17)]]
        tube("cable", points, 0.0022, BLACK)
        for k, (x, yy, zz) in enumerate(points[1::2]):
            lathe("cap", [(0, 0), (0.007, 0), (0.007, 0.018), (0, 0.020)], (x, yy, zz - 0.022), BLACK, 24)
            lathe("party bulb", [(0, -0.034), (0.008, -0.031), (0.0125, -0.022), (0.0125, -0.014), (0.007, -0.002), (0, 0)], (x, yy, zz - 0.021),
                  glow(f"party {k}", (1.0, 0.58, 0.24), 26), 32)


# The other players ---------------------------------------------------------------------
# Each notes where its moving parts are, so the page can draw them: marks holds flat faces as four
# corners (top left, top right, bottom right, bottom left), and cones the middle and rims of a speaker.
marks, cones, spots = {}, [], {}
FRONT = (math.pi / 2, 0, 0)  # turns a lathe to face the camera


class Bench:
    """A turned, scaled spot on the table to build something on."""
    def __init__(self, turn=0.0, s=1.0, at=(0, 0, 0)):
        self.turn, self.s, self.at = math.radians(turn), s, TT + Vector(at)
        global players_turn, players_scale
        players_turn, players_scale = self.turn, self.s

    def p(self, x, y, z):
        c, q = math.cos(self.turn), math.sin(self.turn)
        return self.at + Vector((x * c - y * q, x * q + y * c, z)) * self.s

    def box(self, name, size, loc, mat, bevel=0.002, tilt=0.0):
        return box(name, [v * self.s for v in size], self.p(*loc), mat, bevel * self.s, rot=(tilt, 0, self.turn))

    def lathe(self, name, profile, loc, mat, steps=96, front=False, sharp=40):
        return lathe(name, [(r * self.s, z * self.s) for r, z in profile], self.p(*loc), mat, steps, rot=(math.pi / 2, 0, self.turn) if front else (0, 0, self.turn), sharp=sharp)

    def text(self, words, size, loc, mat):
        curve = bpy.data.curves.new("words", "FONT")
        curve.body, curve.size, curve.align_x, curve.align_y = words, size * self.s, "CENTER", "CENTER"
        obj = bpy.data.objects.new("words", curve)
        scene.collection.objects.link(obj)
        curve.materials.append(mat)
        obj.location, obj.rotation_euler = self.p(*loc), (math.pi / 2, 0, self.turn)

    def spot(self, name, x, y, z):
        spots[name] = list(self.p(x, y, z))

    def face(self, name, x0, x1, z0, z1, y):
        marks[name] = [self.p(x0, y, z1), self.p(x1, y, z1), self.p(x1, y, z0), self.p(x0, y, z0)]


def grille(color):
    n = Nodes("grille cloth")
    c = n.coords((1, 1, 1))
    split = n.t.nodes.new("ShaderNodeSeparateXYZ")
    n.t.links.new(c, split.inputs[0])
    weave = n.math("MULTIPLY", n.math("SINE", n.math("MULTIPLY", split.outputs[0], 2600.0)), n.math("SINE", n.math("MULTIPLY", split.outputs[2], 2600.0)))
    tone = n.mix(n.math("MULTIPLY_ADD", weave, 0.5, 0.5), [v * 0.45 for v in color], color)
    return n.principled(Base_Color=tone, Roughness=0.9, Normal=n.bump(weave, 0.6, 0.0006))


def knob_on(b, x, z, y, radius, mat=None, deep=0.017):
    b.lathe("knob skirt", [(0, 0), (radius * 1.18, 0), (radius * 1.18, 0.002), (0, 0.002)], (x, y, z), BLACK, front=True)
    b.lathe("knob", [(0, 0), (radius, 0), (radius * 1.01, 0.001), (radius * 0.96, deep - 0.0015), (radius * 0.9, deep), (0, deep + 0.0004)], (x, y, z), mat or BRASS, front=True)


def radio():
    b = Bench(-5, 1.0 if WIDE else 0.98, (0.015, 0.02, 0))
    w, d, h, front = 0.390, 0.135, 0.205, -0.0675
    for x in (-0.15, 0.15):
        for y in (-0.045, 0.045):
            b.lathe("foot", [(0, 0), (0.010, 0), (0.012, 0.010), (0, 0.010)], (x, y, 0), BRASS, 40)
    b.box("cabinet", (w, d, h), (0, 0, 0.010 + h / 2), WALNUT, 0.018)
    b.box("face", (w - 0.030, 0.004, h - 0.030), (0, front - 0.0005, 0.010 + h / 2), CREAM, 0.010)
    b.box("cloth", (0.196, 0.004, 0.150), (-0.074, front - 0.0022, 0.1125), grille((0.36, 0.24, 0.12)), 0.006)
    for k in range(9):
        b.box("slat", (0.0028, 0.005, 0.150), (-0.160 + k * 0.0215, front - 0.0052, 0.1125), BRASS, 0.001)
    # The dial: lit from behind, printed with the stations
    x0, x1, z0, z1 = 0.040, 0.165, 0.118, 0.182
    b.box("dial frame", (x1 - x0 + 0.010, 0.006, z1 - z0 + 0.010), ((x0 + x1) / 2, front - 0.003, (z0 + z1) / 2), BRASS, 0.003)
    b.box("dial", (x1 - x0, 0.003, z1 - z0), ((x0 + x1) / 2, front - 0.0055, (z0 + z1) / 2), glow("dial", (1.0, 0.58, 0.20), 0.62), 0.001)
    ink = plain("dial ink", (0.03, 0.012, 0.006), 0.8)
    for k, number in enumerate(("88", "92", "96", "100", "104", "108")):
        b.text(number, 0.0105, (x0 + 0.013 + k * 0.0198, front - 0.0074, z1 - 0.017), ink)
    for k in range(31):
        tall = 0.010 if k % 5 == 0 else 0.0055
        b.box("tick", (0.0007, 0.0006, tall), (x0 + 0.0130 + k * 0.0033, front - 0.0072, z0 + 0.026 + tall / 2), ink, 0)
    b.face("dial", x0 + 0.004, x1 - 0.004, z0 + 0.004, z1 - 0.004, front - 0.0085)
    knob_on(b, 0.070, 0.068, front - 0.003, 0.0205)
    knob_on(b, 0.134, 0.068, front - 0.003, 0.0205)
    b.spot("volume", 0.070, front - 0.020, 0.068)
    b.spot("knob", 0.134, front - 0.020, 0.068)
    jack(b, 0.158, front - 0.0025, 0.034)
    for k in range(3):
        b.box("key", (0.0085, 0.008, 0.013), (0.0905 + k * 0.0115, front - 0.005, 0.040), BLACK if k else BRASS, 0.0015)
    tube("handle", [b.p(-0.13, 0.01, 0.213), b.p(-0.12, 0.01, 0.240), b.p(-0.08, 0.01, 0.248), b.p(0.08, 0.01, 0.248), b.p(0.12, 0.01, 0.240), b.p(0.13, 0.01, 0.213)], 0.0048 * b.s, BRASS)
    if WIDE:
        tube("aerial", [b.p(0.168, 0.045, 0.213), b.p(0.215, 0.050, 0.385)], 0.0016, CHROME)
        lathe("tip", [(0, 0), (0.0034, 0.001), (0.0034, 0.006), (0, 0.007)], b.p(0.215, 0.050, 0.385), CHROME, 24)


def laptop():
    b = Bench(-4, 1.0 if WIDE else 0.98, (0.02, -0.01, 0))
    metal = plain("aluminium", (0.52, 0.52, 0.54), 0.36, 1.0)
    w, d = 0.345, 0.235
    b.box("base", (w, d, 0.0135), (0, 0, 0.0085), metal, 0.0060)
    b.box("well", (w - 0.040, 0.108, 0.0012), (0, 0.038, 0.0150), BLACK, 0.0004)
    key = plain("key", (0.022, 0.022, 0.024), 0.55)
    for row, (count, y) in enumerate(((14, 0.0835), (14, 0.0645), (13, 0.0455), (12, 0.0265), (0, 0.0075))):
        pitch = (w - 0.044) / (count or 1)
        for k in range(count):
            b.box("key", (pitch - 0.0028, 0.0158, 0.0016), (-(w - 0.044) / 2 + pitch * (k + 0.5), y, 0.0162), key, 0.0006)
    for x, wide in ((-0.128, 0.040), (-0.084, 0.040), (0, 0.118), (0.084, 0.040), (0.128, 0.040)):
        b.box("key", (wide, 0.0158, 0.0016), (x, 0.0040, 0.0162), key, 0.0006)
    b.box("trackpad", (0.118, 0.070, 0.0008), (0, -0.066, 0.0151), plain("pad", (0.46, 0.46, 0.48), 0.26, 1.0), 0.0004)
    # The lid leans back from its hinge
    lean, hinge, tall = math.radians(17), (0, d / 2 - 0.004, 0.0150), 0.226
    up = lambda x, z, out=0.0: b.p(x, hinge[1] + z * math.sin(lean) - out * math.cos(lean), hinge[2] + z * math.cos(lean) + out * math.sin(lean) * -1)
    def panel(name, size, z, out, mat, bevel):
        o = box(name, [v * b.s for v in size], up(0, z, out), mat, bevel * b.s, rot=(-lean, 0, b.turn))
        o.rotation_mode = "XYZ"
        o.rotation_euler = (-lean, 0, b.turn)
    panel("lid", (w, 0.0065, tall), tall / 2, 0, metal, 0.0030)
    panel("bezel", (w - 0.006, 0.0012, tall - 0.006), tall / 2, 0.0036, BLACK, 0.0005)
    panel("glass", (w - 0.018, 0.0006, tall - 0.024), tall / 2 + 0.003, 0.0044, glow("laptop glass", (0.55, 0.62, 0.95), 0.5), 0)
    half, low, high = (w - 0.018) / 2, 0.015, tall - 0.009
    b.spot("pad", 0.0, -0.066, 0.0156)
    b.spot("jack", w / 2, 0.02, 0.0085)
    b.spot("keys", 0.0, 0.045, 0.0172)
    marks["screen"] = [up(-half, high, 0.005), up(half, high, 0.005), up(half, low, 0.005), up(-half, low, 0.005)]


def speaker(b, x):
    w, d, h, front = 0.128, 0.150, 0.232, -0.090
    b.box("speaker", (w, d, h), (x, front + d / 2, h / 2 + 0.004), WALNUT, 0.004)
    b.box("baffle", (w - 0.012, 0.003, h - 0.012), (x, front - 0.0005, h / 2 + 0.004), BLACK, 0.002)
    cone = plain("cone", (0.030, 0.029, 0.028), 0.75)
    for z, r in ((0.082, 0.050), (0.180, 0.023)):
        b.lathe("ring", [(r * 1.12, 0), (r * 1.14, 0.002), (r * 1.10, 0.0042), (r * 0.98, 0.0042), (r * 0.96, 0.001)], (x, front - 0.002, z), SATIN, 128, True)
        b.lathe("surround", [(r * 0.98, 0.0010), (r * 0.93, 0.0050), (r * 0.86, 0.0052), (r * 0.81, 0.0012)], (x, front - 0.002, z), RUBBER, 128, True)
        b.lathe("cone", [(r * 0.82, 0.0012), (r * 0.34, -0.0010), (0, -0.0010)], (x, front - 0.002, z), cone, 128, True)
        b.lathe("cap", [(r * 0.35, -0.0008), (r * 0.31, 0.0040), (r * 0.18, 0.0072), (0, 0.0084)], (x, front - 0.002, z), plain("dust cap", (0.05, 0.048, 0.046), 0.35), 96, True, 80)
        cones.append([b.p(x, front - 0.004, z), b.p(x + r * 0.95, front - 0.004, z), b.p(x, front - 0.004, z + r * 0.95)])


def deck(b, face, w, d, front):
    """A cassette deck. Its well is left empty: the page puts in the tape and the door, so both can move."""
    h, z0 = 0.092, 0.008
    top = z0 + h
    lit = plain("deck case", (0.030, 0.029, 0.030), 0.5)
    ww, wh, deep, cx, cz = 0.114, 0.074, 0.026, -0.060, z0 + h / 2
    b.box("deck body", (w, d - deep, h), (0, front + deep + (d - deep) / 2, z0 + h / 2), lit, 0.002)
    left, right = -w / 2, w / 2
    for x0, x1, a, c in ((left, cx - ww / 2, z0, top), (cx + ww / 2, right, z0, top), (cx - ww / 2, cx + ww / 2, z0, cz - wh / 2), (cx - ww / 2, cx + ww / 2, cz + wh / 2, top)):
        b.box("deck side", (x1 - x0, deep, c - a), ((x0 + x1) / 2, front + deep / 2, (a + c) / 2), lit, 0)
        b.box("deck face", (x1 - x0, 0.005, c - a), ((x0 + x1) / 2, front - 0.0025, (a + c) / 2), face, 0)
    # Inside the well: two spindles, the heads and a small lamp
    for x in (-0.0213, 0.0213):
        b.lathe("spindle", [(0, 0), (0.0042, 0), (0.0042, 0.011), (0.0026, 0.014), (0, 0.014)], (cx + x, front + deep, cz + 0.004), plain("nylon", (0.55, 0.54, 0.50), 0.4), 40, True)
    b.box("head", (0.016, 0.012, 0.009), (cx, front + deep - 0.006, cz - 0.029), CHROME, 0.001)
    for x in (-0.024, 0.024):
        b.lathe("roller", [(0, 0), (0.0050, 0), (0.0050, 0.010), (0, 0.010)], (cx + x, front + deep, cz - 0.029), RUBBER, 40, True)
    # Piano keys, a counter and the socket for a pair of earphones
    for k in range(5):
        b.box("deck key", (0.0195, 0.011, 0.013), (0.0205 + k * 0.0215, front - 0.009, z0 + 0.020), CHROME if k != 1 else SATIN, 0.0014)
    b.box("counter", (0.036, 0.002, 0.012), (0.030, front - 0.006, z0 + 0.064), BLACK, 0.0006)
    b.text("0 4 7", 0.0085, (0.030, front - 0.0074, z0 + 0.064), plain("counter ink", (0.8, 0.78, 0.72), 0.6))
    b.text("STEREO CASSETTE", 0.0056, (0.078, front - 0.0054, z0 + 0.0745), plain("deck ink", (0.03, 0.03, 0.035), 0.6))
    jack(b, 0.112, front - 0.005, z0 + 0.056)
    b.spot("tape", cx, front + deep - 0.014, cz)
    b.spot("door", cx, front - 0.002, cz)
    b.spot("play", 0.042, front - 0.015, z0 + 0.022)
    b.face("counter", 0.013, 0.047, z0 + 0.058, z0 + 0.070, front - 0.0076)


def jack(b, x, y, z):
    b.lathe("jack ring", [(0.0021, 0), (0.0021, 0.0016), (0.0040, 0.0020), (0.0050, 0.0010), (0.0050, 0)], (x, y, z), BRASS, 48, True)
    b.lathe("jack hole", [(0, 0.0004), (0.0023, 0.0004), (0.0023, 0)], (x, y, z), BLACK, 32, True)
    b.spot("jack", x, y, z)


def stereo():
    b = Bench(0, 1.0 if WIDE else 0.86, (0.030 if WIDE else 0.0, 0.02, 0))
    face = brushed("silver face", (0.70, 0.69, 0.67), 0.24, radial=False)
    speaker(b, -0.208)
    speaker(b, 0.208)
    w, d, h, front = 0.268, 0.200, 0.108, -0.092
    deck(b, face, w, d, front)
    b = Bench(0, b.s, (b.at - TT) + Vector((0, 0, 0.098 * b.s)))
    b.box("case", (w, d, h), (0, front + d / 2, 0.010 + h / 2), WALNUT, 0.003)
    b.box("front", (w - 0.008, 0.006, h - 0.008), (0, front - 0.002, 0.010 + h / 2), face, 0.0016)
    for x in (-0.10, 0.10):
        b.lathe("foot", [(0, 0), (0.013, 0), (0.014, 0.010), (0, 0.010)], (x, front + 0.02, 0), RUBBER, 40)
    # Two meters and the tuner, behind one dark window
    b.box("window", (0.236, 0.002, 0.044), (0, front - 0.0055, 0.084), BLACK, 0.001)
    ink = plain("meter ink", (0.02, 0.02, 0.03), 0.8)
    for name, x in (("left", -0.083), ("right", -0.026)):
        b.box("meter", (0.050, 0.001, 0.034), (x, front - 0.0069, 0.084), glow("meter", (1.0, 0.68, 0.32), 0.60), 0.0004)
        for k in range(9):
            t = math.radians(-44 + 11 * k)
            tick = b.box("tick", (0.0007, 0.0005, 0.0045 if k % 2 else 0.0065), (x + math.sin(t) * 0.025, front - 0.0077, 0.069 + math.cos(t) * 0.025), ink, 0)
            tick.rotation_euler = (0, t, b.turn)
        b.face(name, x - 0.025, x + 0.025, 0.067, 0.101, front - 0.008)
    b.box("tuner", (0.106, 0.001, 0.034), (0.060, front - 0.0069, 0.084), glow("tuner", (0.04, 0.26, 0.90), 0.30), 0.0004)
    for k, number in enumerate(("88", "92", "96", "100", "104", "108")):
        b.text(number, 0.0072, (0.018 + k * 0.0168, front - 0.0078, 0.093), glow("tuner ink", (0.70, 0.88, 1.0), 3.0))
    b.face("tuner", 0.010, 0.110, 0.068, 0.100, front - 0.008)
    knob_on(b, 0.098, 0.037, front - 0.005, 0.0190, SATIN, 0.022)
    b.spot("knob", 0.098, front - 0.027, 0.037)
    for x in (-0.102, -0.070, -0.038):
        knob_on(b, x, 0.037, front - 0.005, 0.0095, SATIN, 0.015)
    for k in range(4):
        b.box("switch", (0.004, 0.013, 0.012), (0.000 + k * 0.016, front - 0.009, 0.037), CHROME, 0.001)


before = set(scene.collection.objects)
{"turntable": turntable, "radio": radio, "laptop": laptop, "stereo": stereo}[args.player]()
if args.player != "turntable":
    # A soft light that only their fronts see, so the table still matches the turntable's photograph
    seen = bpy.data.collections.new("player")
    for obj in set(scene.collection.objects) - before:
        seen.objects.link(obj)
corners = {}
if WIDE:
    corners["sleeve"] = sleeve((-0.375, 0.165), 0.0, 6.0)
    if HOME:
        picture(0.200, 0.655, 0.46, 0.42)
    stand_lamp((0.500, 0.195, 0), strength=105 * MOODS.get(args.place, {"lamp": 1})["lamp"])
    corners["paper"] = papers((0.478, -0.150), -9.0)
    area("window", (-1.1, -1.5, 1.35), (-0.15, 0.1, 0.12), (1.0, 1.2), 5.0, (1.0, 0.82, 0.64))
    beam("sleeve light", (-0.62, -0.75, 1.15), (-0.375, 0.165, 0.17), 0.22, 44, 1.0, (1.0, 0.80, 0.58))
    area("wall wash", (-0.62, 0.20, 1.30), (-0.52, 0.43, 0.40), (0.35, 0.05), 4.2, (1.0, 0.66, 0.38))
    area("record light", (-0.16, 0.34, 1.05), tuple(SPINDLE + Vector((0, 0, 0.12))), (0.20, 0.05), 6.5, (1.0, 0.78, 0.55))
else:
    # On a phone the sleeve and lamp stand on a low ledge behind the turntable.
    box("ledge", (0.86, 0.165, 0.150), (0, WALL_Y - 0.0835, 0.075), WALNUT if HOME else DESK, 0.003)
    corners["sleeve"] = sleeve((-0.058, 0.345), 0.150, 0.0, 8.0)
    stand_lamp((0.200, 0.335, 0.150), 0.92, 90 * MOODS.get(args.place, {"lamp": 1})["lamp"])
    area("window", (-1.1, -1.5, 1.45), (-0.05, 0.1, 0.2), (1.0, 1.2), 5.0, (1.0, 0.82, 0.64))
    beam("sleeve light", (-0.40, -0.75, 1.35), (-0.058, 0.33, 0.33), 0.22, 44, 0.9, (1.0, 0.80, 0.58))
    area("wall wash", (-0.26, 0.20, 1.55), (-0.16, 0.43, 0.75), (0.35, 0.05), 3.4, (1.0, 0.66, 0.38))
    area("record light", (-0.10, 0.20, 1.15), tuple(SPINDLE + Vector((0, 0, 0.12))), (0.20, 0.05), 3.2, (1.0, 0.78, 0.55))

if not HOME:
    outdoors(MOODS[args.place])

world = bpy.data.worlds.new("world")
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.060, 0.045, 0.036, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.35
if not HOME:
    around, power = MOODS[args.place]["around"]
    world.node_tree.nodes["Background"].inputs[0].default_value = (*around, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = power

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
if args.player != "turntable":
    front = area("front light", (-0.55, -1.25, 0.62), tuple(TT + Vector((0, 0, 0.10))), (0.9, 0.5), 7.5, MOODS.get(args.place, {"key": (1.0, 0.82, 0.62)})["key"])
    front.light_linking.receiver_collection = seen
    front.visible_glossy = args.player != "laptop"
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


def backdrop():
    """Hangs the painted view behind the table so that it fills the photograph exactly."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from backdrops import paint
    import numpy as np
    h, w = (H // 2, W // 2)
    edge = project((0, WALL_Y, 0) if WIDE else (0, WALL_Y, 0.15))[1]
    view = np.ones((h, w, 4), np.float32)
    view[..., :3] = paint(args.place, h, w, edge, photos=args.photos)[::-1]
    picture = bpy.data.images.new("view", w, h, float_buffer=True)
    picture.colorspace_settings.name = "Linear Rec.709"
    picture.pixels.foreach_set(view.ravel())
    picture.pack()
    y, n, reach = 2.4, 48, 1.5
    verts = [((i / n - 0.5) * 2 * reach * 2, y, (j / n - 0.5) * 2 * reach * 1.6) for j in range(n + 1) for i in range(n + 1)]
    faces = [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)]
    mesh = bpy.data.meshes.new("view")
    mesh.from_pydata(verts, [], faces)
    layer = mesh.uv_layers.new(name="photo")
    for loop in mesh.loops:
        u, v = project(mesh.vertices[loop.vertex_index].co)
        layer.data[loop.index].uv = (u, 1 - v)
    m = Nodes("view")
    seen = m.node("ShaderNodeTexImage", 0, {"image": picture, "extension": "EXTEND"}, Vector=m.node("ShaderNodeUVMap", 0, {"uv_map": "photo"}))
    m.t.links.new(m.node("ShaderNodeEmission", Color=seen, Strength=1.0), m.out.inputs[0])
    link(bpy.data.objects.new("view", mesh), m.mat, False)


if not HOME:
    backdrop()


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

PLAYER_BOX = frame([TT + Vector((dx, dy, z)) for dx in (-0.34, 0.36) for dy in (-0.24, 0.20) for z in (0.0, 0.36 if WIDE else 0.27)]) if args.mode == "player" else None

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
elif args.mode in ("dark", "light", "unlit"):
    shoot(os.path.join(args.out, f"{args.layout}-{args.mode}.png"))
elif args.mode == "player":
    # Everywhere any of them reaches, with its shadow and reflections, in one size of picture
    crop(PLAYER_BOX)
    if not args.places_only:
        shoot(os.path.join(args.out, f"{args.layout}-{args.player}.png"))
    with open(os.path.join(args.out, f"{args.layout}-{args.player}.json"), "w") as f:
        json.dump({"box": PLAYER_BOX, "marks": {k: [project(p) for p in v] for k, v in marks.items()}, "cones": [[project(p) for p in c] for c in cones],
                   # The same places in the room itself, for the hand to reach
                   "spots": spots, "faces": {k: [list(p) for p in v] for k, v in marks.items()}, "turn": players_turn, "scale": players_scale}, f)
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
