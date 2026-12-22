"""Humanoid skeleton, pose solver and animation clips shared by worker.glb and inspector.glb."""
import bpy, math
from mathutils import Vector, Matrix, Quaternion
from kit import V, TAU

SH = V((.205, 0, 1.11))          # left shoulder
ARMDIR = V((math.sin(math.radians(40)), 0, -math.cos(math.radians(40))))
UP, FORE = .235, .215
ELBOW = SH + ARMDIR * UP
WRIST = ELBOW + ARMDIR * FORE
HIP = V((.105, 0, .675))
KNEE = V((.11, -.008, .40))
ANKLE = V((.115, .008, .125))
THUMB = V((0, -1, 0))
PALM = V((-math.cos(math.radians(40)), 0, -math.sin(math.radians(40))))  # left palm normal
HAT_Z = 1.645
FACE = V((0, -.232, 1.415))


def mx(p):
    return V((-p[0], p[1], p[2]))


def side_pts(s):
    """s=+1 left (+X), -1 right"""
    f = (lambda p: V(p)) if s > 0 else mx
    return f(SH), f(ELBOW), f(WRIST), f(ARMDIR), f(THUMB), f(PALM)


def hand_points(s):
    sh, el, wr, d, t, n = side_pts(s)
    knuckle = wr + d * .085
    mid = knuckle + (d * .93 + n * .36).normalized() * .038
    thumb0 = wr + d * .028 + t * .040 + n * .008
    return wr, d, t, n, knuckle, mid, thumb0


def bones():
    B = [("root", None, (0, 0, 0), (0, 0, .15)),
         ("hips", "root", (0, 0, .70), (0, 0, .82)),
         ("spine", "hips", (0, 0, .82), (0, 0, .96)),
         ("chest", "spine", (0, 0, .96), (0, 0, 1.17)),
         ("neck", "chest", (0, 0, 1.17), (0, 0, 1.27)),
         ("head", "neck", (0, 0, 1.27), (0, 0, 1.60)),
         ("hat", "head", (0, 0, HAT_Z), (0, 0, HAT_Z + .1)),
         ("face", "head", tuple(FACE), tuple(FACE + V((0, 0, .06))))]
    for s, k in ((1, "l"), (-1, "r")):
        sh, el, wr, d, t, n = side_pts(s)
        _, _, _, _, knuckle, mid, th0 = hand_points(s)
        palm = wr + d * .055 + n * .03
        B += [(f"upperarm_{k}", "chest", sh, el), (f"forearm_{k}", f"upperarm_{k}", el, wr),
              (f"wrist_{k}", f"forearm_{k}", wr, knuckle),
              (f"hand_{k}", f"wrist_{k}", palm, palm + V((0, 0, .06))),
              (f"fing_{k}", f"wrist_{k}", knuckle, mid), (f"fing2_{k}", f"fing_{k}", mid, mid + (mid - knuckle)),
              (f"thumb_{k}", f"wrist_{k}", th0, th0 + (d * .6 + t * .75 + n * .2).normalized() * .065)]
        hx = V((s * HIP.x, HIP.y, HIP.z)); kn = V((s * KNEE.x, KNEE.y, KNEE.z)); an = V((s * ANKLE.x, ANKLE.y, ANKLE.z))
        B += [(f"thigh_{k}", "hips", hx, kn), (f"shin_{k}", f"thigh_{k}", kn, an),
              (f"foot_{k}", f"shin_{k}", an, an + V((0, -.14, -.07)))]
    return B


def make_armature(name="Armature"):
    arm = bpy.data.armatures.new(name)
    ob = bpy.data.objects.new(name, arm)
    bpy.context.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    made = {}
    for n, parent, head, tail in bones():
        e = arm.edit_bones.new(n)
        e.head = V(head); e.tail = V(tail)
        if n in ("hat", "face", "hand_l", "hand_r", "root", "hips", "spine", "chest", "neck", "head"):
            e.align_roll(V((0, -1, 0)))       # local X = world +X, so attachments have identity rotation in glTF
        if parent:
            e.parent = made[parent]
        made[n] = e
    bpy.ops.object.mode_set(mode="OBJECT")
    return ob


# ---------------------------------------------------------------- pose solver (all targets in armature space)
def rot(x=0, y=0, z=0):
    return Quaternion((0, 0, 1), z) @ Quaternion((0, 1, 0), y) @ Quaternion((1, 0, 0), x)


def basis(d, r):
    d = V(d).normalized(); r = V(r); r = (r - d * r.dot(d))
    if r.length < 1e-4:
        r = d.orthogonal()
    r.normalize()
    return Matrix((d, r, d.cross(r))).transposed()


def aim(rest_d, rest_r, d, r):
    return (basis(d, r) @ basis(rest_d, rest_r).transposed()).to_quaternion()


def ik(a, target, l1, l2, pole):
    """return (mid joint, end) of a two-bone chain from a toward target"""
    d = target - a
    dist = max(abs(l1 - l2) + .01, min(d.length, (l1 + l2) * .999))
    u = d.normalized()
    x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist)
    h = math.sqrt(max(0, l1 * l1 - x * x))
    p = V(pole); p = p - u * p.dot(u)
    p = p.normalized() if p.length > 1e-4 else u.orthogonal()
    return a + u * x + p * h, a + u * dist


REST = {n: (V(h), V(t)) for n, _, h, t in bones()}
PARENT = {n: p for n, p, _, _ in bones()}


class Pose:
    def __init__(self):
        self.q = {}              # bone -> delta rotation in parent's rest-aligned frame
        self.hips_off = V((0, 0, 0))

    def world_q(self, n):
        chain = []
        while n:
            chain.append(n); n = PARENT[n]
        q = Quaternion()
        for b in reversed(chain):
            q = q @ self.q.get(b, Quaternion())
        return q

    def head_pos(self, n):
        p = PARENT[n]
        if p is None:
            return REST[n][0].copy()
        off = self.hips_off if n == "hips" else V((0, 0, 0))
        return self.head_pos(p) + self.world_q(p) @ (REST[n][0] - REST[p][0]) + off

    def set_world(self, n, wq):
        self.q[n] = self.world_q(PARENT[n]).inverted() @ wq

    # ---- arms: wrist target, elbow pole, finger direction, palm normal
    def arm(self, s, wrist, pole, fdir, palm):
        k = "l" if s > 0 else "r"
        sh, el, wr, d, t, n = side_pts(s)
        a = self.head_pos(f"upperarm_{k}")
        elbow, end = ik(a, V(wrist), UP, FORE, V(pole))
        fdir = V(fdir).normalized(); palm = V(palm)
        palm = (palm - fdir * palm.dot(fdir)).normalized()
        hand_w = aim(d, n, fdir, palm)
        thumb_t = hand_w @ t
        cq = self.world_q("chest")
        up_ref = (cq @ t) * .7 + thumb_t * .3
        fo_ref = (cq @ t) * .25 + thumb_t * .75
        self.set_world(f"upperarm_{k}", aim(d, t, elbow - a, up_ref))
        self.set_world(f"forearm_{k}", aim(d, t, end - elbow, fo_ref))
        self.set_world(f"wrist_{k}", hand_w)

    def curl(self, s, fingers, thumb=0.0):
        k = "l" if s > 0 else "r"
        sh, el, wr, d, t, n = side_pts(s)
        ax = d.cross(n).normalized()
        self.q[f"fing_{k}"] = Quaternion(ax, fingers)
        self.q[f"fing2_{k}"] = Quaternion(ax, fingers * 1.05)
        # positive thumb folds it over the fist, negative sticks it out
        self.q[f"thumb_{k}"] = Quaternion(ax, thumb * .5) @ Quaternion(n, (thumb if s > 0 else -thumb) * -.6)

    # ---- legs: ankle target, foot pitch (positive = toe down), toe-out yaw
    def leg(self, s, ankle, pitch=0.0, yaw=0.0, pole=(0, -1, 0)):
        k = "l" if s > 0 else "r"
        a = self.head_pos(f"thigh_{k}")
        rest_h = V((s * HIP.x, HIP.y, HIP.z)); rest_k = V((s * KNEE.x, KNEE.y, KNEE.z)); rest_a = V((s * ANKLE.x, ANKLE.y, ANKLE.z))
        l1 = (rest_k - rest_h).length; l2 = (rest_a - rest_k).length
        knee, end = ik(a, V(ankle), l1, l2, V(pole))
        X = V((1, 0, 0))
        fwd_ref = rot(z=yaw) @ X
        self.set_world(f"thigh_{k}", aim(rest_k - rest_h, X, knee - a, fwd_ref))
        self.set_world(f"shin_{k}", aim(rest_a - rest_k, X, end - knee, fwd_ref))
        self.set_world(f"foot_{k}", rot(z=yaw) @ rot(x=pitch))


# sole contact points relative to the ankle
HEEL = V((0, .095, -.125)); TOE = V((0, -.19, -.125))


def clamp_ankle(y, z, pitch):
    """keep heel and toe above the floor"""
    q = rot(x=pitch)
    need = -min((q @ HEEL).z, (q @ TOE).z)
    return max(z, need)


def smooth(t):
    t = max(0, min(1, t))
    return t * t * (3 - 2 * t)


def plant_feet(p, spread=.125, yaw=.1, y=0.0):
    for s in (1, -1):
        p.leg(s, (s * spread, y, ANKLE.z), 0, s * yaw)


def relaxed_arm(p, s, sway=0.0, swing=0.0, out=.0, curl=.35):
    cq = p.world_q("chest")
    a = p.head_pos("upperarm_l" if s > 0 else "upperarm_r")
    d = V((s * (.27 + out), -.04 - swing, -1)).normalized()
    wrist = a + d * .432 + V((s * sway, 0, 0))
    p.arm(s, wrist, cq @ V((s * .5, 1, 0)), V((s * .1, -.12 - swing * 1.2, -1)), V((-s, -.15, -.1)))
    p.curl(s, curl, .2)


def gait(ph, A, stance, lift):
    """foot y (negative = forward), lift, pitch over one cycle"""
    ph %= 1.0
    if ph < stance:
        u = ph / stance
        y = -A + 2 * A * u
        z = 0.0
        pitch = -.28 * (1 - smooth(u / .25)) + .55 * smooth((u - .65) / .35)
    else:
        u = (ph - stance) / (1 - stance)
        y = A - 2 * A * smooth(u)
        z = lift * math.sin(math.pi * u) ** .8
        pitch = .55 * (1 - smooth(u / .5)) - .28 * smooth((u - .5) / .5)
    return y, z, pitch


def walk_legs(p, t, A, stance, lift, spread=.12, pk=1.0):
    for s, off in ((1, 0.0), (-1, .5)):
        y, z, pitch = gait(t + off, A, stance, lift)
        pitch *= pk
        az = clamp_ankle(y, ANKLE.z + z, pitch)
        p.leg(s, (s * spread, y, az), pitch, s * .07)


# ---------------------------------------------------------------- clips
def c_idle(t):
    p = Pose(); w = math.sin(TAU * t); b = math.sin(TAU * t * 2 - .6)
    p.hips_off = V((.012 * w, 0, -.012 + .004 * b))
    p.q["hips"] = rot(y=-.02 * w)
    p.q["spine"] = rot(x=.02 - .012 * b, y=.02 * w)
    p.q["chest"] = rot(x=-.035 - .022 * b)
    p.q["head"] = rot(x=.02 * b, y=.035 * w, z=.09 * math.sin(TAU * t + 1.1))
    plant_feet(p)
    relaxed_arm(p, 1, .006 * b)
    relaxed_arm(p, -1, .006 * b)
    return p


def c_walk(t):
    p = Pose(); c = math.cos(TAU * t); s2 = math.cos(TAU * t * 2)
    p.hips_off = V((.016 * math.sin(TAU * t), 0, -.052 - .018 * s2))
    p.q["hips"] = rot(z=-.09 * c, y=.035 * math.sin(TAU * t))
    p.q["spine"] = rot(x=.05, z=.09 * c)
    p.q["chest"] = rot(x=.02, z=.11 * c, y=-.035 * math.sin(TAU * t))
    p.q["neck"] = rot(z=-.06 * c)
    p.q["head"] = rot(x=.03 * s2, z=-.05 * c)
    walk_legs(p, t, .15, .58, .085)
    relaxed_arm(p, 1, swing=-.34 * c, out=.03)
    relaxed_arm(p, -1, swing=.34 * c, out=.03)
    return p


def c_run(t):
    p = Pose(); c = math.cos(TAU * t); s2 = math.cos(TAU * t * 2)
    p.hips_off = V((.012 * math.sin(TAU * t), -.03, -.075 + .042 * math.cos(TAU * (t * 2 - .84))))
    p.q["hips"] = rot(x=.12, z=-.14 * c)
    p.q["spine"] = rot(x=.12, z=.11 * c)
    p.q["chest"] = rot(x=.08, z=.17 * c)
    p.q["neck"] = rot(x=-.12, z=-.08 * c)
    p.q["head"] = rot(x=-.14 + .04 * s2, z=-.06 * c)
    walk_legs(p, t, .2, .4, .17, .11, .9)
    cq = p.world_q("chest")
    for s in (1, -1):
        sw = -c * s
        a = p.head_pos("upperarm_l" if s > 0 else "upperarm_r")
        wr = a + V((s * .085 - s * .05 * max(0, sw), -.07 - .22 * sw, -.22 + .11 * sw))
        p.arm(s, wr, V((s * .7, 1, -.2)), V((-s * .15, -1, .25 + .5 * sw)), V((-s, 0, 0)))
        p.curl(s, 1.1, .7)
    return p


def carry_arms(p, bob=0.0):
    for s in (1, -1):
        # a box about 0.4 wide held in front of the belly
        p.arm(s, (s * .215, -.255, .815 + bob), (s * 1, .5, -.2), (-s * .12, -1, .06), (-s, 0, .25))
        p.curl(s, .45, -.1)


def c_carry_idle(t):
    p = Pose(); w = math.sin(TAU * t); b = math.sin(TAU * t * 2 - .6)
    p.hips_off = V((.01 * w, .015, -.02 + .005 * b))
    p.q["spine"] = rot(x=-.07 - .01 * b)
    p.q["chest"] = rot(x=-.07 - .015 * b)
    p.q["head"] = rot(x=.1, z=.1 * math.sin(TAU * t + 1))
    plant_feet(p, .14, .16)
    carry_arms(p, .006 * b)
    return p


def c_carry_walk(t):
    p = Pose(); c = math.cos(TAU * t); s2 = math.cos(TAU * t * 2)
    p.hips_off = V((.022 * math.sin(TAU * t), .015, -.06 - .014 * s2))
    p.q["hips"] = rot(z=-.06 * c, y=.05 * math.sin(TAU * t))
    p.q["spine"] = rot(x=-.07, z=.03 * c, y=-.03 * math.sin(TAU * t))
    p.q["chest"] = rot(x=-.08 + .012 * s2, z=.04 * c)
    p.q["head"] = rot(x=.12 + .02 * s2)
    walk_legs(p, t, .115, .62, .06, .135, .7)
    carry_arms(p, -.01 * s2)
    return p


def c_down(t):
    """knocked flat on the back, dazed"""
    p = Pose(); w = math.sin(TAU * t); b = math.sin(TAU * t * 2)
    base = rot(x=-math.pi / 2, z=0)
    p.hips_off = V((0, 0, .205 - .70))
    p.q["hips"] = base
    p.q["spine"] = rot(x=.03 * b)
    p.q["chest"] = rot(x=-.04 - .03 * b)
    p.q["neck"] = rot(x=.14)
    p.q["head"] = rot(x=.14, z=.28 * w, y=.08 * w)
    p.leg(1, (.21, -.53, .13 + .006 * b), -1.25, .35, (0, 0, 1))
    p.leg(-1, (-.17, -.36, .14), -.55, -.2, (-.15, -.2, 1))
    p.arm(1, (.62, .2 + .015 * w, .06), (.2, -.3, 1), (1, .5, 0), (0, 0, 1))
    p.arm(-1, (-.52, -.1, .07 + .02 * max(0, w)), (-1, .2, .3), (-.6, -.8, 0), (0, 0, 1))
    p.curl(1, .5 + .2 * b, .2); p.curl(-1, .3, .2)
    return p


def c_push(t):
    p = Pose(); c = math.cos(TAU * t); s2 = math.cos(TAU * t * 2)
    p.hips_off = V((.012 * math.sin(TAU * t), .045, -.10 - .012 * s2))
    p.q["hips"] = rot(x=.22, z=-.05 * c)
    p.q["spine"] = rot(x=.16)
    p.q["chest"] = rot(x=.13 + .02 * s2, z=.05 * c)
    p.q["neck"] = rot(x=-.2)
    p.q["head"] = rot(x=-.24 + .025 * s2)
    for s, off in ((1, 0.0), (-1, .5)):
        y, z, pitch = gait(t + off, .14, .66, .06)
        pitch = pitch * .6 + .12
        y += .07
        p.leg(s, (s * .14, y, clamp_ankle(y, ANKLE.z + z, pitch)), pitch, s * .12)
    for s in (1, -1):
        p.arm(s, (s * .2, -.50, .90 - .008 * s2), (s * 1, .3, -.6), (-s * .12, -.3, 1), (-s * .05, -1, -.2))
        p.curl(s, .12, -.1)
    return p


def mix(a, b, u):
    """blend two poses"""
    p = Pose()
    p.hips_off = a.hips_off.lerp(b.hips_off, u)
    for k in set(a.q) | set(b.q):
        p.q[k] = a.q.get(k, Quaternion()).slerp(b.q.get(k, Quaternion()), u)
    return p


def envelope(t, rise, fall):
    return smooth(t / rise) * smooth((1 - t) / fall)


def gesture(t, target, rise=.22, fall=.22):
    return mix(c_idle(0), target, envelope(t, rise, fall))


def c_wave(t):
    w = math.sin(TAU * (t * 3.2))
    p = c_idle(0)
    p.q["chest"] = rot(x=-.05, y=-.07, z=-.08)
    p.q["head"] = rot(y=.13, z=-.08, x=-.04)
    p.arm(-1, (-.47 - .09 * w, -.12, 1.30 - .025 * abs(w)), (-.5, .2, -1), (-.25 - .55 * w, -.1, 1), (.05, -1, 0))
    p.curl(-1, .05, -.25)
    return gesture(t, p, .18, .18)


def c_dance(t):
    p = Pose(); w = math.sin(TAU * t); b = math.cos(TAU * t * 4); c = math.cos(TAU * t * 2)
    p.hips_off = V((.06 * w, 0, -.075 - .032 * b))
    p.q["hips"] = rot(y=-.13 * w, z=.18 * w)
    p.q["spine"] = rot(y=.14 * w, x=.03 * b)
    p.q["chest"] = rot(y=.09 * w, z=-.24 * w, x=-.04)
    p.q["head"] = rot(y=.17 * c, x=.09 * b, z=.12 * w)
    for s in (1, -1):
        lift = .08 * max(0, math.sin(TAU * t * 2 + (0 if s > 0 else math.pi)))
        pitch = lift * 3.5
        p.leg(s, (s * .15, -.02 - lift * .4, clamp_ankle(0, ANKLE.z + lift, pitch)), pitch, s * .25)
    for s in (1, -1):
        u = math.sin(TAU * t * 2 + (0 if s > 0 else math.pi))       # alternate pumping
        wr = (s * (.37 + .05 * u), -.24 + .04 * c, 1.03 + .2 * u)
        p.arm(s, wr, (s * 1, .4, -.6), (s * .15, -.5, .75 + .4 * u), (-s, -.4, 0))
        p.curl(s, 1.2, .5)
    return p


def c_facepalm(t, s=-1):
    p = c_idle(0)
    u = smooth((t - .3) / .15) * (1 - smooth((t - .72) / .15))
    shake = math.sin(TAU * (t * 4)) * .07 * u
    p.q["spine"] = rot(x=.09)
    p.q["chest"] = rot(x=.07, z=-.06)
    p.q["neck"] = rot(x=.12, z=shake * .4)
    p.q["head"] = rot(x=.2, z=shake)
    hq = p.world_q("head"); hp = p.head_pos("head")
    face = lambda v: hp + hq @ (V(v) - V((0, 0, 1.27)))
    p.arm(s, face((s * .085 + shake * .1, -.305, 1.43)), (s, -.15, -.8), hq @ V((-s * .45, .02, .9)), hq @ V((0, 1, .05)))
    p.curl(s, .22, .1)
    relaxed_arm(p, -s)
    return gesture(t, p, .26, .24)


def c_thumbs(t):
    p = c_idle(0)
    pop = math.sin(math.pi * smooth((t - .25) / .2)) * .03
    p.hips_off = V((-.01, 0, -.025))
    plant_feet(p)
    p.q["chest"] = rot(x=.02, z=-.12, y=-.03)
    p.q["head"] = rot(y=-.12, z=.1, x=.03)
    p.arm(-1, (-.25, -.37 - pop, .99 + pop), (-1, .25, -.6), (.12, -1, .02), (1, .1, 0))
    p.curl(-1, 1.55, -.75)
    p.arm(1, (.27, -.03, .77), (1, .4, 0), (-.35, -.2, -1), (-1, 0, 0))
    p.curl(1, 1.0, .5)
    return gesture(t, p, .24, .2)


def c_work(t):
    p = Pose(); w = math.sin(TAU * t); a = math.sin(TAU * t * 3); b = math.sin(TAU * t * 3 + 2.1)
    p.hips_off = V((.012 * w, 0, -.035))
    p.q["hips"] = rot(x=.04)
    p.q["spine"] = rot(x=.09, z=.04 * w)
    p.q["chest"] = rot(x=.09, z=.05 * w)
    p.q["neck"] = rot(x=.05)
    p.q["head"] = rot(x=.1 + .02 * a, z=.08 * w)
    plant_feet(p, .14, .14)
    for s, u in ((1, a), (-1, b)):
        p.arm(s, (s * .17 + .04 * w, -.35 - .03 * u, .90 + .045 * u), (s * 1, .3, -.7),
              (-s * .25, -1, -.1 - .25 * u), (-s * .3, 0, -1))
        p.curl(s, .55 + .3 * u, .2)
    return p


CLIPS = {"idle": (c_idle, 72), "walk": (c_walk, 24), "run": (c_run, 16), "carry_idle": (c_carry_idle, 72),
         "carry_walk": (c_carry_walk, 28), "down": (c_down, 60), "push": (c_push, 32), "wave": (c_wave, 48),
         "dance": (c_dance, 48), "facepalm": (c_facepalm, 72), "thumbs": (c_thumbs, 48), "work": (c_work, 48)}


def bake(ob, names):
    bpy.context.scene.render.fps = 24
    ob.animation_data_create()
    rest = {b.name: b.matrix_local.to_quaternion() for b in ob.data.bones}
    for pb in ob.pose.bones:
        pb.rotation_mode = "QUATERNION"
    animated = [n for n, *_ in bones() if n not in ("hat", "face", "hand_l", "hand_r", "root")]
    for name in names:
        fn, N = CLIPS[name]
        act = bpy.data.actions.new(name)
        ob.animation_data.action = act
        prev = {}
        for f in range(N + 1):
            p = fn((f % N) / N)
            for n in animated:
                pb = ob.pose.bones[n]; r = rest[n]
                q = r.inverted() @ p.q.get(n, Quaternion()) @ r
                if n in prev:
                    q.make_compatible(prev[n])
                prev[n] = q
                pb.rotation_quaternion = q
                pb.keyframe_insert("rotation_quaternion", frame=f)
                if n == "hips":
                    pb.location = r.inverted() @ p.hips_off
                    pb.keyframe_insert("location", frame=f)
        slot = ob.animation_data.action_slot
        ob.animation_data.action = None
        tr = ob.animation_data.nla_tracks.new(); tr.name = name
        st = tr.strips.new(name, 0, act); st.name = name
        if slot and hasattr(st, "action_slot"):
            st.action_slot = slot
        tr.mute = True
    for pb in ob.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
    for tr in ob.animation_data.nla_tracks:
        tr.mute = False
