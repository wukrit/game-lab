"""Pack Baku's static, flat-shaded GLBs into Helm Lab's model directory.

Run python tools/pack_models.py <directory of raw exports>. Only the supplied
models are replaced. No transforms, triangle reordering or lossy quantization.
"""
import hashlib
import json
from pathlib import Path
import struct
import sys

OUTPUT = Path(__file__).resolve().parents[1] / "assets" / "baku"


def pack(path):
    data = path.read_bytes()
    magic, version, size, length, tag = struct.unpack_from("<4sIII4s", data)
    if (magic, version, size, tag) != (b"glTF", 2, len(data), b"JSON"):
        raise ValueError(f"Invalid GLB header in {path}")
    doc = json.loads(data[20:20 + length])
    if set(doc) - {"asset", "scene", "scenes", "nodes", "materials", "meshes", "accessors",
                   "bufferViews", "buffers"}:
        raise ValueError("Expected an untextured static scene")
    src = data[length + 28:]
    views, accessors, buf = [], [], bytearray()

    def read(i):
        a = doc["accessors"][i]
        b = doc["bufferViews"][a["bufferView"]]
        if a.get("byteOffset") or b.get("byteStride") or "sparse" in a:
            raise ValueError("Expected tightly packed accessors")
        start = b.get("byteOffset", 0)
        return a, src[start:start + b["byteLength"]]

    def store(payload, a, count, component, target):
        buf.extend(bytes(-len(buf) % 4))
        accessors.append(dict(a, bufferView=len(views), count=count, componentType=component))
        views.append(dict(buffer=0, byteOffset=len(buf), byteLength=len(payload), target=target))
        buf.extend(payload)
        return len(accessors) - 1

    for mesh in doc["meshes"]:
        for p in mesh["primitives"]:
            if set(p["attributes"]) - {"POSITION", "NORMAL", "COLOR_0"} or p.get("mode", 4) != 4:
                raise ValueError("Expected triangles with optional vertex paint")
            # The loader expands indices before computing flat face normals. Only weld
            # points when their position AND their paint are bit-for-bit identical.
            attrs = {k: read(i) for k, i in p["attributes"].items() if k != "NORMAL"}
            if any(a["type"] != "VEC3" or a["componentType"] != 5126 for a, _ in attrs.values()):
                raise ValueError("Expected RGB and positions as float triples")
            idx, ib = read(p["indices"])
            unique, indices = {}, []
            fmt = {5123: "<H", 5125: "<I", 5121: "<B"}[idx["componentType"]]
            for i, in struct.iter_unpack(fmt, ib):
                key = tuple(v[i*12:i*12+12] for _, v in attrs.values())
                indices.append(unique.setdefault(key, len(unique)))
            p["attributes"] = {
                k: store(b"".join(row[j] for row in unique), a, len(unique), 5126, 34962)
                for j, (k, (a, _)) in enumerate(attrs.items())
            }
            p["indices"] = store(struct.pack(f"<{len(indices)}H", *indices),
                                 {"type": "SCALAR"}, len(indices), 5123, 34963)

    buf.extend(bytes(-len(buf) % 4))
    doc.update(bufferViews=views, accessors=accessors, buffers=[{"byteLength": len(buf)}])
    meta = json.dumps(doc, separators=(",", ":")).encode()
    meta += b" " * (-len(meta) % 4)
    header = struct.pack("<4sIII4s", b"glTF", 2, len(meta) + len(buf) + 28, len(meta), b"JSON")
    return header + meta + struct.pack("<I4s", len(buf), b"BIN\0") + buf


if __name__ == "__main__":
    source = Path(sys.argv[1])
    paths = sorted(source.glob("*.glb"))
    if not paths or source.resolve() == OUTPUT.resolve():
        raise SystemExit("Supply a separate directory with the raw GLB exports")
    packed = {p.name: pack(p) for p in paths}
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for name, payload in packed.items():
        (OUTPUT / name).write_bytes(payload)
    manifest = {
        p.name: {"bytes": p.stat().st_size, "sha256": hashlib.sha256(p.read_bytes()).hexdigest()}
        for p in sorted(OUTPUT.glob("*.glb"))
    }
    (OUTPUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
