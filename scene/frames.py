"""What the cover hangs or stands in, one kind for each place, photographed straight on with nothing behind.

    blender -b --python scene/frames.py -- --out frames [--only tablet] [--gpu OPTIX]

Each picture has a see-through middle, 1.608 wide by 1 high, where the page puts the cover and the words.
It spans 2.0 across and 1.75 down, with the middle's top 0.17 from the top: see .screen in styles.css.
"""
import argparse
import math
import os
import random
import sys

import bpy
from mathutils import Vector

ap = argparse.ArgumentParser()
ap.add_argument("--out", required=True)
ap.add_argument("--only")
ap.add_argument("--gpu")
ap.add_argument("--samples", type=int, default=160)
args = ap.parse_args(sys.argv[sys.argv.index("--") + 1:])
os.makedirs(args.out, exist_ok=True)
W, H = 1.608, 1.0
FOOT = -0.5 - 0.41  # where the table is


def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.samples, s.cycles.use_denoising = args.samples, True
    if args.gpu:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = args.gpu
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == args.gpu
        s.cycles.device = "GPU"
    s.render.film_transparent = True
    s.view_settings.view_transform = "AgX"
    s.render.resolution_x, s.render.resolution_y = 1200, 1050
    s.render.image_settings.file_format, s.render.image_settings.color_mode = "PNG", "RGBA"
    cam = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    cam.data.type, cam.data.ortho_scale = "ORTHO", 2.0
    cam.location, cam.rotation_euler = (0, -6, 0.5 + 0.17 - 1.75 / 2), (math.pi / 2, 0, 0)
    s.collection.objects.link(cam)
    s.camera = cam
    w = bpy.data.worlds.new("world")
    s.world, w.use_nodes = w, True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.42, 0.36, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = 0.35


def light(at, size, power, color):
    d = bpy.data.lights.new("light", "AREA")
    d.shape, d.size, d.size_y, d.energy, d.color = "RECTANGLE", *size, power, color
    o = bpy.data.objects.new("light", d)
    o.location = at
    o.rotation_euler = (-Vector(at)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(o)


def material(name, color, rough=0.5, metal=0.0, coat=0.0, emit=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*color, 1)
    p.inputs["Roughness"].default_value, p.inputs["Metallic"].default_value, p.inputs["Coat Weight"].default_value = rough, metal, coat
    if emit:
        p.inputs["Emission Color"].default_value, p.inputs["Emission Strength"].default_value = (*emit[0], 1), emit[1]
    return m


def timber(name, dark, mid, pale, rough=0.5, coat=0.0, wear=0.0, scale=1.0):
    """Wood whose grain runs along each piece's own length."""
    m = material(name, mid, rough, 0, coat)
    t, links = m.node_tree, m.node_tree.links
    p = t.nodes["Principled BSDF"]
    new = t.nodes.new
    at, info = new("ShaderNodeTexCoord"), new("ShaderNodeObjectInfo")
    shift, stretch, fine = new("ShaderNodeVectorMath"), new("ShaderNodeMapping"), new("ShaderNodeMapping")
    push = new("ShaderNodeVectorMath")
    push.operation = "SCALE"
    links.new(info.outputs["Random"], push.inputs["Scale"])
    push.inputs[0].default_value = (13, 7, 5)
    links.new(at.outputs["Object"], shift.inputs[0])
    links.new(push.outputs[0], shift.inputs[1])
    stretch.inputs["Scale"].default_value = (1.1 * scale, 13 * scale, 13 * scale)
    fine.inputs["Scale"].default_value = (5 * scale, 150 * scale, 150 * scale)
    noises = []
    for mapping, detail, twist in ((stretch, 6, 1.4), (fine, 3, 0.2)):
        links.new(shift.outputs[0], mapping.inputs[0])
        n = new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value, n.inputs["Detail"].default_value, n.inputs["Distortion"].default_value = 1.6, detail, twist
        links.new(mapping.outputs[0], n.inputs["Vector"])
        noises.append(n)
    mix = new("ShaderNodeMath")
    mix.operation = "MULTIPLY_ADD"
    links.new(noises[1].outputs[0], mix.inputs[0])
    mix.inputs[1].default_value = 0.35
    half = new("ShaderNodeMath")
    half.operation = "MULTIPLY"
    links.new(noises[0].outputs[0], half.inputs[0])
    half.inputs[1].default_value = 0.70
    links.new(half.outputs[0], mix.inputs[2])
    ramp = new("ShaderNodeValToRGB")
    e = ramp.color_ramp.elements
    e[0].position, e[0].color, e[1].position, e[1].color = 0.36, (*dark, 1), 0.68, (*pale, 1)
    e.new(0.52).color = (*mid, 1)
    links.new(mix.outputs[0], ramp.inputs[0])
    out = ramp.outputs[0]
    if wear:  # paint or varnish rubbed off here and there
        patch, cut, over = new("ShaderNodeTexNoise"), new("ShaderNodeValToRGB"), new("ShaderNodeMix")
        patch.inputs["Scale"].default_value, patch.inputs["Detail"].default_value = 5, 8
        links.new(shift.outputs[0], patch.inputs["Vector"])
        cut.color_ramp.elements[0].position, cut.color_ramp.elements[1].position = 0.50, 0.62
        links.new(patch.outputs[0], cut.inputs[0])
        over.data_type = "RGBA"
        amount = new("ShaderNodeMath")
        amount.operation = "MULTIPLY"
        links.new(cut.outputs[0], amount.inputs[0])
        amount.inputs[1].default_value = wear
        links.new(amount.outputs[0], over.inputs[0])
        links.new(out, over.inputs[6])
        over.inputs[7].default_value = (0.62, 0.58, 0.52, 1)
        out = over.outputs[2]
    links.new(out, p.inputs["Base Color"])
    bump = new("ShaderNodeBump")
    bump.inputs["Strength"].default_value, bump.inputs["Distance"].default_value = 0.4, 0.004
    links.new(mix.outputs[0], bump.inputs["Height"])
    links.new(bump.outputs[0], p.inputs["Normal"])
    return m


def solid(name, verts, faces, mat, bevel=0.0, turn=0.0, at=(0, 0, 0)):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    o = bpy.data.objects.new(name, me)
    o.location, o.rotation_euler = at, (0, turn, 0)
    bpy.context.scene.collection.objects.link(o)
    me.materials.append(mat)
    if bevel:
        b = o.modifiers.new("bevel", "BEVEL")
        b.width, b.segments, b.limit_method = bevel, 4, "ANGLE"
        for f in me.polygons:
            f.use_smooth = True
        o.modifiers.new("normals", "WEIGHTED_NORMAL").keep_sharp = True
    return o


def beam(a, b, wide, deep, mat, y=0.0, bevel=0.004):
    """A length of wood between two points of the picture (x, z)."""
    a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
    half, turn = (b - a).length / 2, -math.atan2(b.z - a.z, b.x - a.x)
    w, d = wide / 2, deep / 2
    v = [(sx * half, sy * d, sz * w) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    m = (a + b) / 2
    return solid("beam", v, f, mat, bevel, turn, (m.x, y, m.z))


def moulding(profile, mat, w=W, h=H, gap=0.0006):
    """A mitred frame. profile: (how far out from the opening, how far forward), from the inside edge out."""
    for turn, along, away in ((0, w, h), (math.pi / 2, h, w), (math.pi, w, h), (-math.pi / 2, h, w)):
        verts, n = [], len(profile)
        for end in (-1, 1):
            for out, fwd in profile:
                verts.append((end * (along / 2 + out - gap), -fwd, away / 2 + out))
        faces = [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)] + [(n - 1, 0, n, 2 * n - 1), tuple(range(n))[::-1], tuple(range(n, 2 * n))]
        o = solid("side", verts, faces, mat, 0, -turn)
        for f in o.data.polygons:
            f.use_smooth = True
        o.data.set_sharp_from_angle(angle=math.radians(32))


def rounded(w, h, r, steps=18):
    pts = []
    for cx, cz, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for k in range(steps + 1):
            a = math.radians(a0 + 90 * k / steps)
            pts.append((cx + math.cos(a) * r, cz + math.sin(a) * r))
    return pts


def slab(rim, r_out, r_in, mat, deep=0.05, lip=0.010, y=0.0, extra=(0, 0)):
    """A flat, round-cornered frame like a screen's edge. rim: how much of it shows."""
    outer, inner = rounded(W + 2 * rim + extra[0], H + 2 * rim + extra[1], r_out), rounded(W, H, r_in)
    n, v = len(outer), []
    def ring(points, fwd, shrink=0.0):
        k = len(v)
        for x, z in points:
            v.append((x - math.copysign(shrink, x), y - fwd, z - math.copysign(shrink, z)))
        return k
    rings = [ring(outer, -deep), ring(outer, 0), ring(outer, lip * 0.7, lip * 0.35), ring(outer, lip, lip * 1.1), ring(inner, lip), ring(inner, -deep * 0.4)]
    f = [(a + i, a + (i + 1) % n, b + (i + 1) % n, b + i) for a, b in zip(rings, rings[1:]) for i in range(n)]
    o = solid("slab", v, f, mat)
    for p in o.data.polygons:
        p.use_smooth = True
    o.data.set_sharp_from_angle(angle=math.radians(50))


def warm(k=1.0):
    light((-3.2, -4.2, 3.6), (1.6, 1.6), 210 * k, (1.0, 0.86, 0.70))
    light((3.6, -3.0, 0.4), (0.8, 2.0), 46 * k, (1.0, 0.70, 0.44))


def print_frame():
    warm()
    walnut = timber("walnut", (0.022, 0.010, 0.005), (0.075, 0.034, 0.016), (0.150, 0.075, 0.037), 0.34, 0.35, scale=2.2)
    moulding([(0, 0.004), (0.004, 0.020), (0.014, 0.026), (0.030, 0.030), (0.052, 0.046), (0.066, 0.050), (0.080, 0.046), (0.086, 0.030), (0.086, -0.01), (0, -0.01)], walnut)
    moulding([(-0.010, 0.0), (-0.009, 0.010), (-0.002, 0.013), (0.004, 0.009), (0.004, 0)], material("gilt", (0.62, 0.42, 0.17), 0.30, 1.0))


def cabin_frame():
    warm(0.85)
    random.seed(4)
    log = timber("old pine", (0.085, 0.040, 0.016), (0.230, 0.118, 0.048), (0.370, 0.215, 0.100), 0.62, 0.0, wear=0.12, scale=1.6)
    t = 0.118
    for a, b, y in (((-W / 2 - t - 0.03, H / 2 + t / 2), (W / 2 + t + 0.03, H / 2 + t / 2), 0), ((-W / 2 - t - 0.03, -H / 2 - t / 2), (W / 2 + t + 0.03, -H / 2 - t / 2), 0),
                    ((-W / 2 - t / 2, -H / 2 - t - 0.03), (-W / 2 - t / 2, H / 2 + t + 0.03), -0.030), ((W / 2 + t / 2, -H / 2 - t - 0.03), (W / 2 + t / 2, H / 2 + t + 0.03), -0.030)):
        beam(a, b, t, 0.05, log, y, 0.012)
    iron = material("nail", (0.05, 0.045, 0.042), 0.45, 1.0)
    for x in (-1, 1):
        for z in (-1, 1):
            bpy.ops.mesh.primitive_uv_sphere_add(radius=0.013, location=(x * (W / 2 + t / 2), -0.057, z * (H / 2 + t / 2)))
            o = bpy.context.object
            o.scale = (1, 0.5, 1)
            o.data.materials.append(iron)
            bpy.ops.object.shade_smooth()
    for x in (-1, 1):  # a prop at the back
        beam((x * 0.52, -H / 2 - 0.05), (x * 0.60, FOOT), 0.060, 0.05, log, 0.10, 0.008)


def easel():
    warm(1.15)
    drift = timber("driftwood", (0.150, 0.112, 0.082), (0.330, 0.268, 0.205), (0.520, 0.450, 0.370), 0.75, 0.0, wear=0.45, scale=1.7)
    moulding([(0, 0.006), (0.004, 0.030), (0.012, 0.036), (0.056, 0.036), (0.064, 0.030), (0.064, -0.01), (0, -0.01)], drift)
    beam((-0.30, H / 2 + 0.150), (-0.74, FOOT), 0.052, 0.034, drift, 0.06)
    beam((0.30, H / 2 + 0.150), (0.74, FOOT), 0.052, 0.034, drift, 0.06)
    beam((0, H / 2 + 0.155), (0, FOOT + 0.10), 0.046, 0.03, drift, 0.14)
    beam((-0.92, -H / 2 - 0.095), (0.92, -H / 2 - 0.095), 0.052, 0.10, drift, -0.03)
    brass = material("brass", (0.70, 0.50, 0.22), 0.30, 1.0)
    for x in (-0.638, 0.638):
        bpy.ops.mesh.primitive_cylinder_add(radius=0.017, depth=0.02, location=(x, -0.085, -H / 2 - 0.095), rotation=(math.pi / 2, 0, 0))
        bpy.context.object.data.materials.append(brass)


def tablet():
    light((-3.0, -4.0, 3.8), (1.4, 1.4), 170, (1.0, 0.90, 0.80))
    light((3.4, -2.2, 0.6), (0.5, 2.6), 60, (1.0, 0.78, 0.56))
    slab(0.062, 0.105, 0.030, material("glass edge", (0.004, 0.004, 0.005), 0.06, 0, 1.0), 0.03, 0.004)
    slab(0.071, 0.114, 0.050, material("aluminium", (0.42, 0.41, 0.41), 0.28, 1.0), 0.06, 0.002, 0.012)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.007, location=(-W / 2 - 0.031, -0.004, 0))
    bpy.context.object.data.materials.append(material("lens", (0.02, 0.03, 0.06), 0.05, 0, 1.0))
    oak = timber("oak", (0.170, 0.092, 0.040), (0.330, 0.200, 0.100), (0.470, 0.310, 0.175), 0.42, 0.2, scale=2.0)
    beam((0, -H / 2 - 0.02), (0, FOOT + 0.05), 0.20, 0.05, oak, 0.12, 0.014)
    beam((-0.42, FOOT + 0.030), (0.42, FOOT + 0.030), 0.060, 0.30, oak, 0.0, 0.016)
    beam((-0.42, -H / 2 - 0.096), (0.42, -H / 2 - 0.096), 0.040, 0.13, oak, -0.02, 0.010)


def tv():
    light((-3.0, -4.0, 3.4), (1.6, 1.0), 130, (1.0, 0.62, 0.70))
    light((3.4, -2.6, 0.8), (0.6, 2.4), 90, (0.52, 0.66, 1.0))
    shell = material("shell", (0.010, 0.010, 0.012), 0.24, 0, 0.8)
    slab(0.040, 0.020, 0.006, shell, 0.07, 0.012, 0, (0, 0.0))
    beam((-W / 2 - 0.036, -H / 2 - 0.056), (W / 2 + 0.036, -H / 2 - 0.056), 0.038, 0.05, shell, 0.0, 0.008)
    lamp = material("standby", (0.8, 0.02, 0.02), 0.3, 0, 0, ((1.0, 0.05, 0.03), 9))
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.0055, location=(W / 2 - 0.02, -0.026, -H / 2 - 0.056))
    bpy.context.object.data.materials.append(lamp)
    steel = material("steel", (0.10, 0.10, 0.11), 0.28, 1.0)
    beam((0, -H / 2 - 0.05), (0, FOOT + 0.03), 0.11, 0.05, steel, 0.12, 0.014)
    beam((-0.36, FOOT + 0.022), (0.36, FOOT + 0.022), 0.034, 0.34, steel, 0, 0.012)


def digital():
    light((-3.0, -4.0, 3.2), (1.2, 1.2), 110, (1.0, 0.36, 0.78))
    light((3.2, -2.6, 0.6), (0.6, 2.4), 130, (0.30, 0.82, 1.0))
    gun = material("gunmetal", (0.045, 0.047, 0.056), 0.26, 1.0)
    slab(0.036, 0.050, 0.034, gun, 0.05, 0.010)
    tubes = (((0.05, 0.75, 1.0), -1), ((1.0, 0.10, 0.62), 1))
    for color, side in tubes:  # a lit edge down each side, and its glow on the metal
        glowing = material("tube", (0.9, 0.95, 1.0), 0.3, 0, 0, (color, 14))
        beam((side * (W / 2 + 0.056), -H / 2 + 0.05), (side * (W / 2 + 0.056), H / 2 - 0.05), 0.012, 0.012, glowing, -0.012, 0.005)
        beam((side * (W / 2 + 0.056), -H / 2 - 0.02), (side * (W / 2 + 0.056), H / 2 + 0.02), 0.036, 0.02, gun, 0.012, 0.008)
    for x in (-1, 1):
        for z in (-1, 1):
            beam((x * (W / 2 - 0.10), z * (H / 2 + 0.044)), (x * (W / 2 + 0.03), z * (H / 2 + 0.044)), 0.026, 0.05, gun, -0.004, 0.005)
    beam((-0.05, -H / 2 - 0.03), (-0.05, FOOT + 0.02), 0.030, 0.03, gun, 0.10, 0.006)
    beam((0.05, -H / 2 - 0.03), (0.05, FOOT + 0.02), 0.030, 0.03, gun, 0.10, 0.006)
    beam((-0.30, FOOT + 0.024), (0.30, FOOT + 0.024), 0.030, 0.30, gun, 0, 0.010)
    beam((-0.27, FOOT + 0.040), (0.27, FOOT + 0.040), 0.006, 0.31, material("strip", (0.9, 0.95, 1), 0.3, 0, 0, ((0.05, 0.75, 1.0), 9)), -0.01, 0.002)


for name, build in {"print": print_frame, "frame": cabin_frame, "easel": easel, "tablet": tablet, "tv": tv, "digital": digital}.items():
    if args.only and args.only != name:
        continue
    fresh()
    build()
    bpy.context.scene.render.filepath = os.path.abspath(os.path.join(args.out, f"{name}.png"))
    bpy.ops.render.render(write_still=True)
