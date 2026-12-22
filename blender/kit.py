"""Shared geometry, material, vertex-colour and export helpers (Blender 5.2). Used by models.py."""
import bpy, bmesh, math, os, random
from mathutils import Vector, Matrix, Euler, noise
from mathutils.bvhtree import BVHTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "models")
TAU = math.tau
V = Vector
MATS = {}
PARTS = []
DETAIL = [1.0]           # global segment-count factor, set per model to meet triangle budgets


def q(n, low=4):
    return max(min(n, low), int(n * DETAIL[0] / 2 + .5) * 2) if DETAIL[0] != 1 else n

# default looks per material slot: (sRGB hex, metallic, roughness, emission)
BASE = {
    "suit": ("#d8641e", 0.0, 0.82, 0), "skin": ("#e2a780", 0.0, 0.62, 0),
    "glove": ("#d8b46a", 0.0, 0.75, 0), "boot": ("#4a3224", 0.0, 0.6, 0),
    "hair": ("#43281a", 0.0, 0.8, 0), "metal": ("#a7b0b4", 0.85, 0.36, 0),
    "paint": ("#d6d9d0", 0.0, 0.55, 0), "accent": ("#e8c832", 0.0, 0.5, 0),
    "dark": ("#272b2f", 0.2, 0.55, 0), "glow": ("#6dffb4", 0.0, 0.4, 2.2),
    "glass": ("#8fc6d2", 0.3, 0.08, 0),
}
COLORS = {}


def lin(h):
    def f(c):
        c /= 255
        return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
    return tuple(f(int(h[i:i + 2], 16)) for i in (1, 3, 5))


def clear(colors=None):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear(); PARTS.clear(); COLORS.clear(); DETAIL[0] = 1.0
    COLORS.update(colors or {})


def mat(name):
    if name in MATS:
        return MATS[name]
    hexc, metal, rough, glow = BASE[name]
    o = COLORS.get(name)
    if o:
        hexc = o if isinstance(o, str) else o[0]
        if not isinstance(o, str):
            metal, rough = o[1], o[2]
            if len(o) > 3:
                glow = o[3]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    col = (*lin(hexc), 1)
    vc = nt.nodes.new("ShaderNodeVertexColor"); vc.layer_name = "Col"
    mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MULTIPLY"
    mx.inputs[0].default_value = 1.0
    nt.links.new(vc.outputs["Color"], mx.inputs[6])
    mx.inputs[7].default_value = col
    nt.links.new(mx.outputs[2], b.inputs["Base Color"])
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    if glow:
        b.inputs["Emission Color"].default_value = col
        b.inputs["Emission Strength"].default_value = glow
    m.use_backface_culling = False
    MATS[name] = m
    return m


# ---------------------------------------------------------------- mesh creation
def add(verts, faces, m, tint=(1, 1, 1), bone=None, smooth=True, sharp=40, name="p", recalc=True, collect=True):
    d = bpy.data.meshes.new(name)
    d.from_pydata([tuple(v) for v in verts], [], faces)
    d.validate()
    if recalc:
        bm = bmesh.new(); bm.from_mesh(d)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(d); bm.free()
    d.update()
    o = bpy.data.objects.new(name, d)
    bpy.context.collection.objects.link(o)
    return finish(o, m, tint, bone, smooth, sharp, collect)


def finish(o, m, tint=(1, 1, 1), bone=None, smooth=True, sharp=40, collect=True):
    d = o.data
    d.materials.clear(); d.materials.append(mat(m))
    for p in d.polygons:
        p.use_smooth = smooth
    if smooth and sharp:
        d.set_sharp_from_angle(angle=math.radians(sharp))
    ca = d.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    for i, v in enumerate(d.vertices):
        t = tint(v.co) if callable(tint) else tint
        ca.data[i].color = (t[0], t[1], t[2], 1)
    if bone is not None:
        weigh(o, bone)
    if collect:
        PARTS.append(o)
    return o


def weigh(o, bone):
    """bone: name, or function(co) -> {name: weight}"""
    groups = {}
    for v in o.data.vertices:
        w = bone(v.co) if callable(bone) else {bone: 1.0}
        tot = sum(w.values())
        for k, x in w.items():
            if x <= 1e-4:
                continue
            g = groups.get(k) or o.vertex_groups.get(k) or o.vertex_groups.new(name=k)
            groups[k] = g
            g.add([v.index], x / tot, "REPLACE")


def loft(rings, m, cap0=True, cap1=True, closed=False, **kw):
    """rings: list of equally long point lists"""
    n = len(rings[0]); verts = [p for r in rings for p in r]; faces = []
    nr = len(rings)
    for k in range(nr if closed else nr - 1):
        k2 = (k + 1) % nr
        for i in range(n):
            j = (i + 1) % n
            faces.append((k * n + i, k * n + j, k2 * n + j, k2 * n + i))
    if not closed:
        if cap0:
            faces.append(tuple(range(n))[::-1])
        if cap1:
            faces.append(tuple(range((nr - 1) * n, nr * n)))
    return add(verts, faces, m, **kw)


def sup(c, p):
    return math.copysign(abs(c) ** (2 / p), c)


def oval(center, rx, ry, n=20, p=2.0, ax=(1, 0, 0), ay=(0, 1, 0), phase=0.0):
    c = V(center); ax = V(ax); ay = V(ay); n = q(n)
    return [c + ax * (rx * sup(math.cos(a), p)) + ay * (ry * sup(math.sin(a), p))
            for a in (phase + TAU * i / n for i in range(n))]


def frames(path, ref=(0, 0, 1), closed=False):
    """parallel-transported (tangent, a, b) per path point"""
    P = [V(p) for p in path]; n = len(P); out = []
    a = None
    for i in range(n):
        if closed:
            t = (P[(i + 1) % n] - P[i - 1]).normalized()
        else:
            t = (P[min(i + 1, n - 1)] - P[max(i - 1, 0)]).normalized()
        base = V(ref) if a is None else a
        a2 = base - t * base.dot(t)
        if a2.length < 1e-4:
            base = V((1, 0, 0)) if abs(t.x) < .9 else V((0, 1, 0))
            a2 = base - t * base.dot(t)
        a = a2.normalized()
        out.append((t, a, t.cross(a).normalized()))
    return out


def tube(path, radii, m, n=10, p=2.0, ref=(0, 0, 1), closed=False, flat=1.0, caps=True, **kw):
    """radii: number, list per point, or list of (ra, rb). ra is along ref."""
    F = frames(path, ref, closed); rings = []
    for i, (pt, (t, a, b)) in enumerate(zip(path, F)):
        r = radii[i] if isinstance(radii, list) else radii
        ra, rb = r if isinstance(r, tuple) else (r, r * flat)
        rings.append(oval(pt, ra, rb, n, p, a, b))
    return loft(rings, m, caps, caps, closed, **kw)


def bez(pts, n=12):
    """Catmull-Rom through control points"""
    P = [V(p) for p in pts]; out = []
    Q = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]
    seg = len(P) - 1
    for i in range(n + 1):
        u = i / n * seg; k = min(int(u), seg - 1); t = u - k
        p0, p1, p2, p3 = Q[k], Q[k + 1], Q[k + 2], Q[k + 3]
        out.append(.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    return out


def lathe(prof, m, center=(0, 0, 0), n=24, sx=1.0, sy=1.0, rot=None, **kw):
    """prof: [(radius, height)] revolved around Z (then rotated by rot and moved to center)"""
    R = Euler(rot).to_matrix() if rot else Matrix.Identity(3)
    c = V(center); verts = []; faces = []; idx = []; n = q(n, 6) if DETAIL[0] != 1 else n
    for r, z in prof:
        if r <= 1e-6:
            idx.append([len(verts)]); verts.append(c + R @ V((0, 0, z)))
        else:
            idx.append(list(range(len(verts), len(verts) + n)))
            for i in range(n):
                a = TAU * i / n
                verts.append(c + R @ V((r * math.cos(a) * sx, r * math.sin(a) * sy, z)))
    for A, B in zip(idx, idx[1:]):
        for i in range(n):
            j = (i + 1) % n
            if len(A) == 1 and len(B) == 1:
                continue
            if len(A) == 1:
                faces.append((A[0], B[j], B[i]))
            elif len(B) == 1:
                faces.append((A[i], A[j], B[0]))
            else:
                faces.append((A[i], A[j], B[j], B[i]))
    return add(verts, faces, m, **kw)


def box(center, size, m, bevel=.01, rot=(0, 0, 0), seg=1, cuts=0, **kw):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if cuts:
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    if bevel:
        sharp = [e for e in bm.edges if len(e.link_faces) == 2 and e.link_faces[0].normal.angle(e.link_faces[1].normal, 0) > .5]
        bmesh.ops.bevel(bm, geom=sharp, offset=min(bevel, min(size) * .45), segments=seg, affect="EDGES", profile=.6, clamp_overlap=True)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(center) @ Euler(rot).to_matrix().to_4x4(), verts=bm.verts)
    d = bpy.data.meshes.new("b"); bm.to_mesh(d); bm.free()
    o = bpy.data.objects.new("b", d); bpy.context.collection.objects.link(o)
    kw.setdefault("sharp", 50)
    return finish(o, m, **kw)


def cyl(a, b, r, m, r2=None, n=16, bevel=None, **kw):
    """capped, edge-chamfered cylinder from a to b"""
    a, b = V(a), V(b); d = b - a; h = d.length; r2 = r if r2 is None else r2
    q = V((0, 0, 1)).rotation_difference(d.normalized())
    bv = min(r, r2) * .14 if bevel is None else bevel
    bv = min(bv, h * .4)
    prof = [(0, 0), (r - bv, 0), (r, bv), (r2, h - bv), (r2 - bv, h), (0, h)] if bv else [(0, 0), (r, 0), (r2, h), (0, h)]
    kw.setdefault("sharp", 35)
    return lathe(prof, m, a, n, rot=q.to_euler(), **kw)


def ball(center, size, m, seg=16, rings=10, rot=(0, 0, 0), deform=None, **kw):
    R = Euler(rot).to_matrix(); c = V(center); seg = q(seg, 6); rings = max(4, int(rings * DETAIL[0] + .5))
    size = V(size) if not isinstance(size, (int, float)) else V((size,) * 3)
    verts, faces = [], []

    def pt(u):
        p = V((u.x * size.x, u.y * size.y, u.z * size.z))
        if deform:
            p = deform(u, p)
        return c + R @ p
    verts.append(pt(V((0, 0, -1))))
    for k in range(1, rings):
        e = -math.pi / 2 + math.pi * k / rings
        for i in range(seg):
            a = TAU * i / seg
            verts.append(pt(V((math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e)))))
    verts.append(pt(V((0, 0, 1))))
    top = len(verts) - 1
    for i in range(seg):
        j = (i + 1) % seg
        faces.append((0, 1 + j, 1 + i))
        faces.append((top, top - seg + i, top - seg + j))
        for k in range(rings - 2):
            A = 1 + k * seg; B = A + seg
            faces.append((A + i, A + j, B + j, B + i))
    kw.setdefault("sharp", 0)
    return add(verts, faces, m, **kw)


def torus(center, R, r, m, n=32, k=8, rot=(0, 0, 0), p=2.0, a0=0.0, a1=TAU, rz=None, **kw):
    E = Euler(rot).to_matrix(); c = V(center)
    full = abs(a1 - a0 - TAU) < 1e-6
    cnt = n if full else n + 1
    rings = []
    for i in range(cnt):
        a = a0 + (a1 - a0) * i / n
        rad = V((math.cos(a), math.sin(a), 0))
        rings.append([c + E @ (rad * (R + r * sup(math.cos(TAU * j / k), p)) + V((0, 0, (rz or r) * sup(math.sin(TAU * j / k), p)))) for j in range(k)])
    return loft(rings, m, True, True, full, **kw)


def rivets(points, normals, r, m="metal", sides=6, **kw):
    out = []
    for p, nrm in zip(points, normals):
        p = V(p); q = V((0, 0, 1)).rotation_difference(V(nrm).normalized())
        out.append(lathe([(r, -r * .3), (r * .85, r * .35), (0, r * .6)], m, p, sides, rot=q.to_euler(), sharp=50, **kw))
    return out


# ---------------------------------------------------------------- vertex colour: AO, grime, wear
def shade(objs, ao_dist=.12, ao=.62, dirt=.16, floor=0.0, wear=.12, seed=3, rays=28):
    """bake ambient occlusion, noise grime, height grime and convex edge wear into 'Col'"""
    bpy.context.view_layer.update()
    verts, polys = [], []
    for o in objs:
        base = len(verts); mw = o.matrix_world
        verts += [mw @ v.co for v in o.data.vertices]
        polys += [[base + i for i in p.vertices] for p in o.data.polygons]
    bvh = BVHTree.FromPolygons(verts, polys)
    rnd = random.Random(seed)
    dirs = []
    for i in range(rays):
        u = (i + .5) / rays; a = i * 2.39996
        r = math.sqrt(u); dirs.append(V((r * math.cos(a), r * math.sin(a), math.sqrt(1 - u))))
    for o in objs:
        d = o.data; mw = o.matrix_world; nm = mw.to_3x3()
        col = d.color_attributes["Col"]
        mname = d.materials[0].name
        if mname in ("glow", "glass"):
            continue
        # convexity per vertex
        conv = [0.0] * len(d.vertices); cnt = [0] * len(d.vertices)
        for e in d.edges:
            i, j = e.vertices
            a, b = d.vertices[i], d.vertices[j]
            dv = (b.co - a.co)
            if dv.length < 1e-6:
                continue
            dv.normalize()
            conv[i] += -a.normal.dot(dv); cnt[i] += 1
            conv[j] += b.normal.dot(dv); cnt[j] += 1
        for i, v in enumerate(d.vertices):
            n = (nm @ v.normal).normalized()
            p = mw @ v.co + n * .004
            t = n.orthogonal().normalized(); b = n.cross(t)
            occ = 0.0
            for q in dirs:
                dirv = t * q.x + b * q.y + n * q.z
                hit = bvh.ray_cast(p, dirv, ao_dist)
                if hit[0] is not None:
                    occ += 1 - .6 * hit[3] / ao_dist
            occ = min(1.0, occ / rays * 1.25)
            k = 1 - ao * occ ** 1.15
            p0 = mw @ v.co
            nz = noise.noise(p0 * 7.3 + V((seed, 0, 0))) * .6 + noise.noise(p0 * 23.0) * .4
            g = dirt * max(0.0, nz + .1) * 1.6
            if floor:
                g += dirt * 1.8 * max(0.0, 1 - p0.z / floor) * (.7 + nz)
            c = conv[i] / cnt[i] if cnt[i] else 0
            w = wear * max(0.0, min(1.0, (c - .18) * 3.0)) * max(0.0, .6 + nz * 1.5)
            old = col.data[i].color
            out = []
            for ch in range(3):
                shadow_bias = (1.0, .93, .9)[ch]       # warm-dark crevices
                x = old[ch] * (k + (1 - k) * (shadow_bias - 1))
                x *= 1 - g * (.75, .9, 1.05)[ch]
                x += w * (old[ch] * .9 + .12)
                out.append(max(0.015, min(1.0, x)))
            col.data[i].color = (*out, 1)


# ---------------------------------------------------------------- assembly / export
def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name; o.data.name = name
    o.data.color_attributes.active_color_index = 0
    o.data.color_attributes.render_color_index = 0
    return o


def set_origin(o, p):
    p = V(p)
    o.data.transform(Matrix.Translation(-p))
    o.location = o.location + p


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def export(name, anim=False):
    os.makedirs(OUT, exist_ok=True)
    kw = dict(filepath=os.path.join(OUT, name + ".glb"), export_format="GLB", export_yup=True,
              export_apply=False, export_animations=anim, export_skins=anim, export_morph=False,
              export_texcoords=False, export_extras=False, export_cameras=False, export_lights=False)
    if anim:
        kw.update(export_animation_mode="NLA_TRACKS", export_force_sampling=True, export_def_bones=False,
                  export_optimize_animation_size=True, export_anim_slide_to_zero=True)
    bpy.ops.export_scene.gltf(**kw)
    total = sum(tris(o) for o in bpy.data.objects if o.type == "MESH")
    print("BUILT", name, "tris", total, "bytes", os.path.getsize(kw["filepath"]))


def static(name, groups=None, **shading):
    """shade all parts and join: groups = {node_name: [objects]} stay separate nodes, the rest becomes `name`"""
    groups = groups or {}
    shade(PARTS, **shading)
    taken = {o for g in groups.values() for o in g}
    rest = [o for o in PARTS if o not in taken]
    made = []
    for gname, objs in groups.items():
        made.append(join(objs, gname))
    main = join(rest, name) if rest else None
    export(name)
    return main, made
