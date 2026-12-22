"""Drafts flat pattern pieces from tailoring measurements, in centimeters.

A piece is a closed outline made of named edges. Two edges with the same name are sewn
together. Each piece also knows roughly where it goes around the body (`place`), which is
only the starting point of the draping simulation.
"""
import math

import numpy as np

from . import GarmentError

THIGH_DROP = 8.0  # the thigh is measured this far below the crotch


class Edge:
    """points runs along the outline; backwards tells that the seam is numbered the other way."""

    def __init__(self, name, points, backwards=False):
        self.name, self.backwards = name, backwards
        self.points = np.asarray(points, float)

    @property
    def length(self):
        return np.linalg.norm(np.diff(self.points, axis=0), axis=1).sum()

    def sample(self, count):
        """count + 1 points at equal distances along the edge."""
        at = np.r_[0, np.cumsum(np.linalg.norm(np.diff(self.points, axis=0), axis=1))]
        t = np.linspace(0, at[-1], count + 1)
        return np.c_[np.interp(t, at, self.points[:, 0]), np.interp(t, at, self.points[:, 1])]


class Piece:
    def __init__(self, name, edges, place):
        self.name, self.edges, self.place = name, edges, place

    def mirrored(self, name, rename):
        """The same piece for the other side of the body."""
        edges = [Edge(rename(e.name), e.points[::-1] * [-1, 1], not e.backwards)
                 for e in reversed(self.edges)]
        return Piece(name, edges, lambda p: self.place(p * [-1, 1]) * [-1, 1, 1])


def bezier(p0, p1, p2, p3, steps=40):
    t = np.linspace(0, 1, steps + 1)[:, None]
    p0, p1, p2, p3 = (np.asarray(p, float) for p in (p0, p1, p2, p3))
    return (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3 * p3


def smooth(points):
    """Smooth curve through points sorted by decreasing y, without overshooting (PCHIP)."""
    p = np.asarray(points, float)[::-1]
    y, x = p[:, 1], p[:, 0]
    h, d = np.diff(y), np.diff(x) / np.diff(y)
    m = np.r_[d[0], [0 if a * b <= 0 else 2 * a * b / (a + b) for a, b in zip(d, d[1:])], d[-1]]
    out = []
    for i in range(len(h)):
        t = np.linspace(0, 1, 25)[:-1]
        out.append(np.c_[(2*t**3 - 3*t**2 + 1) * x[i] + (t**3 - 2*t**2 + t) * h[i] * m[i]
                         + (3*t**2 - 2*t**3) * x[i + 1] + (t**3 - t**2) * h[i] * m[i + 1],
                         y[i] + t * h[i]])
    return np.vstack(out + [p[-1:]])[::-1]


# Skirt ---------------------------------------------------------------------------------------

def sector(name, top, bottom, length, edges, place):
    """Half of a cone, cut flat: `top` and `bottom` are the lengths of its curved edges.

    edges names the top, bottom, right (+x) and left edges. place(s, f) gets the distance
    from the top edge and the position across, from -0.5 (left) to 0.5 (right).
    """
    angle = (bottom - top) / length
    if abs(angle) >= math.pi:
        raise GarmentError("too much flare: a hem that wide needs a longer skirt")
    straight = abs(angle) < 1e-6
    radius = None if straight else top / angle

    def flat(s, f):
        s, f = np.broadcast_arrays(np.asarray(s, float), np.asarray(f, float))
        if straight:
            return np.stack([f * top, -s], -1)
        return np.stack([(radius + s) * np.sin(f * angle),
                         radius - (radius + s) * np.cos(f * angle)], -1)

    def unflat(p):
        if straight:
            return place(-p[:, 1], p[:, 0] / top)
        sign = math.copysign(1, angle)
        x, y = p[:, 0] * sign, (radius - p[:, 1]) * sign
        return place(sign * np.hypot(x, y) - radius, np.arctan2(x, y) / angle)

    across, down = np.linspace(-0.5, 0.5, 200), np.linspace(0, length, 50)
    return Piece(name, [
        Edge(edges[0], flat(0, across[::-1]), True),
        Edge(edges[3], flat(down, -0.5)),
        Edge(edges[1], flat(length, across)),
        Edge(edges[2], flat(down[::-1], 0.5), True),
    ], unflat)


def draft_skirt(size, body):
    """Front and back panels. With a hip size, a yoke is added from waist to hip."""
    waist, hem, length = size["waist"], size["hem"], size["length"]
    parts = [("", waist, hem, length)]
    if size["hip"] is not None:
        if size["hip_depth"] >= length:
            raise GarmentError("the skirt must be longer than hip_depth when hip is given")
        parts = [("yoke", waist, size["hip"], size["hip_depth"]),
                 ("panel", size["hip"], hem, length - size["hip_depth"])]
    center_z, aspect = body.center(size["waist_height"])[1], body.aspect(size["waist_height"])
    difference = waist / (2 * math.pi) * (aspect - 1) / (aspect + 1)

    pieces, top_height = [], size["waist_height"]
    for number, (part, top, bottom, long) in enumerate(parts):
        out = (bottom - top) / (2 * math.pi * long)  # how much the cone opens per centimeter
        if abs(out) >= 1:
            raise GarmentError("too much flare: a hem that wide needs a longer skirt")
        drop = math.sqrt(1 - out ** 2)

        def place(s, f, turn, top=top, out=out, drop=drop, height=top_height):
            r, angle = top / (2 * math.pi) + s * out, f * math.pi + turn
            return np.stack([(r + difference) * np.sin(angle), height - s * drop,
                             center_z + (r - difference) * np.cos(angle)], -1)

        for side, turn in (("front", 0), ("back", math.pi)):
            above = "waist_" + side if number == 0 else "yoke_" + side
            below = "hem_" + side if number == len(parts) - 1 else "yoke_" + side
            left, right = ("side_right", "side_left") if side == "front" else ("side_left", "side_right")
            names = (above, below, f"{part}_{right}".strip("_"), f"{part}_{left}".strip("_"))
            pieces.append(sector(f"{side} {part}".strip(), top / 2, bottom / 2, long, names,
                                 lambda s, f, turn=turn, place=place: place(s, f, turn)))
        top_height -= long * drop
    if top_height < 0:
        raise GarmentError("the garment goes through the floor, make it shorter")
    return pieces


# Trousers ------------------------------------------------------------------------------------

def draft_trousers(size, body):
    """Front and back pieces for each leg, drafted around the crease line (x = 0).

    y = 0 is the crotch line, +y up. The back is wider than the front, with a longer crotch
    curve and a raised, slanted center seam, to make room for the seat.
    """
    rise, inseam, hip = size["rise"], size["inseam"], size["hip"]
    top, hip_y = size["waist_height"], rise - size["hip_depth"]
    crotch = top - rise
    bottom = crotch - inseam
    knee_y = body.knee - crotch
    if not 0 < size["hip_depth"] < rise - 4:
        raise GarmentError("hip_depth must be between 0 and rise - 4")
    if inseam <= THIGH_DROP:
        raise GarmentError(f"inseam must be more than {THIGH_DROP:g}")
    if bottom < 0:
        raise GarmentError("rise + inseam is more than the waist height: the legs reach the floor")
    long_leg = -inseam < knee_y - 5 and knee_y < -THIGH_DROP - 5

    def leg_piece(back):
        sign = 1 if back else -1
        hip_width = hip / 4 + sign * 1.0
        waist_width = size["waist"] / 4 + sign * 0.5
        extension = hip * (0.095 if back else 0.045)
        half = (hip_width + extension) / 2          # half width at the crotch line
        center = half - extension                   # x of the center seam at hip level
        taken = hip_width - waist_width             # split between center and side seams
        slant = (0.6 if back else 0.3) * taken + (1.0 if back else 0.0)
        raised = 2.5 if back else 0.0
        # Half widths. The back is wider, most of all near the crotch.
        legs = [(size["thigh"] / 4 + sign * 1.2, -THIGH_DROP)]
        if long_leg:
            legs.append((size["knee"] / 4 + sign * 0.5, knee_y))
        legs.append((size["hem"] / 4 + sign * 0.5, -inseam))
        if half <= legs[0][0] - 3:
            raise GarmentError("the thigh is too wide for this hip size")

        waist_center = np.array([center - slant, rise + raised])
        # The side seam ends where the slanted waist line has the right length.
        side_x = waist_center[0] - math.sqrt(waist_width ** 2 - raised ** 2)
        side = smooth([(side_x, rise), (center - hip_width, hip_y), (-half, 0)]
                      + [(-x, y) for x, y in legs])
        curve_from = np.array([center, min(hip_y, max(extension * 1.1, 5.0))])

        def inner(drop):
            """Inner leg seam, from a crotch point lowered by drop."""
            return smooth([(half, -drop)] + legs)

        return (side, inner, curve_from, waist_center, half, extension)

    front, rear = leg_piece(False), leg_piece(True)

    def length(points):
        return np.linalg.norm(np.diff(points, axis=0), axis=1).sum()

    # Lower the back crotch point until both inner leg seams have the same length.
    target, low, high = length(front[1](0)), 0.0, THIGH_DROP - 1
    for _ in range(40):
        middle = (low + high) / 2
        low, high = (middle, high) if length(rear[1](middle)) > target else (low, middle)
    drops = {False: 0.0, True: low}

    center_x = lambda y: body.leg_center(y)
    radius = lambda y: np.interp(y, *zip(*sorted(
        [(-inseam, size["hem"])] + ([(knee_y, size["knee"])] if long_leg else [])
        + [(-THIGH_DROP, size["thigh"])]))) / (2 * math.pi)
    seat_z = body.center(top - size["hip_depth"])[1]
    seat_ratio = body.aspect(top)

    def make(back):
        side, inner_at, curve_from, waist_center, half, extension = rear if back else front
        drop, sign = drops[back], -1 if back else 1
        inner = inner_at(drop)
        tip = inner[0]
        curve = bezier(curve_from, curve_from - [0, 0.62 * (curve_from[1] - tip[1])],
                       tip + [-0.62 * extension, 0.0], tip)
        center_seam = np.vstack([[waist_center], curve]) if curve_from[1] < waist_center[1] else curve
        word = "back" if back else "front"

        def place(p):
            """Starting position: an ellipse around the seat, then a circle around each leg."""
            x, y = p[:, 0], p[:, 1]
            inside = np.vstack([center_seam, inner[1:]])
            right = np.interp(-y, -inside[:, 1], inside[:, 0])
            left = np.interp(-y, -side[:, 1], side[:, 0])
            f = np.clip((right - x) / (right - left), 0, 1)  # 0 at the inner edge, 1 at the side
            around = np.interp(y, [0, hip_y, rise], [hip, hip, size["waist"]]) / (2 * math.pi)
            wide, deep = around * 2 * seat_ratio / (1 + seat_ratio), around * 2 / (1 + seat_ratio)
            pull = np.interp(-y, -center_seam[:, 1],
                             (center_seam[:, 0] - curve_from[0]).clip(0) / extension)
            seat = np.stack([wide * np.sin(f * math.pi / 2),
                             top - rise + y,
                             seat_z + sign * deep * (np.cos(f * math.pi / 2) - pull * (1 - f) ** 3)], -1)
            r = radius(y)
            cx, cz = center_x(crotch + y)
            leg = np.stack([np.maximum(cx, r + 0.5) - r * np.cos(math.pi * f), crotch + y,
                            cz + sign * r * np.sin(math.pi * f)], -1)
            t = np.clip(-y / THIGH_DROP, 0, 1)[:, None]
            return seat * (1 - t) + leg * t

        # Counterclockwise from the top of the center seam, seen from outside: with the side
        # seam on the left, this is the left back piece or the right front piece.
        leg, across = ("left", 1) if back else ("right", -1)
        return Piece(f"{word} {leg}", [
            Edge(f"waist_{word}_{leg}", [waist_center, side[0]]),
            Edge(f"side_{leg}", side),
            Edge(f"hem_{word}_{leg}", [side[-1], inner[-1]]),
            Edge(f"inseam_{leg}", inner[::-1], True),
            Edge(f"center_{word}", center_seam[::-1], True),
        ], lambda p: place(p) * [across, 1, 1])

    pieces = []
    for back in (False, True):
        piece = make(back)
        this, other = ("left", "right") if back else ("right", "left")
        rename = lambda name, this=this, other=other: name.replace(this, other)
        pieces += [piece, piece.mirrored(rename(piece.name), rename)]
    return pieces


def write_svg(pieces, path):
    """Draws the pieces side by side at full scale (1 unit = 1 cm)."""
    x, height, shapes = 2.0, 0.0, []
    for piece in pieces:
        outline = np.vstack([e.points for e in piece.edges])
        low, high = outline.min(0), outline.max(0)
        move = lambda p: np.c_[p[:, 0] - low[0] + x, high[1] - p[:, 1] + 5]
        points = " ".join("%.2f,%.2f" % tuple(p) for p in move(outline))
        shapes.append(f'<polygon points="{points}" fill="#f3efe6" stroke="#333" stroke-width=".25"/>')
        shapes.append(f'<text x="{x:.1f}" y="3" font-size="2.6">{piece.name}</text>')
        for edge in piece.edges:
            p = move(edge.sample(2))[1]
            shapes.append(f'<text x="{p[0]:.1f}" y="{p[1]:.1f}" font-size="1.5" fill="#a33" '
                          f'text-anchor="middle">{edge.name} {edge.length:.1f}</text>')
        x += high[0] - low[0] + 8
        height = max(height, high[1] - low[1] + 8)
    path.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="{x:.1f}cm" height="{height:.1f}cm" '
                    f'viewBox="0 0 {x:.1f} {height:.1f}" font-family="sans-serif">\n'
                    + "\n".join(shapes) + "\n</svg>\n")
