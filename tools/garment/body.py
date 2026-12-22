"""Reads a character from a .glb file in its rest pose, and measures it. Centimeters."""
import json
import struct

import numpy as np

from . import GarmentError

ARMS = ("arm", "hand", "shoulder", "finger", "thumb")
TYPES = {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
WIDTH = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def load(path, arms=False):
    """Vertices and triangles of the skinned meshes, without the arms unless asked for."""
    data = path.read_bytes()
    if data[:4] != b"glTF":
        raise GarmentError(f"{path} is not a .glb file")
    size = struct.unpack("<I", data[12:16])[0]
    doc, binary = json.loads(data[20:20 + size]), data[28 + size:]

    def read(number):
        a = doc["accessors"][number]
        view, kind, width = doc["bufferViews"][a["bufferView"]], TYPES[a["componentType"]], WIDTH[a["type"]]
        packed = np.dtype(kind).itemsize * width
        return np.ndarray((a["count"], width), kind, binary,
                          view.get("byteOffset", 0) + a.get("byteOffset", 0),
                          (view.get("byteStride", packed), np.dtype(kind).itemsize))

    nodes = doc["nodes"]
    parent = {c: i for i, n in enumerate(nodes) for c in n.get("children", [])}

    def matrix(i):
        n, m = nodes[i], np.eye(4)
        if "matrix" in n:
            m = np.array(n["matrix"], float).reshape(4, 4).T
        else:
            x, y, z, w = n.get("rotation", (0, 0, 0, 1))
            m[:3, :3] = np.array([[1 - 2 * (y*y + z*z), 2 * (x*y - z*w), 2 * (x*z + y*w)],
                                  [2 * (x*y + z*w), 1 - 2 * (x*x + z*z), 2 * (y*z - x*w)],
                                  [2 * (x*z - y*w), 2 * (y*z + x*w), 1 - 2 * (x*x + y*y)]]) \
                * n.get("scale", (1, 1, 1))
            m[:3, 3] = n.get("translation", (0, 0, 0))
        return matrix(parent[i]) @ m if i in parent else m

    vertices, faces, offset, knees = [], [], 0, []
    for node in nodes:
        if "mesh" not in node or "skin" not in node:
            continue
        skin = doc["skins"][node["skin"]]
        inverse = read(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
        joints = np.array([matrix(j) @ inverse[k] for k, j in enumerate(skin["joints"])])
        names = [nodes[j].get("name", "").lower() for j in skin["joints"]]
        is_arm = np.array([any(word in name for word in ARMS) for name in names])
        knees += [matrix(j)[1, 3] for j, name in zip(skin["joints"], names)
                  if name.endswith(("leftleg", "rightleg"))]
        for primitive in doc["meshes"][node["mesh"]]["primitives"]:
            at = primitive["attributes"]
            position, weight, joint = read(at["POSITION"]), read(at["WEIGHTS_0"]), read(at["JOINTS_0"])
            if weight.dtype.kind == "u":
                weight = weight / np.iinfo(weight.dtype).max
            homogeneous = np.c_[position, np.ones(len(position))]
            skinned = np.einsum("nk,nkab,nb->na", weight, joints[joint], homogeneous)[:, :3]
            index = read(primitive["indices"]).reshape(-1, 3).astype(int)
            arm = is_arm[joint[np.arange(len(joint)), weight.argmax(1)]]
            vertices.append(skinned * 100)
            faces.append((index if arms else index[~arm[index].any(1)]) + offset)
            offset += len(position)
    if not vertices:
        raise GarmentError(f"{path} contains no skinned mesh")
    return np.vstack(vertices), np.vstack(faces), (np.mean(knees) * 100 if knees else None)


def closest_distance(p, a, b, c):
    """Distances from points p to one triangle."""
    result = np.full(len(p), np.inf)
    for u, v in ((a, b), (b, c), (c, a)):
        d = v - u
        t = np.clip((p - u) @ d / max(d @ d, 1e-12), 0, 1)
        result = np.minimum(result, np.linalg.norm(p - u - t[:, None] * d, axis=1))
    n = np.cross(b - a, c - a)
    size = np.linalg.norm(n)
    if size > 1e-9:
        n = n / size
        over = np.ones(len(p), bool)
        for u, v in ((a, b), (b, c), (c, a)):
            over &= (p - u) @ np.cross(n, v - u) >= 0
        result[over] = np.minimum(result[over], np.abs((p[over] - a) @ n))
    return result


class Body:
    CELL = 0.7   # size of the cells of the distance field
    BAND = 2.2   # distances are exact up to here

    def __init__(self, path, top):
        """Keeps the part of the body below `top`."""
        self.vertices, self.faces, knee = load(path)
        self.triangles = self.vertices[self.faces]
        self.knee = knee if knee is not None else top * 0.5
        self._build_field(top)

    def _slice(self, height):
        """Points where the surface crosses a height."""
        t, found = self.triangles, []
        for i, j in ((0, 1), (1, 2), (2, 0)):
            p, q = t[:, i], t[:, j]
            m = (p[:, 1] - height) * (q[:, 1] - height) < 0
            k = (height - p[m, 1]) / (q[m, 1] - p[m, 1])
            found.append((p[m] + k[:, None] * (q[m] - p[m]))[:, [0, 2]])
        found = np.vstack(found)
        if len(found) < 3:
            raise GarmentError(f"the character has no body at a height of {height:.0f} cm")
        return found

    def center(self, height):
        s = self._slice(height)
        return (s.min(0) + s.max(0)) / 2

    def aspect(self, height):
        """Width divided by depth."""
        width, depth = np.ptp(self._slice(height), axis=0)
        return width / depth

    def leg_center(self, heights):
        """x and z of the middle of the left leg (+x)."""
        levels = np.linspace(max(heights.min(), 3), heights.max(), 24)
        middle = []
        for level in levels:
            s = self._slice(level)
            s = s[s[:, 0] > 0]
            middle.append((s.min(0) + s.max(0)) / 2)
        middle = np.array(middle)
        return np.interp(heights, levels, middle[:, 0]), np.interp(heights, levels, middle[:, 1])

    def _build_field(self, top):
        """Signed distance to the outside of the body, on a grid.

        Characters are often made of overlapping parts, so what is inside is found by filling
        the grid from the outside, not from the triangle normals.
        """
        h, band = self.CELL, self.BAND
        t = self.triangles[self.triangles[:, :, 1].min(1) < top + band]
        self.origin = np.r_[t.min((0, 1))] - 4 * h
        self.shape = np.ceil((np.minimum(t.max((0, 1)), [1e9, top, 1e9]) + 4 * h - self.origin) / h).astype(int) + 1
        distance = np.full(self.shape, band)
        for tri in t:
            low = np.maximum(np.floor((tri.min(0) - band - self.origin) / h).astype(int), 0)
            high = np.minimum(np.ceil((tri.max(0) + band - self.origin) / h).astype(int) + 1, self.shape)
            if (high <= low).any():
                continue
            box = tuple(slice(a, b) for a, b in zip(low, high))
            grid = np.stack(np.meshgrid(*(np.arange(a, b) for a, b in zip(low, high)), indexing="ij"), -1)
            d = closest_distance(grid.reshape(-1, 3) * h + self.origin, *tri).reshape(grid.shape[:3])
            np.minimum(distance[box], d, out=distance[box])

        open_ = distance > 0.6 * h
        out = np.zeros_like(open_)
        out[0], out[-1], out[:, :, 0], out[:, :, -1] = open_[0], open_[-1], open_[:, :, 0], open_[:, :, -1]
        before = -1
        while out.sum() != before:
            before = out.sum()
            for _ in range(8):
                for axis in range(3):
                    s = np.moveaxis(out, axis, 0)
                    grown = s.copy()
                    grown[1:] |= s[:-1]
                    grown[:-1] |= s[1:]
                    s[...] = grown
                    out &= open_
        def spread(field):
            """The value expected in each cell from its highest neighbor."""
            result = np.full(self.shape, -np.inf)
            for axis in range(3):
                r, f = np.moveaxis(result, axis, 0), np.moveaxis(field, axis, 0)
                r[1:] = np.maximum(r[1:], f[:-1] - h)
                r[:-1] = np.maximum(r[:-1], f[1:] - h)
            return result

        # Cells touching the outside are very close to the surface, on either side of it.
        field = np.where(out, distance, -np.inf)
        expected = spread(field)
        shell = ~out & np.isfinite(expected)
        field[shell] = np.where(expected > 0, distance, -distance)[shell]
        # Further inside, only the direction to the outside matters.
        known = out | shell
        for _ in range(int(12 / h)):
            field = np.where(known, field, np.maximum(field, spread(field)))
        self.field = field.clip(-30)

    def distance(self, p):
        """Signed distance and outward direction at points p. Far away, the distance is BAND."""
        g = (p - self.origin) / self.CELL
        out = ((g < 0) | (g > self.shape - 1.001)).any(1)
        g = np.clip(g, 0, self.shape - 1.001)
        i = g.astype(int)
        t = g - i
        x, y, z = i.T
        f = self.field
        c = np.array([[[f[x + a, y + b, z + k] for k in (0, 1)] for b in (0, 1)] for a in (0, 1)])
        u, v, w = t.T
        cz = c[:, :, 0] * (1 - w) + c[:, :, 1] * w
        cy = cz[:, 0] * (1 - v) + cz[:, 1] * v
        value = cy[0] * (1 - u) + cy[1] * u
        gy = (cz[0, 1] - cz[0, 0]) * (1 - u) + (cz[1, 1] - cz[1, 0]) * u
        dz = c[:, :, 1] - c[:, :, 0]
        dz = dz[:, 0] * (1 - v) + dz[:, 1] * v
        normal = np.stack([cy[1] - cy[0], gy, dz[0] * (1 - u) + dz[1] * u], 1)
        normal /= np.linalg.norm(normal, axis=1).clip(1e-9)[:, None]
        value[out] = self.BAND
        return value, normal
