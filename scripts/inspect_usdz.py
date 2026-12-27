#!/usr/bin/env python3
"""Inspect USDZ assets for 3D Warzone Phase 4 — geometry, materials, scale,
animations, licence-relevant metadata. No game files are modified."""
import sys, zipfile, json
from pxr import Usd, UsdGeom, UsdSkel, UsdShade, Gf, Sdf

def inspect(path):
    print(f"\n=== {path} ===")
    try:
        z = zipfile.ZipFile(path)
        names = z.namelist()
        print(f"zip entries: {len(names)}")
        tex = [n for n in names if n.lower().endswith(('.png', '.jpg', '.jpeg', '.ktx', '.webp'))]
        for n in names:
            info = z.getinfo(n)
            if n.lower().endswith(('.png', '.jpg', '.jpeg')):
                print(f"  texture {n}  {info.file_size/1024:.0f} KB")
            elif not n.lower().endswith(('.png', '.jpg', '.jpeg', '.usd', '.usdc')):
                print(f"  other   {n}  {info.file_size/1024:.0f} KB")
    except Exception as e:
        print(f"  zip read failed: {e}")
    stage = Usd.Stage.Open(path)
    if not stage:
        print("  stage open FAILED")
        return
    world = stage.GetDefaultPrim()
    print(f"default prim: {world.GetPath()} ({world.GetTypeName()})")
    # up axis + units
    meta = stage.GetMetadata('upAxis')
    mps = UsdGeom.GetStageMetersPerUnit(stage)
    print(f"upAxis={meta} metersPerUnit={mps}")
    meshes, tris, mats, skels = [], 0, set(), []
    for prim in stage.Traverse():
        if prim.IsA(UsdGeom.Mesh):
            m = UsdGeom.Mesh(prim)
            counts = m.GetFaceVertexCountsAttr().Get()
            ntri = sum((c - 2) for c in (counts or []))
            extent = m.GetExtentAttr().Get()
            size = None
            if extent:
                lo, hi = Gf.Vec3f(*extent[0]), Gf.Vec3f(*extent[1])
                size = [round(hi[i] - lo[i], 2) for i in range(3)]
            has_uv = bool(prim.GetAttribute('primvars:st') or prim.GetAttribute('primvars:UVW'))
            meshes.append((str(prim.GetPath()), ntri, size, has_uv))
            tris += ntri
        elif prim.IsA(UsdShade.Material):
            mats.add(str(prim.GetPath()))
        elif prim.IsA(UsdSkel.Skeleton):
            skels.append(str(prim.GetPath()))
    print(f"meshes: {len(meshes)}  total triangles: {tris}")
    big = sorted(meshes, key=lambda x: -x[1])[:8]
    for p, n, size, uv in big:
        print(f"  {n:>7} tris  size={size} uv={uv}  {p.rsplit('/',1)[-1]}")
    no_uv = [m for m in meshes if not m[3]]
    print(f"meshes WITHOUT uv: {len(no_uv)}/{len(meshes)}")
    print(f"materials: {len(mats)}  skeletons: {skels or 'none'}")
    # UV attribution debug: list the real attributes of the biggest mesh
    if meshes:
        biggest = UsdGeom.Mesh(stage.GetPrimAtPath(meshes[0][0]))
        attrs = [a.GetName() for a in biggest.GetPrim().GetAttributes() if a.HasValue()]
        print(f"biggest mesh attrs: {attrs[:14]}")
    # whole-scene bounds in metres
    bboxcache = UsdGeom.BBoxCache(Usd.TimeCode.Default(), [UsdGeom.Tokens.default_])
    b = bboxcache.ComputeWorldBound(stage.GetPseudoRoot())
    rng = b.GetRange()
    lo, hi = rng.GetMin(), rng.GetMax()
    dims = [round((hi[i] - lo[i]) * mps, 1) for i in range(3)]
    print(f"scene bounds (metres): {dims}  centre={[round((lo[i]+hi[i])/2*mps,1) for i in range(3)]}")

if __name__ == '__main__':
    for p in sys.argv[1:]:
        inspect(p)
