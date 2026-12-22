"""Renders previews from the exported GLBs.
blender -b --factory-startup -P preview.py -- ground NAME...       lowest point of every clip
blender -b --factory-startup -P preview.py -- still NAME [NAME...]   3/4 view + close-up sheet
blender -b --factory-startup -P preview.py -- clips NAME [clip...]   one or two frames of each clip
blender -b --factory-startup -P preview.py -- dress HAT STACHE ...   hats/staches on the worker"""
import bpy, math, os, sys
import numpy as np
from mathutils import Vector, Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "blender", "preview")
os.makedirs(OUT, exist_ok=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.eevee.taa_render_samples = 24
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (.20, .23, .27, 1); bg.inputs[1].default_value = 1.0
    for rot, e, col in (((48, 0, -38), 3.6, (1, .93, .84)), ((62, 0, 70), 1.3, (.66, .78, 1)), ((60, 0, 165), 2.2, (1, 1, 1))):
        l = bpy.data.lights.new("s", "SUN"); l.energy = e; l.color = col; l.angle = .2
        o = bpy.data.objects.new("s", l); sc.collection.objects.link(o)
        o.rotation_euler = [math.radians(a) for a in rot]
    cam = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cam); sc.collection.objects.link(co); sc.camera = co
    return sc


def floor(z=0, size=30):
    bpy.ops.mesh.primitive_plane_add(size=size, location=(0, 0, z - .001))
    m = bpy.data.materials.new("floorm"); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (.12, .13, .14, 1); b.inputs["Roughness"].default_value = .9
    bpy.context.object.data.materials.append(m)


def load(name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "models", name + ".glb"))
    return [o for o in bpy.data.objects if o not in before]


def bounds(objs):
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)
    for o in objs:
        if o.type != "MESH" or o.name.startswith("Icosphere"):
            continue
        e = o.evaluated_get(dg); me = e.to_mesh()
        for v in me.vertices:
            p = e.matrix_world @ v.co
            lo = Vector(map(min, lo, p)); hi = Vector(map(max, hi, p))
        e.to_mesh_clear()
    return lo, hi


def shoot(path, target, dist, az, el, lens=70, res=700):
    sc = bpy.context.scene; co = sc.camera
    a, e = math.radians(az), math.radians(el)
    pos = Vector(target) + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * dist
    co.location = pos; co.rotation_euler = (Vector(target) - pos).to_track_quat("-Z", "Y").to_euler()
    co.data.lens = lens; co.data.clip_start = .01
    sc.render.resolution_x = sc.render.resolution_y = res
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def sheet(paths, out, cols):
    imgs = [bpy.data.images.load(p) for p in paths]
    w, h = imgs[0].size
    rows = (len(imgs) + cols - 1) // cols
    canvas = np.zeros((rows * h, cols * w, 4), np.float32); canvas[..., 3] = 1
    for i, im in enumerate(imgs):
        a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a)
        r, c = divmod(i, cols)
        canvas[(rows - 1 - r) * h:(rows - r) * h, c * w:(c + 1) * w] = a.reshape(h, w, 4)
    img = bpy.data.images.new("sheet", cols * w, rows * h, alpha=True)
    img.pixels.foreach_set(canvas.ravel())
    img.filepath_raw = out; img.file_format = "PNG"; img.save()
    for p in paths:
        os.remove(p)
    print("SHEET", out)


def radius(lo, hi):
    return (hi - lo).length / 2


def still(name):
    reset(); objs = load(name)
    for o in objs:
        if o.type == "ARMATURE" and o.animation_data:
            o.animation_data.action = None
            for t in o.animation_data.nla_tracks:
                t.mute = True
            for pb in o.pose.bones:
                pb.matrix_basis = Matrix()
    lo, hi = bounds(objs); c = (lo + hi) / 2; r = radius(lo, hi)
    floor(min(0, lo.z))
    tmp = [os.path.join(OUT, f"_{name}_{i}.png") for i in range(2)]
    shoot(tmp[0], c, r * 4.3, 32, 20)
    if name in ("worker", "inspector"):
        shoot(tmp[1], (0, -.05, 1.38), 2.3, 20, 4, 85)
    elif name == "tokamak":
        shoot(tmp[1], (0, -1.0, 1.65), 4.6, 6, 8, 60)
    else:
        shoot(tmp[1], c + Vector((0, 0, r * .1)), r * 3.0, -38, 34, 80)
    sheet(tmp, os.path.join(OUT, name + ".png"), 2)


def clips(name, only):
    reset(); objs = load(name)
    arm = next(o for o in objs if o.type == "ARMATURE")
    ad = arm.animation_data
    tracks = {t.name: t.strips[0] for t in ad.nla_tracks}
    for t in ad.nla_tracks:
        t.mute = True
    mouse = name == "mouse"
    floor()
    tmp = []
    names = only or list(tracks)
    for i, cn in enumerate(names):
        st = tracks[cn]
        ad.action = st.action
        ad.action_slot = st.action_slot
        a, b = st.action.frame_range
        fr = {"facepalm": (.5, .62), "thumbs": (.5, .7), "wave": (.35, .5), "down": (0, .3), "idle": (0, .5)}.get(cn, (.02, .27))
        for k, u in enumerate(fr):
            f = a + (b - a) * u
            bpy.context.scene.frame_set(int(f), subframe=f - int(f))
            p = os.path.join(OUT, f"_c{i}_{k}.png"); tmp.append(p)
            if mouse:
                shoot(p, (0, .05, .06), .75, 55 if k else 100, 18, 70, 400)
            elif cn == "down":
                shoot(p, (0, .1, .25), 4.0, 55, 38 if k == 0 else 4, 70, 400)
            elif cn in ("walk", "run", "push", "carry_walk"):
                shoot(p, (0, 0, .85), 4.3, 90 if k == 0 else 35, 8, 70, 400)
            else:
                shoot(p, (0, 0, .9), 4.3, 8 if k == 0 else 50, 9, 70, 400)
    sheet(tmp, os.path.join(OUT, f"{name}_clips{'_' + only[0] if only else ''}.png"), 4)


def dress(items):
    """hats and staches attached to the worker, in rest pose"""
    tmp = []
    for i, it in enumerate(items):
        reset(); w = load("worker")
        arm = next(o for o in w if o.type == "ARMATURE")
        for t in arm.animation_data.nla_tracks:
            t.mute = True
        arm.animation_data.action = None
        for pb in arm.pose.bones:
            pb.matrix_basis = Matrix()
        objs = load(it)
        at = arm.data.bones["hat" if it.startswith("hat") else "face"].head_local
        for o in objs:
            if o.parent is None:
                o.location = o.location + arm.matrix_world @ at
        floor()
        p = os.path.join(OUT, f"_d{i}.png"); tmp.append(p)
        shoot(p, (0, -.05, 1.52), 2.0, 28, 8, 85, 450)
    sheet(tmp, os.path.join(OUT, "dress.png"), 3)


def ground(name):
    """lowest vertex over every frame of every clip (should not go below the floor)"""
    reset(); objs = load(name)
    arm = next(o for o in objs if o.type == "ARMATURE")
    ad = arm.animation_data
    for t in ad.nla_tracks:
        t.mute = True
    for t in ad.nla_tracks:
        st = t.strips[0]
        ad.action = st.action; ad.action_slot = st.action_slot
        a, b = st.action.frame_range
        low = []
        for f in range(int(a), int(b) + 1):
            bpy.context.scene.frame_set(f)
            low.append(bounds(objs)[0].z)
        print(f"GROUND {name} {t.name}: lowest {min(low):+.3f} highest-of-lows {max(low):+.3f}")


args = sys.argv[sys.argv.index("--") + 1:]
if args[0] == "ground":
    for n in args[1:]:
        ground(n)
elif args[0] == "still":
    for n in args[1:]:
        still(n)
elif args[0] == "clips":
    clips(args[1], args[2:])
else:
    dress(args[1:])
