"""Cuts pattern pieces into triangles and sews them into one mesh."""
import math
from collections import defaultdict

import numpy as np

from . import GarmentError


def inside(polygon, points):
    """Which points are inside a closed polygon."""
    a, b = polygon, np.roll(polygon, -1, 0)
    x, y = points[:, 0][:, None], points[:, 1][:, None]
    crosses = (a[:, 1] > y) != (b[:, 1] > y)
    with np.errstate(divide="ignore", invalid="ignore"):
        at = a[:, 0] + (y - a[:, 1]) * (b[:, 0] - a[:, 0]) / (b[:, 1] - a[:, 1])
    return (crosses & (x < at)).sum(1) % 2 == 1


def delaunay(points):
    """Bowyer-Watson. Returns counterclockwise triangles."""
    n = len(points)
    middle, span = points.mean(0), np.ptp(points, axis=0).max() * 50
    p = np.vstack([points, middle + span * np.array([[-1.7, -1], [1.7, -1], [0, 2]])])
    capacity = 4 * n + 16
    tri, circle = np.zeros((capacity, 3), int), np.zeros((capacity, 3))
    circle[:, 2] = -1  # squared radius, negative for unused slots
    free, used = list(range(capacity - 1, -1, -1)), 0

    def add(a, b, c):
        nonlocal used
        (ax, ay), (bx, by), (cx, cy) = p[a], p[b], p[c]
        bx, by, cx, cy = bx - ax, by - ay, cx - ax, cy - ay
        d = 2 * (bx * cy - by * cx)
        if d <= 0:
            raise GarmentError("could not cut a pattern piece into triangles, try another edge length")
        ux = (cy * (bx * bx + by * by) - by * (cx * cx + cy * cy)) / d
        uy = (bx * (cx * cx + cy * cy) - cx * (bx * bx + by * by)) / d
        slot = free.pop()
        used = max(used, slot + 1)
        tri[slot] = a, b, c
        circle[slot] = ax + ux, ay + uy, ux * ux + uy * uy

    add(n, n + 1, n + 2)
    for i in range(n):
        x, y = p[i]
        c = circle[:used]
        bad = np.nonzero((c[:, 0] - x) ** 2 + (c[:, 1] - y) ** 2 < c[:, 2])[0]
        edges = {}
        for t in bad:
            a, b, d = tri[t].tolist()
            for e in ((a, b), (b, d), (d, a)):
                if e[::-1] in edges:
                    del edges[e[::-1]]
                else:
                    edges[e] = True
            circle[t, 2] = -1
            free.append(t)
        for a, b in edges:
            add(a, b, i)
    result = tri[:used][circle[:used, 2] >= 0]
    return result[(result < n).all(1)]


def cut(outline, edge, random):
    """Triangles covering an outline whose points are kept as they are, in order, first."""
    n = len(outline)
    low, high = outline.min(0), outline.max(0)
    row = edge * math.sqrt(3) / 2
    grid = np.array([(x + (j % 2) * edge / 2, y)
                     for j, y in enumerate(np.arange(low[1] + row / 2, high[1], row))
                     for x in np.arange(low[0], high[0], edge)])
    grid += random.uniform(-0.08, 0.08, grid.shape) * edge
    grid = grid[inside(outline, grid)]
    a, d = outline, np.roll(outline, -1, 0) - outline
    keep = np.ones(len(grid), bool)
    for start, along in zip(a, d):
        t = np.clip(((grid - start) @ along) / (along @ along), 0, 1)
        keep &= np.linalg.norm(grid - start - t[:, None] * along, axis=1) > 0.55 * edge
    points = np.vstack([outline, grid[keep]])
    for last in (False, True):
        faces = delaunay(points)
        faces = faces[inside(outline, points[faces].mean(1))]
        if not last:  # even out the triangles
            pairs = np.vstack([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
            pairs = np.vstack([pairs, pairs[:, ::-1]])
            for _ in range(4):
                total = np.stack([np.bincount(pairs[:, 0], points[pairs[:, 1], k], len(points))
                                  for k in (0, 1)], 1)
                count = np.bincount(pairs[:, 0], minlength=len(points)).clip(1)[:, None]
                points[n:] = (total / count)[n:]
    present = {tuple(e) for f in faces.tolist() for e in ((f[0], f[1]), (f[1], f[2]), (f[2], f[0]))}
    if any((i, (i + 1) % n) not in present for i in range(n)):
        raise GarmentError("could not cut a pattern piece into triangles, try a smaller edge length")
    return points, faces


class SewnMesh:
    """faces index the sewn vertices; flat holds the 2D shape of each triangle."""

    def __init__(self, pieces, edge):
        random = np.random.default_rng(0)
        longest = defaultdict(float)
        for piece in pieces:
            for e in piece.edges:
                longest[e.name] = max(longest[e.name], e.length)
        flat, faces, start, groups = [], [], [], defaultdict(list)
        offset = 0
        for piece in pieces:
            outline, spans = [], []
            for e in piece.edges:
                points = e.sample(max(2, round(longest[e.name] / edge)))
                spans.append((e, len(outline), len(points)))
                outline.extend(points[:-1])
            points, triangles = cut(np.array(outline), edge, random)
            for e, first, count in spans:
                ids = offset + (first + np.arange(count)) % len(outline)
                groups[e.name].append(ids[::-1] if e.backwards else ids)
            flat.append(points)
            faces.append(triangles + offset)
            start.append(piece.place(points))
            offset += len(points)
        flat, faces, start = np.vstack(flat), np.vstack(faces), np.vstack(start)

        # Sew: vertices that share a place on a seam become one vertex.
        parent = np.arange(offset)

        def root(i):
            while parent[i] != i:
                parent[i] = parent[parent[i]]
                i = parent[i]
            return i

        self.seams = {}
        for name, sides in groups.items():
            if len(sides) == 2:
                gap = longest[name] - min(e.length for p in pieces for e in p.edges if e.name == name)
                self.seams[name] = (longest[name], gap)
                for a, b in zip(*sides):
                    parent[root(a)] = root(b)
            elif len(sides) > 2:
                raise AssertionError(f"{len(sides)} edges are named {name}")
        roots, index = np.unique([root(i) for i in range(offset)], return_inverse=True)
        count = np.bincount(index)
        self.start = np.stack([np.bincount(index, start[:, k]) / count for k in range(3)], 1)
        self.faces = index[faces]
        self.flat = flat[faces]
        ways = np.vstack([self.faces[:, [0, 1]], self.faces[:, [1, 2]], self.faces[:, [2, 0]]])
        if len(np.unique(ways, axis=0)) != len(ways):
            raise AssertionError("two pieces are sewn together inside out")
        self.waist = np.unique(np.concatenate(
            [index[ids] for name, sides in groups.items() if name.startswith("waist") for ids in sides]))
