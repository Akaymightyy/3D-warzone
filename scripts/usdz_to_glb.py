#!/usr/bin/env python3
"""USDZ -> GLB conversion for 3D Warzone Phase 4 (warehouse + robot).

Reads UsdPreviewSurface materials, polygon meshes (subdivisionScheme=none
verified), primvars:st0 UVs, extracts textures from the USDZ zip, and writes
a GLB via trimesh. Produces a second, decimated variant with
fast-simplification (quadric) for browser budgets.

The original .usdz files are NOT touched. Output goes to
assets-src/uploads-2026-12/converted/ — never served by the game until
the user approves integration.
"""
import sys, os, zipfile, io
import numpy as np
from pxr import Usd, UsdGeom, UsdShade, Gf
import trimesh

OUT = 'assets-src/uploads-2026-12/converted'

def fetch_zip(path):
    z = zipfile.ZipFile(path)
    cache = {}
    def loader(rel):
        # USD asset paths are like ./0/foo.jpg — match by basename
        key = os.path.basename(rel)
        if key in cache:
            return cache[key]
        img = None
        for n in z.namelist():
            if os.path.basename(n) == key:
                img = z.read(n)
                break
        cache[key] = img
        return img
    return loader

def read_material(stage, mesh_prim, loader):
    """Return a trimesh PBRMaterial approximation of the bound UsdPreviewSurface."""
    try:
        bound = UsdShade.MaterialBindingAPI(mesh_prim).ComputeBoundMaterial()
    except Exception:
        return None
    if not bound:
        return None
    mat = bound[0]
    out = mat.GetOutput('surface')
    conns = out.GetAttr().GetConnections()
    if not conns:
        return None
    sh = UsdShade.Shader(stage.GetPrimAtPath(conns[0].GetPrimPath()))
    def inp(name):
        i = sh.GetInput(name)
        if i is None:
            return None, []
        return i.Get(), i.GetAttr().GetConnections()
    def tex_from(conn, base_default=(0.7, 0.7, 0.7, 1.0)):
        if not conn:
            return None
        tp = UsdShade.Shader(stage.GetPrimAtPath(conn[0].GetPrimPath()))
        if tp.GetIdAttr().Get() != 'UsdUVTexture':
            return None
        f = tp.GetInput('file').Get()
        if not f:
            return None
        raw = loader(str(f))
        if not raw:
            return None
        try:
            from PIL import Image as _I
            im = _I.open(io.BytesIO(raw)).convert('RGB')
        except Exception:
            return None
        return im
    base, bc_conn = inp('diffuseColor')
    rgb = tex_from(bc_conn)
    if rgb is None:
        from PIL import Image as _I
        try:
            c = base
            rgb = _I.new('RGB', (4, 4), tuple(int(255 * min(1, max(0, c[i]))) for i in range(3)))
        except Exception:
            rgb = _I.new('RGB', (4, 4), (150, 150, 150))
    m = trimesh.visual.material.PBRMaterial(
        name=str(mat.GetPath()).rsplit('/', 1)[-1],
        baseColorTexture=rgb,
        baseColorFactor=[255, 255, 255, 255],
        metallicFactor=0.0,
        roughnessFactor=0.85,
    )
    return m

def convert(usdz, out_glb, simplify_ratio=None):
    loader = fetch_zip(usdz)
    stage = Usd.Stage.Open(usdz)
    mps = UsdGeom.GetStageMetersPerUnit(stage)
    cache = UsdGeom.XformCache(Usd.TimeCode.Default())
    meshes_out, total_tris, no_uv = [], 0, 0
    for prim in stage.Traverse():
        if not prim.IsA(UsdGeom.Mesh):
            continue
        gm = UsdGeom.Mesh(prim)
        pts = np.array(gm.GetPointsAttr().Get(), dtype=np.float64) if gm.GetPointsAttr().Get() else None
        fvi = gm.GetFaceVertexIndicesAttr().Get()
        fvc = gm.GetFaceVertexCountsAttr().Get()
        if pts is None or not fvc:
            continue
        # triangulate fan (USD polygons are convex-authored from Blender)
        faces, k = [], 0
        for c in fvc:
            for i in range(1, c - 1):
                faces.append([fvi[k], fvi[k + i], fvi[k + i + 1]])
            k += c
        faces = np.array(faces, dtype=np.int64)
        # st0 UVs (faceVarying or vertex)
        uvs = None
        st = prim.GetAttribute('primvars:st0')
        if st and st.HasValue():
            v = np.array(st.Get(), dtype=np.float64).reshape(-1, 2)
            interp = st.GetMetadata('interpolation')
            if interp == 'faceVarying' and len(v) == len(fvi):
                uvs = v[faces.reshape(-1)].reshape(-1, 3, 2)
            elif len(v) == len(pts):
                uvs = v
        # local -> world (cm) -> metres
        mw = cache.GetLocalToWorldTransform(prim)
        P = np.array([[mw[i][j] for j in range(3)] for i in range(3)], dtype=np.float64)
        T = np.array([mw[3][0] * mps, mw[3][1] * mps, mw[3][2] * mps])
        pts = pts * mps
        pts = pts @ P.T + T
        mesh = trimesh.Trimesh(vertices=pts, faces=faces, process=False)
        mat = read_material(stage, prim, loader)
        if uvs is not None and mat is not None:
            try:
                from PIL import Image
                tw, th = mat.baseColorTexture.size
                uvf = uvs.reshape(-1, 2) * [tw, th]
                uvf[:, 1] = th - uvf[:, 1]      # USD st origin bottom-left, images top-left
                mesh.visual = trimesh.visual.TextureVisuals(
                    uv=uvf, image=mat.baseColorTexture, material=mat)
            except Exception:
                pass
        elif mat is not None:
            mesh.visual = trimesh.visual.TextureVisuals(material=mat)
            no_uv += 1
        if simplify_ratio:
            try:
                import fast_simplification
                v2, f2 = fast_simplification.simplify(
                    mesh.vertices.astype(np.float32), mesh.faces.astype(np.int64),
                    target_reduction=1.0 - simplify_ratio)
                # UVs cannot survive decimation (face-varying data): fall back
                # to the texture's AVERAGE colour as a flat albedo — honest
                # approximation, right shape, right palette
                avg = None
                try:
                    import numpy as _np
                    avg = tuple(int(c) for c in _np.asarray(mat.baseColorTexture).reshape(-1, 3).mean(axis=0))
                except Exception:
                    avg = (128, 128, 128)
                solid = trimesh.visual.material.PBRMaterial(
                    name=mat.name + '_low',
                    baseColorFactor=[avg[0], avg[1], avg[2], 255],
                    metallicFactor=0.0, roughnessFactor=0.9)
                mesh = trimesh.Trimesh(vertices=v2, faces=f2, process=False)
                mesh.visual = trimesh.visual.TextureVisuals(material=solid)
            except Exception as e:
                print(f'  simplify failed on {prim.GetName()}: {e}')
        total_tris += len(mesh.faces)
        meshes_out.append((prim.GetName(), mesh))
    scene = trimesh.Scene()
    for name, m in meshes_out:
        scene.add_geometry(m, node_name=name)
    os.makedirs(os.path.dirname(out_glb), exist_ok=True)
    scene.export(out_glb)
    mb = os.path.getsize(out_glb) / 1048576
    print(f'{os.path.basename(out_glb)}: {len(meshes_out)} meshes, {total_tris} tris, {mb:.1f} MB, untextured meshes: {no_uv}')
    return total_tris, mb

if __name__ == '__main__':
    src = sys.argv[1]
    tag = sys.argv[2]
    convert(src, f'{OUT}/{tag}.glb')
    convert(src, f'{OUT}/{tag}_decimated.glb', simplify_ratio=0.08)   # ~12x reduction
