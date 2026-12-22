"""Drapes sewn pattern pieces on the body: position based dynamics, in centimeters.

The rest shape of the fabric is the flat pattern, so the pieces pull themselves into
shape as they would when sewn. Only the result matters, not the movement.
"""
import numpy as np

GAP = 0.5         # distance kept between fabric and body
GRAVITY = -50.0     # weak on purpose: the shape is the same, but the solver stretches less
STEP = 1 / 90
ITERATIONS = 12
BENDING = 0.02    # how much of the bending error is corrected per iteration


def colored(pairs, count):
    """Splits constraints into groups that share no vertex, to solve each group at once."""
    used, groups = [0] * count, []
    for k, (a, b) in enumerate(pairs.tolist()):
        free, color = ~(used[a] | used[b]), 0
        color = (free & -free).bit_length() - 1
        used[a] |= 1 << color
        used[b] |= 1 << color
        if color == len(groups):
            groups.append([])
        groups[color].append(k)
    return [np.array(g) for g in groups]


def rest_lengths(mesh):
    """Edges, and pairs of vertices facing each other across an edge, with flat distances."""
    edges, across = {}, []
    for face, flat in zip(mesh.faces.tolist(), mesh.flat):
        for i in range(3):
            j, k = (i + 1) % 3, (i + 2) % 3
            key = (min(face[i], face[j]), max(face[i], face[j]))
            length = np.linalg.norm(flat[i] - flat[j])
            # Position of the third corner relative to the edge, seen from the smaller index.
            first, second = (flat[i], flat[j]) if face[i] < face[j] else (flat[j], flat[i])
            along = (second - first) / length
            d = flat[k] - first
            corner = (face[k], d @ along, abs(d[0] * along[1] - d[1] * along[0]))
            edges.setdefault(key, []).append((length, corner))
    pairs, lengths = [], []
    for key, sides in edges.items():
        pairs.append(key)
        lengths.append(np.mean([s[0] for s in sides]))
        if len(sides) == 2:
            (_, (a, xa, ya)), (_, (b, xb, yb)) = sides
            across.append((a, b, np.hypot(xa - xb, ya + yb)))
    across = np.array(across)
    return np.array(pairs), np.array(lengths), across[:, :2].astype(int), across[:, 2]


def close_pairs(x, reach):
    """Pairs of points closer than reach, found with a sorted grid."""
    cell = np.floor((x - x.min(0)) / reach).astype(np.int64) + 1
    size = cell.max(0) + 2
    key = (cell[:, 0] * size[1] + cell[:, 1]) * size[2] + cell[:, 2]
    order = np.argsort(key)
    ordered = key[order]
    found = []
    for dx, dy, dz in ((a, b, c) for a in (0, 1) for b in (-1, 0, 1) for c in (-1, 0, 1)
                       if (a, b, c) >= (0, 0, 0)):
        other = ordered + (dx * size[1] + dy) * size[2] + dz
        first, last = np.searchsorted(ordered, other), np.searchsorted(ordered, other, "right")
        count = last - first
        a = np.repeat(np.arange(len(x)), count)
        b = np.arange(count.sum()) - np.repeat(np.cumsum(count) - count, count) + np.repeat(first, count)
        if (dx, dy, dz) == (0, 0, 0):
            a, b = a[a < b], b[a < b]
        found.append(np.stack([order[a], order[b]], 1))
    pairs = np.vstack(found)
    return pairs[((x[pairs[:, 0]] - x[pairs[:, 1]]) ** 2).sum(1) < reach ** 2]


def drape(mesh, body, edge, steps=350):
    """Returns the draped positions and the stretch of every edge (1 = as cut)."""
    x = mesh.start.copy()
    n = len(x)
    pairs, lengths, bends, spans = rest_lengths(mesh)
    solve = [(pairs[g, 0], pairs[g, 1], lengths[g], 0.5) for g in colored(pairs, n)]
    bend = [(bends[g, 0], bends[g, 1], spans[g], 0.5 * BENDING) for g in colored(bends, n)]
    waist, waist_y = mesh.waist, x[mesh.waist, 1].copy()
    thickness = 0.75 * edge
    linked = np.unique(np.sort(np.vstack([pairs, bends]), 1) @ [n, 1])
    velocity = np.zeros_like(x)

    def collide(x, before):
        distance, normal = body.distance(x)
        hit = distance < GAP
        depth = (GAP - distance[hit])[:, None]
        x[hit] += normal[hit] * np.minimum(depth, 1.0)
        moved = x[hit] - before[hit]  # friction
        slide = moved - (moved * normal[hit]).sum(1)[:, None] * normal[hit]
        x[hit] -= 0.3 * slide

    for step in range(steps):
        falling = step >= 50  # first pull the seams into shape, then let it hang
        velocity[:, 1] += GRAVITY * STEP * falling
        velocity *= 0.8 if not falling else 0.975
        before = x.copy()
        x += velocity * STEP
        near = close_pairs(x, thickness) if step % 2 == 0 or step < 1 else near
        if step % 2 == 0:
            near = np.sort(near, 1)
            near = near[~np.isin(near @ [n, 1], linked)]
        for iteration in range(ITERATIONS):
            for a, b, rest, strength in bend + solve:
                d = x[b] - x[a]
                size = np.sqrt((d * d).sum(1)).clip(1e-9)
                d *= (strength * (size - rest) / size)[:, None]
                x[a] += d
                x[b] -= d
            if len(near):
                d = x[near[:, 1]] - x[near[:, 0]]
                size = np.sqrt((d * d).sum(1)).clip(1e-6)
                d *= (0.25 * np.minimum(size - thickness, 0) / size)[:, None]
                for k in range(3):
                    x[:, k] += (np.bincount(near[:, 0], d[:, k], n) - np.bincount(near[:, 1], d[:, k], n))
            x[waist, 1] += 0.5 * (waist_y - x[waist, 1])
            if iteration % 4 == 3 or iteration == ITERATIONS - 1:
                collide(x, before)
        velocity = (x - before) / STEP
        speed = np.linalg.norm(velocity, axis=1)[:, None]
        velocity *= np.minimum(1, 300 / speed.clip(1e-9))
    return x, np.linalg.norm(x[pairs[:, 0]] - x[pairs[:, 1]], axis=1) / lengths
