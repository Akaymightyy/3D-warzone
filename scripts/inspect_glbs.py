#!/usr/bin/env python3
"""Deep inspection of GLB assets: structure, geometry, materials, textures, animations, rig."""
import json, struct, sys, os

def rnum(acc_data, idx, default=0.0):
    try:
        v = acc_data[idx]
        return float(v) if v is not None else float(default)
    except (IndexError, TypeError):
        return float(default)

def inspect(path):
    print("=" * 100)
    print(f"FILE: {os.path.basename(path)}  ({os.path.getsize(path)/1e6:.2f} MB)")
    print("=" * 100)
    with open(path, "rb") as f:
        magic, ver, length = struct.unpack("<4sII", f.read(12))
        if magic != b"glTF":
            print("  NOT A GLB FILE"); return
        clen, ctype = struct.unpack("<I4s", f.read(8))
        js = json.loads(f.read(clen))
    a = js.get("asset", {})
    print(f"  generator: {a.get('generator','?')}")
    print(f"  version:   {a.get('version','?')}")
    extra = a.get("extras", {})
    if extra:
        s = json.dumps(extra)
        print(f"  asset.extras: {s[:400]}")
    print(f"  scene nodes: {len(js.get('nodes', []))} | meshes: {len(js.get('meshes', []))} | materials: {len(js.get('materials', []))} | skins: {len(js.get('skins', []))} | animations: {len(js.get('animations', []))} | images: {len(js.get('images', []))}")

    # --- triangle / primitive accounting ---
    tris = 0
    verts = 0
    prims = 0
    for m in js.get("meshes", []):
        for p in m.get("primitives", []):
            prims += 1
            mode = p.get("mode", 4)
            if mode != 4:  # non-triangles
                continue
            idx = p.get("indices")
            if idx is not None:
                cnt = js["accessors"][idx].get("count", 0)
                tris += cnt // 3
            else:
                pc = p.get("attributes", {}).get("POSITION")
                if pc is not None:
                    tris += js["accessors"][pc].get("count", 0) // 3
            pc = p.get("attributes", {}).get("POSITION")
            if pc is not None:
                verts += js["accessors"][pc].get("count", 0)
    print(f"  triangles: {tris:,} | vertices: {verts:,} | primitives: {prims}")

    # --- materials ---
    mats = js.get("materials", [])
    names = [m.get("name", "?") for m in mats]
    print(f"  materials ({len(names)}): {', '.join(names[:18])}{' ...' if len(names) > 18 else ''}")
    exts = set()
    for m in mats:
        exts.update((m.get("extensions") or {}).keys())
    if exts:
        print(f"  material extensions: {sorted(exts)}")

    # --- textures / images ---
    imgs = js.get("images", [])
    if imgs:
        szs = []
        for im in imgs:
            szs.append(im.get("name", im.get("uri", "buffer")))
        print(f"  images ({len(imgs)}): {', '.join(str(s) for s in szs[:15])}{' ...' if len(szs) > 15 else ''}")
        # mime types
        mimes = {}
        for im in imgs:
            mimes[im.get("mimeType", "?")] = mimes.get(im.get("mimeType", "?"), 0) + 1
        print(f"  image formats: {mimes}")
    sams = len(js.get("samplers", []))
    texs = len(js.get("textures", []))
    print(f"  textures: {texs} (samplers: {sams})")

    # --- node traversal for world-space bounds ---
    nodes = js.get("nodes", [])
    scene = js.get("scenes", [{}])[js.get("scene", 0)] if js.get("scenes") else {}
    minb = [1e30] * 3
    maxb = [-1e30] * 3

    def mat_of(n):
        if "matrix" in n:
            m = n["matrix"]  # column-major 16
            return [
                [m[0], m[4], m[8], m[12]],
                [m[1], m[5], m[9], m[13]],
                [m[2], m[6], m[10], m[14]],
                [m[3], m[7], m[11], m[15]],
            ]
        # TRS
        import math
        t = n.get("translation", [0, 0, 0])
        q = n.get("rotation", [0, 0, 0, 1])
        s = n.get("scale", [1, 1, 1])
        x, y, z, w = q
        # rotation matrix from quat
        R = [
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ]
        M = [[R[i][j] * s[j] for j in range(3)] + [t[i]] for i in range(3)]
        M.append([0, 0, 0, 1])
        return M

    def mul(A, B):
        C = [[0.0] * 4 for _ in range(4)]
        for i in range(4):
            for j in range(4):
                C[i][j] = sum(A[i][k] * B[k][j] for k in range(4))
        return C

    def apply(M, p):
        return [
            M[0][0] * p[0] + M[0][1] * p[1] + M[0][2] * p[2] + M[0][3],
            M[1][0] * p[0] + M[1][1] * p[1] + M[1][2] * p[2] + M[1][3],
            M[2][0] * p[0] + M[2][1] * p[1] + M[2][2] * p[2] + M[2][3],
        ]

    def visit(idx, parent):
        if idx >= len(nodes):
            return
        n = nodes[idx]
        M = mul(parent, mat_of(n))
        if "mesh" in n:
            mesh = js["meshes"][n["mesh"]]
            for p in mesh.get("primitives", []):
                pa = p.get("attributes", {}).get("POSITION")
                if pa is None:
                    continue
                acc = js["accessors"][pa]
                mn = acc.get("min")
                mx = acc.get("max")
                if not mn or not mx:
                    continue
                for cx in (mn[0], mx[0]):
                    for cy in (mn[1], mx[1]):
                        for cz in (mn[2], mx[2]):
                            w = apply(M, (cx, cy, cz))
                            for k in range(3):
                                minb[k] = min(minb[k], w[k])
                                maxb[k] = max(maxb[k], w[k])
        for c in n.get("children", []):
            visit(c, M)

    ident = [[1 if i == j else 0 for j in range(4)] for i in range(4)]
    for root in scene.get("nodes", []):
        visit(root, ident)
    if minb[0] < 1e29:
        dims = [maxb[k] - minb[k] for k in range(3)]
        print(f"  world bounds min=({minb[0]:.2f},{minb[1]:.2f},{minb[2]:.2f}) max=({maxb[0]:.2f},{maxb[1]:.2f},{maxb[2]:.2f})")
        print(f"  dimensions (x,y,z): {dims[0]:.2f} x {dims[1]:.2f} x {dims[2]:.2f}")
    else:
        print("  dimensions: (no POSITION min/max available)")

    # --- node names ---
    nn = [n.get("name", f"node{i}") for i, n in enumerate(nodes)]
    print(f"  nodes: {nn[:20]}{' ...' if len(nn) > 20 else ''}")

    # --- skins / bones ---
    skins = js.get("skins", [])
    for sk in skins:
        joints = sk.get("joints", [])
        jn = [nodes[j].get("name", "?") for j in joints[:30]]
        print(f"  skin '{sk.get('name','?')}': {len(joints)} joints: {jn}{' ...' if len(joints) > 30 else ''}")

    # --- animations ---
    for an in js.get("animations", []):
        chans = an.get("channels", [])
        targets = set()
        paths = set()
        for c in chans:
            t = c.get("target", {})
            if t.get("node") is not None:
                targets.add(nodes[t["node"]].get("name", f"node{t['node']}"))
            paths.add(t.get("path", "?"))
        print(f"  animation '{an.get('name','?')}': {len(chans)} channels, paths={sorted(paths)}, {len(targets)} nodes: {sorted(targets)[:12]}")

    # --- extensions used ---
    extused = js.get("extensionsUsed", [])
    if extused:
        print(f"  extensionsUsed: {extused}")

for p in sys.argv[1:]:
    inspect(p)
    print()
