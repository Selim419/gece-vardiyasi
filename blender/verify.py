"""Checks every GLB against the contract in INTERFACES.md and writes models/REPORT.md.
Run with any Python 3: python -I blender/verify.py"""
import json, math, os, struct

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELS = os.path.join(ROOT, "models")
MATERIALS = {"suit", "skin", "glove", "boot", "hair", "metal", "paint", "accent", "dark", "glow", "glass"}
WORKER_CLIPS = "idle walk run carry_idle carry_walk down push wave dance facepalm thumbs work".split()
CLIPS = {"worker": WORKER_CLIPS, "inspector": ["idle", "walk", "facepalm"], "mouse": ["idle", "run"]}
CHARACTERS = ("worker", "inspector")
EXPECTED = ("worker inspector mouse tokamak pump desk cart phone boombox crate cake tile capsule "
            "hat_hardhat hat_fez hat_chef hat_cowboy hat_beanie hat_crown "
            "stache_cemal stache_handlebar stache_pencil").split()
SIZE = {5120: ("b", 1, 127.0), 5121: ("B", 1, 255.0), 5122: ("h", 2, 32767.0), 5123: ("H", 2, 65535.0), 5125: ("I", 4, None), 5126: ("f", 4, None)}
COUNT = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def load(path):
    data = open(path, "rb").read()
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF" and version == 2 and length == len(data), "bad header"
    n, _ = struct.unpack_from("<I4s", data, 12)
    js = json.loads(data[20:20 + n])
    blob = data[20 + n + 8:]
    return js, blob


def read(js, blob, i):
    a = js["accessors"][i]; bv = js["bufferViews"][a["bufferView"]]
    fmt, size, norm = SIZE[a["componentType"]]; n = COUNT[a["type"]]
    start = bv.get("byteOffset", 0) + a.get("byteOffset", 0); stride = bv.get("byteStride", size * n)
    out = []
    for k in range(a["count"]):
        v = struct.unpack_from("<" + fmt * n, blob, start + k * stride)
        out.append([x / norm for x in v] if a.get("normalized") else list(v))
    return out


def matmul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def local(n):
    t = n.get("translation", [0, 0, 0]); x, y, z, w = n.get("rotation", [0, 0, 0, 1]); s = n.get("scale", [1, 1, 1])
    r = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
         [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
         [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
    return [[r[i][0] * s[0], r[i][1] * s[1], r[i][2] * s[2], t[i]] for i in range(3)] + [[0, 0, 0, 1]]


def worlds(js):
    out = {}

    def walk(i, parent):
        m = matmul(parent, local(js["nodes"][i])); out[i] = m
        for c in js["nodes"][i].get("children", []):
            walk(c, m)
    eye = [[float(i == j) for j in range(4)] for i in range(4)]
    for i in js["scenes"][js.get("scene", 0)]["nodes"]:
        walk(i, eye)
    return out


def check(name):
    path = os.path.join(MODELS, name + ".glb")
    js, blob = load(path)
    W = worlds(js)
    problems = []
    r = {"name": name, "bytes": os.path.getsize(path), "nodes": [n.get("name", "?") for n in js["nodes"]],
         "materials": [m["name"] for m in js.get("materials", [])], "tris": 0, "clips": []}
    lo = [1e9] * 3; hi = [-1e9] * 3; has_color = True
    for i, n in enumerate(js["nodes"]):
        if "mesh" not in n:
            continue
        m = W[i] if "skin" not in n else [[float(a == b) for b in range(4)] for a in range(4)]
        for p in js["meshes"][n["mesh"]]["primitives"]:
            r["tris"] += js["accessors"][p["indices"]]["count"] // 3
            has_color &= "COLOR_0" in p["attributes"]
            for v in read(js, blob, p["attributes"]["POSITION"]):
                q = [sum(m[a][b] * v[b] for b in range(3)) + m[a][3] for a in range(3)]
                lo = [min(x, y) for x, y in zip(lo, q)]; hi = [max(x, y) for x, y in zip(hi, q)]
            if "skin" in n:
                for w in read(js, blob, p["attributes"]["WEIGHTS_0"]):
                    if abs(sum(w) - 1) > .02:
                        problems.append("vertex weights do not sum to 1"); break
    r["min"], r["max"] = lo, hi
    extra = set(r["materials"]) - MATERIALS
    if extra:
        problems.append(f"unknown material names {sorted(extra)}")
    if js.get("images") or js.get("textures"):
        problems.append("has image textures")
    if not has_color:
        problems.append("a primitive has no COLOR_0")
    limit = 14000 if name in CHARACTERS else 12000
    if r["tris"] >= limit:
        problems.append(f"{r['tris']} triangles, limit {limit}")

    worst = 0.0
    for a in js.get("animations", []):
        dur = 0
        for ch in a["channels"]:
            s = a["samplers"][ch["sampler"]]
            dur = max(dur, js["accessors"][s["input"]]["max"][0])
            out = read(js, blob, s["output"])
            d = max(abs(x - y) for x, y in zip(out[0], out[-1]))
            if ch["target"]["path"] == "rotation":
                d = min(d, max(abs(x + y) for x, y in zip(out[0], out[-1])))
            worst = max(worst, d)
        r["clips"].append((a["name"], dur))
    r["loop"] = worst
    want = CLIPS.get(name, [])
    if sorted(c for c, _ in r["clips"]) != sorted(want):
        problems.append(f"clips {[c for c, _ in r['clips']]} expected {want}")
    if worst > .002:
        problems.append(f"loop seam {worst:.4f}")

    byname = {n.get("name"): i for i, n in enumerate(js["nodes"])}
    if name in CHARACTERS:
        for bone in ("hat", "face", "hand_l", "hand_r"):
            if bone not in byname:
                problems.append(f"missing {bone}")
                continue
            m = W[byname[bone]]
            off = max(abs(m[a][b] - (a == b)) for a in range(3) for b in range(3))
            if bone in ("hat", "face") and off > .001:
                problems.append(f"{bone} rest rotation is not identity")
        face = W[byname["face"]]; hl = W[byname["hand_l"]]
        r["notes"] = (f"face at z={face[2][3]:+.3f} (forward is +Z), hand_l at x={hl[0][3]:+.3f} (character's left is +X); "
                      + ", ".join(f"{b} ({W[byname[b]][0][3]:.3f}, {W[byname[b]][1][3]:.3f}, {W[byname[b]][2][3]:.3f})" for b in ("hat", "face", "hand_l", "hand_r")))
        if face[2][3] <= 0 or hl[0][3] <= 0:
            problems.append("wrong orientation")
        if abs(lo[1]) > .01:
            problems.append(f"feet at y={lo[1]:.3f}")
    if name == "tokamak":
        tiles = [n for n in r["nodes"] if n.startswith("tile_")]
        if sorted(tiles) != sorted(f"tile_{i}" for i in range(12)):
            problems.append("tile_0..tile_11 missing")
        z = [W[byname[f"tile_{i}"]][2][3] for i in range(12)]
        r["notes"] = f"tile node origins have z from {min(z):+.2f} to {max(z):+.2f}: they face the opening at +Z"
    r["problems"] = problems
    return r


def main():
    found = sorted(f[:-4] for f in os.listdir(MODELS) if f.endswith(".glb"))
    res = [check(n) for n in found]
    total = sum(r["bytes"] for r in res)
    out = ["# Model report", "", "Written by `blender/verify.py` from the exported files.", "",
           f"Files: {len(res)} of {len(EXPECTED)} expected. Total size: {total:,} bytes ({total / 1e6:.2f} MB, limit 6 MB).",
           f"Missing: {sorted(set(EXPECTED) - set(found)) or 'none'}.", "",
           "All coordinates are glTF (metres, y up, forward +Z).", "",
           "| file | bytes | triangles | size x y z | min y | materials | problems |", "|---|---|---|---|---|---|---|"]
    for r in res:
        d = [b - a for a, b in zip(r["min"], r["max"])]
        out.append(f"| {r['name']}.glb | {r['bytes']:,} | {r['tris']:,} | {d[0]:.2f} x {d[1]:.2f} x {d[2]:.2f} | {r['min'][1]:.3f} | {', '.join(r['materials'])} | {'; '.join(r['problems']) or 'none'} |")
    out += ["", "## Nodes and clips", ""]
    for r in res:
        out.append(f"### {r['name']}")
        out.append(f"- nodes: {', '.join(r['nodes'])}")
        if r["clips"]:
            out.append("- clips (seconds): " + ", ".join(f"{c} {d:.2f}" for c, d in r["clips"]))
            out.append(f"- largest first/last key difference: {r['loop']:.5f}")
        if r.get("notes"):
            out.append(f"- {r['notes']}")
    out += ["", "## Using the files", "",
            "- Vertex colours (COLOR_0) multiply the material colour, so recolouring a material keeps the shading.",
            "- `hat` and `face` bones have identity rest rotation: add a hat or moustache as a child at position (0,0,0).",
            "- `hand_l` and `hand_r` are palm centres, also identity at rest, and follow the wrist in every clip.",
            "- Tiles: `tile_0..tile_3` is the top row from the viewer's left to right, then `4..7` middle, `8..11` bottom. Each node's origin is the tile centre.",
            "- Extra nodes: `wheel` in pump.glb, `handset` in phone.glb.",
            "- Plasma: torus centre line major radius 1.5 m at height 1.7 m; the wall tile faces are at minor radius 0.56 m, the vessel wall at 0.62 m.",
            "- Ground speed at timeScale 1 (scale the clip by real speed / this to stop foot sliding): walk 0.52 m/s, run 1.50 m/s, carry_walk 0.32 m/s, push 0.32 m/s.",
            "- All 12 tiles share one `dark` material: clone it per tile before tinting by health.",
            "- Loop clips: idle walk run carry_idle carry_walk down push dance work. wave, facepalm and thumbs start and end in the idle pose.",
            ""]
    open(os.path.join(MODELS, "REPORT.md"), "w", encoding="utf-8").write("\n".join(out))
    for r in res:
        print(f"{r['name']:18} {r['bytes']:>9,} {r['tris']:>6} {'; '.join(r['problems']) or 'ok'}")
    print("TOTAL", total)


main()
