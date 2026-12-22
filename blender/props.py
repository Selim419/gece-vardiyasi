"""Static props: tokamak, tile, capsule, pump, desk, cart, phone, boombox, crate, cake."""
import bpy, math
from mathutils import Vector, Matrix, Euler, noise
from kit import *

RX90 = (math.radians(90), 0, 0)     # lathe axis pointing to -Y (the front)


def dk(k):
    return (k, k, k)


def pipe(pts, r, m, n=8, seg=12, **kw):
    return tube(bez(pts, seg), r, m, n=n, **kw)


def elbowpipe(pts, r, m, n=8, rad=.08, **kw):
    """straight runs with rounded corners"""
    P = [V(p) for p in pts]; path = [P[0]]
    for i in range(1, len(P) - 1):
        a = P[i] + (P[i - 1] - P[i]).normalized() * rad
        b = P[i] + (P[i + 1] - P[i]).normalized() * rad
        for k in range(4):
            u = k / 3
            path.append(a.lerp(P[i], u).lerp(P[i].lerp(b, u), u))
    path.append(P[-1])
    return tube(path, r, m, n=n, **kw)


def lamp(p, r, nrm=(0, -1, 0), m="glow", ring=True, tint=(1, 1, 1)):
    q = V((0, 0, 1)).rotation_difference(V(nrm).normalized()).to_euler()
    if ring:
        lathe([(r * 1.5, 0), (r * 1.45, r * .5), (r * 1.1, r * .6)], "metal", p, 10, rot=q)
    lathe([(r, r * .3), (r * .75, r * .95), (0, r * 1.2)], m, p, 8, rot=q, sharp=0, tint=tint)


# ---------------------------------------------------------------- tokamak
R0, Z0 = 1.5, 1.7
RI, RO = .62, .70
GAP = math.radians(30)


def P(phi, R, z):
    """phi = azimuth measured from the front (-Y)"""
    return V((R * math.sin(phi), -R * math.cos(phi), z))


def VP(phi, th, r):
    """vessel point: th measured in the cross section from outboard toward up"""
    return P(phi, R0 + r * math.cos(th), Z0 + r * 1.04 * math.sin(th))


def quads(grid, m, wrap=False, **kw):
    nk, ni = len(grid), len(grid[0])
    verts = [p for r in grid for p in r]
    faces = [(k * ni + i, k * ni + (i + 1) % ni, (k + 1) * ni + (i + 1) % ni, (k + 1) * ni + i)
             for k in range(nk - 1) for i in range(ni if wrap else ni - 1)]
    return add(verts, faces, m, **kw)


def tile_mesh(pt, m, tint, col=3, row=3):
    """pt(u, v, depth) -> point; depth 0 = face, 1 = back. Chamfered curved plate."""
    verts, faces = [], []
    W = col + 1
    for k in range(row + 1):
        for i in range(W):
            u, v = i / col, k / row
            verts.append(pt(.06 + .88 * u, .04 + .92 * v, 0))
    for k in range(row):
        for i in range(col):
            a = k * W + i
            faces.append((a, a + 1, a + W + 1, a + W))
    edge = [i for i in range(W)] + [k * W + col for k in range(1, row + 1)] + [row * W + i for i in range(col - 1, -1, -1)] + [k * W for k in range(row - 1, 0, -1)]
    n = len(edge)
    rings = []
    for d in (.28, 1.0):
        rings.append(len(verts))
        for e in edge:
            k, i = divmod(e, W)
            verts.append(pt(i / col, k / row, d))
    for j in range(n):
        j2 = (j + 1) % n
        faces.append((edge[j2], edge[j], rings[0] + j, rings[0] + j2))
        faces.append((rings[0] + j2, rings[0] + j, rings[1] + j, rings[1] + j2))
    faces.append(tuple(rings[1] + j for j in range(n)))
    return add(verts, faces, m, tint=tint, sharp=34)


def vessel():
    ns, nt = 20, 12
    a0, a1 = GAP, TAU - GAP
    phis = [a0 + (a1 - a0) * i / ns for i in range(ns + 1)]
    ths = [TAU * j / nt for j in range(nt)]

    def steel(co):
        phi = math.atan2(co.x, -co.y)
        band = 1 - .18 * (int((phi % TAU) / (TAU / 24)) % 2)
        return dk(.9 * band)
    quads([[VP(f, t, RO) for t in ths] for f in phis], "metal", True, tint=steel, sharp=28)
    # inner wall: separate graphite tiles so the seams read as geometry and colour
    mi = 15
    inner = [a0 + (a1 - a0) * i / mi for i in range(mi + 1)]
    for i in range(mi):
        for j in range(nt):
            f0, f1 = inner[i], inner[i + 1]; t0, t1 = ths[j], ths[j] + TAU / nt
            pts = [VP(f0, t0, RI), VP(f1, t0, RI), VP(f1, t1, RI), VP(f0, t1, RI)]
            c = (pts[0] + pts[1] + pts[2] + pts[3]) / 4
            tone = .55 + .3 * ((i * 7 + j * 3) % 5) / 4
            add([p.lerp(c, .06) for p in pts], [(0, 1, 2, 3)], "dark", tint=dk(tone), smooth=False, recalc=False)
    # dark grout behind the tiles
    quads([[VP(f, t, RI + .012) for t in ths] for f in inner[::2]], "dark", True, tint=dk(.22), sharp=28)
    # the open front keeps only the inboard half of the wall
    lo, hi = math.radians(108), math.radians(252)
    arc = [lo + (hi - lo) * j / 8 for j in range(9)]
    front = [-GAP + 2 * GAP * i / 6 for i in range(7)]
    quads([[VP(f, t, RO) for t in arc] for f in front], "metal", tint=dk(.82), sharp=28)
    quads([[VP(f, t, RI + .012) for t in arc] for f in front], "dark", tint=dk(.3), sharp=28)
    for t in (lo, hi):
        tube([VP(f, t, (RI + RO) / 2) for f in front], .052, "metal", n=5, tint=dk(.95))
    # section rims, flanges with bolts, weld bands
    for f in (a0, a1):
        tube([VP(f, t, RO + .012) for t in ths], .040, "metal", n=4, closed=True, tint=dk(1.0))
        tube([VP(f, t, RI - .004) for t in ths], .022, "accent", n=4, closed=True, tint=dk(.85))
        quads([[VP(f, t, r) for t in ths] for r in (RI, RO)], "metal", True, tint=dk(.55), sharp=30)
        nrm = V((math.cos(f), math.sin(f), 0)) * (-1 if f == a0 else 1)
        for j in range(8):
            t = TAU * (j + .5) / 8
            rivets([VP(f, t, RO + .018) + nrm * .036], [nrm], .024, "dark", sides=4, tint=dk(.8))
    for k in range(1, 4):
        f = a0 + (a1 - a0) * k / 4
        tube([VP(f, t, RO + .006) for t in ths], .024, "metal", n=3, closed=True, tint=dk(.62))


def wall_tiles():
    groups = {}
    ncol, nrow = 4, 3
    span = math.radians(28)
    top, bottom = math.radians(132), math.radians(228)
    for row in range(nrow):
        for colm in range(ncol):
            idx = row * ncol + colm          # row 0 on top, column 0 on the viewer's left
            f0 = -span + 2 * span * colm / ncol
            f1 = f0 + 2 * span / ncol
            ta = top + (bottom - top) * row / nrow
            tb = ta + (bottom - top) / nrow

            def pt(u, v, d, f0=f0, f1=f1, ta=ta, tb=tb):
                f = f0 + (f1 - f0) * (.05 + .9 * u)
                t = tb + (ta - tb) * (.035 + .93 * v)
                return VP(f, t, RI - .058 + .05 * d)
            start = len(PARTS)
            tile_mesh(pt, "dark", dk(.92 + .08 * ((idx * 5) % 3) / 2), 2, 2)
            for u, v in ((.5, .84),):
                c = pt(u, v, -.02)
                nrm = c - P(math.atan2(c.x, -c.y), R0, Z0)
                rivets([c], [-nrm], .018, "metal", sides=4, tint=dk(.75))
            groups[f"tile_{idx}"] = PARTS[start:]
    return groups


def coil(phi):
    half = [(.705, 0), (.71, .76), (.83, 1.01), (1.22, 1.16), (1.75, 1.12), (2.18, .86), (2.38, .46), (2.42, 0)]
    path2 = [(r, Z0 + z) for r, z in half] + [(r, Z0 - z) for r, z in half[-2:0:-1]]
    tang = V((math.cos(phi), math.sin(phi), 0))
    pts = [P(phi, r, z) for r, z in path2]
    outn = []
    for i, (r, z) in enumerate(path2):
        a, b = path2[i - 1], path2[(i + 1) % len(path2)]
        t = Vector((b[0] - a[0], b[1] - a[1])).normalized()
        n2 = Vector((-t.y, t.x))
        if n2.dot(Vector((r - 1.5, z - Z0))) < 0:
            n2 = -n2
        outn.append((P(phi, 1, 0) * n2.x + V((0, 0, n2.y))).normalized())
    w, h, c = .088, .082, .028
    sec = [(-w + c, h), (w - c, h), (w, h - c), (w, -h), (-w, -h), (-w, h - c)]
    rings = []
    for (r, z), p, n in zip(path2, pts, outn):
        k = .72 if r < .8 else 1.0
        rings.append([p + tang * (x * k) + n * y for x, y in sec])
    o = loft(rings, "paint", False, False, True, sharp=35, tint=dk(.98))
    # copper winding pack: the outer face of the casing gets the accent material
    o.data.materials.append(mat("accent"))
    for fi, poly in enumerate(o.data.polygons):
        if fi % len(sec) == 0:
            poly.material_index = 1
    # clamp blocks with bolt heads
    for i in ((3, len(path2) - 3) if math.cos(phi) > -.3 else (3,)):
        p, n = pts[i], outn[i]
        q = n.to_track_quat("Z", "Y")
        q = Matrix((tang, n.cross(tang), n)).transposed().to_euler()
        box(p + n * .062, (.215, .115, .07), "metal", 0, rot=q, tint=dk(.9))
        for x in ((-.07,) if math.cos(phi) > -.2 else ()):
            rivets([p + tang * x + n * .098], [n], .026, "dark", sides=4, tint=dk(.7))
    p, n = pts[7], outn[7]
    box(p + n * .085, (.14, .14, .20), "metal", 0, rot=(0, 0, phi), tint=dk(.75))
    if math.cos(phi) > .3:
        lamp(p + n * .158 + V((0, 0, .045)), .026, n)


def solenoid():
    prof = [(0, .10), (.62, .10), (.62, .20), (.50, .26), (.50, .34)]
    z = .34
    for i in range(6):
        prof += [(.50, z), (.56, z + .07), (.56, z + .37), (.50, z + .435)]
        z += .444
    prof += [(.50, z), (.60, z + .03), (.60, z + .14), (.40, z + .18), (.30, z + .19), (.30, z + .30), (.24, z + .33), (0, z + .33)]
    lathe(prof, "accent", (0, 0, 0), 12, sharp=30, tint=lambda co: dk(.75 + .25 * ((int((co.z - .34) / .444)) % 2)))
    for z0, z1, r in ((.10, .30, .63), (3.02, 3.17, .615)):
        lathe([(r - .06, z0), (r, z0 + .02), (r, z1 - .02), (r - .06, z1)], "metal", (0, 0, 0), 12, tint=dk(.85))
    for i in range(6):
        a = i / 6 * TAU + .5
        cyl((math.cos(a) * .575, math.sin(a) * .575, .24), (math.cos(a) * .575, math.sin(a) * .575, 3.12), .024, "metal", n=4, bevel=0, tint=dk(.8))
        rivets([(math.cos(a) * .52, math.sin(a) * .52, 3.175)], [(0, 0, 1)], .042, "dark", sides=4)
    lathe([(.14, 3.31), (.14, 3.36), (.08, 3.40), (0, 3.40)], "metal", (0, 0, 0), 10)
    lamp((0, -.30, 3.25), .03, (0, -1, 0))


def base_and_supports():
    n = 32
    lathe([(0, 0), (2.42, 0), (2.42, .06), (2.34, .10), (0, .10)], "metal", (0, 0, 0), n, sharp=30, tint=dk(.42))
    for i in range(0, n, 2):
        a0, a1 = i / n * TAU, (i + 1) / n * TAU
        v = [V((math.cos(a) * r, math.sin(a) * r, z)) for a in (a0, a1) for r, z in ((2.427, .012), (2.427, .062), (2.342, .104), (2.20, .104))]
        add(v, [(0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3)], "suit", smooth=False, recalc=False)
    for i in range(6):
        a = (i + .5) / 6 * TAU
        rivets([(math.cos(a) * 2.08, math.sin(a) * 2.08, .10)], [(0, 0, 1)], .045, "dark", sides=5)
    for deg in (48, 100, 152, 208, 260, 312):
        f = math.radians(deg); rz = (0, 0, f)
        box(P(f, 1.93, .36), (.17, .20, .56), "paint", .03, rot=rz, tint=dk(.55))
        box(P(f, 1.93, .125), (.34, .36, .05), "metal", 0, rot=rz, tint=dk(.7))
        box(P(f, 1.91, .66), (.28, .30, .07), "metal", 0, rot=rz, tint=dk(.85))
        cyl(P(f, 1.91, .69), P(f, 1.87, .99), .075, "metal", n=8, bevel=0, tint=dk(.6))
        for s in (-1, 1):
            rivets([P(f + s * .065, 2.02, .15)], [(0, 0, 1)], .032, "dark", sides=4)
            cyl(P(f + s * .07, 2.02, .15), P(f, 1.99, .52), .032, "metal", n=4, bevel=0, tint=dk(.75))


def rings_and_ports(angles):
    for R, z, r in ((2.53, 2.33, .050), (2.53, 1.07, .050), (1.92, 2.97, .052)):
        if R > 2:     # azimuth 0 is -Y, which is -90 degrees for the torus
            a0, a1 = math.radians(33) - math.pi / 2, math.radians(327) - math.pi / 2
            torus((0, 0, z), R, r, "accent", 24, 4, rz=r * 1.15, a0=a0, a1=a1, tint=dk(.9))
        else:
            torus((0, 0, z), R, r, "accent", 24, 4, rz=r * 1.15, tint=dk(.9))
        for f in angles[::2] + ([angles[-1]] if R > 2 else []):
            box(P(f, R, z), (.085, 2 * r + .04, 2 * r + .05), "metal", 0, rot=(0, 0, f), tint=dk(.7))
    mids = [(angles[i] + angles[i + 1]) / 2 for i in range(len(angles) - 1)]
    for k, f in enumerate(mids):
        if k in (0, len(mids) - 1):
            continue
        a, b = P(f, 2.12, Z0), P(f, 2.43, Z0)
        nrm = (b - a).normalized()
        q = V((0, 0, 1)).rotation_difference(nrm).to_euler()
        lathe([(.15, 0), (.15, .24), (.20, .26), (.20, .32)], "metal", a, 8, rot=q, sharp=30, tint=dk(.8))
        window = k % 3 == 1
        lathe([(.20, .32), (.14, .33), (0, .345)], "glass" if window else "dark", a, 8, rot=q, tint=dk(1.0 if window else .8))
        if window:
            torus(a + nrm * .325, .125, .02, "accent", 8, 3, rot=q)
        u = V((-nrm.y, nrm.x, 0)); w = nrm.cross(u)
        for j in (range(3) if math.cos(f) > -.3 else ()):
            t = (j + .25) / 3 * TAU
            rivets([a + nrm * .31 + u * math.cos(t) * .173 + w * math.sin(t) * .173], [nrm], .022, "dark", sides=4)
        if k % 2 == 0:      # upper diagnostic port
            a2 = VP(f, math.radians(58), RO - .02); b2 = VP(f, math.radians(58), RO + .34)
            cyl(a2, b2, .095, "metal", n=8, bevel=0, tint=dk(.75))
            d = (b2 - a2).normalized()
            cyl(b2 - d * .04, b2 + d * .03, .125, "accent", n=8, bevel=0, tint=dk(.8))


def plumbing(angles):
    torus((0, 0, 3.26), .46, .035, "metal", 16, 4, tint=dk(1.0))
    for f in angles[1::2]:
        elbowpipe([P(f, .46, 3.26), P(f, 1.0, 3.26), P(f, 1.36, 2.93)], .032, "metal", n=4, rad=.12, tint=dk(.9))
        cyl(P(f, .70, 3.26), P(f, .80, 3.26), .048, "suit", n=6, bevel=0)
    for s, f in ((1, math.radians(166)), (-1, math.radians(194))):
        elbowpipe([P(f, 2.05, 1.38), P(f, 2.68, 1.38), P(f, 2.68, .02)], .085, "paint" if s > 0 else "suit", n=7, rad=.18, tint=dk(.85))
        for z in (.02, .72, 1.1):
            cyl(P(f, 2.68, z), P(f, 2.68, z + .05), .115, "metal", n=8, bevel=0, tint=dk(.8))
        torus(P(f, 2.68, .95), .13, .016, "accent", 10, 3, tint=dk(1))
        cyl(P(f, 2.68, .86), P(f, 2.68, .97), .02, "metal", n=5, bevel=0)
    for f in (math.radians(122), math.radians(238)):     # cable bundles up to the lower coils
        for k in range(1):
            d = 0
            pipe([P(f + d, 2.34, .11), P(f + d * 1.3, 2.30, .45), P(f + d, 2.05, .60), P(f + d * .5, 1.75, .66)], .025, "dark", n=4, seg=7, tint=dk(.4 + .2 * k))
    for s in (1, -1):    # instrument pedestals either side of the opening
        f = s * math.radians(34)
        box(P(f, 2.22, .28), (.24, .18, .36), "paint", .025, rot=(0, 0, f), tint=dk(.8))
        box(P(f, 2.32, .34), (.17, .02, .15), "dark", 0, rot=(0, 0, f), tint=dk(.35))
        for k, x in enumerate((-.045, .0, .045)):
            lamp(P(f + x / 2.33, 2.335, .37), .013, P(f, 1, 0), "glow" if k < 2 else "accent", False)
        for x in (-.035, .035):
            lamp(P(f + x / 2.33, 2.335, .30), .018, P(f, 1, 0), "metal", False)


def tokamak():
    clear({"paint": ("#2e8b8f", .25, .42), "accent": ("#d9823d", .85, .34), "metal": ("#aeb8bd", .75, .4),
           "dark": ("#626d78", .35, .5), "suit": ("#eab224", .1, .5), "glass": ("#7fd8e8", .4, .08)})
    angles = [math.radians(34 + k * 292 / 11) for k in range(12)]
    vessel()
    tiles = wall_tiles()
    for f in angles:
        coil(f)
    solenoid()
    base_and_supports()
    rings_and_ports(angles)
    plumbing(angles)
    shade(PARTS, ao_dist=.28, ao=.6, dirt=.13, floor=.55, wear=.14, rays=24)
    taken = set()
    for gname, objs in tiles.items():
        o = join(objs, gname)
        # origin at the tile centre so the game can animate or swap it
        c = sum((v.co for v in o.data.vertices), V((0, 0, 0))) / len(o.data.vertices)
        set_origin(o, c)
        taken.add(o.name)
    join([o for o in bpy.data.objects if o.type == "MESH" and o.name not in taken], "tokamak")
    export("tokamak")


# ---------------------------------------------------------------- small props
def tile():
    clear({"dark": ("#626d78", .35, .5)})
    W, H = .21, .34

    def pt(u, v, d):
        x = (u - .5) * W
        return V((x, -.03 + .03 * d + 1.6 * x * x, v * H))
    tile_mesh(pt, "dark", dk(1.0), 6, 6)
    for z in (.055, H - .055):
        lathe([(.020, 0), (.018, .008), (.009, .010), (.008, .006), (0, .006)], "metal", (0, -.029, z), 12, rot=RX90, sharp=30)
    for z in (.135, .205):
        box((0, -.0295, z), (.09, .004, .012), "accent", .001)
    for x in (-.05, .05):
        box((x, .012, H / 2), (.02, .02, H * .7), "metal", .004)
    static("tile", ao_dist=.06, ao=.5, dirt=.22, wear=.25)


def capsule():
    clear({"accent": ("#e8772a", .1, .4), "glow": ("#8ff0ff", 0, .3, 2.0), "glass": ("#bfeaf2", .1, .05)})
    lathe([(0, 0), (.085, 0), (.095, .012), (.095, .055), (.080, .065), (.072, .072)], "metal", n=24, sharp=30)
    lathe([(.072, .252), (.080, .258), (.095, .268), (.095, .305), (.078, .322), (.05, .328), (0, .328)], "metal", n=24, sharp=30)
    lathe([(0, .08), (.030, .085), (.042, .11), (.042, .215), (.030, .238), (0, .243)], "glow", n=16, sharp=0)
    for z in (.072, .243):
        lathe([(.050, z), (.055, z + .006), (.050, z + .012)], "dark", n=16)
    for i in range(4):
        a = i / 4 * TAU + math.pi / 4
        cyl((.068 * math.cos(a), .068 * math.sin(a), .06), (.068 * math.cos(a), .068 * math.sin(a), .265), .010, "metal", n=8)
    for z in (.022, .282):
        lathe([(.096, z), (.099, z + .004), (.099, z + .020), (.096, z + .024)], "accent", n=24, sharp=30)
    torus((0, 0, .328), .048, .009, "dark", 20, 8, rot=RX90, a0=0, a1=math.pi)
    for i in range(10):
        a = i / 10 * TAU
        rivets([(.095 * math.cos(a), .095 * math.sin(a), .048)], [(math.cos(a), math.sin(a), 0)], .007, "dark")
        rivets([(.095 * math.cos(a), .095 * math.sin(a), .275)], [(math.cos(a), math.sin(a), 0)], .007, "dark")
    box((0, -.096, .034), (.048, .006, .022), "paint", .002)
    static("capsule", ao_dist=.05, ao=.55, dirt=.1, wear=.2)


def pump():
    clear({"paint": ("#3d6f8e", .2, .45), "accent": ("#c63d2f", .1, .45), "suit": ("#e8b022", .1, .5), "boot": ("#1d1e20", 0, .8), "glow": ("#7dff8a", 0, .4, 2.0)})
    Y = (0, math.radians(90), 0)
    for y in (-.24, .24):       # skid frame
        box((0, y, .042), (1.02, .08, .08), "dark", .012, cuts=2)
    for x in (-.44, .44):
        box((x, 0, .042), (.09, .42, .065), "dark", .012)
    box((0, 0, .095), (.94, .50, .025), "metal", .006, cuts=3, tint=dk(.7))
    rivets([(x, y, .108) for x in (-.43, .43) for y in (-.21, .21)], [(0, 0, 1)] * 4, .018, "dark")
    # motor with cooling fins
    prof = [(0, 0), (.11, 0), (.145, .02), (.145, .05)]
    z = .05
    for i in range(9):
        prof += [(.13, z + .008), (.162, z + .012), (.162, z + .024), (.13, z + .028)]
        z += .03
    prof += [(.145, z + .01), (.15, z + .05), (.10, z + .07), (0, z + .07)]
    lathe(prof, "paint", (-.46, 0, .31), 22, rot=Y, sharp=30)
    for x in (-.40, -.14):
        box((x, 0, .138), (.06, .22, .07), "paint", .014, tint=dk(.6))
    lathe([(.145, 0), (.14, .015), (.09, .02), (0, .02)], "dark", (-.48, 0, .31), 20, rot=Y)
    for k in range(-3, 4):
        box((-.485, 0, .31 + k * .03), (.008, .24 * math.cos(k / 4.2), .010), "metal", .002)
    box((-.27, 0, .50), (.14, .13, .08), "dark", .015)
    cyl((-.02, 0, .31), (.10, 0, .31), .045, "metal", n=14)
    cyl((.02, 0, .31), (.075, 0, .31), .075, "dark", n=14)
    # pump head
    lathe([(0, 0), (.15, 0), (.20, .03), (.205, .19), (.17, .23), (.08, .25), (0, .252)], "accent", (.09, 0, .34), 24, rot=Y, sharp=35)
    box((.21, 0, .155), (.20, .30, .095), "accent", .025, cuts=1, tint=dk(.8))
    torus((.20, 0, .34), .208, .012, "metal", 28, 6, rot=Y)
    rivets([(.343, math.cos(a) * .11, .34 + math.sin(a) * .11) for a in (i / 8 * TAU for i in range(8))], [(1, 0, 0)] * 8, .016, "dark")
    # inlet stack with flanges
    elbowpipe([(.21, 0, .50), (.21, 0, .80), (.43, 0, .80)], .062, "metal", n=14, rad=.11)
    for a, b in (((.21, 0, .53), (.21, 0, .565)), ((.21, 0, .65), (.21, 0, .68)), ((.40, 0, .80), (.45, 0, .80))):
        cyl(a, b, .098, "metal", n=16, tint=dk(.8))
    rivets([(.452, math.cos(a) * .075, .80 + math.sin(a) * .075) for a in (i / 6 * TAU for i in range(6))], [(1, 0, 0)] * 6, .012, "dark")
    lathe([(.058, 0), (0, .004)], "dark", (.45, 0, .80), 16, rot=Y)
    # pressure gauge
    cyl((.21, -.05, .73), (.21, -.11, .73), .018, "metal", n=8)
    lathe([(0, 0), (.075, 0), (.085, .012), (.085, .040), (.072, .048)], "metal", (.21, -.10, .745), 24, rot=RX90, sharp=30)
    lathe([(.072, .040), (0, .040)], "paint", (.21, -.10, .745), 24, rot=RX90, tint=(2, 2, 2))
    for i in range(9):
        a = math.radians(220 - 260 * i / 8)
        box((.21 + math.cos(a) * .056, -.142, .745 + math.sin(a) * .056), (.014 if i % 2 == 0 else .008, .003, .004), "dark" if i < 7 else "accent", 0, rot=(0, -a, 0))
    box((.228, -.144, .763), (.052, .004, .006), "accent", .001, rot=(0, -math.radians(45), 0))
    lathe([(.009, .040), (.006, .050), (0, .052)], "dark", (.21, -.10, .745), 8, rot=RX90)
    # switch box with lamps and red button
    box((-.13, -.22, .27), (.19, .085, .24), "suit", .018, cuts=1)
    lamp((-.165, -.265, .34), .018)
    lamp((-.095, -.265, .34), .018, m="accent")
    lathe([(.030, 0), (.030, .012), (.022, .014), (.022, .032), (.016, .038), (0, .039)], "accent", (-.13, -.262, .26), 14, rot=RX90)
    box((-.13, -.264, .19), (.12, .006, .03), "paint", .002)
    # exhaust hose and cable
    pipe([(.10, .13, .45), (.10, .26, .55), (.02, .30, .42), (-.05, .31, .20), (-.20, .32, .12)], .035, "boot", n=10, seg=20)
    pipe([(-.27, .05, .50), (-.24, .15, .52), (-.14, .20, .35), (-.12, -.19, .32)], .012, "boot", n=6, seg=18)
    # hand wheel (own node so the game can spin it)
    cyl((.30, -.02, .34), (.30, -.27, .34), .018, "metal", n=8)
    start = len(PARTS)
    c = V((.30, -.27, .34))
    torus(c, .11, .017, "suit", 24, 8, rot=RX90)
    for i in range(3):
        a = i / 3 * TAU + math.pi / 2
        cyl(c, c + V((math.cos(a) * .10, 0, math.sin(a) * .10)), .010, "suit", n=8)
    lathe([(.028, -.012), (.028, .012), (.012, .022), (0, .023)], "dark", c, 12, rot=RX90)
    wheel = PARTS[start:]
    shade(PARTS, ao_dist=.12, ao=.6, dirt=.18, floor=.2, wear=.2)
    w = join(wheel, "wheel"); set_origin(w, c)
    join([o for o in bpy.data.objects if o.type == "MESH" and o != w], "pump")
    export("pump")


def desk():
    clear({"paint": ("#8fa58c", .15, .5), "boot": ("#6b4830", 0, .6), "accent": ("#d23f2e", .1, .4), "suit": ("#e9b429", .1, .45),
           "glow": ("#63ff9c", 0, .3, 1.8), "glass": ("#1d3533", .3, .06)})

    def prism(x0, x1, yz, m, tint=(1, 1, 1), bev=.015):
        n = len(yz)
        verts = [V((x, y, z)) for x in (x0, x1) for y, z in yz]
        faces = [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
        faces += [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))]
        o = add(verts, faces, m, tint=tint, sharp=35)
        md = o.modifiers.new("b", "BEVEL"); md.width = bev; md.segments = 1; md.limit_method = "ANGLE"
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier=md.name)
        return o
    body = [(-.30, .10), (-.30, .74), (-.40, .76), (-.40, .80), (-.02, 1.00), (-.02, 1.30), (.05, 1.36), (.30, 1.36), (.34, 1.32), (.34, .10)]
    prism(-.76, .76, body, "paint", dk(.96))
    for x0, x1 in ((-.83, -.76), (.76, .83)):
        prism(x0, x1, [(-.34, .0), (-.34, .76), (-.45, .77), (-.45, .83), (-.05, 1.05), (-.05, 1.33), (.04, 1.40), (.31, 1.40), (.38, 1.33), (.38, .0)], "paint", dk(.62), .022)
    prism(-.76, .76, [(-.26, .0), (-.26, .10), (.30, .10), (.30, .0)], "dark", dk(.7))
    prism(-.76, .76, [(-.45, .755), (-.45, .795), (-.375, .815), (-.36, .775)], "boot", bev=.01)
    a = V((0, -.40, .80)); b = V((0, -.02, 1.00))      # sloped work surface
    up = (b - a).normalized(); nrm = V((0, -up.z, up.y))
    tilt = (math.atan2(up.z, up.y), 0, 0)

    def S(x, v, h=0.0):
        return V((x, 0, 0)) + a.lerp(b, v) + nrm * h
    for x, w in ((-.50, .44), (0, .48), (.51, .42)):
        box(S(x, .52, .004), (w, .37, .012), "metal", .004, rot=tilt, cuts=2, tint=dk(.8))
        for dx in (-w / 2 + .022, w / 2 - .022):
            for v in (.12, .92):
                rivets([S(x + dx, v, .010)], [nrm], .009, "dark")
    q = nrm.to_track_quat("Z", "Y").to_euler()
    Q = Euler(q).to_matrix()

    def knob(x, v, r, m="dark", ang=0.0):
        p = S(x, v, .010)
        lathe([(r * 1.35, 0), (r * 1.25, .006), (r, .008), (r * .85, .036), (r * .6, .040), (0, .040)], m, p, 14, rot=q)
        d = up * math.cos(ang) + V((1, 0, 0)) * math.sin(ang)
        side = nrm.cross(d)
        box(p + nrm * .042 + d * r * .4, (r * .2, r * .9, .005), "paint", .001, rot=Matrix((side, d, nrm)).transposed().to_euler())
    for i, x in enumerate((-.66, -.55, -.44, -.33)):
        knob(x, .26, .032, "dark", (i - 1.5) * .7)
        box(S(x, .56, .012), (.05, .07, .006), "dark", .002, rot=tilt)
        lv = V((0, -.022 if i % 2 else .022, 0))
        cyl(S(x, .56, .012), S(x, .56, .065) + lv, .009, "metal", n=8)
        ball(S(x, .56, .068) + lv, .015, "metal", 8, 6)
        lamp(S(x, .80, .012), .017, nrm, ("glow", "suit", "glow", "accent")[i])
    for i in range(5):
        for j in range(2):
            m = ("paint", "suit", "accent", "metal", "suit")[(i + j * 2) % 5]
            box(S(-.17 + i * .085, .22 + j * .19, .022), (.062, .048, .028), m, .008, rot=tilt)
    box(S(0, .72, .012), (.42, .10, .012), "dark", .004, rot=tilt, tint=dk(.6))
    for i in range(10):
        box(S(-.18 + i * .04, .72, .022), (.028, .07, .008), "glow" if i < 6 else "dark", .002, rot=tilt)
    p = S(.60, .33, .010)       # big red stop button with guard ring
    lathe([(.082, 0), (.080, .012), (.062, .016)], "suit", p, 20, rot=q)
    lathe([(.040, .012), (.040, .034), (.058, .040), (.052, .062), (.030, .074), (0, .077)], "accent", p, 20, rot=q, sharp=30)
    knob(.40, .34, .042, "accent", .9)
    knob(.40, .72, .030, "dark", -.6); knob(.52, .72, .030, "dark", .5); knob(.64, .72, .030, "dark", 0)
    y = -.028                   # upright panel: two scopes and two dial gauges
    for x in (-.52, -.19):
        box((x, y, 1.16), (.28, .025, .23), "dark", .012, tint=dk(.8))
        box((x, y - .016, 1.16), (.235, .008, .185), "glass", .02, seg=2)
        for k in (-1, 0, 1):
            box((x, y - .022, 1.16 + k * .05), (.21, .002, .002), "glow", 0)
        pts = [V((x - .10 + .2 * i / 16, y - .025, 1.16 + .045 * math.sin(i * (.9 if x < -.3 else .55)) * math.sin(math.pi * i / 16))) for i in range(17)]
        tube(pts, .0045, "glow", n=4, ref=(0, 1, 0))
        for dx in (-.125, .125):
            rivets([(x + dx, y - .014, 1.255), (x + dx, y - .014, 1.065)], [(0, -1, 0)] * 2, .009, "metal")
    for x, ang in ((.16, 35), (.43, -25)):
        lathe([(0, 0), (.098, 0), (.108, .014), (.10, .032), (.088, .030)], "metal", (x, y, 1.165), 24, rot=RX90, sharp=30)
        lathe([(.090, .022), (0, .022)], "paint", (x, y, 1.165), 24, rot=RX90)
        for i in range(9):
            t = math.radians(200 - 220 * i / 8)
            box((x + math.cos(t) * .068, y - .026, 1.165 + math.sin(t) * .068), (.020, .003, .005), "accent" if i > 6 else "dark", 0, rot=(0, -t, 0))
        t = math.radians(90 + ang)
        box((x + math.cos(t) * .03, y - .029, 1.165 + math.sin(t) * .03), (.074, .003, .006), "accent", .001, rot=(0, -t, 0))
        lathe([(.012, .022), (.008, .034), (0, .036)], "dark", (x, y, 1.165), 8, rot=RX90)
    for i, m in enumerate(("glow", "glow", "suit", "accent")):
        lamp((.65, y, 1.25 - i * .06), .016, m=m)
    for x in (-.38, .38):       # front doors with vents and handles
        box((x, -.305, .42), (.68, .016, .54), "paint", .008, cuts=2, tint=dk(.85))
        for k in range(5):
            box((x, -.316, .24 + k * .035), (.34, .012, .012), "dark", .003, rot=(.4, 0, 0))
        box((x - math.copysign(.26, x), -.325, .55), (.022, .024, .12), "metal", .007)
        rivets([(x + dx, -.314, z) for dx in (-.31, .31) for z in (.18, .66)], [(0, -1, 0)] * 4, .012, "metal")
    box((0, -.303, .72), (.30, .006, .045), "suit", .002)
    for i in range(6):
        box((-.11 + i * .044, -.308, .72), (.018, .004, .046), "dark", 0, rot=(0, .6, 0))
    pipe([(.70, .35, 1.0), (.74, .42, .70), (.66, .42, .20), (.55, .40, .03)], .022, "dark", n=6, seg=14, tint=dk(.5))
    static("desk", ao_dist=.14, ao=.6, dirt=.16, floor=.3, wear=.2)


def cart():
    clear({"paint": ("#d9702a", .2, .45), "boot": ("#1c1d1f", 0, .85), "dark": ("#3a4046", .3, .5), "accent": ("#c8332a", .2, .4)})
    W, D = .88, .52
    for x in (-W / 2, W / 2):
        for y in (-D / 2, D / 2):
            tube([V((x, y, .15)), V((x, y, .76))], .022, "paint", n=8)
    for z in (.26, .72):
        box((0, 0, z), (W - .02, D - .02, .022), "metal", .005, cuts=3, tint=dk(.75))
        for y in (-D / 2, D / 2):
            box((0, y, z + .028), (W, .024, .062), "paint", .008, cuts=2)
        for x in (-W / 2, W / 2):
            box((x, 0, z + .028), (.024, D, .062), "paint", .008, cuts=2)
        for x in [-.3 + .15 * i for i in range(5)]:
            box((x, 0, z + .014), (.012, D - .1, .008), "metal", .002, cuts=1)
        for x in (-W / 2, W / 2):
            rivets([(x, -D / 2 - .014, z + .03), (x, D / 2 + .014, z + .03)], [(0, -1, 0), (0, 1, 0)], .012, "metal")
    elbowpipe([(-W / 2, D / 2, .74), (-W / 2, D / 2 + .13, .93), (W / 2, D / 2 + .13, .93), (W / 2, D / 2, .74)], .022, "metal", n=10, rad=.07)
    cyl((-.25, D / 2 + .13, .93), (.25, D / 2 + .13, .93), .031, "boot", n=12)
    for x in (-W / 2, W / 2):
        for y in (-D / 2, D / 2):
            torus((x, y, .075), .052, .023, "boot", 18, 8, rot=(0, math.radians(90), 0))
            cyl((x - .02, y, .075), (x + .02, y, .075), .034, "metal", n=12)
            cyl((x - .036, y, .075), (x + .036, y, .075), .010, "dark", n=8)
            for s in (-1, 1):
                box((x + s * .030, y, .115), (.008, .045, .10), "dark", .002)
            box((x, y, .165), (.075, .06, .016), "dark", .004)
    # a small load: tool box on the lower shelf, wrench and oil can on top
    box((-.17, 0, .35), (.34, .20, .14), "accent", .02, cuts=1)
    box((-.17, 0, .428), (.345, .205, .025), "accent", .008, tint=dk(.6))
    elbowpipe([(-.26, 0, .44), (-.26, 0, .49), (-.08, 0, .49), (-.08, 0, .44)], .009, "metal", n=6, rad=.02)
    tube([V((.08, -.08, .742)), V((.29, .08, .742))], (.008, .016), "metal", n=8, p=3)
    torus((.31, .095, .742), .030, .010, "metal", 14, 6, a0=math.radians(80), a1=math.radians(360), rz=.008)
    torus((.065, -.092, .742), .020, .009, "metal", 12, 6, rz=.008)
    lathe([(0, 0), (.055, 0), (.055, .085), (.042, .10), (.018, .105), (.018, .125), (0, .126)], "accent", (-.24, .09, .732), 16)
    static("cart", ao_dist=.10, ao=.6, dirt=.2, floor=.15, wear=.22)


def phone():
    clear({"paint": ("#b8271e", .05, .3), "dark": ("#1b1c1f", .1, .4), "accent": "#e9e2c8"})

    def sec(z, wx, y0, y1):
        return oval((0, (y0 + y1) / 2, z), wx, (y1 - y0) / 2, 28, 3.4)
    loft([sec(z, w, a, b) for z, w, a, b in ((.008, .118, -.11, .10), (.018, .125, -.117, .107), (.040, .122, -.112, .105),
                                             (.070, .104, -.060, .098), (.100, .092, -.022, .090), (.108, .080, -.012, .080))], "paint", sharp=50)
    for x in (-.09, .09):
        for y in (-.085, .08):
            cyl((x, y, 0), (x, y, .012), .012, "dark", n=8)
    a, b = V((0, -.112, .040)), V((0, -.022, .100))       # dial on the sloped front
    up = (b - a).normalized(); nrm = V((0, -up.z, up.y))
    q = nrm.to_track_quat("Z", "Y").to_euler(); M = Euler(q).to_matrix()
    c = a.lerp(b, .46) + nrm * .006
    lathe([(.058, -.01), (.057, .006), (.050, .007)], "metal", c, 32, rot=q)
    lathe([(.050, .006), (0, .006)], "accent", c, 32, rot=q)
    torus(c + nrm * .012, .040, .008, "dark", 32, 6, rot=q)
    for i in range(10):
        t = math.radians(-20 - i * 29)
        p = c + M @ V((math.cos(t) * .040, math.sin(t) * .040, .021))
        lathe([(.0085, -.004), (.0075, .001), (0, -.002)], "metal", p, 10, rot=q)
    lathe([(.019, .006), (.019, .016), (.014, .019), (0, .019)], "metal", c, 20, rot=q)
    lathe([(.011, .019), (0, .020)], "accent", c, 12, rot=q)
    box(c + M @ V((.046, -.030, .020)), (.022, .006, .006), "metal", .002, rot=(M @ Matrix.Rotation(-.55, 3, "Z")).to_euler())
    for x in (-.072, .072):     # cradle
        box((x, .04, .118), (.028, .052, .028), "paint", .008)
        for y in (.016, .064):
            box((x, y, .135), (.034, .012, .026), "paint", .005)
        cyl((x * .45, .04, .106), (x * .45, .04, .122), .007, "metal", n=8)
    start = len(PARTS)          # handset (own node)
    tube(bez([(-.115, .04, .150), (-.07, .04, .175), (0, .04, .185), (.07, .04, .175), (.115, .04, .150)], 16), (.015, .019), "paint", n=12, p=2.6, ref=(0, 0, 1))
    for s in (-1, 1):
        d = V((s * .30, 0, -1)).normalized()
        rot_ = V((0, 0, 1)).rotation_difference(d).to_euler()
        base = V((s * .115, .04, .165))
        lathe([(0, -.012), (.022, -.008), (.028, .006), (.026, .016), (.040, .030), (.041, .045), (.035, .050)], "paint", base, 20, rot=rot_, sharp=40)
        lathe([(.035, .050), (.018, .055), (0, .056)], "dark", base, 20, rot=rot_)
    handset = PARTS[start:]
    path = bez([(-.135, .05, .12), (-.17, .06, .05), (-.16, .02, .012), (-.13, -.02, .014), (-.11, .0, .035)], 120)
    F = frames(path)
    coil_ = [p + (a_ * math.cos(i * .9) + b_ * math.sin(i * .9)) * .010 for i, (p, (t, a_, b_)) in enumerate(zip(path, F))]
    tube(coil_, .0035, "dark", n=4)
    for i in range(4):
        box((-.03 + i * .02, .1045, .045), (.008, .004, .03), "dark", 0)
    shade(PARTS, ao_dist=.04, ao=.55, dirt=.06, wear=.18)
    h = join(handset, "handset"); set_origin(h, (0, .04, .165))
    join([o for o in bpy.data.objects if o.type == "MESH" and o != h], "phone")
    export("phone")


def boombox():
    clear({"paint": ("#2f6f86", .2, .4), "accent": ("#ef8b2c", .2, .4), "dark": ("#24272c", .2, .45), "glow": ("#ff6a4a", 0, .3, 1.8), "glass": ("#31424a", .3, .05)})
    box((0, 0, .155), (.60, .16, .27), "paint", .03, seg=2, cuts=2)
    box((0, -.078, .155), (.57, .015, .245), "metal", .006, cuts=3, tint=dk(.75))
    box((0, -.088, .247), (.56, .006, .046), "dark", .002, cuts=2)
    for x in (-.19, .19):
        c = V((x, -.086, .125))
        lathe([(.092, 0), (.094, .012), (.086, .018), (.079, .010)], "metal", c, 28, rot=RX90, sharp=30)
        lathe([(.080, .008), (.066, .004), (.030, -.0), (.028, .006)], "dark", c, 28, rot=RX90)
        lathe([(.030, .002), (.024, .016), (0, .022)], "metal", c, 16, rot=RX90, tint=dk(.6))
        for r in (.044, .062):
            torus(c + V((0, -.019, 0)), r, .0022, "metal", 28, 4, rot=RX90, tint=dk(.9))
        for i in range(4):
            a = i / 4 * TAU + .78
            tube([c + V((math.cos(a) * .02, -.022, math.sin(a) * .02)), c + V((math.cos(a) * .09, -.017, math.sin(a) * .09))], .0028, "metal", n=4)
        torus(c + V((0, -.014, 0)), .099, .007, "accent", 32, 6, rot=RX90)
    box((0, -.091, .14), (.165, .014, .112), "dark", .008)        # cassette door
    box((0, -.099, .148), (.135, .004, .068), "glass", .004)
    box((0, -.100, .176), (.120, .004, .016), "accent", .001)
    for x in (-.032, .032):
        torus((x, -.102, .143), .017, .0045, "metal", 16, 4, rot=RX90)
        for i in range(3):
            a = i / 3 * TAU
            box((x + math.cos(a) * .007, -.102, .143 + math.sin(a) * .007), (.011, .003, .004), "metal", 0, rot=(0, -a, 0))
    for i in range(5):
        box((-.064 + i * .032, -.094, .058), (.026, .022, .020), "accent" if i == 0 else "metal", .004)
    box((-.02, -.092, .248), (.22, .004, .024), "accent", .001)   # tuner scale
    for i in range(13):
        box((-.12 + i * .017, -.095, .246), (.002, .002, .012 if i % 3 else .018), "dark", 0)
    box((.015, -.096, .248), (.004, .002, .028), "glow", 0)
    for x in (-.235, -.175, .17, .235):
        lathe([(.020, 0), (.019, .018), (.014, .022), (0, .022)], "metal", (x, -.090, .247), 14, rot=RX90)
        box((x, -.113, .257), (.004, .003, .014), "dark", 0)
    for i in range(5):
        lamp((.105 + i * .012, -.092, .247), .004, m="glow", ring=False)
    for x in (-.23, .23):       # handle and antenna
        box((x, 0, .30), (.04, .05, .04), "dark", .01)
        box((x, 0, .335), (.028, .032, .07), "metal", .008)
    cyl((-.245, 0, .365), (.245, 0, .365), .017, "metal", n=14)
    cyl((-.15, 0, .365), (.15, 0, .365), .024, "dark", n=14)
    cyl((.25, .05, .29), (.25, .05, .31), .014, "metal", n=10)
    cyl((.25, .05, .30), (.36, .06, .46), .006, "metal", n=8)
    cyl((.36, .06, .46), (.45, .07, .60), .0038, "metal", n=6)
    ball((.45, .07, .60), .009, "dark", 8, 6)
    for x in (-.25, .25):
        for y in (-.05, .05):
            box((x, y, .012), (.05, .03, .024), "dark", .006)
    rivets([(x, -.087, z) for x in (-.275, .275) for z in (.045, .262)], [(0, -1, 0)] * 4, .008, "dark")
    static("boombox", ao_dist=.05, ao=.55, dirt=.08, wear=.2)


def crate():
    clear({"paint": ("#c49456", 0, .85), "boot": ("#8a5e38", 0, .85), "accent": ("#e9c22c", 0, .55), "dark": ("#24262a", .3, .55)})
    W, D, H = .62, .50, .46

    def plank(c, size, k):
        def grain(co, k=k):
            stretch = V((co.x * 3, co.y * 30, co.z * 40)) if size[0] > size[2] else V((co.x * 40, co.y * 30, co.z * 3))
            v = max(0, min(1, (.86 + .14 * ((k * 5) % 3) / 2) * (1 + .22 * noise.noise(stretch + V((k, 0, 0))))))
            return (v, v, v)
        box(c, size, "paint", .007, cuts=2, tint=grain)
    n = 4
    for i in range(n):
        z = .035 + (H - .07) * (i + .5) / n; h = (H - .07) / n - .008
        for y in (-D / 2 + .012, D / 2 - .012):
            plank((0, y, z), (W - .03, .024, h), i + (y > 0))
        for x in (-W / 2 + .012, W / 2 - .012):
            plank((x, 0, z), (.024, D - .05, h), i + 3 + (x > 0))
    for i in range(4):
        w = W / 4
        plank((-W / 2 + w * (i + .5), 0, H - .012), (w - .008, D - .02, .024), i + 7)
        plank((-W / 2 + w * (i + .5), 0, .018), (w - .008, D - .02, .024), i + 11)
    for x in (-W / 2 + .025, W / 2 - .025):                  # frame battens
        for y in (-D / 2 + .004, D / 2 - .004):
            box((x, y, H / 2), (.055, .030, H), "boot", .008, cuts=4)
            rivets([(x, y + math.copysign(.017, y), z) for z in (.05, H - .05)], [(0, math.copysign(1, y), 0)] * 2, .010, "dark")
    for y in (-D / 2 - .002, D / 2 + .002):
        for z in (.03, H - .03):
            box((0, y, z), (W - .1, .024, .055), "boot", .006, cuts=4)
    for x in (-W / 2 - .002, W / 2 + .002):
        for z in (.03, H - .03):
            box((x, 0, z), (.024, D - .02, .055), "boot", .006, cuts=3)
        for y in (-.07, .07):
            box((x + math.copysign(.008, x), y, H * .68), (.018, .022, .04), "dark", .005)
        tube([V((x + math.copysign(.016, x), -.07, H * .68)), V((x + math.copysign(.03, x), 0, H * .60)), V((x + math.copysign(.016, x), .07, H * .68))], .009, "dark", n=6)
    c = V((0, -D / 2 - .010, H / 2))                         # radiation trefoil plate
    lathe([(.105, 0), (.103, .008), (0, .008)], "accent", c, 28, rot=RX90, sharp=30)
    torus(c + V((0, -.008, 0)), .097, .006, "dark", 28, 4, rot=RX90)
    for i in range(3):
        a0 = math.radians(90 + 120 * i)
        pts = [(r, a0 + math.radians(d)) for r, d in ((.024, -30), (.082, -30), (.082, -10), (.082, 10), (.082, 30), (.024, 30))]
        add([c + V((math.cos(a) * r, -.0095, math.sin(a) * r)) for r, a in pts], [(0, 1, 2, 3, 4, 5)], "dark", smooth=False, recalc=False)
    lathe([(.015, .008), (0, .012)], "dark", c, 16, rot=RX90)
    static("crate", ao_dist=.09, ao=.65, dirt=.2, floor=.12, wear=.22)


def cake():
    clear({"paint": ("#fbf1e2", 0, .55), "skin": ("#d79a55", 0, .8), "accent": ("#d8263c", .1, .25), "suit": ("#4ec3c9", 0, .5),
           "glove": ("#f2a0ab", 0, .5), "boot": ("#4a2717", 0, .35), "glow": ("#ffb436", 0, .4, 3.0), "metal": ("#d9dde2", .9, .22)})
    lathe([(0, 0), (.10, 0), (.085, .018), (.04, .030), (.04, .05), (.10, .062), (.225, .066), (.235, .078), (.222, .078), (.19, .072), (0, .072)], "metal", n=36, sharp=35)

    def tier(z0, z1, r, seed, drip_m, body_m):
        lathe([(0, z0), (r - .008, z0), (r, z0 + .008), (r, z1 - .012), (r - .012, z1), (0, z1)], body_m, n=36, sharp=40)
        lathe([(r + .002, z0 + (z1 - z0) * .30), (r + .005, z0 + (z1 - z0) * .37), (r + .002, z0 + (z1 - z0) * .45)], "glove", n=36)
        n = 48
        rings = [[], [], [], []]
        for i in range(n):
            a = i / n * TAU
            d = .020 + .038 * max(0, noise.noise(V((math.cos(a) * 4.2 + seed, math.sin(a) * 4.2, 0)))) * 1.8 + (.012 if i % 2 == 0 else 0)
            for k, (rr, z) in enumerate(((r - .02, z1 + .012), (r + .004, z1 + .010), (r + .011, z1 - d * .45), (r + .001, z1 - d))):
                rings[k].append(V((math.cos(a) * rr, math.sin(a) * rr, z)))
        loft(rings, drip_m, False, False, sharp=60)
        lathe([(r - .02, z1 + .012), (0, z1 + .014)], drip_m, n=n)
    tier(.072, .165, .185, 1.0, "boot", "skin")
    tier(.178, .262, .128, 5.0, "paint", "glove")
    for i in range(18):
        a = i / 18 * TAU
        p = V((math.cos(a) * .172, math.sin(a) * .172, .183))
        lathe([(.018, -.006), (.020, .004), (.012, .012), (.007, .022), (0, .026)], "paint", p, 10, sharp=30)
    for i in range(8):
        a = i / 8 * TAU + .2
        p = V((math.cos(a) * .092, math.sin(a) * .092, .288))
        ball(p, (.019, .019, .018), "accent", 12, 8)
        tube(bez([p + V((0, 0, .015)), p + V((.006, 0, .032)), p + V((.016, .004, .040))], 5), .0018, "boot", n=4, tint=dk(.6))
    for i in range(5):
        a = i / 5 * TAU
        x, y = math.cos(a) * .045, math.sin(a) * .045
        for k in range(5):
            cyl((x, y, .274 + k * .018), (x, y, .292 + k * .018), .0075, "suit" if k % 2 == 0 else "paint", n=8, bevel=0)
        cyl((x, y, .362), (x, y, .372), .0015, "boot", n=4, bevel=0)
        lathe([(0, .0), (.008, .008), (.0075, .016), (.003, .028), (0, .038)], "glow", (x, y, .368), 8, sharp=0)
    for i in range(46):
        a = i * 2.39996; r = .115 * math.sqrt((i + .5) / 46)
        if .03 < r < .062 or r > .105:
            continue
        box((math.cos(a) * r, math.sin(a) * r, .277), (.012, .004, .004), ("accent", "suit", "glow", "suit")[i % 4], 0, rot=(0, 0, a * 3))
    static("cake", ao_dist=.05, ao=.45, dirt=.0, wear=.0)


BUILDERS = {f.__name__: f for f in (tokamak, tile, capsule, pump, desk, cart, phone, boombox, crate, cake)}
