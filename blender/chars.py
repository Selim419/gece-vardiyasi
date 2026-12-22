"""worker.glb, inspector.glb, mouse.glb plus hats and moustaches."""
import bpy, math
from mathutils import Vector, Matrix, Quaternion, noise
from kit import *
import rig
from rig import SH, ELBOW, WRIST, ARMDIR, HAT_Z, FACE, side_pts, hand_points, smooth

HC = V((0, -.004, 1.495))          # head centre
HR = V((.232, .212, .255))         # head radii


def bump(u, d, w):
    x = (u - V(d).normalized()).length / w
    return math.exp(-x * x)


def head_local(u, p):
    """shape of the head: u unit direction, p ellipsoid point"""
    p = p.copy()
    if u.z < 0:
        k = (-u.z) ** 2
        p.x *= 1 - .13 * k
        if u.y > 0:
            p.y *= 1 - .22 * k            # tuck under the skull at the back
    amp = 0.0
    for s in (1, -1):
        amp += .016 * bump(u, (s * .62, -.68, -.33), .33)     # cheeks
        amp -= .016 * bump(u, (s * .37, -.90, .14), .22)      # eye sockets
        amp += .010 * bump(u, (s * .36, -.85, .40), .2)       # brow ridge
    amp += .018 * bump(u, (0, -.60, -.80), .26)               # chin
    amp -= .006 * bump(u, (0, -.93, -.37), .13)               # mouth hollow
    p += u * amp
    return p


def head_pt(u, off=0.0, sc=1.0):
    u = V(u).normalized()
    p = head_local(u, V((u.x * HR.x, u.y * HR.y, u.z * HR.z)) * sc)
    return HC + p + u * off


def face_y(x, z):
    """front surface of the head at (x, z)"""
    ux, uz = (x - HC.x) / HR.x, (z - HC.z) / HR.z
    uy = -math.sqrt(max(0.0, 1 - ux * ux - uz * uz))
    return head_pt((ux, uy, uz)).y


def skin_tint(co):
    t = [1.0, 1.0, 1.0]
    for s in (1, -1):
        w = math.exp(-((co - V((s * .125, -.17, 1.43))).length / .055) ** 2)
        t[1] -= .20 * w; t[2] -= .18 * w
    if co.z < 1.36 and co.y < -.05:       # five o'clock shadow
        k = smooth((1.36 - co.z) / .05) * .16
        t[0] -= k; t[1] -= k * .8; t[2] -= k * .6
    return t


def hair_cap(line, off=.016, color=(1, 1, 1), n=30, m=6, tuft=.012, seed=1):
    """shell following the skull from a per-azimuth hairline up to the crown; line(phi) in u.z, phi=0 front"""
    rings = []
    for k in range(m + 1):
        ring = []
        for i in range(n):
            phi = i / n * TAU
            z0 = line(phi)
            e0 = math.asin(max(-.95, min(.95, z0)))
            e = e0 + (math.radians(89) - e0) * (k / m) ** 1.0
            u = V((math.sin(phi) * math.cos(e), -math.cos(phi) * math.cos(e), math.sin(e)))
            nz = noise.noise(u * 5.5 + V((seed, 2, 0)))
            o = off * min(1, .2 + k * .9) + tuft * max(0, nz) * (k > 0)
            if k == 0:
                o = -.004
            ring.append(head_pt(u, o))
        rings.append(ring)
    top = head_pt((0, .08, 1), off + .004)
    verts = [p for r in rings for p in r] + [top]
    faces = []
    for k in range(m):
        for i in range(n):
            j = (i + 1) % n
            faces.append((k * n + i, k * n + j, (k + 1) * n + j, (k + 1) * n + i))
    for i in range(n):
        faces.append((m * n + i, m * n + (i + 1) % n, len(verts) - 1))

    def tint(co):
        v = 1 + .35 * noise.noise(V((co.x * 45, co.y * 14, co.z * 14)))
        return (color[0] * v, color[1] * v, color[2] * v)
    return add(verts, faces, "hair", tint=tint, bone="head", sharp=60)


def eyes(sep=.082, z=1.528, r=.052, lid=.36, brows=True, brow_drop=0.0, iris=(1.0, 1.0, 1.0)):
    for s in (1, -1):
        c = V((s * sep, 0, z))
        c.y = face_y(s * sep, z) + r * .48
        ball(c, (r, r * .92, r * 1.06), "paint", 16, 12, bone="head", tint=(1.08, 1.08, 1.05))
        # iris, pupil and catch light
        f = V((-s * .05, -1, -.02)).normalized()
        ic = c + f * (r * .85)
        q = V((0, 0, 1)).rotation_difference(f).to_euler()
        lathe([(r * .50, -.004), (r * .44, .006), (r * .30, .009), (0, .010)], "dark", ic, 14, rot=q, bone="head",
              tint=lambda co, ic=ic: (2.6, 1.6, .9) if (co - ic).length > r * .40 else (.6, .6, .65))
        ball(ic + f * .011 + V((s * -.006 + .006, 0, .011)), (.0065, .003, .0065), "paint", 8, 6, bone="head", tint=(1.3, 1.3, 1.3))
        # upper and lower eyelids: caps of a slightly larger sphere
        for upper in (True, False):
            e0, e1 = (math.radians(90 - 180 * lid), math.radians(96)) if upper else (math.radians(-90), math.radians(-46))
            rings = []
            for k in range(4):
                e = e0 + (e1 - e0) * k / 3
                ring = []
                for i in range(9):
                    a = math.radians(-100 + 200 * i / 8)
                    rr = r * (1.13 if k else 1.04)
                    tilt = s * math.sin(a) * (.10 if upper else 0)
                    ring.append(c + V((math.sin(a) * math.cos(e) * rr, -math.cos(a) * math.cos(e) * rr * .97, (math.sin(e) + tilt * math.cos(e)) * rr * 1.06)))
                rings.append(ring)
            verts = [p for ring in rings for p in ring]
            faces = [(k * 9 + i, k * 9 + i + 1, (k + 1) * 9 + i + 1, (k + 1) * 9 + i) for k in range(3) for i in range(8)]
            add(verts, faces, "skin", tint=(.93, .84, .81) if upper else (.97, .9, .88), bone="head", recalc=False, sharp=0)
        if brows:
            pts = []
            for u in (0, .35, .7, 1):
                x = s * (sep - .052 + .112 * u)
                zz = z + r * 1.32 + .014 * math.sin(u * math.pi * .9) - brow_drop * (1 - u)
                pts.append(V((x, min(face_y(x, zz) - .012, c.y - r * .98), zz)))
            path = bez(pts, 8)
            tube(path, [(.011 + .008 * math.sin(math.pi * (i / 8 * .85 + .12)), .010) for i in range(9)], "hair", n=8, bone="head")


def nose(big=1.0):
    c = V((0, face_y(0, 1.468) - .022, 1.462))
    ball(c, (.047 * big, .050 * big, .044 * big), "skin", 16, 12, bone="head", tint=(1.0, .80, .76))
    for s in (1, -1):
        ball(c + V((s * .034 * big, .016, -.012)), (.027 * big, .03 * big, .025 * big), "skin", 10, 8, bone="head", tint=(.98, .80, .76))
    path = bez([(0, face_y(0, 1.55) + .012, 1.55), (0, c.y + .022, 1.51), (0, c.y + .006, 1.475)], 6)
    tube(path, [.017, .019, .021, .023, .025, .027, .028], "skin", n=8, bone="head", tint=(.99, .9, .87))


def ears(z=1.485, x=.228, size=1.0):
    for s in (1, -1):
        c = V((s * x, .012, z))
        tilt = Matrix.Rotation(s * math.radians(-18), 3, "Z")
        pts = []
        for i in range(13):
            a = math.radians(-145 + 290 * i / 12)          # outline of the rim (helix), open toward the face
            pts.append(c + tilt @ V((s * (.020 - .004 * math.cos(a)), .032 * math.cos(a) * size + .006, .052 * math.sin(a) * size)))
        tube(pts, [.012 * size if 0 < i < 12 else .007 for i in range(13)], "skin", n=8, ref=(1, 0, 0), bone="head", tint=(1.0, .86, .82))
        ball(c + tilt @ V((s * .006, .006, -.002)), (.016 * size, .034 * size, .05 * size), "skin", 10, 8, bone="head", tint=(.85, .62, .58))
        ball(c + V((s * .016, -.016, -.012)), (.010, .012, .015), "skin", 8, 6, bone="head", tint=(.98, .86, .82))
        ball(c + V((s * .008, .006, -.048 * size)), (.016, .019, .018), "skin", 8, 6, bone="head", tint=(1.0, .83, .8))


def mouth(smile=1.0, width=.072, z=1.358):
    pts = []
    for i in range(9):
        u = i / 8 * 2 - 1
        x = u * width; zz = z + smile * (.022 * u * u - .006)
        pts.append(V((x, face_y(x, zz) - .003, zz)))
    tube(pts, [(.0035 + .0075 * (1 - (i / 4 - 1) ** 2), .006) for i in range(9)], "dark", n=8, bone="head", tint=(2.6, .7, .55))
    pts = []
    for i in range(7):
        u = i / 6 * 2 - 1
        x = u * width * .6; zz = z - .019 + smile * .01 * u * u
        pts.append(V((x, face_y(x, zz) - .002, zz)))
    tube(pts, [.004 + .0055 * (1 - (i / 3 - 1) ** 2) for i in range(7)], "skin", n=8, bone="head", tint=(.95, .72, .7))


def head_base():
    def d(u, p):
        return head_local(u, p)
    o = ball(HC, HR, "skin", 38, 27, deform=d, bone="head", tint=skin_tint)
    # neck
    rings = [oval((0, .006, z), r, r * .94, 16) for z, r in ((1.14, .078), (1.20, .070), (1.25, .069), (1.31, .078))]
    loft(rings, "skin", bone=lambda co: {"neck": 1.0} if co.z < 1.24 else {"neck": .4, "head": .6}, tint=(.93, .86, .84))
    return o


# ---------------------------------------------------------------- torso
TORSO = [  # z, rx, ry, cy, squareness
    (.585, .105, .085, .000, 2.2), (.625, .170, .132, .004, 2.3), (.70, .196, .150, .006, 2.4),
    (.775, .190, .148, .002, 2.5), (.835, .184, .146, -.004, 2.5), (.90, .198, .160, -.012, 2.5),
    (.98, .214, .163, -.010, 2.5), (1.06, .230, .152, -.002, 2.6), (1.125, .226, .136, .004, 2.5),
    (1.172, .180, .116, .006, 2.3), (1.205, .105, .090, .006, 2.0)]


def tsec(z):
    if z <= TORSO[0][0]:
        return TORSO[0][1:]
    for a, b in zip(TORSO, TORSO[1:]):
        if z <= b[0]:
            u = (z - a[0]) / (b[0] - a[0])
            return tuple(a[i] + (b[i] - a[i]) * u for i in range(1, 5))
    return TORSO[-1][1:]


def surf(z, th, off=0.0):
    """point on the torso surface; th=0 is the front, +pi/2 the left side"""
    rx, ry, cy, p = tsec(z)
    return V(((rx + off) * sup(math.sin(th), p), cy - (ry + off) * sup(math.cos(th), p), z))


def torso_w(co):
    z = co.z
    if z < .76:
        return {"hips": 1}
    if z < .86:
        u = (z - .76) / .10
        return {"hips": 1 - u, "spine": u}
    if z < .92:
        return {"spine": 1}
    if z < 1.02:
        u = (z - .92) / .10
        return {"spine": 1 - u, "chest": u}
    return {"chest": 1}


def panel(z0, z1, th0, th1, off, m, nz=6, nt=10, thick=.012, tint=(1, 1, 1), bone=None, narrow=0.0, taper=None):
    """a thick patch hugging the torso"""
    def pt(k, i, o):
        u = k / nz; z = z0 + (z1 - z0) * u
        v = i / nt; mid = (th0 + th1) / 2; half = (th1 - th0) / 2 * (1 - narrow * u)
        return surf(z, mid + half * (v * 2 - 1), o)
    verts, faces = [], []
    W = nt + 1
    for o in (off, off - thick):
        for k in range(nz + 1):
            for i in range(W):
                verts.append(pt(k, i, o))
    N = (nz + 1) * W
    for k in range(nz):
        for i in range(nt):
            a = k * W + i
            faces.append((a, a + 1, a + W + 1, a + W))
            faces.append((a + N + W, a + N + W + 1, a + N + 1, a + N))
    edge = [i for i in range(W)] + [k * W + nt for k in range(1, nz + 1)] + [nz * W + i for i in range(nt - 1, -1, -1)] + [k * W for k in range(nz - 1, 0, -1)]
    for a, b in zip(edge, edge[1:] + edge[:1]):
        faces.append((b, a, a + N, b + N))
    return add(verts, faces, m, tint=tint, bone=bone or torso_w, sharp=50)


def stitch(z0, th0, z1, th1, off, r=.0035, m="dark", n=6, tint=(1, 1, 1), bone=None):
    path = [surf(z0 + (z1 - z0) * i / n, th0 + (th1 - th0) * i / n, off) for i in range(n + 1)]
    return tube(path, r, m, n=5, bone=bone or torso_w, tint=tint)


def leg(s, m="suit", radii=None, x0=.098, tint=(1, 1, 1), boot_top=True):
    k = "l" if s > 0 else "r"
    radii = radii or [(.735, .092), (.665, .100), (.59, .100), (.52, .092), (.455, .086), (.425, .085), (.40, .085),
                      (.375, .085), (.345, .089), (.28, .095), (.225, .093), (.195, .103), (.165, .108), (.138, .100), (.125, .075)]
    rings = []
    for z, r in radii:
        u = (.70 - z) / .55
        x = s * (x0 + .022 * max(0, min(1, u)))
        wr = 1 + .035 * math.sin(z * 90) * (1 if z < .24 or .36 < z < .44 else 0)     # cloth folds
        rings.append(oval((x, .004, z), r * wr, r * wr * 1.02, 16, 2.2))

    def w(co):
        z = co.z
        if z > .70:
            return {"hips": 1}
        if z > .58:
            u = (z - .58) / .12
            return {"hips": u, f"thigh_{k}": 1 - u}
        if z > .455:
            return {f"thigh_{k}": 1}
        if z > .345:
            u = (z - .345) / .11
            return {f"thigh_{k}": u, f"shin_{k}": 1 - u}
        return {f"shin_{k}": 1}
    loft(rings, m, bone=w, tint=tint)
    return w


def boot(s):
    k = "l" if s > 0 else "r"
    x = s * .12
    foot = f"foot_{k}"
    # shaft
    w = lambda co: {f"shin_{k}": 1} if co.z > .155 else {f"shin_{k}": .5, foot: .5}
    loft([oval((x, .012, z), r, r * 1.08, 16, 2.2) for z, r in ((.085, .080), (.13, .078), (.172, .088), (.19, .091), (.196, .082))], "boot", bone=w)
    torus((x, .012, .183), .088, .010, "boot", 18, 6, tint=(1.5, 1.4, 1.3), bone=f"shin_{k}")
    # upper of the foot, lofted from heel to toe (cross sections in X/Z)
    secs = [(.100, .045, .050, .085), (.085, .075, .040, .128), (.04, .082, .035, .140), (-.02, .080, .035, .128),
            (-.075, .086, .035, .108), (-.135, .092, .035, .104), (-.175, .083, .035, .092), (-.197, .052, .045, .072)]
    rings = []
    for y, hw, z0, z1 in secs:
        rings.append(oval((x, y, (z0 + z1) / 2), hw, (z1 - z0) / 2, 16, 2.7, (1, 0, 0), (0, 0, 1)))
    loft(rings, "boot", bone=foot)
    # toe cap seam, tongue and laces
    path = [V((x + hw * math.cos(a), -.125, .066 + .042 * math.sin(a))) for hw, a in ((.094, math.radians(d)) for d in range(0, 181, 20))]
    tube(path, .0055, "boot", n=5, bone=foot, tint=(1.7, 1.55, 1.4))
    for i, (y, z) in enumerate(((-.098, .109), (-.068, .118), (-.040, .130))):
        tube([V((x - .033, y, z - .008)), V((x, y - .004, z + .006)), V((x + .033, y, z - .008))], .0062, "dark", n=5, bone=foot, tint=(2, 1.6, 1.1))
    # sole with welt and tread lugs
    def sole(z, grow):
        out = []
        for i in range(q(24)):
            a = i / q(24) * TAU
            cx, cy = math.cos(a), math.sin(a)
            yy = -.048 + sup(cy, 2.3) * (.158 + grow)
            hw = .092 + grow - .010 * math.exp(-((yy + .01) / .045) ** 2) - (.006 if yy > .05 else 0)
            out.append(V((x + sup(cx, 2.4) * hw, yy, z)))
        return out
    loft([sole(.012, -.004), sole(.018, .004), sole(.040, .006), sole(.047, -.002)], "dark", bone=foot, tint=(.9, .85, .8), sharp=50)
    torus_path = sole(.048, .0)
    tube(torus_path, .0055, "boot", n=5, closed=True, bone=foot, tint=(2.1, 1.7, 1.2))
    for y in (-.165, -.10, .055):
        box((x, y, .007), (.14, .03, .014), "dark", 0, bone=foot, tint=(.55, .55, .55))


def arm(s, m, radii=None, cuff_m=None, skin_fore=False, tint=(1, 1, 1)):
    k = "l" if s > 0 else "r"
    sh, el, wr, d, t, n = side_pts(s)
    L1 = (el - sh).length; L = L1 + (wr - el).length
    radii = radii or [(-.05, .030), (-.025, .070), (.02, .084), (.08, .075), (.15, .068), (.19, .066), (.215, .066),
                      (.235, .066), (.255, .065), (.28, .066), (.33, .064), (.385, .056), (.41, .052)]
    path = [sh + d * q for q, r in radii]
    rr = [r * (1 + .045 * math.sin(q * 130) * (.18 < q < .30)) for q, r in radii]

    def w(co):
        q = (co - sh).dot(d)
        if q < -.01:
            return {"chest": .8, f"upperarm_{k}": .2}
        if q < .07:
            u = (q + .01) / .08
            return {"chest": .8 * (1 - u) + 0, f"upperarm_{k}": .2 + .8 * u}
        if q < L1 - .045:
            return {f"upperarm_{k}": 1}
        if q < L1 + .045:
            u = (q - L1 + .045) / .09
            return {f"upperarm_{k}": 1 - u, f"forearm_{k}": u}
        return {f"forearm_{k}": 1}
    tube(path, rr, m, n=16, ref=(0, 1, 0), bone=w, tint=tint)
    return w


def glove(s, m="glove", tint=(1, 1, 1)):
    k = "l" if s > 0 else "r"
    wr, d, t, n, knuckle, mid, th0 = hand_points(s)
    wb = f"wrist_{k}"
    # flared gauntlet cuff with a rolled edge and strap
    cw = lambda co: {f"forearm_{k}": .65, wb: .35} if (co - wr).dot(d) < -.005 else {wb: 1}
    path = [wr + d * q for q in (-.062, -.055, -.02, .004, .018)]
    tube(path, [.060, .068, .056, .046, .043], m, n=16, ref=(0, 1, 0), bone=cw, tint=tint)
    tube([wr + d * -.062, wr + d * -.048], [.072, .072], m, n=16, ref=(0, 1, 0), bone=cw, tint=(tint[0] * .55, tint[1] * .45, tint[2] * .4))
    tube([wr + d * -.012, wr + d * .006], [.0555, .051], "dark", n=16, ref=(0, 1, 0), bone=cw, tint=(1.6, 1.2, 1))
    # palm
    rings = []
    for q, wdt, th in ((.000, .036, .030), (.020, .050, .033), (.050, .058, .031), (.078, .058, .025), (.096, .052, .017)):
        rings.append(oval(wr + d * q, wdt, th, 16, 2.8, t, n))
    loft(rings, m, bone=wb, tint=tint)
    # reinforcement patch on the palm
    ball(wr + d * .05 + n * .026, (.030, .030, .012), m, 10, 6, rot=V((0, 0, 1)).rotation_difference(n).to_euler(), bone=wb,
         tint=(tint[0] * .62, tint[1] * .5, tint[2] * .42))
    # four fingers
    for i, (off, ln) in enumerate(((.0405, .070), (.0135, .080), (-.0135, .077), (-.0405, .062))):
        a = knuckle + t * off - d * .014
        b = knuckle + t * off * 1.05 + d * .002
        c = mid + t * off * 1.1
        e = c + (d * .72 + n * .69).normalized() * (ln - .040)
        pts = [a, b, (b + c) / 2, c, (c + e) / 2, e, e + (e - c).normalized() * .009]

        def fw(co, b=b, c=c, ax=(c - b).normalized()):
            q = (co - b).dot(ax); Ln = (c - b).length
            if q < -.006:
                return {wb: 1}
            if q < .010:
                u = (q + .006) / .016
                return {wb: 1 - u, f"fing_{k}": u}
            if q < Ln - .006:
                return {f"fing_{k}": 1}
            if q < Ln + .008:
                u = (q - Ln + .006) / .014
                return {f"fing_{k}": 1 - u, f"fing2_{k}": u}
            return {f"fing2_{k}": 1}
        tube(pts, [.015, .0158, .0150, .0155, .0145, .0128, .006], m, n=8, ref=t, bone=fw, tint=tint)
    # thumb
    td = (d * .6 + t * .75 + n * .2).normalized()
    pts = [th0 - td * .016, th0 + td * .008, th0 + td * .034, th0 + td * .052 + d * .006, th0 + td * .064 + d * .011]

    def tw(co):
        q = (co - th0).dot(td)
        if q < -.004:
            return {wb: 1}
        u = min(1, (q + .004) / .022)
        return {wb: 1 - u, f"thumb_{k}": u}
    tube(pts, [.023, .022, .0185, .0155, .008], m, n=10, ref=n, bone=tw, tint=tint)


def skin_to(mesh, ob):
    mod = mesh.modifiers.new("Armature", "ARMATURE"); mod.object = ob
    mesh.parent = ob


def finish_char(name, clips):
    shade(PARTS, ao_dist=.10, ao=.60, dirt=.12, floor=.35, wear=.10, rays=26)
    body = join(list(PARTS), name)
    ob = rig.make_armature("Armature")
    skin_to(body, ob)
    # every vertex needs a bone
    for v in body.data.vertices:
        assert v.groups, "unweighted vertex"
    rig.bake(ob, clips)
    export(name, anim=True)


# ---------------------------------------------------------------- worker
def worker():
    clear({"paint": "#cfd6d2", "accent": "#e6e04a", "glove": "#d9a94f", "dark": "#2b2f33"})
    DETAIL[0] = .68
    head_base(); eyes(); nose(1.08); ears(); mouth()

    def line(phi):
        f = math.cos(phi)
        if f > .5:
            return .70 - .05 * math.cos(phi * 7) * (f - .5) * 2
        if f > -.1:
            return .70 - (.5 - f) / .6 * .60 + (.22 if .12 < f < .45 else 0) * 0
        return .10 - (-.1 - f) / .9 * .55
    hair_cap(line, .018)
    # fringe tufts and sideburns
    for x, dx, z, r in ((-.07, -.06, .76, .024), (-.015, -.075, .80, .030), (.05, -.06, .78, .026), (.105, .03, .72, .020)):
        a = head_pt((x * 4, -.62, z), .008); b = head_pt(((x + dx * .4) * 4, -.78, z - .06), .026); c = head_pt(((x + dx) * 4, -.78, z - .17), .012)
        tube(bez([a, b, c], 6), [r * .7, r, r, r * .85, r * .65, r * .4, .003], "hair", n=8, flat=.55, bone="head")
    for s in (1, -1):
        pts = [head_pt((s * .97, -.20, z), .004) for z in (.30, .12, -.06, -.17)]
        tube(pts, [(.022, .012), (.021, .012), (.016, .010), (.006, .005)], "hair", n=8, ref=(0, 1, 0), bone="head")

    # shirt torso (above the trousers)
    zs = [.815, .875, .94, 1.01, 1.07, 1.125, 1.172, 1.205]
    loft([[surf(z, i / 22 * TAU) for i in range(22)] for z in zs], "paint", bone=torso_w, tint=(.86, .92, .95))
    # trousers seat
    zs = [.585, .625, .67, .72, .775, .835]
    loft([[surf(z, i / 22 * TAU, .006) for i in range(22)] for z in zs], "suit", bone=torso_w)
    # bib (front) and back panel
    panel(.815, 1.055, -1.02, 1.02, .016, "suit", 8, 14, .02, narrow=.22)
    panel(.815, .955, math.pi - .95, math.pi + .95, .015, "suit", 5, 12, .018, narrow=.45)
    stitch(1.038, -.76, 1.038, .76, .020, .0032, "suit", 12, (.55, .5, .45))
    for s in (1, -1):
        stitch(.83, s * .93, 1.03, s * .72, .020, .0032, "suit", 8, (.55, .5, .45))
    # bib chest pocket with flap and pen
    panel(.865, .975, -.52, .52, .028, "suit", 4, 8, .014, tint=(.82, .78, .75))
    panel(.955, .99, -.55, .55, .036, "suit", 1, 8, .016, tint=(.68, .62, .6))
    ball(surf(.965, 0, .040), .009, "metal", 8, 6, bone=torso_w)
    cyl(surf(.955, .38, .032), surf(1.035, .38, .036), .0075, "accent", n=8, bone=torso_w, tint=(.3, .55, 1.6))
    cyl(surf(1.035, .38, .036), surf(1.052, .38, .037), .0085, "metal", n=8, bone=torso_w)
    # shoulder straps with metal buckles
    for s in (1, -1):
        path = []
        for z, th in ((1.035, s * .66), (1.085, s * .66), (1.135, s * .70), (1.175, s * .85), (1.19, s * 1.45),
                      (1.175, s * 2.25), (1.12, s * 2.55), (1.04, s * 2.85), (.945, math.pi - s * .25)):
            path.append(surf(z, th, .026))
        tube(bez(path, 14), (.007, .026), "suit", n=8, p=3.5, ref=(0, -.4, 1), bone=torso_w, tint=(.78, .74, .72))
        b = surf(1.04, s * .66, .035)
        box(b, (.052, .016, .040), "metal", .005, rot=(0, 0, s * .55), bone=torso_w)
        box(b + V((0, -.007, 0)), (.028, .008, .018), "dark", .002, rot=(0, 0, s * .55), bone=torso_w)
        ball(surf(1.012, s * .66, .032), .011, "metal", 8, 6, bone=torso_w)
    # belt with loops, buckle and pouches
    zs = [.80, .808, .848, .856]
    loft([[surf(z, i / 22 * TAU, o) for i in range(22)] for z, o in zip(zs, (.012, .026, .026, .012))], "boot", False, False, bone=torso_w, tint=(.75, .7, .65))
    for th in (-.85, .85, -2.2, 2.2, math.pi):
        box(surf(.828, th, .030), (.024, .014, .066), "suit", .004, rot=(0, 0, th), bone=torso_w, tint=(.8, .76, .72))
    box(surf(.828, 0, .034), (.076, .020, .058), "metal", .007, bone=torso_w, tint=(1.0, .82, .45))
    box(surf(.828, 0, .045), (.040, .006, .030), "dark", .002, bone=torso_w)
    cyl(surf(.828, -.02, .048), surf(.828, .14, .048), .004, "metal", n=6, bone=torso_w)
    box(surf(.775, 1.20, .040), (.085, .048, .105), "boot", .016, rot=(0, 0, 1.2), bone="hips", tint=(1.25, 1.1, .95))
    box(surf(.815, 1.20, .048), (.090, .056, .040), "boot", .012, rot=(0, 0, 1.2), bone="hips", tint=(.9, .8, .7))
    ball(surf(.805, 1.20, .079), .008, "metal", 8, 6, bone="hips")
    box(surf(.782, -1.25, .040), (.060, .040, .085), "dark", .012, rot=(0, 0, -1.25), bone="hips")   # radio
    cyl(surf(.81, -1.33, .045), surf(.93, -1.33, .055), .006, "dark", n=6, bone="hips")
    ball(surf(.80, -1.2, .064), .007, "glow", 8, 6, bone="hips")
    # fly, hip and back pockets
    stitch(.795, 0.02, .62, .02, .012, .0038, "suit", 8, (.52, .48, .45))
    for s in (1, -1):
        stitch(.795, s * .62, .71, s * 1.05, .012, .0045, "suit", 7, (.5, .45, .42))
        panel(.66, .765, math.pi - s * .62 - .34, math.pi - s * .62 + .34, .018, "suit", 4, 7, .012, tint=(.84, .8, .77), bone="hips")
        stitch(.752, math.pi - s * .62 - .3, .752, math.pi - s * .62 + .3, .020, .0035, "suit", 6, (.55, .5, .46))
    # collar
    for s in (1, -1):
        pts = [V((s * .012, -.083, 1.192)), V((s * .062, -.075, 1.212)), V((s * .084, -.03, 1.222)), V((s * .07, .05, 1.218)), V((s * .012, .082, 1.214))]
        tube(bez(pts, 10), [(.026, .010)] * 11, "paint", n=8, ref=(0, -.6, -1), bone="chest", tint=(1.05, 1.1, 1.12))
    for z in (1.09, 1.135):
        ball(surf(z, 0, .004), .008, "dark", 8, 6, bone=torso_w, tint=(2.5, 2.5, 2.5))
    stitch(1.175, 0.0, 1.06, 0.0, .002, .003, "paint", 6, (.6, .66, .7))
    # dosimeter badge
    box(surf(1.085, -.34, .014), (.045, .012, .058), "paint", .004, rot=(0, 0, -.34), bone="chest", tint=(1.25, 1.22, 1.1))
    box(surf(1.093, -.34, .022), (.030, .004, .016), "accent", .001, rot=(0, 0, -.34), bone="chest")
    box(surf(1.070, -.34, .022), (.032, .004, .008), "dark", .001, rot=(0, 0, -.34), bone="chest")

    for s in (1, -1):
        w = leg(s)
        k = "l" if s > 0 else "r"
        # reflective band, knee patch, thigh cargo pocket
        x = s * .118
        for z, r, m, tn in ((.262, .101, "accent", (1, 1, 1)), (.292, .100, "metal", (1.1, 1.1, 1.1))):
            loft([oval((x, .004, z + dz), r + o, (r + o) * 1.02, 18, 2.2) for dz, o in ((-.014, -.006), (-.011, .002), (.011, .002), (.014, -.006))], m, False, False, bone=w, tint=tn)
        kx = s * .112
        ball((kx, -.068, .40), (.064, .030, .075), "suit", 14, 10, bone=w, tint=(.66, .6, .58))
        for dz in (-.052, .052):
            tube([V((kx - .042, -.089, .40 + dz)), V((kx, -.101, .40 + dz)), V((kx + .042, -.089, .40 + dz))], .0038, "suit", n=5, bone=w, tint=(.45, .4, .38))
        px = s * .203
        box((px, -.002, .535), (.036, .108, .112), "suit", .014, bone=w, tint=(.84, .8, .77))
        box((px + s * .006, -.002, .590), (.042, .118, .038), "suit", .010, bone=w, tint=(.68, .62, .6))
        ball((px + s * .028, -.002, .583), .008, "metal", 8, 6, bone=w)
        boot(s)
        arm(s, "paint", tint=(.86, .92, .95))
        sh, el, wr, d, t, n = side_pts(s)
        # shoulder seam and elbow patch
        for q, r in ((.06, .081),):
            tube([sh + d * (q - .006), sh + d * (q + .006)], [r, r - .001], "paint", n=16, ref=(0, 1, 0), bone=w and "upperarm_" + k, tint=(.62, .68, .72))
        e = el + V((0, .050, 0))
        ball(e, (.036, .019, .050), "paint", 10, 8, rot=(0, -s * math.radians(40), 0),
             bone=lambda co, k=k: {f"upperarm_{k}": .5, f"forearm_{k}": .5}, tint=(.5, .56, .6))
        glove(s)
    # shoulder patch: radiation-yellow disc on the left sleeve
    sh, el, wr, d, t, n = side_pts(1)
    pc = sh + d * .125 + V((0, -.071, 0))
    lathe([(0, .004), (.030, .004), (.033, -.004)], "accent", pc, 14, rot=(math.radians(90), 0, 0), bone="upperarm_l")
    for i in range(3):
        a = i / 3 * TAU + math.pi / 2
        ball(pc + V((math.cos(a) * .015, -.006, math.sin(a) * .015)), (.0085, .003, .0085), "dark", 8, 6, bone="upperarm_l")
    finish_char("worker", list(rig.CLIPS))


# ---------------------------------------------------------------- inspector
def inspector():
    clear({"suit": "#6f6a4e", "paint": "#e8e6de", "accent": "#9c2f26", "hair": "#8d8a86", "glove": "#2f3438",
           "boot": "#27211d", "skin": "#dfa98c", "dark": "#2c3036", "metal": "#c3a35c"})
    DETAIL[0] = .66
    head_base(); eyes(.078, 1.522, .046, .46, True, -.014); nose(1.22); ears(1.48, .229, 1.12)
    mouth(-.8, .058, 1.350)

    def line(phi):
        f = math.cos(phi)
        if f > -.2:
            return .52 - max(0, f) * .0 - (.52 - .1) * max(0, .5 - f) / .7
        return .02 - (-.2 - f) / .8 * .45
    # horseshoe of hair around a bald crown
    n = 30
    rows = []
    for k in range(4):
        row = []
        for i in range(n + 1):
            phi = math.radians(68 + (360 - 136) * i / n)
            f = math.cos(phi)
            z0 = .06 - max(0, -f) * .42
            z1 = .50
            z = z0 + (z1 - z0) * k / 3
            e = math.asin(z)
            u = V((math.sin(phi) * math.cos(e), -math.cos(phi) * math.cos(e), math.sin(e)))
            edge = i in (0, n)
            row.append(head_pt(u, -.003 if (k in (0, 3) or edge) else .026 + .008 * noise.noise(u * 9)))
        rows.append(row)
    W = n + 1
    add([p for r in rows for p in r], [(k * W + i, k * W + i + 1, (k + 1) * W + i + 1, (k + 1) * W + i) for k in range(3) for i in range(n)],
        "hair", bone="head", sharp=0, tint=lambda co: (1 + .3 * noise.noise(co * 40),) * 3)
    for x, z in ((-.16, .95), (.02, .99), (.19, .94)):        # comb-over
        pts = [head_pt((-.8, x, .55), .006), head_pt((-.35, x - .05, z), .008), head_pt((.3, x, z), .008), head_pt((.72, x + .05, .62), .004)]
        tube(bez(pts, 10), [.004] + [.006] * 9 + [.003], "hair", n=6, bone="head")
    # spectacles
    for s in (1, -1):
        c = V((s * .080, face_y(.08, 1.522) - .070, 1.516))
        torus(c, .054, .0065, "dark", 24, 6, rot=(math.radians(90), 0, 0), p=2.0, bone="head")
        tube(bez([c + V((s * .052, .004, .008)), (s * .222, -.11, 1.525), (s * .252, .012, 1.515), (s * .246, .045, 1.48)], 10), .0055, "dark", n=6, bone="head")
    gy = face_y(.08, 1.522) - .070
    tube(bez([(-.030, gy, 1.535), (0, gy - .012, 1.556), (.030, gy, 1.535)], 6), .0055, "dark", n=6, bone="head")

    # trench coat torso
    grow = .016
    zs = [.62, .70, .775, .835, .90, .98, 1.06, 1.125, 1.172, 1.205]
    loft([[surf(z, i / 28 * TAU, grow * (1 if z < 1.17 else .3)) for i in range(28)] for z in zs], "suit", bone=torso_w)
    # coat skirt, open at the front, following the thighs
    ns = 30
    rows = []
    levels = [(.80, .016, 0), (.70, .030, 0), (.60, .048, 0), (.50, .062, 0), (.40, .076, 0), (.345, .082, 0)]
    for z, o, _ in levels:
        row = []
        for i in range(ns + 1):
            th = .13 + (TAU - .26) * i / ns
            rx, ry, cy, p = tsec(max(z, .70))
            fold = 1 + .035 * math.sin(th * 9) * (z < .65)
            row.append(V(((rx + o) * sup(math.sin(th), p) * fold, cy - (ry + o) * sup(math.cos(th), p) * fold, z)))
        rows.append(row)

    def skirt_w(co):
        if co.z > .72:
            return {"hips": 1}
        u = min(1, (.72 - co.z) / .2)
        lr = max(0, min(1, .5 + co.x / .16))
        front = .9 if co.y < 0 else .7
        return {"hips": 1 - u * front, "thigh_l": u * front * lr, "thigh_r": u * front * (1 - lr)}
    W = ns + 1
    faces = [(k * W + i, k * W + i + 1, (k + 1) * W + i + 1, (k + 1) * W + i) for k in range(len(rows) - 1) for i in range(ns)]
    add([p for r in rows for p in r], faces, "suit", bone=skirt_w, sharp=60, recalc=False)
    add([p * 1.0 + V((-p.x * .03, -p.y * .03, 0)) for r in rows for p in r], [f[::-1] for f in faces], "suit", bone=skirt_w, sharp=60, recalc=False, tint=(.45, .42, .4))
    for edge in ([r[0] for r in rows], [r[-1] for r in rows], rows[-1]):
        tube(edge, .009, "suit", n=6, bone=skirt_w, tint=(.72, .7, .66))
    # shirt front, tie, lapels
    panel(.945, 1.195, -.15, .15, .020, "paint", 8, 8, .008, narrow=-2.5)
    path = [surf(z, 0, .031) for z in (1.168, 1.13, 1.06, .98, .935, .905)]
    tube(path, [(.016, .008), (.014, .006), (.022, .006), (.030, .006), (.032, .006), (.004, .003)], "accent", n=8, p=4, ref=(1, 0, 0), bone=torso_w)
    ball(surf(1.17, 0, .032), (.022, .016, .019), "accent", 10, 8, bone="chest", tint=(.8, .8, .8))
    for s in (1, -1):
        pts = [surf(1.195, s * .55, .032), surf(1.11, s * .48, .044), surf(1.04, s * .36, .040), surf(.945, s * .06, .030)]
        tube(bez(pts, 10), [(.022, .009), (.034, .010), (.042, .010), (.046, .010), (.045, .010), (.038, .010), (.033, .009), (.028, .009), (.022, .008), (.016, .008), (.008, .006)],
             "suit", n=8, p=3, ref=(1, 0, 0), bone=torso_w, tint=(.8, .78, .74))
        pts = [V((s * .016, -.088, 1.19)), V((s * .07, -.082, 1.222)), V((s * .092, -.02, 1.232)), V((s * .06, .07, 1.235)), V((0, .09, 1.235))]
        tube(bez(pts, 10), [(.034, .011)] * 11, "suit", n=8, ref=(0, -.4, -1), bone="chest", tint=(.9, .88, .84))
    # double-breasted buttons, belt, pockets
    for z in (.90, .745, .675):
        for th in (-.3, .3):
            ball(surf(max(z, .70), th, .032 if z > .7 else .046) if z > .7 else surf(.70, th, .046) + V((0, 0, z - .70)), .014, "dark", 8, 6, bone=torso_w if z > .7 else skirt_w, tint=(2, 1.3, .8))
    loft([[surf(z, i / 28 * TAU, o) for i in range(28)] for z, o in ((.80, .016), (.806, .033), (.852, .033), (.858, .016))], "suit", False, False, bone=torso_w, tint=(.6, .57, .52))
    box(surf(.83, .10, .040), (.066, .018, .056), "metal", .006, bone=torso_w)
    box(surf(.83, .10, .050), (.036, .006, .030), "dark", .002, bone=torso_w)
    tube(bez([surf(.825, .2, .042), surf(.77, .42, .048), surf(.70, .50, .052)], 8), (.022, .006), "suit", n=8, p=3, ref=(1, 0, 0), bone="hips", tint=(.6, .57, .52))
    for s in (1, -1):
        box(surf(.705, s * 1.0, .045), (.092, .016, .026), "suit", .005, rot=(0, s * .25, s * 1.0), bone="hips", tint=(.62, .6, .55))
        # trousers and shoes
        leg(s, "dark", [(.70, .085), (.59, .086), (.52, .082), (.455, .076), (.42, .074), (.40, .074), (.375, .074), (.345, .075), (.25, .072), (.17, .070), (.135, .068)])
        boot(s)
        arm(s, "suit")
        sh, el, wr, d, t, n = side_pts(s)
        tube([wr - d * .085, wr - d * .06], [.064, .064], "suit", n=16, ref=(0, 1, 0), bone="forearm_l" if s > 0 else "forearm_r", tint=(.65, .62, .58))
        ball(sh + V((s * .010, 0, .048)), (.064, .078, .022), "suit", 12, 8, rot=(0, s * .6, 0), bone=lambda co, k="l" if s > 0 else "r": {"chest": .6, f"upperarm_{k}": .4}, tint=(.86, .84, .8))
        glove(s, "skin", tint=(.95, .92, .9))

    # briefcase in the right hand, modelled so it hangs level in the idle pose
    pose = rig.c_idle(0)
    hand_q = pose.world_q("wrist_r")
    sh, el, wr, d, t, n = side_pts(-1)
    grip_rest = wr + d * .075 + n * .035
    grip_pose = pose.head_pos("wrist_r") + hand_q @ (grip_rest - wr)
    start = len(PARTS)
    g = grip_pose
    tube(bez([g + V((0, -.055, -.045)), g + V((0, -.045, 0)), g + V((0, 0, .006)), g + V((0, .045, 0)), g + V((0, .055, -.045))], 10), .013, "boot", n=8, bone="wrist_r")
    cz = g.z - .165
    bx = g.x - .005
    box((bx, g.y, cz), (.095, .34, .23), "boot", .028, seg=2, cuts=2, bone="wrist_r", tint=(2.2, 1.35, .8))
    box((bx, g.y, cz + .07), (.103, .345, .012), "boot", .004, bone="wrist_r", tint=(1.0, .65, .45))
    for dy in (-.10, .10):
        box((bx, g.y + dy, cz), (.104, .030, .236), "boot", .006, bone="wrist_r", tint=(1.2, .75, .5))
        box((bx - .054, g.y + dy, cz + .055), (.010, .042, .034), "metal", .003, bone="wrist_r")
    for dy in (-.165, .165):
        for dz in (-.11, .11):
            box((bx, g.y + dy, cz + dz), (.101, .022, .022), "metal", .006, bone="wrist_r")
    inv = hand_q.inverted()
    for o in PARTS[start:]:
        for v in o.data.vertices:
            v.co = wr + inv @ (v.co - pose.head_pos("wrist_r"))
    pose.curl(-1, 1.3, .6)
    # the case occupies the right hand, so he facepalms with the left
    rig.CLIPS["facepalm"] = (lambda t: rig.c_facepalm(t, 1), 72)
    finish_char("inspector", ["idle", "walk", "facepalm"])


# ---------------------------------------------------------------- hats (origin = `hat` attachment)
def dome(rz, rx, ry, m, z0=0.0, n=28, k=8, tint=(1, 1, 1), power=2.0, center=(0, 0, 0)):
    cx, cy, cz = center
    rings = []
    for i in range(k):
        e = i / k * math.pi / 2
        rings.append(oval((cx, cy, cz + z0 + rz * sup(math.sin(e), power)), rx * sup(math.cos(e), power), ry * sup(math.cos(e), power), n))
    verts = [p for r in rings for p in r] + [V((cx, cy, cz + z0 + rz))]
    faces = [(a * n + i, a * n + (i + 1) % n, (a + 1) * n + (i + 1) % n, (a + 1) * n + i) for a in range(k - 1) for i in range(n)]
    faces += [((k - 1) * n + i, (k - 1) * n + (i + 1) % n, len(verts) - 1) for i in range(n)]
    faces.append(tuple(range(n))[::-1])
    return add(verts, faces, m, tint=tint, sharp=50)


def brim(rx, ry, ox, oy, z, th, m, tint=(1, 1, 1), lift=lambda a: 0.0, n=36, cy=0.0):
    """annular brim from inner ellipse (rx, ry) out to (ox(a), oy(a)); a=0 is +X"""
    rings = [[], [], [], [], []]
    for i in range(n):
        a = i / n * TAU
        c, s = math.cos(a), math.sin(a)
        lz = lift(a)
        o = V((ox(a) * c, cy + oy(a) * s, z + lz))
        inner = V((rx * c, cy + ry * s, z))
        mid = inner.lerp(o, .55); mid.z = z + lz * .35
        rings[0].append(inner + V((0, 0, th)))
        rings[1].append(mid + V((0, 0, th)))
        rings[2].append(o + V((0, 0, th * .5)))
        rings[3].append(mid + V((0, 0, -th * .15)))
        rings[4].append(inner + V((0, 0, -th * .15)))
    return loft(rings, m, False, False, True, tint=tint, sharp=55)


def hat_done(name, fit=1.0, **shading):
    for o in PARTS:       # widen around the head axis so hair never pokes through
        for v in o.data.vertices:
            v.co.x *= fit; v.co.y = -.004 + (v.co.y + .004) * fit
    shade(PARTS, ao_dist=.08, ao=.5, dirt=.10, wear=.14, **shading)
    join(list(PARTS), name)
    export(name)


def hats():
    CY = -.004
    # hard hat
    clear({"paint": ("#f2bd1d", 0, .32), "dark": "#2a2a2a", "accent": "#d9dde0", "glass": "#fff2b0"})
    dome(.178, .222, .212, "paint", .012, center=(0, CY, 0), k=9)
    brim(.218, .208, lambda a: .247, lambda a: .245 + .045 * max(0, -math.sin(a)), .004, .014, "paint", cy=CY, lift=lambda a: -.012 * max(0, -math.sin(a)))
    for dx, r, h in ((-.075, .014, .0), (0, .024, .007), (.075, .014, .0)):
        path = []
        for i in range(13):
            t = math.radians(-72 + 144 * i / 12)
            u = dx / .222
            s = math.sqrt(1 - u * u)
            path.append(V((dx, CY + math.sin(t) * .213 * s, .012 + math.cos(t) * .180 * s + h * .4)))
        tube(path, (r * .55, r), "paint", n=8, ref=(0, 0, 1), tint=(1.08, 1.08, 1.0))
    torus((0, CY, .036), .213, .011, "accent", 32, 6, rz=.014, tint=(.6, .62, .65))
    # headlamp
    box((0, CY - .212, .068), (.070, .040, .052), "dark", .012)
    lathe([(.026, 0), (.028, .012), (.022, .018)], "accent", (0, CY - .228, .068), 14, rot=(math.radians(90), 0, 0))
    lathe([(.022, .012), (.014, .022), (0, .025)], "glass", (0, CY - .228, .068), 14, rot=(math.radians(90), 0, 0))
    for s in (1, -1):
        lathe([(.022, 0), (.02, .012), (0, .016)], "dark", (s * .212, CY, .05), 12, rot=(0, s * math.radians(90), 0))
    hat_done("hat_hardhat", 1.03)

    # fez
    clear({"paint": ("#b32820", 0, .85), "dark": "#1c1a1a", "accent": "#e6b93a", "metal": "#c9a64a"})
    lathe([(.196, -.012), (.198, .02), (.180, .10), (.162, .175), (.150, .192), (.10, .198), (0, .199)], "paint", (0, CY, 0), 28, sharp=45,
          tint=lambda co: (1 + .08 * noise.noise(co * 60),) * 3)
    torus((0, CY, .004), .197, .009, "paint", 32, 6, tint=(.6, .55, .55))
    ball((0, CY, .202), (.022, .022, .012), "paint", 10, 6, tint=(.55, .5, .5))
    cord = bez([(0, CY, .208), (.09, CY - .02, .214), (.162, CY - .035, .19), (.198, CY - .045, .13), (.212, CY - .05, .085)], 14)
    tube(cord, .007, "dark", n=6)
    cyl((.212, CY - .05, .09), (.214, CY - .05, .068), .016, "accent", n=10)
    for i in range(12):
        a = i / 12 * TAU
        r = .015
        tube([V((.214 + math.cos(a) * r * .6, CY - .05 + math.sin(a) * r * .6, .072)), V((.218 + math.cos(a) * r * 1.5, CY - .05 + math.sin(a) * r * 1.5, .004))], [.006, .004], "dark", n=5)
    hat_done("hat_fez", 1.11)

    # chef
    clear({"paint": ("#eeeae0", 0, .9)})
    loft([oval((0, CY, z), r, r * .96, 32) for z, r in ((-.012, .198), (.0, .204), (.085, .198), (.095, .192))], "paint", sharp=50, tint=(.95, .95, .95))
    for i in range(16):
        a = i / 16 * TAU
        tube([V((math.cos(a) * .202, CY + math.sin(a) * .195, .0)), V((math.cos(a) * .199, CY + math.sin(a) * .192, .085))], .006, "paint", n=5, tint=(.86, .86, .86))

    def puff(u, p):
        a = math.atan2(u.y, u.x)
        k = 1 + .13 * abs(math.sin(a * 4.0 + u.z * 1.4)) ** .7 * (1 - abs(u.z) ** 3) + .06 * noise.noise(u * 3)
        q = p * k
        if q.z < 0:
            q.z *= .55
        return q
    ball((.012, CY + .012, .128), (.212, .205, .108), "paint", 40, 16, rot=(-.14, .10, 0), deform=puff)
    hat_done("hat_chef", 1.11)

    # cowboy
    clear({"paint": ("#8a5328", 0, .8), "dark": "#35200f", "metal": "#d8d2bd", "accent": "#c0392b"})

    def crown():
        rings = []
        for z, r in ((-.008, .205), (.04, .200), (.10, .186), (.155, .172), (.185, .148), (.193, .10)):
            ring = []
            for i in range(32):
                a = i / 32 * TAU
                pinch = 1 - .10 * max(0, z - .08) / .11 * max(0, -math.sin(a)) * abs(math.cos(a)) * 2
                ring.append(V((math.cos(a) * r * pinch, CY + math.sin(a) * r * 1.02, z)))
            rings.append(ring)
        crease = [V((math.cos(i / 32 * TAU) * .04, CY + math.sin(i / 32 * TAU) * .09, .158)) for i in range(32)]
        rings.append(crease)
        loft(rings, "paint", sharp=50, tint=lambda co: (1 + .14 * noise.noise(co * 30),) * 3)
    crown()
    brim(.200, .204, lambda a: .345, lambda a: .370, .0, .012, "paint",
         lift=lambda a: .105 * abs(math.cos(a)) ** 4 - .018 * abs(math.sin(a)) ** 3, cy=CY, n=40)
    loft([oval((0, CY, z), r, r * 1.02, 32) for z, r in ((.022, .2035), (.026, .208), (.060, .203), (.066, .197))], "dark", False, False, sharp=50)
    lathe([(.022, 0), (.02, .008), (0, .012)], "metal", (0, CY - .212, .043), 5, rot=(math.radians(90), 0, 0))
    hat_done("hat_cowboy", 1.04)

    # beanie
    clear({"paint": ("#1f7a6d", 0, .95), "accent": ("#e8772a", 0, .95)})

    def knit(z0, z1, rx, ry, k, rib, depth, tint=(1, 1, 1), n=56, cap=False):
        rings = []
        for j in range(k + 1):
            u = j / k
            z = z0 + (z1 - z0) * u
            e = u * math.radians(84) if cap else 0
            if cap:
                z = z0 + (z1 - z0) * math.sin(e)
            sh = math.cos(e) if cap else 1
            rings.append([V((math.cos(i / n * TAU) * (rx + depth * (i % 2)) * sh, CY + math.sin(i / n * TAU) * (ry + depth * (i % 2)) * sh, z)) for i in range(n)])
        loft(rings, "paint", True, True, tint=tint, sharp=28)
    knit(.01, .19, .216, .208, 9, True, .006, cap=True)
    knit(-.028, .058, .224, .216, 2, True, .009, tint=(.72, .72, .72))
    for z in (.098, .122):
        r = math.cos(math.asin((z - .01) / .18))
        loft([oval((0, CY, z + dz), .216 * r + o, .208 * r + o, 40) for dz, o in ((-.008, .002), (-.006, .009), (.006, .009 - .004), (.008, -.006))], "accent", False, False)
    ball((0, CY + .01, .222), (.062, .062, .058), "accent", 24, 16,
         deform=lambda u, p: p * (1 + .22 * noise.noise(u * 7.0)), sharp=0)
    hat_done("hat_beanie", 1.04)

    # crown
    clear({"metal": ("#f0b92c", 1.0, .28), "accent": ("#c8202c", .1, .2), "glass": "#2aa6c9", "paint": ("#a5201f", 0, .95), "dark": "#20201c"})
    n = 40
    inner, outer = [], []
    zt = lambda i: .075 + [.075, .022, 0, .010, .028][i % 5] if True else 0
    for o, ring_r in (("o", .204), ("i", .186)):
        rows = [[V((math.cos(i / n * TAU) * ring_r, CY + math.sin(i / n * TAU) * ring_r * .97, -.006)) for i in range(n)],
                [V((math.cos(i / n * TAU) * (ring_r + .006), CY + math.sin(i / n * TAU) * (ring_r + .006) * .97, zt(i - 3 + 40) + .012)) for i in range(n)]]
        (outer if o == "o" else inner).extend(rows)
    loft([inner[0], outer[0], outer[1], inner[1]], "metal", False, False, True, sharp=35)
    for z in (.004, .048):
        torus((0, CY, z), .207, .009, "metal", 40, 6, tint=(.8, .75, .65))
    for i in range(n):
        if zt(i - 3 + 40) > .14:
            a = i / n * TAU
            ball((math.cos(a) * .211, CY + math.sin(a) * .205, zt(i - 3 + 40) + .022), .017, "metal", 10, 8)
    for i in range(16):
        a = i / 16 * TAU - math.pi / 2
        m, r = (("accent", .022) if i % 4 == 0 else ("glass", .015)) if i % 2 == 0 else ("metal", .008)
        lathe([(r * 1.3, -.004), (r, r * .5), (r * .5, r * .85), (0, r)], m, (math.cos(a) * .207, CY + math.sin(a) * .2, .027), 8,
              rot=(math.radians(90), 0, a + math.pi / 2), sharp=25)
    dome(.11, .186, .18, "paint", .03, center=(0, CY, 0), tint=lambda co: (.8 + .25 * noise.noise(co * 25),) * 3)
    hat_done("hat_crown", 1.11)


# ---------------------------------------------------------------- moustaches (origin = `face` attachment)
def lip_y(x):
    """moustache base depth relative to the face bone, following the curve of the head"""
    return face_y(x, 1.398) - FACE.y


def hairy(path, radii, name_n=10, seed=0):
    return tube(path, radii, "hair", n=name_n, ref=(0, 0, 1),
                tint=lambda co: (1 + .45 * noise.noise(V((co.x * 120 + seed, co.z * 30, co.y * 30))),) * 3)


def stache(name, color, fn):
    clear({"hair": color})
    fn()
    shade(PARTS, ao_dist=.04, ao=.45, dirt=.0, wear=.0)
    join(list(PARTS), name)
    export(name)


def staches():
    def P(x, z, out=.012):
        return V((x, lip_y(x) - out, z))

    def cemal():               # thick droopy walrus
        for s in (1, -1):
            path = bez([P(s * .004, .008, .022), P(s * .045, .010, .030), P(s * .09, -.008, .024), P(s * .118, -.040, .014), P(s * .128, -.072, .008)], 12)
            hairy(path, [(.020, .020), (.028, .026), (.032, .028), (.033, .028), (.031, .026), (.028, .023), (.024, .020), (.020, .017), (.016, .014), (.013, .011), (.010, .008), (.007, .006), (.003, .003)], 12)
            for k in range(3):
                path = bez([P(s * (.012 + .022 * k), .014 - .004 * k, .040), P(s * (.040 + .026 * k), -.002 - .012 * k, .046), P(s * (.058 + .030 * k), -.030 - .016 * k, .030)], 6)
                hairy(path, [.008, .012, .012, .010, .008, .005, .002], 7, k + 3 * s)
    stache("stache_cemal", "#2a1a10", cemal)

    def handlebar():
        for s in (1, -1):
            path = bez([P(s * .006, .006, .018), P(s * .05, -.004, .026), P(s * .100, -.012, .022), P(s * .142, .006, .024), P(s * .150, .040, .030),
                        P(s * .126, .048, .032), P(s * .122, .030, .034)], 24)
            hairy(path, [.016 + .006 * math.sin(math.pi * i / 6) if i < 6 else max(.003, .019 * (1 - (i - 6) / 19)) for i in range(25)], 10)
    stache("stache_handlebar", "#4a2a14", handlebar)

    def pencil():
        for s in (1, -1):
            path = bez([P(s * .005, .006, .005), P(s * .035, .010, .008), P(s * .068, -.002, .006), P(s * .090, -.016, .004)], 10)
            hairy(path, [(.008, .007), (.0095, .007), (.0095, .007), (.009, .007), (.0085, .006), (.008, .006), (.007, .0055), (.006, .005), (.005, .004), (.004, .003), (.0015, .0015)], 8)
    stache("stache_pencil", "#15100d", pencil)


# ---------------------------------------------------------------- mouse
def mouse():
    clear({"hair": "#8b8078", "skin": "#e8968f", "dark": "#15100e", "paint": "#efe8dc"})

    def body_shape(u, p):
        q = p.copy()
        if u.y < 0:
            k = -u.y
            q.x *= 1 - .22 * k
            q.z *= 1 - .18 * k
        if u.z < 0:
            q.z *= .75
        return q

    def fur(co):
        v = 1 + .22 * noise.noise(co * 90)
        belly = smooth((.058 - co.z) / .03)
        return (v * (1 + .9 * belly), v * (1 + 1.0 * belly), v * (1 + 1.1 * belly))
    ball((0, .025, .072), (.052, .085, .056), "hair", 22, 16, deform=body_shape, tint=fur,
         bone=lambda co: {"body": 1} if co.y > -.02 else {"body": .6, "head": .4})

    def head_shape(u, p):
        q = p.copy()
        if u.y < 0:
            k = (-u.y) ** 1.6
            q.x *= 1 - .62 * k
            q.z *= 1 - .55 * k
            q.y *= 1 + .5 * k
            q.z -= .008 * k
        return q
    ball((0, -.062, .082), (.043, .046, .040), "hair", 20, 14, deform=head_shape, tint=fur, bone="head")
    ball((0, -.129, .075), (.009, .008, .008), "skin", 10, 8, bone="head")
    for s in (1, -1):
        ball((s * .024, -.093, .097), (.0085, .0085, .0095), "dark", 10, 8, bone="head")
        ball((s * .027, -.101, .101), .0025, "paint", 6, 5, bone="head")
        q = (math.radians(80), 0, s * math.radians(22))
        lathe([(0, -.004), (.020, -.003), (.030, .001), (.028, .006), (.022, .004), (0, .001)], "hair", (s * .034, -.048, .126), 16, rot=q, bone="head", tint=(.9, .85, .85))
        lathe([(0, .0035), (.015, .0045), (.022, .0058), (0, .0059)], "skin", (s * .034, -.049, .126), 14, rot=q, bone="head")
        for k, dz in enumerate((-.004, .004, .012)):
            tube([V((s * .009, -.118, .073 + dz * .3)), V((s * .038, -.122, .074 + dz)), V((s * .066, -.108, .070 + dz * 1.6))], [.0008, .0007, .0004], "paint", n=4, bone="head")
        box((s * .0035, -.119, .060), (.006, .004, .011), "paint", .0012, bone="head")
    legs = {"leg_fl": (.034, -.035), "leg_fr": (-.034, -.035), "leg_bl": (.042, .065), "leg_br": (-.042, .065)}
    for name, (x, y) in legs.items():
        back = "_b" in name
        if back:
            ball((x * .95, y + .004, .055), (.020, .032, .030), "hair", 12, 9, bone=name, tint=fur)
        tube([V((x, y, .052)), V((x * 1.08, y - .006, .030)), V((x * 1.1, y - .012, .010))], [.012, .008, .006], "hair", n=8, bone=name, tint=(1.05, 1.0, 1.0))
        for k in (-1, 0, 1):
            tube([V((x * 1.1, y - .010, .008)), V((x * 1.1 + k * .009, y - .030, .004))], [.0048, .0030], "skin", n=6, bone=name)
    tail = bez([(0, .10, .065), (0, .145, .045), (.012, .19, .022), (.008, .235, .014), (-.016, .27, .016), (-.03, .30, .03)], 24)

    def tw(co):
        if co.y < .11:
            return {"body": .5, "tail1": .5}
        u = min(1, max(0, (co.y - .11) / .19)) * 2.999
        k = int(u); f = u - k
        names = ["tail1", "tail2", "tail3", "tail3"]
        return {names[k]: 1 - f, names[k + 1]: f} if names[k] != names[k + 1] else {names[k]: 1}
    tube(tail, [max(.0028, .011 * (1 - i / 27)) for i in range(25)], "skin", n=8, bone=tw, tint=(1.0, .9, .9))
    shade(PARTS, ao_dist=.04, ao=.5, dirt=.08, wear=0)
    mesh = join(list(PARTS), "mouse")

    arm = bpy.data.armatures.new("MouseRig"); ob = bpy.data.objects.new("MouseRig", arm)
    bpy.context.collection.objects.link(ob); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    B = [("root", None, (0, 0, 0), (0, 0, .03)), ("body", "root", (0, .03, .07), (0, .03, .11)),
         ("head", "body", (0, -.035, .078), (0, -.035, .12)),
         ("tail1", "body", (0, .10, .062), (0, .17, .03)), ("tail2", "tail1", (0, .17, .03), (.01, .235, .015)),
         ("tail3", "tail2", (.01, .235, .015), (-.03, .30, .03))]
    B += [(n, "body", (x, y, .056), (x, y, .01)) for n, (x, y) in legs.items()]
    made = {}
    for n, p, h, t in B:
        e = arm.edit_bones.new(n); e.head = V(h); e.tail = V(t)
        if p:
            e.parent = made[p]
        made[n] = e
    bpy.ops.object.mode_set(mode="OBJECT")
    skin_to(mesh, ob)
    bpy.context.scene.render.fps = 24
    ob.animation_data_create()
    rest = {b.name: b.matrix_local.to_quaternion() for b in ob.data.bones}

    def rx(a): return Quaternion((1, 0, 0), a)
    def rz(a): return Quaternion((0, 0, 1), a)

    def idle(t):
        w = math.sin(TAU * t); b = math.sin(TAU * t * 6)
        look = math.sin(TAU * t * 2)
        q = {"head": rz(.35 * w) @ rx(.05 * b - .12 * max(0, look)), "body": rx(-.04 * max(0, look)),
             "tail1": rz(.12 * w), "tail2": rz(.22 * math.sin(TAU * t - .8)), "tail3": rz(.3 * math.sin(TAU * t - 1.6))}
        return q, V((0, 0, .0015 * b))

    def run(t):
        s = math.sin(TAU * t); c = math.cos(TAU * t)
        q = {"body": rx(.14 * c), "head": rx(-.12 * c),
             "leg_fl": rx(.6 * s - .14 * c), "leg_fr": rx(.6 * math.sin(TAU * t + .5) - .14 * c),
             "leg_bl": rx(-.6 * s - .14 * c), "leg_br": rx(-.6 * math.sin(TAU * t + .5) - .14 * c),
             "tail1": rx(.18 * s), "tail2": rz(.2 * s) @ rx(.25 * math.sin(TAU * t - 1)), "tail3": rz(.3 * c) @ rx(.3 * math.sin(TAU * t - 2))}
        return q, V((0, 0, .028 + .01 * math.sin(TAU * t + .9)))

    for name, fn, N in (("idle", idle, 48), ("run", run, 8)):
        act = bpy.data.actions.new(name); ob.animation_data.action = act
        for f in range(N + 1):
            q, off = fn((f % N) / N)
            for pb in ob.pose.bones:
                if pb.name == "root":
                    continue
                pb.rotation_mode = "QUATERNION"
                r = rest[pb.name]
                pb.rotation_quaternion = r.inverted() @ q.get(pb.name, Quaternion()) @ r
                pb.keyframe_insert("rotation_quaternion", frame=f)
                if pb.name == "body":
                    pb.location = r.inverted() @ off
                    pb.keyframe_insert("location", frame=f)
        slot = ob.animation_data.action_slot
        ob.animation_data.action = None
        tr = ob.animation_data.nla_tracks.new(); tr.name = name
        st = tr.strips.new(name, 0, act); st.name = name
        if slot and hasattr(st, "action_slot"):
            st.action_slot = slot
    for pb in ob.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
    export("mouse", anim=True)
